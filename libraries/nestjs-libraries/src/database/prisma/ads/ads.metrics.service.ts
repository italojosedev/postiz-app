import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AdAccountStatus, AdCurrency, AdPlatform } from '@prisma/client';
import { AdRange } from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AdsMetricsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.repository';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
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

const DAY = 24 * 60 * 60 * 1000;

export interface AdMetricsNumbers {
  spendCents: number;
  impressions: number;
  clicks: number;
  cpcCents: number | null;
}

export interface AdMetricsView {
  currency: AdCurrency;
  range: { from: string; to: string };
  pulledAt: string | null;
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

// C2-3: CPC is spend over link clicks, to the cent, none without clicks
export const adMetricsNumbers = (totals: {
  spendCents: number;
  impressions: number;
  clicks: number;
}): AdMetricsNumbers => ({
  spendCents: totals.spendCents,
  impressions: totals.impressions,
  clicks: totals.clicks,
  cpcCents: totals.clicks
    ? Math.round(totals.spendCents / totals.clicks)
    : null,
});

const sumOf = (
  rows: { spendCents: number; impressions: number; clicks: number }[]
) =>
  adMetricsNumbers({
    spendCents: rows.reduce((sum, row) => sum + row.spendCents, 0),
    impressions: rows.reduce((sum, row) => sum + row.impressions, 0),
    clicks: rows.reduce((sum, row) => sum + row.clicks, 0),
  });

// The hourly pull of what the platforms spent, one deployment per call
@Injectable()
export class AdsMetricsService {
  private readonly _logger = new Logger(AdsMetricsService.name);

  constructor(
    private _adsRepository: AdsRepository,
    private _adsMetricsRepository: AdsMetricsRepository,
    private _adsAccountsService: AdsAccountsService,
    private _adsProviderManager: AdsProviderManager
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
    const rows = await this._adsMetricsRepository.campaignBreakdown(
      id,
      from,
      to
    );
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
      platforms: campaign.deployments.map(({ platform }) => platform),
      totals: sumOf(rows),
      byPlatform: campaign.deployments.map((deployment) => ({
        platform: deployment.platform,
        nativeType: deployment.nativeType,
        ...sumOf(
          rows.filter(({ platform }) => platform === deployment.platform)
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
            ...adMetricsNumbers(row),
          };
        }),
    };
  }

  // C2-12: one amount per currency of the organizations asked for
  async summary(userId: string, orgIds: string[] | undefined, range: AdRange) {
    const orgs = (await this._adsRepository.adminOrgs(userId)).filter(
      ({ id }) => !orgIds || orgIds.includes(id)
    );
    const ids = orgs.map(({ id }) => id);
    const { from, to } = adRange(range);
    const [spent, activeVariants] = await Promise.all([
      this._adsMetricsRepository.spent(ids, from, to),
      this._adsRepository.activeVariantCount(ids),
    ]);
    const byCurrency = new Map<AdCurrency, number>();
    for (const org of orgs) {
      byCurrency.set(
        org.adsCurrency,
        (byCurrency.get(org.adsCurrency) ?? 0) + (spent[org.id] ?? 0)
      );
    }

    return {
      spend: [...byCurrency].map(([currency, cents]) => ({ currency, cents })),
      activeVariants,
    };
  }
}
