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
import {
  AdCampaignStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import {
  AdLimitView,
  AdsService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { AdDraftDto } from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

describe('AdsService transitions and limits', () => {
  let ctx: AdsOrgs;
  let service: AdsService;
  let imageA1: string;
  let imageA2: string;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    service = new AdsService(
      ctx.repository,
      {} as MediaService,
      { request: async () => undefined } as unknown as AdsSyncService,
      ctx.metrics,
      ctx.sales
    );
    imageA1 = await ctx.seedMedia(ctx.a.id, 'image');
    imageA2 = await ctx.seedMedia(ctx.a.id, 'image');
    // org A sells through a gateway, so its Sales campaigns can go out
    await ctx.seedSalesSource(ctx.a.id);
  });

  beforeEach(async () => {
    await ctx.prisma.adCampaign.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
    await ctx.prisma.adAccount.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
    await ctx.prisma.organization.updateMany({
      where: { id: { in: [ctx.a.id, ctx.b.id] } },
      data: {
        adsMonthlyLimitCents: null,
        adsWarnPercent: 80,
        adsCurrency: AdCurrency.USD,
      },
    });
    vi.spyOn(service, 'checkLanding').mockResolvedValue({
      ok: true,
      status: 200,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  // Two days left: December 30th counts today and the 31st
  const twoDaysLeft = () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 30, 12));
  };

  const setLimit = (limitCents: number | null) =>
    ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsMonthlyLimitCents: limitCents },
      select: { id: true },
    });

  const awaiting = async (overrides: Partial<AdDraftDto> = {}) => {
    const { id } = await service.create(ctx.a.admin, {
      organizationId: ctx.a.id,
      name: 'Black Friday',
      objective: AdObjective.SALES,
      landingUrl: 'https://shop.example.com/offer',
      platforms: [AdPlatform.META],
      audience: { ageMin: 18, ageMax: 45, interests: [] },
      dailyBudgetCents: 2500,
      copies: [{ name: 'Short', text: 'Run faster' }],
      assets: [{ mediaId: imageA1 }],
      ...overrides,
    });
    const sent = await service.send(ctx.a.admin, id);
    expect(sent.ok).toBe(true);

    return id;
  };

  const approved = async (overrides: Partial<AdDraftDto> = {}) => {
    const id = await awaiting(overrides);
    const result = await service.approve(ctx.a.admin, id);
    expect(result.ok).toBe(true);

    return id;
  };

  const view = (committedDailyCents: number): AdLimitView => ({
    organization: { id: 'org', name: 'Org' },
    currency: AdCurrency.USD,
    limitCents: 60000,
    warnPercent: 80,
    spentCents: 41260,
    committedDailyCents,
    activeDailyCents: 0,
    runningCount: 1,
    daysLeft: 2,
    resetsOn: '2027-01-01',
    currencyLocked: false,
    reached: null,
  });

  it('approve moves to APPROVED and creates 6 variants for 3 x 2', async () => {
    const id = await awaiting({
      copies: [
        { name: 'One', text: 'One' },
        { name: 'Two', text: 'Two' },
        { name: 'Three', text: 'Three' },
      ],
      assets: [{ mediaId: imageA1 }, { mediaId: imageA2 }],
    });

    const result = await service.approve(ctx.a.admin, id);

    expect(result.ok).toBe(true);
    const campaign = await service.get(ctx.a.admin, id);
    expect(campaign.status).toBe(AdCampaignStatus.APPROVED);
    expect(campaign.variants.map(({ code }) => code).sort()).toEqual([
      'v-01',
      'v-02',
      'v-03',
      'v-04',
      'v-05',
      'v-06',
    ]);
    expect(campaign.approvedBy?.id).toBe(ctx.a.admin);
    expect(campaign.approvedAt).toBeInstanceOf(Date);
    expect(campaign.startedAt).toEqual(campaign.approvedAt);
  });

  it('approve returns the failed checks and stays AWAITING_APPROVAL', async () => {
    const id = await awaiting();
    vi.spyOn(service, 'checkLanding').mockResolvedValue({
      ok: false,
      status: 404,
    });

    const result = await service.approve(ctx.a.admin, id);

    expect(result.ok).toBe(false);
    expect(
      'checks' in result &&
        result.checks.some(({ key, ok }) => key === 'landing' && !ok)
    ).toBe(true);
    expect((await service.get(ctx.a.admin, id)).status).toBe(
      AdCampaignStatus.AWAITING_APPROVAL
    );
  });

  it('approve over the limit returns OVER_LIMIT with maxDailyCents floor((limit - committed) / daysLeft)', async () => {
    twoDaysLeft();
    await setLimit(10000);
    await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.APPROVED,
      dailyBudgetCents: 3000,
    });
    const id = await awaiting();

    const result = await service.approve(ctx.a.admin, id);

    // (10000 - 3000 x 2) / 2
    expect(result).toEqual({
      ok: false,
      reason: 'OVER_LIMIT',
      maxDailyCents: 2000,
    });
    const campaign = await service.get(ctx.a.admin, id);
    expect(campaign.status).toBe(AdCampaignStatus.AWAITING_APPROVAL);
    expect(campaign.variants).toHaveLength(0);
  });

  it('approve with a null limit never blocks', async () => {
    twoDaysLeft();
    await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.APPROVED,
      dailyBudgetCents: 5_000_000,
    });
    const id = await awaiting({ dailyBudgetCents: 9_000_000 });

    const result = await service.approve(ctx.a.admin, id);

    expect(result.ok).toBe(true);
  });

  it('second approve is 409 and variants are created once', async () => {
    const id = await approved();

    await expect(service.approve(ctx.a.admin, id)).rejects.toMatchObject({
      status: 409,
    });
    expect((await service.get(ctx.a.admin, id)).variants).toHaveLength(1);
  });

  it('approve of a campaign edited during the landing check is 409', async () => {
    const id = await awaiting();
    vi.spyOn(service, 'checkLanding').mockImplementation(async () => {
      await ctx.prisma.adCampaign.update({
        where: { id },
        data: { name: 'Edited meanwhile' },
        select: { id: true },
      });

      return { ok: true, status: 200 };
    });

    await expect(service.approve(ctx.a.admin, id)).rejects.toMatchObject({
      status: 409,
    });
    const campaign = await service.get(ctx.a.admin, id);
    expect(campaign.status).toBe(AdCampaignStatus.AWAITING_APPROVAL);
    expect(campaign.variants).toHaveLength(0);
  });

  it('approve of a campaign of another organization is 404', async () => {
    const id = await awaiting();

    await expect(service.approve(ctx.b.admin, id)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('back to draft only from AWAITING_APPROVAL', async () => {
    const id = await awaiting();

    expect((await service.backToDraft(ctx.a.admin, id)).status).toBe(
      AdCampaignStatus.DRAFT
    );
    await expect(service.backToDraft(ctx.a.admin, id)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('pause, resume and end follow the status rules (409 otherwise)', async () => {
    const id = await approved();

    await expect(service.resume(ctx.a.admin, id)).rejects.toMatchObject({
      status: 409,
    });
    expect((await service.pause(ctx.a.admin, id)).status).toBe(
      AdCampaignStatus.PAUSED
    );
    await expect(service.pause(ctx.a.admin, id)).rejects.toMatchObject({
      status: 409,
    });

    const resumed = await service.resume(ctx.a.admin, id);
    expect(resumed.ok && resumed.campaign.status).toBe(
      AdCampaignStatus.APPROVED
    );

    const ended = await service.end(ctx.a.admin, id);
    expect(ended.status).toBe(AdCampaignStatus.ENDED);
    expect(ended.endedAt).toBeInstanceOf(Date);
    await expect(service.end(ctx.a.admin, id)).rejects.toMatchObject({
      status: 409,
    });
    await expect(service.pause(ctx.a.admin, id)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('end works from PAUSED', async () => {
    const id = await approved();
    await service.pause(ctx.a.admin, id);

    expect((await service.end(ctx.a.admin, id)).status).toBe(
      AdCampaignStatus.ENDED
    );
  });

  it('resume re-checks the limit', async () => {
    twoDaysLeft();
    await setLimit(10000);
    const id = await approved();
    await service.pause(ctx.a.admin, id);
    await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.APPROVED,
      dailyBudgetCents: 3000,
    });

    const result = await service.resume(ctx.a.admin, id);

    // (10000 - 3000 x 2) / 2
    expect(result).toEqual({
      ok: false,
      reason: 'OVER_LIMIT',
      maxDailyCents: 2000,
    });
    expect((await service.get(ctx.a.admin, id)).status).toBe(
      AdCampaignStatus.PAUSED
    );
  });

  it('limits shows committed daily from APPROVED only and spent 0', async () => {
    twoDaysLeft();
    await setLimit(50000);
    await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.APPROVED,
      dailyBudgetCents: 1500,
    });
    await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.PAUSED,
      dailyBudgetCents: 700,
    });
    await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.AWAITING_APPROVAL,
      dailyBudgetCents: 900,
    });

    const [limit] = await service.limits(ctx.a.admin);

    expect(limit).toEqual({
      organization: { id: ctx.a.id, name: expect.any(String) },
      currency: AdCurrency.USD,
      limitCents: 50000,
      warnPercent: 80,
      spentCents: 0,
      committedDailyCents: 1500,
      activeDailyCents: 0,
      runningCount: 1,
      daysLeft: 2,
      resetsOn: '2027-01-01',
      currencyLocked: true,
      reached: null,
    });
    expect(await service.limits(ctx.a.admin, [ctx.b.id])).toEqual([]);
  });

  it('saveLimits stores the limit and returns the views', async () => {
    const [saved] = await service.saveLimits(ctx.a.admin, {
      rows: [
        {
          organizationId: ctx.a.id,
          limitCents: 123400,
          warnPercent: 90,
          currency: AdCurrency.BRL,
        },
      ],
    });

    expect(saved).toMatchObject({
      limitCents: 123400,
      warnPercent: 90,
      currency: AdCurrency.BRL,
      currencyLocked: false,
    });
  });

  it('saveLimits refuses a currency change with an APPROVED campaign', async () => {
    await ctx.seedCampaign(ctx.a.id, { status: AdCampaignStatus.APPROVED });

    await expect(
      service.saveLimits(ctx.a.admin, {
        rows: [
          {
            organizationId: ctx.a.id,
            limitCents: 1000,
            warnPercent: 70,
            currency: AdCurrency.BRL,
          },
        ],
      })
    ).rejects.toMatchObject({
      status: 400,
      message:
        'The currency can change only while no campaign is approved or running.',
    });
    const org = await ctx.prisma.organization.findUniqueOrThrow({
      where: { id: ctx.a.id },
      select: { adsCurrency: true, adsMonthlyLimitCents: true },
    });
    expect(org).toEqual({ adsCurrency: 'USD', adsMonthlyLimitCents: null });
  });

  it('saveLimits refuses a currency change while an ad account is connected or expired', async () => {
    const save = (currency: AdCurrency) =>
      service.saveLimits(ctx.a.admin, {
        rows: [
          {
            organizationId: ctx.a.id,
            limitCents: 1000,
            warnPercent: 70,
            currency,
          },
        ],
      });
    const meta = await ctx.seedAccount(ctx.a.id, AdPlatform.META, {
      status: 'EXPIRED',
    });

    await expect(save(AdCurrency.BRL)).rejects.toMatchObject({
      status: 400,
      message: 'Disconnect the ad accounts first, they use USD.',
    });
    expect(
      await ctx.prisma.organization.findUniqueOrThrow({
        where: { id: ctx.a.id },
        select: { adsCurrency: true },
      })
    ).toEqual({ adsCurrency: 'USD' });

    // the same currency still saves, and a disconnected account does not count
    expect((await save(AdCurrency.USD))[0].limitCents).toBe(1000);
    await ctx.prisma.adAccount.update({
      where: { id: meta },
      data: { deletedAt: new Date() },
      select: { id: true },
    });
    expect((await save(AdCurrency.BRL))[0].currency).toBe(AdCurrency.BRL);
  });

  it('saveLimits with the same currency works while a campaign is APPROVED', async () => {
    await ctx.seedCampaign(ctx.a.id, { status: AdCampaignStatus.APPROVED });

    const [saved] = await service.saveLimits(ctx.a.admin, {
      rows: [
        {
          organizationId: ctx.a.id,
          limitCents: 1000,
          warnPercent: 70,
          currency: AdCurrency.USD,
        },
      ],
    });

    expect(saved.limitCents).toBe(1000);
  });

  it('saveLimits for an org the user does not administer is 404', async () => {
    await expect(
      service.saveLimits(ctx.a.user, {
        rows: [
          {
            organizationId: ctx.a.id,
            limitCents: 1000,
            warnPercent: 70,
            currency: AdCurrency.USD,
          },
        ],
      })
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      service.saveLimits(ctx.a.admin, {
        rows: [
          {
            organizationId: ctx.b.id,
            limitCents: 1000,
            warnPercent: 70,
            currency: AdCurrency.USD,
          },
        ],
      })
    ).rejects.toMatchObject({ status: 404 });
  });

  it('fits with 600.00 limit, 412.60 spent, 40/day committed, 2 days left, 25/day new → fits, max 53.70', () => {
    expect(service.fits(view(4000), 2500)).toEqual({
      fits: true,
      maxDailyCents: 5370,
    });
  });

  it('fits refuses over the limit, floors the maximum and never goes below 0', () => {
    expect(service.fits(view(4000), 5371)).toEqual({
      fits: false,
      maxDailyCents: 5370,
    });
    expect(service.fits(view(30000), 100)).toEqual({
      fits: false,
      maxDailyCents: 0,
    });
    expect(service.fits({ ...view(0), spentCents: 41261 }, 1)).toEqual({
      fits: true,
      maxDailyCents: 9369,
    });
  });

  it('fits excludes the daily budget of the campaign that is already committed', () => {
    // 40/day committed already contains this 25/day campaign
    expect(service.fits(view(4000), 5370, 2500)).toEqual({
      fits: true,
      maxDailyCents: 7870,
    });
  });

  it('fits with a null limit is always true', () => {
    expect(
      service.fits({ ...view(4000), limitCents: null }, 99_999_999)
    ).toEqual({ fits: true, maxDailyCents: null });
  });
});
