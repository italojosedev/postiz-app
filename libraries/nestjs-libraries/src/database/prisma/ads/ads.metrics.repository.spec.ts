import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AdPlatform } from '@prisma/client';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsMetricsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.repository';

const hour = (day: number, h: number) =>
  new Date(Date.UTC(2031, 0, day, h, 0, 0));

describe('AdsMetricsRepository', () => {
  let ctx: AdsOrgs;
  let repository: AdsMetricsRepository;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    repository = new AdsMetricsRepository(
      new PrismaRepository<'adMetricHour'>(ctx.prisma),
      new PrismaRepository<'adDeployment'>(ctx.prisma),
      new PrismaTransaction(ctx.prisma)
    );
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const row = (overrides = {}) => ({
    hour: hour(10, 10),
    variantCode: '',
    spendCents: 100,
    impressions: 1000,
    clicks: 10,
    claimedPurchases: 0,
    ...overrides,
  });

  it('a pull replaces the hours it returns', async () => {
    const id = await ctx.seedCampaign(ctx.a.id);
    await repository.saveHours(id, ctx.a.id, AdPlatform.META, [row()]);
    await repository.saveHours(id, ctx.a.id, AdPlatform.META, [
      row({ spendCents: 130 }),
    ]);

    const rows = await ctx.prisma.adMetricHour.findMany({
      where: { adCampaignId: id },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].spendCents).toBe(130);
  });

  it('spent counts only the organization and the range', async () => {
    const a = await ctx.seedCampaign(ctx.a.id);
    const b = await ctx.seedCampaign(ctx.b.id);
    await repository.saveHours(a, ctx.a.id, AdPlatform.META, [
      row({ hour: hour(20, 10), spendCents: 500 }),
      row({ hour: hour(19, 23), spendCents: 900 }),
    ]);
    await repository.saveHours(b, ctx.b.id, AdPlatform.META, [
      row({ hour: hour(20, 10), spendCents: 700 }),
    ]);

    const spent = await repository.spent(
      [ctx.a.id, ctx.b.id],
      hour(20, 0),
      hour(21, 0)
    );
    expect(spent).toEqual({ [ctx.a.id]: 500, [ctx.b.id]: 700 });
  });

  it('the platform total counts in spent', async () => {
    const id = await ctx.seedCampaign(ctx.a.id);
    await repository.saveHours(id, ctx.a.id, AdPlatform.META, [
      row({ hour: hour(5, 3), variantCode: '', spendCents: 300 }),
      row({ hour: hour(5, 3), variantCode: 'v-01', spendCents: 200 }),
    ]);

    const spent = await repository.spent([ctx.a.id], hour(5, 0), hour(6, 0));
    expect(spent[ctx.a.id]).toBe(500);
  });

  it('campaignBreakdown groups by platform and variant', async () => {
    const id = await ctx.seedCampaign(ctx.a.id);
    await repository.saveHours(id, ctx.a.id, AdPlatform.META, [
      row({
        hour: hour(7, 1),
        variantCode: 'v-01',
        spendCents: 100,
        clicks: 1,
      }),
      row({ hour: hour(7, 2), variantCode: 'v-01', spendCents: 50, clicks: 2 }),
      row({ hour: hour(7, 2), variantCode: 'v-02', spendCents: 40 }),
    ]);
    await repository.saveHours(id, ctx.a.id, AdPlatform.GOOGLE_ADS, [
      row({ hour: hour(7, 2), variantCode: '', spendCents: 70 }),
    ]);

    const breakdown = await repository.campaignBreakdown(
      id,
      hour(7, 0),
      hour(8, 0)
    );
    const find = (platform: AdPlatform, variantCode: string) =>
      breakdown.find(
        (r) => r.platform === platform && r.variantCode === variantCode
      );
    expect(breakdown).toHaveLength(3);
    expect(find(AdPlatform.META, 'v-01')).toMatchObject({
      spendCents: 150,
      clicks: 3,
    });
    expect(find(AdPlatform.META, 'v-02')?.spendCents).toBe(40);
    expect(find(AdPlatform.GOOGLE_ADS, '')?.spendCents).toBe(70);
  });

  it('campaignHours sums every platform and variant of each hour', async () => {
    const id = await ctx.seedCampaign(ctx.a.id);
    const other = await ctx.seedCampaign(ctx.a.id);
    await repository.saveHours(id, ctx.a.id, AdPlatform.META, [
      row({ hour: hour(9, 2), variantCode: 'v-01', spendCents: 100 }),
      row({ hour: hour(9, 2), variantCode: '', spendCents: 20 }),
      row({ hour: hour(9, 1), variantCode: 'v-01', spendCents: 5 }),
      row({ hour: hour(9, 5), variantCode: 'v-01', spendCents: 999 }),
    ]);
    await repository.saveHours(id, ctx.a.id, AdPlatform.GOOGLE_ADS, [
      row({ hour: hour(9, 2), variantCode: '', spendCents: 70 }),
    ]);
    await repository.saveHours(other, ctx.a.id, AdPlatform.META, [
      row({ hour: hour(9, 2), variantCode: 'v-01', spendCents: 999 }),
    ]);

    expect(await repository.campaignHours(id, hour(9, 1), hour(9, 5))).toEqual([
      { hour: hour(9, 1), spendCents: 5 },
      { hour: hour(9, 2), spendCents: 190 },
    ]);
  });

  it('campaignTotals sums every platform of a campaign', async () => {
    const id = await ctx.seedCampaign(ctx.a.id);
    await ctx.seedMetricHour(id, {
      platform: AdPlatform.META,
      variantCode: 'v-01',
      hour: hour(8, 1),
      spendCents: 100,
      impressions: 10,
      clicks: 1,
    });
    await ctx.seedMetricHour(id, {
      platform: AdPlatform.GOOGLE_ADS,
      variantCode: '',
      hour: hour(8, 1),
      spendCents: 50,
      impressions: 5,
      clicks: 2,
    });

    const totals = await repository.campaignTotals(
      [id],
      hour(8, 0),
      hour(9, 0)
    );
    expect(totals[id]).toEqual({ spendCents: 150, impressions: 15, clicks: 3 });
  });
});
