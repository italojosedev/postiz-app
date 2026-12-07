import { Injectable } from '@nestjs/common';
import { AdObjective, AdPlatform } from '@prisma/client';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { AdsInsightHour } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

export interface AdCampaignTotals {
  spendCents: number;
  impressions: number;
  clicks: number;
}

@Injectable()
export class AdsMetricsRepository {
  constructor(
    private _metric: PrismaRepository<'adMetricHour'>,
    private _deployment: PrismaRepository<'adDeployment'>,
    private _transaction: PrismaTransaction
  ) {}

  // Each pull replaces the hours it returns: the platforms correct recent
  // numbers, so a stored hour is overwritten, never added to
  async saveHours(
    campaignId: string,
    organizationId: string,
    platform: AdPlatform,
    hours: AdsInsightHour[]
  ) {
    await this._transaction.model.$transaction(
      hours.map((hour) =>
        this._metric.model.adMetricHour.upsert({
          where: {
            adCampaignId_platform_variantCode_hour: {
              adCampaignId: campaignId,
              platform,
              variantCode: hour.variantCode,
              hour: hour.hour,
            },
          },
          create: {
            organizationId,
            adCampaignId: campaignId,
            platform,
            variantCode: hour.variantCode,
            hour: hour.hour,
            spendCents: hour.spendCents,
            impressions: hour.impressions,
            clicks: hour.clicks,
            claimedPurchases: hour.claimedPurchases,
          },
          update: {
            spendCents: hour.spendCents,
            impressions: hour.impressions,
            clicks: hour.clicks,
            claimedPurchases: hour.claimedPurchases,
          },
        })
      )
    );
  }

  // Hours >= from and < to, summed by organization; with an objective, of
  // its campaigns only
  async spent(orgIds: string[], from: Date, to: Date, objective?: AdObjective) {
    const rows = await this._metric.model.adMetricHour.groupBy({
      by: ['organizationId'],
      where: {
        organizationId: { in: orgIds },
        hour: { gte: from, lt: to },
        ...(objective ? { adCampaign: { objective } } : {}),
      },
      _sum: { spendCents: true },
    });

    return Object.fromEntries(
      rows.map((row) => [row.organizationId, row._sum.spendCents ?? 0])
    ) as Record<string, number>;
  }

  async campaignTotals(campaignIds: string[], from: Date, to: Date) {
    const rows = await this._metric.model.adMetricHour.groupBy({
      by: ['adCampaignId'],
      where: { adCampaignId: { in: campaignIds }, hour: { gte: from, lt: to } },
      _sum: { spendCents: true, impressions: true, clicks: true },
    });

    return Object.fromEntries(
      rows.map((row) => [
        row.adCampaignId,
        {
          spendCents: row._sum.spendCents ?? 0,
          impressions: row._sum.impressions ?? 0,
          clicks: row._sum.clicks ?? 0,
        },
      ])
    ) as Record<string, AdCampaignTotals>;
  }

  async campaignBreakdown(campaignId: string, from: Date, to: Date) {
    const rows = await this._metric.model.adMetricHour.groupBy({
      by: ['platform', 'variantCode'],
      where: { adCampaignId: campaignId, hour: { gte: from, lt: to } },
      _sum: {
        spendCents: true,
        impressions: true,
        clicks: true,
        claimedPurchases: true,
      },
    });

    return rows.map((row) => ({
      platform: row.platform,
      variantCode: row.variantCode,
      spendCents: row._sum.spendCents ?? 0,
      impressions: row._sum.impressions ?? 0,
      clicks: row._sum.clicks ?? 0,
      claimedPurchases: row._sum.claimedPurchases ?? 0,
    }));
  }

  // The spend of each hour, every platform and variant summed, oldest first
  async campaignHours(
    campaignId: string,
    from: Date,
    to: Date
  ): Promise<{ hour: Date; spendCents: number }[]> {
    const rows = await this._metric.model.adMetricHour.groupBy({
      by: ['hour'],
      where: { adCampaignId: campaignId, hour: { gte: from, lt: to } },
      _sum: { spendCents: true },
      orderBy: { hour: 'asc' },
    });

    return rows.map((row) => ({
      hour: row.hour,
      spendCents: row._sum.spendCents ?? 0,
    }));
  }

  pulled(deploymentId: string, at: Date) {
    return this._deployment.model.adDeployment.update({
      where: { id: deploymentId },
      data: { metricsPulledAt: at },
      select: { id: true },
    });
  }
}
