import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Logger } from '@nestjs/common';
import {
  AdAccountStatus,
  AdCampaignStatus,
  AdPlatform,
  Prisma,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsMetricsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.service';
import { AdsMetricsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.repository';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { AdsAccountsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.repository';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import {
  AdsAuthExpiredError,
  AdsInsightHour,
  AdsInsightsInput,
  AdsSyncError,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

// One stub provider per platform; each test says what its insights return
const providers = {
  [AdPlatform.META]: {
    platform: AdPlatform.META,
    name: 'Meta',
    insights: vi.fn(),
  },
  [AdPlatform.GOOGLE_ADS]: {
    platform: AdPlatform.GOOGLE_ADS,
    name: 'Google Ads',
    insights: vi.fn(),
  },
};
const manager = {
  get: (platform: AdPlatform) => providers[platform],
} as unknown as AdsProviderManager;

const DAY = 24 * 60 * 60 * 1000;

const hourAgo = (hours: number) => {
  const at = new Date(Date.now() - hours * 60 * 60 * 1000);
  at.setUTCMinutes(0, 0, 0);

  return at;
};

const insight = (overrides: Partial<AdsInsightHour> = {}): AdsInsightHour => ({
  hour: hourAgo(2),
  variantCode: 'v-01',
  spendCents: 250,
  impressions: 1200,
  clicks: 14,
  claimedPurchases: 1,
  ...overrides,
});

describe('AdsMetricsService', () => {
  let ctx: AdsOrgs;
  let metrics: AdsMetricsService;

  const hours = (campaignId: string) =>
    ctx.prisma.adMetricHour.findMany({
      where: { adCampaignId: campaignId },
      orderBy: [{ platform: 'asc' }, { hour: 'asc' }],
    });
  const pulledAt = async (deploymentId: string) =>
    (
      await ctx.prisma.adDeployment.findUniqueOrThrow({
        where: { id: deploymentId },
        select: { metricsPulledAt: true },
      })
    ).metricsPulledAt;
  const lastInput = (platform: AdPlatform): AdsInsightsInput =>
    providers[platform].insights.mock.calls.at(-1)![0];

  // A started campaign on one platform, through this account
  const deploy = async (
    campaignId: string,
    accountId: string,
    platform: AdPlatform,
    externalIds: Prisma.InputJsonValue = { campaign: `remote-${campaignId}` }
  ) => {
    const { id } = await ctx.prisma.adDeployment.create({
      data: {
        adCampaignId: campaignId,
        adAccountId: accountId,
        platform,
        dailyBudgetCents: 1000,
        externalIds,
      },
      select: { id: true },
    });

    return id;
  };

  const running = async (orgId = ctx.a.id) =>
    ctx.seedCampaign(orgId, { status: AdCampaignStatus.ACTIVE });

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    const accounts = new AdsAccountsService(
      new AdsAccountsRepository(
        new PrismaRepository<'adAccount'>(ctx.prisma),
        new EncryptionService()
      ),
      ctx.repository,
      manager,
      new EncryptionService()
    );
    metrics = new AdsMetricsService(
      ctx.repository,
      new AdsMetricsRepository(
        new PrismaRepository<'adMetricHour'>(ctx.prisma),
        new PrismaRepository<'adDeployment'>(ctx.prisma),
        new PrismaTransaction(ctx.prisma)
      ),
      accounts,
      manager
    );
  });

  beforeEach(async () => {
    await ctx.prisma.adDeployment.deleteMany({
      where: { adAccount: { organizationId: { in: [ctx.a.id, ctx.b.id] } } },
    });
    await ctx.prisma.adCampaign.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
    await ctx.prisma.adAccount.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
    // the failures these tests cause on purpose are logged, not printed
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    for (const provider of Object.values(providers)) {
      provider.insights.mockResolvedValue([]);
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const provider of Object.values(providers)) {
      provider.insights.mockReset();
    }
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('pull stores the hours and the pull time', async () => {
    const campaign = await running();
    const account = await ctx.seedAccount(ctx.a.id, AdPlatform.META, {
      externalId: 'act_111',
    });
    const deployment = await deploy(campaign, account, AdPlatform.META);
    const returned = [
      insight({ hour: hourAgo(3), spendCents: 400 }),
      insight({ hour: hourAgo(2), variantCode: '', spendCents: 90 }),
    ];
    providers[AdPlatform.META].insights.mockResolvedValue(returned);
    const before = new Date();

    expect(await metrics.pull(deployment)).toBe('pulled');

    const input = lastInput(AdPlatform.META);
    expect(input.days).toBe(3);
    expect(input.account.externalId).toBe('act_111');
    expect(input.state.externalIds).toEqual({
      campaign: `remote-${campaign}`,
    });
    expect(await hours(campaign)).toMatchObject([
      {
        organizationId: ctx.a.id,
        platform: AdPlatform.META,
        variantCode: 'v-01',
        hour: hourAgo(3),
        spendCents: 400,
        impressions: 1200,
        clicks: 14,
        claimedPurchases: 1,
      },
      {
        platform: AdPlatform.META,
        variantCode: '',
        hour: hourAgo(2),
        spendCents: 90,
      },
    ]);
    expect((await pulledAt(deployment))!.getTime()).toBeGreaterThanOrEqual(
      before.getTime()
    );
  });

  it('an expired account stops its pull only', async () => {
    const campaign = await running();
    const meta = await ctx.seedAccount(ctx.a.id, AdPlatform.META);
    const google = await ctx.seedAccount(ctx.a.id, AdPlatform.GOOGLE_ADS);
    const metaDeployment = await deploy(campaign, meta, AdPlatform.META);
    const googleDeployment = await deploy(
      campaign,
      google,
      AdPlatform.GOOGLE_ADS
    );
    const earlier = new Date(Date.now() - DAY);
    await ctx.prisma.adDeployment.update({
      where: { id: metaDeployment },
      data: { metricsPulledAt: earlier },
    });
    await ctx.seedMetricHour(campaign, {
      platform: AdPlatform.META,
      variantCode: 'v-01',
      hour: hourAgo(5),
      spendCents: 300,
    });
    providers[AdPlatform.META].insights.mockRejectedValue(
      new AdsAuthExpiredError('expired')
    );
    providers[AdPlatform.GOOGLE_ADS].insights.mockResolvedValue([
      insight({ variantCode: '', spendCents: 70 }),
    ]);

    expect(await metrics.pull(metaDeployment)).toBe('expired');
    expect(await metrics.pull(googleDeployment)).toBe('pulled');

    const account = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id: meta },
      select: { status: true },
    });
    expect(account.status).toBe(AdAccountStatus.EXPIRED);
    expect(await pulledAt(metaDeployment)).toEqual(earlier);
    expect(await hours(campaign)).toMatchObject([
      { platform: AdPlatform.META, spendCents: 300 },
      { platform: AdPlatform.GOOGLE_ADS, spendCents: 70 },
    ]);
    // the next hour skips it: nothing is asked of the platform
    providers[AdPlatform.META].insights.mockClear();
    expect(await metrics.pull(metaDeployment)).toBe('skipped');
    expect(providers[AdPlatform.META].insights).not.toHaveBeenCalled();
  });

  it('one failing pull never stops the hour', async () => {
    const campaign = await running();
    const meta = await ctx.seedAccount(ctx.a.id, AdPlatform.META);
    const google = await ctx.seedAccount(ctx.a.id, AdPlatform.GOOGLE_ADS);
    const metaDeployment = await deploy(campaign, meta, AdPlatform.META);
    const googleDeployment = await deploy(
      campaign,
      google,
      AdPlatform.GOOGLE_ADS
    );
    await ctx.seedMetricHour(campaign, {
      platform: AdPlatform.META,
      variantCode: 'v-01',
      hour: hourAgo(2),
      spendCents: 300,
    });
    providers[AdPlatform.META].insights
      .mockRejectedValueOnce(new AdsSyncError('ERROR', 'Meta is down'))
      .mockRejectedValueOnce(new AdsSyncError('RATE_LIMITED', 'Slow down'));
    providers[AdPlatform.GOOGLE_ADS].insights.mockResolvedValue([
      insight({ variantCode: '', spendCents: 70 }),
    ]);

    // thrown, so Temporal tries it again
    await expect(metrics.pull(metaDeployment)).rejects.toMatchObject({
      reason: 'ERROR',
    });
    await expect(metrics.pull(metaDeployment)).rejects.toMatchObject({
      reason: 'RATE_LIMITED',
    });
    expect(await metrics.pull(googleDeployment)).toBe('pulled');

    // the failing one keeps its last numbers and has no pull time
    expect(await pulledAt(metaDeployment)).toBeNull();
    expect(await pulledAt(googleDeployment)).not.toBeNull();
    expect(await hours(campaign)).toMatchObject([
      { platform: AdPlatform.META, hour: hourAgo(2), spendCents: 300 },
      { platform: AdPlatform.GOOGLE_ADS, spendCents: 70 },
    ]);
    const account = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id: meta },
      select: { status: true },
    });
    expect(account.status).toBe(AdAccountStatus.CONNECTED);
  });

  it('targets skip ended campaigns after 3 days and deleted accounts', async () => {
    const meta = await ctx.seedAccount(ctx.a.id, AdPlatform.META);
    const expired = await ctx.seedAccount(ctx.a.id, AdPlatform.GOOGLE_ADS, {
      status: AdAccountStatus.EXPIRED,
    });
    const deleted = await ctx.seedAccount(ctx.a.id, AdPlatform.GOOGLE_ADS, {
      deletedAt: new Date(),
    });
    const other = await ctx.seedAccount(ctx.b.id, AdPlatform.META);

    const active = await deploy(await running(), meta, AdPlatform.META);
    const paused = await deploy(
      await ctx.seedCampaign(ctx.a.id, { status: AdCampaignStatus.PAUSED }),
      meta,
      AdPlatform.META
    );
    const endedCampaign = async (daysAgo: number) => {
      const id = await ctx.seedCampaign(ctx.a.id, {
        status: AdCampaignStatus.ENDED,
      });
      await ctx.prisma.adCampaign.update({
        where: { id },
        data: { endedAt: new Date(Date.now() - daysAgo * DAY) },
      });

      return id;
    };
    const endedRecently = await deploy(
      await endedCampaign(2),
      meta,
      AdPlatform.META
    );
    const endedLongAgo = await deploy(
      await endedCampaign(4),
      meta,
      AdPlatform.META
    );
    const removedCampaign = await deploy(
      await ctx.seedCampaign(ctx.a.id, {
        status: AdCampaignStatus.ACTIVE,
        deletedAt: new Date(),
      }),
      meta,
      AdPlatform.META
    );
    const onExpired = await deploy(
      await running(),
      expired,
      AdPlatform.GOOGLE_ADS
    );
    const onDeleted = await deploy(
      await running(),
      deleted,
      AdPlatform.GOOGLE_ADS
    );
    const otherOrg = await deploy(
      await running(ctx.b.id),
      other,
      AdPlatform.META
    );

    const targets = await metrics.targets();

    expect(targets).toEqual(
      expect.arrayContaining([active, paused, endedRecently, otherOrg])
    );
    for (const skipped of [
      endedLongAgo,
      removedCampaign,
      onExpired,
      onDeleted,
    ]) {
      expect(targets).not.toContain(skipped);
    }
  });

  it('a deployment with nothing created reads nothing', async () => {
    const campaign = await running();
    const account = await ctx.seedAccount(ctx.a.id, AdPlatform.GOOGLE_ADS);
    const deployment = await deploy(
      campaign,
      account,
      AdPlatform.GOOGLE_ADS,
      {}
    );

    expect(await metrics.pull(deployment)).toBe('pulled');

    expect(providers[AdPlatform.GOOGLE_ADS].insights).toHaveBeenCalledTimes(1);
    expect(lastInput(AdPlatform.GOOGLE_ADS).state.externalIds).toEqual({});
    expect(await hours(campaign)).toEqual([]);
    expect(await pulledAt(deployment)).not.toBeNull();
  });

  it('a deployment that is gone is skipped', async () => {
    expect(await metrics.pull('not-a-deployment')).toBe('skipped');
    expect(providers[AdPlatform.META].insights).not.toHaveBeenCalled();
  });
});
