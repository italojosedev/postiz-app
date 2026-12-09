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
import { Logger, NotFoundException } from '@nestjs/common';
import {
  AdAccountStatus,
  AdAssetKind,
  AdAuthor,
  AdCampaignStatus,
  AdCurrency,
  AdMatch,
  AdObjective,
  AdPlatform,
  AdSalesGateway,
  Prisma,
  Role,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import {
  AdsMetricsService,
  adRange,
  adRoas,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.service';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { AdsMetricsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.repository';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { AdsAccountsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.repository';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import { AdsSalesProviderManager } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.manager';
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
    variantTracked: true,
    insights: vi.fn(),
  },
  [AdPlatform.GOOGLE_ADS]: {
    platform: AdPlatform.GOOGLE_ADS,
    name: 'Google Ads',
    variantTracked: false,
    insights: vi.fn(),
  },
};
const manager = {
  get: (platform: AdPlatform) => providers[platform],
} as unknown as AdsProviderManager;
const gatewayNames: Record<AdSalesGateway, string> = {
  [AdSalesGateway.STRIPE]: 'Stripe',
  [AdSalesGateway.PAGARME]: 'Pagar.me',
  [AdSalesGateway.MERCADOPAGO]: 'Mercado Pago',
};
const salesManager = {
  get: (gateway: AdSalesGateway) => ({ gateway, name: gatewayNames[gateway] }),
} as unknown as AdsSalesProviderManager;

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
  let ads: AdsService;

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
      manager,
      ctx.sales,
      salesManager
    );
    ads = new AdsService(
      ctx.repository,
      {} as MediaService,
      { request: async () => undefined } as unknown as AdsSyncService,
      ctx.metrics,
      ctx.sales
    );
  });

  beforeEach(async () => {
    const where = { organizationId: { in: [ctx.a.id, ctx.b.id] } };
    // orders and leads point at their source
    await ctx.prisma.adOrder.deleteMany({ where });
    await ctx.prisma.adLead.deleteMany({ where });
    await ctx.prisma.adSalesSource.deleteMany({ where });
    await ctx.prisma.adLeadSource.deleteMany({ where });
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
  describe('results for the screens', () => {
    const at = (hours: number) => hourAgo(hours);

    const seedHour = (
      campaign: string,
      platform: AdPlatform,
      variantCode: string,
      hour: Date,
      spendCents: number,
      impressions = 0,
      clicks = 0
    ) =>
      ctx.seedMetricHour(campaign, {
        platform,
        variantCode,
        hour,
        spendCents,
        impressions,
        clicks,
      });

    it('metrics sums the range per platform and variant', async () => {
      const campaign = await running();
      const meta = await ctx.seedAccount(ctx.a.id, AdPlatform.META);
      const google = await ctx.seedAccount(ctx.a.id, AdPlatform.GOOGLE_ADS);
      const metaDeployment = await deploy(campaign, meta, AdPlatform.META);
      await deploy(campaign, google, AdPlatform.GOOGLE_ADS);
      const pulled = new Date(Date.now() - 60 * 60 * 1000);
      await ctx.prisma.adDeployment.update({
        where: { id: metaDeployment },
        data: { metricsPulledAt: pulled },
      });
      const copy = await ctx.prisma.adCopy.create({
        data: {
          adCampaignId: campaign,
          position: 0,
          name: 'Short and direct',
          text: 'Buy now',
          author: AdAuthor.HUMAN,
        },
      });
      const asset = await ctx.prisma.adAsset.create({
        data: {
          adCampaignId: campaign,
          position: 0,
          label: 'Beach photo',
          mediaId: await ctx.seedMedia(ctx.a.id, 'image'),
          kind: AdAssetKind.IMAGE,
        },
      });
      await ctx.prisma.adVariant.create({
        data: {
          adCampaignId: campaign,
          version: 1,
          code: 'v-01',
          copyId: copy.id,
          assetId: asset.id,
        },
      });
      await seedHour(campaign, AdPlatform.META, 'v-01', at(2), 300, 1000, 10);
      await seedHour(campaign, AdPlatform.META, 'v-01', at(3), 200, 500, 5);
      await seedHour(campaign, AdPlatform.META, '', at(2), 50, 100, 0);
      await seedHour(campaign, AdPlatform.GOOGLE_ADS, '', at(2), 400, 2000, 20);
      // outside the range
      await seedHour(
        campaign,
        AdPlatform.META,
        'v-01',
        at(24 * 20),
        9999,
        9,
        9
      );

      const view = await metrics.campaign(ctx.a.admin, campaign, '7d');

      expect(view.currency).toBe(AdCurrency.USD);
      expect(view.pulledAt).toBe(pulled.toISOString());
      expect(view.platforms).toEqual([AdPlatform.META, AdPlatform.GOOGLE_ADS]);
      expect(view.totals).toEqual({
        spendCents: 950,
        impressions: 3600,
        clicks: 35,
        cpcCents: 27,
        purchases: null,
        revenueCents: null,
        roas: null,
        leads: null,
        cplCents: null,
      });
      expect(view.byVariant).toEqual([
        {
          platform: AdPlatform.META,
          code: 'v-01',
          copyName: 'Short and direct',
          assetLabel: 'Beach photo',
          spendCents: 500,
          impressions: 1500,
          clicks: 15,
          cpcCents: 33,
          purchases: null,
          revenueCents: null,
          roas: null,
          leads: null,
          cplCents: null,
        },
        {
          platform: AdPlatform.GOOGLE_ADS,
          code: '',
          copyName: null,
          assetLabel: null,
          spendCents: 400,
          impressions: 2000,
          clicks: 20,
          cpcCents: 20,
          purchases: null,
          revenueCents: null,
          roas: null,
          leads: null,
          cplCents: null,
        },
        {
          platform: AdPlatform.META,
          code: '',
          copyName: null,
          assetLabel: null,
          spendCents: 50,
          impressions: 100,
          clicks: 0,
          cpcCents: null,
          purchases: null,
          revenueCents: null,
          roas: null,
          leads: null,
          cplCents: null,
        },
      ]);
    });

    it('CPC is spend over clicks and null with no clicks', async () => {
      const account = await ctx.seedAccount(ctx.a.id, AdPlatform.META);
      const campaign = await running();
      await deploy(campaign, account, AdPlatform.META);
      await seedHour(campaign, AdPlatform.META, 'v-01', at(2), 1000, 10, 3);
      const quiet = await running();
      await deploy(quiet, account, AdPlatform.META);
      await seedHour(quiet, AdPlatform.META, 'v-01', at(2), 500, 10, 0);

      expect(
        (await metrics.campaign(ctx.a.admin, campaign, '7d')).totals.cpcCents
      ).toBe(333);
      expect((await metrics.campaign(ctx.a.admin, quiet, '7d')).totals).toEqual(
        {
          spendCents: 500,
          impressions: 10,
          clicks: 0,
          cpcCents: null,
          purchases: null,
          revenueCents: null,
          roas: null,
          leads: null,
          cplCents: null,
        }
      );
    });

    it('the platform total is its own row', async () => {
      const campaign = await running();
      const account = await ctx.seedAccount(ctx.a.id, AdPlatform.META);
      await deploy(campaign, account, AdPlatform.META);
      await ctx.prisma.adDeployment.updateMany({
        where: { adCampaignId: campaign },
        data: { nativeType: 'SALES' },
      });
      await seedHour(campaign, AdPlatform.META, 'v-01', at(2), 300, 10, 1);
      await seedHour(campaign, AdPlatform.META, '', at(2), 70, 4, 0);

      const view = await metrics.campaign(ctx.a.admin, campaign, '7d');

      expect(view.byPlatform).toEqual([
        {
          platform: AdPlatform.META,
          nativeType: 'SALES',
          spendCents: 370,
          impressions: 14,
          clicks: 1,
          cpcCents: 370,
          purchases: null,
          revenueCents: null,
          roas: null,
          leads: null,
          cplCents: null,
        },
      ]);
      expect(view.byVariant.map(({ code }) => code).sort()).toEqual([
        '',
        'v-01',
      ]);
    });

    it("another organization's campaign is 404", async () => {
      const other = await running(ctx.b.id);
      const own = await running();

      await expect(
        metrics.campaign(ctx.a.admin, other, '7d')
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        metrics.campaign(ctx.a.user, own, '7d')
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('the list carries the range spend of each campaign', async () => {
      const withResults = await running();
      const noDeployment = await ctx.seedCampaign(ctx.a.id);
      const account = await ctx.seedAccount(ctx.a.id, AdPlatform.META);
      await deploy(withResults, account, AdPlatform.META);
      await seedHour(withResults, AdPlatform.META, 'v-01', at(2), 600, 100, 4);
      await seedHour(
        withResults,
        AdPlatform.META,
        'v-01',
        at(24 * 20),
        1000,
        100,
        4
      );

      const week = await ads.list(ctx.a.admin, { range: '7d' });
      const month = await ads.list(ctx.a.admin, { range: '30d' });
      const metricsOf = (
        rows: { id: string; metrics: unknown }[],
        id: string
      ) => rows.find((row) => row.id === id)!.metrics;

      expect(metricsOf(week, withResults)).toEqual({
        spendCents: 600,
        impressions: 100,
        clicks: 4,
        cpcCents: 150,
        purchases: null,
        revenueCents: null,
        roas: null,
        leads: null,
        cplCents: null,
      });
      expect(metricsOf(month, withResults)).toMatchObject({
        spendCents: 1600,
      });
      expect(metricsOf(week, noDeployment)).toBeNull();
    });

    it('the summary splits currencies', async () => {
      await ctx.prisma.organization.update({
        where: { id: ctx.b.id },
        data: { adsCurrency: AdCurrency.BRL },
      });
      const membership = await ctx.prisma.userOrganization.create({
        data: {
          userId: ctx.a.admin,
          organizationId: ctx.b.id,
          role: Role.ADMIN,
        },
        select: { id: true },
      });
      try {
        const usd = await running();
        const brl = await running(ctx.b.id);
        await seedHour(usd, AdPlatform.META, 'v-01', at(2), 4000);
        await seedHour(brl, AdPlatform.META, 'v-01', at(2), 12000);

        const both = await metrics.summary(ctx.a.admin, undefined, '7d');
        const onlyA = await metrics.summary(ctx.a.admin, [ctx.a.id], '7d');

        expect(both.spend).toHaveLength(2);
        expect(both.spend).toEqual(
          expect.arrayContaining([
            { currency: AdCurrency.USD, cents: 4000 },
            { currency: AdCurrency.BRL, cents: 12000 },
          ])
        );
        // nothing on the screen reads a variant count; without a sales
        // source there are no purchases and no ROAS
        expect(onlyA).toEqual({
          spend: [{ currency: AdCurrency.USD, cents: 4000 }],
          purchases: null,
          roas: [{ currency: AdCurrency.USD, roas: null }],
        });
      } finally {
        await ctx.prisma.userOrganization.delete({
          where: { id: membership.id },
        });
        await ctx.prisma.organization.update({
          where: { id: ctx.b.id },
          data: { adsCurrency: AdCurrency.USD },
        });
      }
    });

    it('adRoas floors to 2 decimals, so it is below 1 only below spend', () => {
      expect(adRoas(996, 1000)).toBe(0.99);
      expect(adRoas(999, 1000)).toBe(0.99);
      expect(adRoas(1000, 1000)).toBe(1);
      expect(adRoas(2, 3)).toBe(0.66);
      expect(adRoas(0, 1000)).toBe(0);
      expect(adRoas(500, 0)).toBeNull();
    });

    it('adRange starts at local midnight', () => {
      const now = new Date(2026, 11, 15, 14, 30);

      expect(adRange('today', now)).toEqual({
        from: new Date(2026, 11, 15),
        to: now,
      });
      expect(adRange('7d', now).from).toEqual(new Date(2026, 11, 9));
      expect(adRange('30d', now).from).toEqual(new Date(2026, 10, 16));
      expect(adRange('month', now).from).toEqual(new Date(2026, 11, 1));
    });

    describe('confirmed numbers (C3-10)', () => {
      const HOUR = 60 * 60 * 1000;

      // A running campaign of org A with these objective and platforms
      const campaignOf = async (
        objective: AdObjective | null,
        platforms: AdPlatform[] = [AdPlatform.META]
      ) => {
        const campaign = await ctx.seedCampaign(ctx.a.id, {
          status: AdCampaignStatus.ACTIVE,
          objective,
        });
        for (const platform of platforms) {
          await deploy(
            campaign,
            await ctx.seedAccount(ctx.a.id, platform),
            platform
          );
        }

        return campaign;
      };

      const order = (
        source: string,
        campaign: string,
        amountCents: number,
        overrides: {
          paidAt?: Date;
          refundedCents?: number;
          match?: AdMatch;
          platform?: AdPlatform | null;
          variantCode?: string;
        } = {}
      ) =>
        ctx.seedOrder(source, {
          campaign,
          paidAt: overrides.paidAt ?? at(1),
          amountCents,
          refundedCents: overrides.refundedCents,
          match: overrides.match,
          platform:
            overrides.platform === null
              ? undefined
              : overrides.platform ?? AdPlatform.META,
          variantCode: overrides.variantCode ?? 'v-01',
        });

      it('purchases and ROAS come from matched orders', async () => {
        const campaign = await campaignOf(AdObjective.SALES);
        const other = await campaignOf(AdObjective.SALES);
        const source = await ctx.seedSalesSource(ctx.a.id);
        await seedHour(campaign, AdPlatform.META, 'v-01', at(2), 2000, 100, 10);
        await order(source, campaign, 1000);
        // a partial refund lowers the revenue and keeps the purchase
        await order(source, campaign, 800, { refundedCents: 300 });
        // none of these is a purchase of this campaign in the range
        await order(source, campaign, 700, { refundedCents: 700 });
        await order(source, campaign, 9999, { match: AdMatch.NO_TRACKING });
        await order(source, campaign, 9999, {
          match: AdMatch.VARIANT_MISSING,
        });
        await order(source, campaign, 9999, { paidAt: at(24 * 20) });
        await order(source, other, 9999);

        const view = await metrics.campaign(ctx.a.admin, campaign, '7d');

        expect(view.objective).toBe(AdObjective.SALES);
        expect(view.gateway).toBe('Stripe');
        expect(view.totals).toEqual({
          spendCents: 2000,
          impressions: 100,
          clicks: 10,
          cpcCents: 200,
          purchases: 2,
          revenueCents: 1500,
          roas: 0.75,
          leads: null,
          cplCents: null,
        });
      });

      it('spend without orders is ROAS 0', async () => {
        const campaign = await campaignOf(AdObjective.SALES);
        await ctx.seedSalesSource(ctx.a.id);
        await seedHour(campaign, AdPlatform.META, 'v-01', at(2), 2000);

        const view = await metrics.campaign(ctx.a.admin, campaign, '7d');

        expect(view.totals).toMatchObject({
          purchases: 0,
          revenueCents: 0,
          roas: 0,
        });
        expect(view.byPlatform[0]).toMatchObject({ purchases: 0, roas: 0 });
      });

      it('no spend is no ROAS', async () => {
        const campaign = await campaignOf(AdObjective.SALES);
        const source = await ctx.seedSalesSource(ctx.a.id);
        await order(source, campaign, 1500);

        const view = await metrics.campaign(ctx.a.admin, campaign, '7d');

        expect(view.totals).toMatchObject({
          spendCents: 0,
          purchases: 1,
          revenueCents: 1500,
          roas: null,
        });
      });

      it('an organization that never had a sales source shows no purchases', async () => {
        const campaign = await campaignOf(AdObjective.SALES);
        await seedHour(campaign, AdPlatform.META, 'v-01', at(2), 2000);

        const never = await metrics.campaign(ctx.a.admin, campaign, '7d');

        expect(never.gateway).toBeNull();
        expect(never.totals).toMatchObject({
          spendCents: 2000,
          purchases: null,
          revenueCents: null,
          roas: null,
        });
        expect(never.byPlatform[0].purchases).toBeNull();
        expect(never.byVariant[0].roas).toBeNull();
        expect(never.roasHours).toEqual([]);

        // a disconnected source still counts as had: its name stays, and
        // purchases are 0, not unknown
        await ctx.seedSalesSource(ctx.a.id, {
          gateway: AdSalesGateway.PAGARME,
          deleted: true,
        });
        const had = await metrics.campaign(ctx.a.admin, campaign, '7d');
        expect(had.gateway).toBe('Pagar.me');
        expect(had.totals).toMatchObject({
          purchases: 0,
          revenueCents: 0,
          roas: 0,
        });

        // with a source, a campaign that does not sell shows none either
        const source = await ctx.seedSalesSource(ctx.a.id);
        const awareness = await campaignOf(AdObjective.AWARENESS);
        await seedHour(awareness, AdPlatform.META, 'v-01', at(2), 2000);
        await order(source, awareness, 1500);
        const view = await metrics.campaign(ctx.a.admin, awareness, '7d');
        expect(view.gateway).toBe('Stripe');
        expect(view.totals).toMatchObject({
          purchases: null,
          revenueCents: null,
          roas: null,
          leads: null,
          cplCents: null,
        });
        expect(view.roasHours).toEqual([]);
        expect(view.claims).toEqual([]);
      });

      it('leads and cost per lead for lead generation', async () => {
        const campaign = await campaignOf(AdObjective.LEAD_GENERATION);
        await seedHour(campaign, AdPlatform.META, 'v-01', at(2), 1500);
        await seedHour(campaign, AdPlatform.META, '', at(2), 500);

        // no lead source ever: unknown, not 0
        expect(
          (await metrics.campaign(ctx.a.admin, campaign, '7d')).totals
        ).toMatchObject({ leads: null, cplCents: null });

        // a disconnected one counts: 0 leads, and no cost per lead
        const retired = await ctx.seedLeadSource(ctx.a.id, { deleted: true });
        expect(
          (await metrics.campaign(ctx.a.admin, campaign, '7d')).totals
        ).toMatchObject({ leads: 0, cplCents: null });

        const lead = (overrides: {
          match?: AdMatch;
          createdAt?: Date;
          variantCode?: string;
        }) =>
          ctx.seedLead(retired, {
            campaign,
            createdAt: overrides.createdAt ?? at(1),
            match: overrides.match,
            platform: AdPlatform.META,
            variantCode: overrides.variantCode ?? 'v-01',
          });
        await lead({});
        await lead({});
        await lead({ variantCode: '' });
        await lead({ match: AdMatch.NO_TRACKING });
        await lead({ createdAt: at(24 * 20) });

        const view = await metrics.campaign(ctx.a.admin, campaign, '7d');

        expect(view.totals).toEqual({
          spendCents: 2000,
          impressions: 0,
          clicks: 0,
          cpcCents: null,
          purchases: null,
          revenueCents: null,
          roas: null,
          leads: 3,
          cplCents: 667,
        });
        expect(view.byPlatform[0]).toMatchObject({ leads: 3, cplCents: 667 });
        expect(view.byVariant).toMatchObject([
          { code: 'v-01', leads: 2, cplCents: 750 },
          { code: '', leads: 1, cplCents: 500 },
        ]);
        expect(view.roasHours).toEqual([]);
      });

      it('the variant rows carry their purchases', async () => {
        const campaign = await campaignOf(AdObjective.SALES, [
          AdPlatform.META,
          AdPlatform.GOOGLE_ADS,
        ]);
        const source = await ctx.seedSalesSource(ctx.a.id);
        await seedHour(campaign, AdPlatform.META, 'v-01', at(2), 1000);
        await seedHour(campaign, AdPlatform.META, '', at(2), 100);
        await seedHour(campaign, AdPlatform.GOOGLE_ADS, '', at(2), 500);
        await order(source, campaign, 600);
        // Google does not track variants: its orders sit on its '' row
        await order(source, campaign, 400, {
          platform: AdPlatform.GOOGLE_ADS,
          variantCode: '',
        });
        // no known platform: in the totals only
        await order(source, campaign, 300, { platform: null });

        const view = await metrics.campaign(ctx.a.admin, campaign, '7d');
        const row = (platform: AdPlatform, code: string) =>
          view.byVariant.find(
            (variant) => variant.platform === platform && variant.code === code
          );

        expect(row(AdPlatform.META, 'v-01')).toMatchObject({
          purchases: 1,
          revenueCents: 600,
          roas: 0.6,
        });
        expect(row(AdPlatform.GOOGLE_ADS, '')).toMatchObject({
          purchases: 1,
          revenueCents: 400,
          roas: 0.8,
        });
        // Meta tracks variants: its '' row is spend no order can be
        // credited to, unknown rather than a loss
        expect(row(AdPlatform.META, '')).toMatchObject({
          spendCents: 100,
          purchases: null,
          revenueCents: null,
          roas: null,
        });
        expect(view.byPlatform).toMatchObject([
          // 600 / 1100 is 0.545..., floored
          { platform: AdPlatform.META, purchases: 1, roas: 0.54 },
          { platform: AdPlatform.GOOGLE_ADS, purchases: 1, roas: 0.8 },
        ]);
        expect(view.totals).toMatchObject({
          spendCents: 1600,
          purchases: 3,
          revenueCents: 1300,
          roas: 0.81,
        });
      });

      it('claims are kept apart', async () => {
        const campaign = await campaignOf(AdObjective.SALES, [
          AdPlatform.META,
          AdPlatform.GOOGLE_ADS,
        ]);
        const source = await ctx.seedSalesSource(ctx.a.id);
        const claimed = (
          platform: AdPlatform,
          variantCode: string,
          hour: Date,
          claimedPurchases: number
        ) =>
          ctx.seedMetricHour(campaign, {
            platform,
            variantCode,
            hour,
            spendCents: 100,
            claimedPurchases,
          });
        await claimed(AdPlatform.META, 'v-01', at(2), 5);
        await claimed(AdPlatform.META, '', at(2), 2);
        await claimed(AdPlatform.GOOGLE_ADS, '', at(2), 3);
        await claimed(AdPlatform.META, 'v-01', at(24 * 20), 9);
        await order(source, campaign, 1000);

        const view = await metrics.campaign(ctx.a.admin, campaign, '7d');

        expect(view.claims).toEqual([
          { platform: AdPlatform.META, claimedPurchases: 7 },
          { platform: AdPlatform.GOOGLE_ADS, claimedPurchases: 3 },
        ]);
        // what the platforms claim is never a purchase
        expect(view.totals.purchases).toBe(1);
        expect(view.byPlatform.map(({ purchases }) => purchases)).toEqual([
          1, 0,
        ]);
      });

      it('the ROAS hours look back 48 hours', async () => {
        const campaign = await campaignOf(AdObjective.SALES, [
          AdPlatform.META,
          AdPlatform.GOOGLE_ADS,
        ]);
        const source = await ctx.seedSalesSource(ctx.a.id);
        const { from } = adRange('7d');
        const start = Math.floor(from.getTime() / HOUR) * HOUR;
        const iso = (time: number) => new Date(time).toISOString();
        // spent before the range: the first hours of the range see it
        await seedHour(
          campaign,
          AdPlatform.META,
          'v-01',
          new Date(start - 10 * HOUR),
          1000
        );
        // one stretch in the range, on both platforms, with one order
        const spent = hourAgo(60).getTime();
        await seedHour(campaign, AdPlatform.META, 'v-01', new Date(spent), 600);
        await seedHour(
          campaign,
          AdPlatform.GOOGLE_ADS,
          '',
          new Date(spent),
          400
        );
        await order(source, campaign, 500, {
          paidAt: new Date(spent + 30 * 60 * 1000),
        });

        const view = await metrics.campaign(ctx.a.admin, campaign, '7d');
        const roasAt = (time: number) =>
          view.roasHours.find(({ hour }) => hour === iso(time))?.roas;

        // every UTC hour of the range, oldest first, up to this hour
        expect(view.roasHours[0].hour).toBe(iso(start));
        expect(view.roasHours.at(-1)!.hour).toBe(
          iso(Math.floor(Date.now() / HOUR) * HOUR)
        );
        expect(view.roasHours).toHaveLength(
          Math.floor(Date.now() / HOUR) - start / HOUR + 1
        );
        expect(roasAt(start)).toBe(0);
        expect(roasAt(start + 37 * HOUR)).toBe(0);
        expect(roasAt(start + 38 * HOUR)).toBeNull();
        expect(roasAt(spent - HOUR)).toBeNull();
        expect(roasAt(spent)).toBe(0.5);
        expect(roasAt(spent + 47 * HOUR)).toBe(0.5);
        expect(roasAt(spent + 48 * HOUR)).toBeNull();
      });

      it('the list and the summary carry purchases and ROAS', async () => {
        const sales = await campaignOf(AdObjective.SALES);
        const awareness = await campaignOf(AdObjective.AWARENESS);
        const leadGeneration = await campaignOf(AdObjective.LEAD_GENERATION);
        const source = await ctx.seedSalesSource(ctx.a.id);
        const leadSource = await ctx.seedLeadSource(ctx.a.id);
        await seedHour(sales, AdPlatform.META, 'v-01', at(2), 2000, 100, 10);
        await seedHour(awareness, AdPlatform.META, 'v-01', at(2), 1000);
        await seedHour(leadGeneration, AdPlatform.META, 'v-01', at(2), 1000);
        await order(source, sales, 1500);
        // matched to a campaign that does not sell: not in the tiles
        await order(source, awareness, 800);
        for (let i = 0; i < 2; i++) {
          await ctx.seedLead(leadSource, {
            campaign: leadGeneration,
            createdAt: at(1),
            platform: AdPlatform.META,
            variantCode: 'v-01',
          });
        }

        const list = await ads.list(ctx.a.admin, {
          orgs: ctx.a.id,
          range: '7d',
        });
        const metricsOf = (id: string) =>
          list.find((row) => row.id === id)!.metrics;

        expect(metricsOf(sales)).toEqual({
          spendCents: 2000,
          impressions: 100,
          clicks: 10,
          cpcCents: 200,
          purchases: 1,
          revenueCents: 1500,
          roas: 0.75,
          leads: null,
          cplCents: null,
        });
        expect(metricsOf(awareness)).toMatchObject({
          purchases: null,
          roas: null,
          leads: null,
        });
        expect(metricsOf(leadGeneration)).toMatchObject({
          purchases: null,
          roas: null,
          leads: 2,
          cplCents: 500,
        });

        expect(await metrics.summary(ctx.a.admin, [ctx.a.id], '7d')).toEqual({
          spend: [{ currency: AdCurrency.USD, cents: 4000 }],
          purchases: 1,
          roas: [{ currency: AdCurrency.USD, roas: 0.75 }],
        });
        // org B never had a sales source
        const b = await ctx.seedCampaign(ctx.b.id, {
          status: AdCampaignStatus.ACTIVE,
          objective: AdObjective.SALES,
        });
        await seedHour(b, AdPlatform.META, 'v-01', at(2), 700);
        expect(await metrics.summary(ctx.b.admin, [ctx.b.id], '7d')).toEqual({
          spend: [{ currency: AdCurrency.USD, cents: 700 }],
          purchases: null,
          roas: [{ currency: AdCurrency.USD, roas: null }],
        });
      });
    });
  });
});
