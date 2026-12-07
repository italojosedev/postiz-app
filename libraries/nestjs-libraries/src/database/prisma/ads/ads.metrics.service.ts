import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  AdAccountStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
} from '@prisma/client';
import { AdRange } from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import {
  AdCampaignTotals,
  AdsMetricsRepository,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.repository';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import {
  AdsConfirmed,
  AdsSalesRepository,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sales.repository';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import { AdsSalesProviderManager } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.manager';
import {
  AdDeployedInterest,
  AdDeployedText,
  AdsAuthExpiredError,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

export type AdMetricsPullResult = 'pulled' | 'skipped' | 'expired';

// C2-1: each pull reads the last 3 days again, the platforms correct recent
// numbers; C2-10: an ended campaign is read for as long, so its last hours
// land too
const PULL_DAYS = 3;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// C3-19: each hour of the chart is the ROAS of the 48 hours ending with it,
// what the loss alert watches
const ROAS_WINDOW_HOURS = 48;

// C3-10: purchases, revenue and ROAS come only from matched orders, leads
// only from matched leads. They are null where they do not apply: purchases
// for Sales campaigns, leads for Lead generation ones, and neither when the
// organization never had a source to confirm them
export interface AdMetricsNumbers {
  spendCents: number;
  impressions: number;
  clicks: number;
  cpcCents: number | null;
  purchases: number | null;
  revenueCents: number | null;
  roas: number | null;
  leads: number | null;
  cplCents: number | null;
}

export interface AdMetricsView {
  currency: AdCurrency;
  range: { from: string; to: string };
  pulledAt: string | null;
  objective: AdObjective | null;
  // The name of the gateway that confirms the purchases
  gateway: string | null;
  platforms: AdPlatform[];
  totals: AdMetricsNumbers;
  byPlatform: (AdMetricsNumbers & {
    platform: AdPlatform;
    nativeType: string;
  })[];
  byVariant: (AdMetricsNumbers & {
    platform: AdPlatform;
    code: string;
    copyName: string | null;
    assetLabel: string | null;
  })[];
  // What each platform says it sold: never counted as a purchase
  claims: { platform: AdPlatform; claimedPurchases: number }[];
  roasHours: { hour: string; roas: number | null }[];
}

// C2-11: a range ends now and starts at the local midnight (server time
// zone) of today, 6 or 29 days ago, or the 1st of this month
export const adRange = (range: AdRange, now = new Date()) => {
  const day = (back: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
  const from = {
    today: day(0),
    '7d': day(6),
    '30d': day(29),
    month: new Date(now.getFullYear(), now.getMonth(), 1),
  }[range];

  return { from, to: now };
};

// C3-10: revenue over spend, floored to 2 decimals, none without spend.
// Floored on whole cents, so it is below 1 exactly when revenue is below
// spend, the rule of the loss alert
export const adRoas = (revenueCents: number, spendCents: number) =>
  spendCents ? Math.floor((revenueCents * 100) / spendCents) / 100 : null;

// C2-3: CPC is spend over link clicks, to the cent, none without clicks.
// C3-10: the cost per lead likewise, none without leads
export const adMetricsNumbers = (
  totals: AdCampaignTotals,
  sales: AdsConfirmed | null = null,
  leads: number | null = null
): AdMetricsNumbers => ({
  spendCents: totals.spendCents,
  impressions: totals.impressions,
  clicks: totals.clicks,
  cpcCents: totals.clicks
    ? Math.round(totals.spendCents / totals.clicks)
    : null,
  purchases: sales ? sales.purchases : null,
  revenueCents: sales ? sales.revenueCents : null,
  roas: sales ? adRoas(sales.revenueCents, totals.spendCents) : null,
  leads,
  cplCents: leads ? Math.round(totals.spendCents / leads) : null,
});

const sum = <T>(rows: T[], value: (row: T) => number) =>
  rows.reduce((total, row) => total + value(row), 0);

const totalsOf = (rows: AdCampaignTotals[]): AdCampaignTotals => ({
  spendCents: sum(rows, (row) => row.spendCents),
  impressions: sum(rows, (row) => row.impressions),
  clicks: sum(rows, (row) => row.clicks),
});

// Where a confirmed order or lead was credited
interface AdCredit {
  platform: AdPlatform | null;
  variantCode: string | null;
}

// The hourly pull of what the platforms spent, one deployment per call
@Injectable()
export class AdsMetricsService {
  private readonly _logger = new Logger(AdsMetricsService.name);

  constructor(
    private _adsRepository: AdsRepository,
    private _adsMetricsRepository: AdsMetricsRepository,
    private _adsAccountsService: AdsAccountsService,
    private _adsProviderManager: AdsProviderManager,
    private _adsSalesRepository: AdsSalesRepository,
    private _adsSalesProviderManager: AdsSalesProviderManager
  ) {}

  // The deployments read this hour
  targets() {
    return this._adsRepository.metricsTargets(
      new Date(Date.now() - PULL_DAYS * DAY)
    );
  }

  // The hours a platform returns replace the stored ones. An expired account
  // is marked and answered; any other failure is thrown, so Temporal tries
  // again, and the deployment keeps its last numbers and pull time
  async pull(deploymentId: string): Promise<AdMetricsPullResult> {
    const deployment = await this._adsRepository.metricsDeployment(
      deploymentId
    );
    if (
      !deployment ||
      deployment.adAccount.deletedAt ||
      deployment.adAccount.status !== AdAccountStatus.CONNECTED
    ) {
      return 'skipped';
    }

    try {
      const account = await this._adsAccountsService.forSync(
        deployment.adAccountId
      );
      const hours = await this._adsProviderManager
        .get(deployment.platform)
        .insights({
          account,
          state: {
            nativeType: deployment.nativeType,
            externalIds: deployment.externalIds as Record<string, unknown>,
            texts: deployment.texts as unknown as AdDeployedText[],
            interests: deployment.interests as unknown as AdDeployedInterest[],
          },
          days: PULL_DAYS,
        });

      await this._adsMetricsRepository.saveHours(
        deployment.adCampaignId,
        deployment.adCampaign.organizationId,
        deployment.platform,
        hours
      );
      await this._adsMetricsRepository.pulled(deployment.id, new Date());

      return 'pulled';
    } catch (err) {
      if (err instanceof AdsAuthExpiredError) {
        this._logger.warn(
          `Ad metrics ${deploymentId} on ${deployment.platform}: the account expired`
        );
        await this._adsAccountsService.markExpired(deployment.adAccountId);

        return 'expired';
      }

      this._logger.warn(
        `Ad metrics ${deploymentId} on ${deployment.platform} failed: ${err}`
      );
      throw err;
    }
  }

  // The results of one campaign in a range, for the Telemetry screen
  async campaign(
    userId: string,
    id: string,
    range: AdRange
  ): Promise<AdMetricsView> {
    const orgIds = (await this._adsRepository.adminOrgs(userId)).map(
      ({ id }) => id
    );
    const campaign = await this._adsRepository.findOne(orgIds, id);
    if (!campaign) {
      throw new NotFoundException('Campaign not found.');
    }

    const { from, to } = adRange(range);
    const orgId = campaign.organizationId;
    const rows = await this._adsMetricsRepository.campaignBreakdown(
      id,
      from,
      to
    );
    const source = await this._adsSalesRepository.newestSource(orgId);
    const sells = campaign.objective === AdObjective.SALES;
    const confirms = sells && source !== null;
    const collects =
      campaign.objective === AdObjective.LEAD_GENERATION &&
      (await this._adsSalesRepository.everHadLeadSource([orgId])).has(orgId);
    const orders = confirms
      ? await this._adsSalesRepository.confirmedBreakdown(id, from, to)
      : [];
    const leads = collects
      ? await this._adsSalesRepository.leadsBreakdown(id, from, to)
      : [];
    // The numbers of this spend with the orders and leads kept
    // sold is false where no order can ever be credited
    const numbersOf = (
      spent: AdCampaignTotals,
      keep: (credit: AdCredit) => boolean,
      sold = true
    ) => {
      const kept = orders.filter(keep);

      return adMetricsNumbers(
        spent,
        confirms && sold
          ? {
              purchases: sum(kept, (row) => row.purchases),
              revenueCents: sum(kept, (row) => row.revenueCents),
            }
          : null,
        collects ? sum(leads.filter(keep), (row) => row.leads) : null
      );
    };
    const onPlatform = (platform: AdPlatform) => (credit: AdCredit) =>
      credit.platform === platform;
    const pulls = campaign.deployments.flatMap(({ metricsPulledAt }) =>
      metricsPulledAt ? [metricsPulledAt.getTime()] : []
    );
    const copies = new Map(campaign.copies.map((copy) => [copy.id, copy.name]));
    const assets = new Map(
      campaign.assets.map((asset) => [asset.id, asset.label])
    );
    const variants = new Map(
      campaign.variants.map((variant) => [variant.code, variant])
    );

    return {
      currency: campaign.organization.adsCurrency,
      range: { from: from.toISOString(), to: to.toISOString() },
      pulledAt: pulls.length
        ? new Date(Math.max(...pulls)).toISOString()
        : null,
      objective: campaign.objective,
      gateway: source
        ? this._adsSalesProviderManager.get(source.gateway).name
        : null,
      platforms: campaign.deployments.map(({ platform }) => platform),
      // orders and leads without a known platform count here only
      totals: numbersOf(totalsOf(rows), () => true),
      byPlatform: campaign.deployments.map((deployment) => ({
        platform: deployment.platform,
        nativeType: deployment.nativeType,
        ...numbersOf(
          totalsOf(rows.filter(onPlatform(deployment.platform))),
          onPlatform(deployment.platform)
        ),
      })),
      // spend or impressions only: an ad that never ran is not a row
      byVariant: rows
        .filter((row) => row.spendCents || row.impressions)
        .sort((a, b) => b.spendCents - a.spendCents)
        .map((row) => {
          const variant = variants.get(row.variantCode);

          return {
            platform: row.platform,
            code: row.variantCode,
            copyName: (variant && copies.get(variant.copyId)) ?? null,
            assetLabel: (variant && assets.get(variant.assetId)) ?? null,
            // a platform without variants credits its orders to its '' row.
            // On a platform that tracks variants, the '' row is spend on ads
            // Postiz does not know: no order can be credited to it, so its
            // purchases and ROAS are unknown, not 0
            ...numbersOf(
              row,
              (credit) =>
                credit.platform === row.platform &&
                credit.variantCode === row.variantCode,
              row.variantCode !== '' ||
                !this._adsProviderManager.get(row.platform).variantTracked
            ),
          };
        }),
      claims: sells
        ? campaign.deployments.map(({ platform }) => ({
            platform,
            claimedPurchases: sum(
              rows.filter(onPlatform(platform)),
              (row) => row.claimedPurchases
            ),
          }))
        : [],
      roasHours: confirms ? await this._roasHours(id, from, to) : [],
    };
  }

  // C3-19: for each UTC hour of the range, the revenue of the orders paid in
  // the 48 hours ending with it over the spend of those hours. Both are read
  // once, from the first hour the range needs, and the window slides
  private async _roasHours(campaignId: string, from: Date, to: Date) {
    const start = Math.floor(from.getTime() / HOUR) * HOUR;
    const since = new Date(start - (ROAS_WINDOW_HOURS - 1) * HOUR);
    const spendAt = new Map(
      (
        await this._adsMetricsRepository.campaignHours(campaignId, since, to)
      ).map(({ hour, spendCents }) => [hour.getTime(), spendCents])
    );
    const revenueAt = new Map(
      (await this._adsSalesRepository.revenueHours(campaignId, since, to)).map(
        ({ hour, revenueCents }) => [hour.getTime(), revenueCents]
      )
    );

    const hours: { hour: string; roas: number | null }[] = [];
    let spent = 0;
    let earned = 0;
    for (let hour = since.getTime(); hour < to.getTime(); hour += HOUR) {
      const leaving = hour - ROAS_WINDOW_HOURS * HOUR;
      spent += (spendAt.get(hour) ?? 0) - (spendAt.get(leaving) ?? 0);
      earned += (revenueAt.get(hour) ?? 0) - (revenueAt.get(leaving) ?? 0);
      if (hour >= start) {
        hours.push({
          hour: new Date(hour).toISOString(),
          roas: adRoas(earned, spent),
        });
      }
    }

    return hours;
  }

  // C2-12: one amount per currency of the organizations asked for.
  // C3-20: the purchases and ROAS of their Sales campaigns, counting only the
  // organizations that ever had a sales source (null when none did)
  async summary(userId: string, orgIds: string[] | undefined, range: AdRange) {
    const orgs = (await this._adsRepository.adminOrgs(userId)).filter(
      ({ id }) => !orgIds || orgIds.includes(id)
    );
    const ids = orgs.map(({ id }) => id);
    const { from, to } = adRange(range);
    const spent = await this._adsMetricsRepository.spent(ids, from, to);
    const selling = await this._adsSalesRepository.everHadSource(ids);
    const salesSpent = await this._adsMetricsRepository.spent(
      [...selling],
      from,
      to,
      AdObjective.SALES
    );
    const confirmed = await this._adsSalesRepository.confirmedByOrg(
      [...selling],
      from,
      to,
      AdObjective.SALES
    );
    const byCurrency = new Map<
      AdCurrency,
      { cents: number; salesCents: number; revenueCents: number | null }
    >();
    for (const org of orgs) {
      const totals = byCurrency.get(org.adsCurrency) ?? {
        cents: 0,
        salesCents: 0,
        revenueCents: null,
      };
      totals.cents += spent[org.id] ?? 0;
      if (selling.has(org.id)) {
        totals.salesCents += salesSpent[org.id] ?? 0;
        totals.revenueCents =
          (totals.revenueCents ?? 0) + (confirmed[org.id]?.revenueCents ?? 0);
      }
      byCurrency.set(org.adsCurrency, totals);
    }

    return {
      spend: [...byCurrency].map(([currency, { cents }]) => ({
        currency,
        cents,
      })),
      purchases: selling.size
        ? sum([...selling], (id) => confirmed[id]?.purchases ?? 0)
        : null,
      roas: [...byCurrency].map(([currency, totals]) => ({
        currency,
        roas:
          totals.revenueCents === null
            ? null
            : adRoas(totals.revenueCents, totals.salesCents),
      })),
    };
  }
}
