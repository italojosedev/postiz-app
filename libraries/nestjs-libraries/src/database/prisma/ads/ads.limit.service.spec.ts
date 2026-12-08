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
  AdAlertKind,
  AdCampaignStatus,
  AdCurrency,
  AdPlatform,
  AdSyncStatus,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsLimitService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.limit.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

interface SeedOptions {
  dailyBudgetCents?: number;
  startedAt?: Date;
  offLimitAt?: Date;
  endedAt?: Date;
  deployed?: AdSyncStatus[];
}

describe('AdsLimitService', () => {
  let ctx: AdsOrgs;
  let ads: AdsService;
  let limit: AdsLimitService;
  let requested: string[];
  let meta: string;
  let google: string;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    const sync = {
      request: async (id: string) => {
        requested.push(id);

        return true;
      },
    } as unknown as AdsSyncService;
    ads = new AdsService(
      ctx.repository,
      {} as MediaService,
      sync,
      ctx.metrics,
      ctx.sales
    );
    limit = new AdsLimitService(ads, ctx.repository, sync);
  });

  beforeEach(async () => {
    requested = [];
    // metric hours and deployments go with their campaign
    await ctx.prisma.adCampaign.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
    await ctx.prisma.adAccount.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
    await ctx.prisma.adAlert.deleteMany({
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
    meta = await ctx.seedAccount(ctx.a.id, AdPlatform.META);
    google = await ctx.seedAccount(ctx.a.id, AdPlatform.GOOGLE_ADS);

    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    // the middle of December 2026, server time
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 15, 12));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const setLimit = (limitCents: number | null, orgId = ctx.a.id) =>
    ctx.prisma.organization.update({
      where: { id: orgId },
      data: { adsMonthlyLimitCents: limitCents },
      select: { id: true },
    });

  // A campaign of organization A, started on the 1st, with one deployment
  // per sync status given (Meta first, then Google)
  const seed = async (status: AdCampaignStatus, options: SeedOptions = {}) => {
    const dailyBudgetCents = options.dailyBudgetCents ?? 1000;
    const id = await ctx.seedCampaign(ctx.a.id, { status, dailyBudgetCents });
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: {
        startedAt: options.startedAt ?? new Date(2026, 11, 1),
        offLimitAt: options.offLimitAt,
        endedAt: options.endedAt,
      },
      select: { id: true },
    });
    const accounts = [
      { platform: AdPlatform.META, adAccountId: meta },
      { platform: AdPlatform.GOOGLE_ADS, adAccountId: google },
    ];
    for (const [index, syncStatus] of (
      options.deployed ?? [AdSyncStatus.SYNCED]
    ).entries()) {
      await ctx.prisma.adDeployment.create({
        data: {
          adCampaignId: id,
          ...accounts[index],
          dailyBudgetCents,
          syncStatus,
        },
        select: { id: true },
      });
    }

    return id;
  };

  const spend = (campaignId: string, hour: Date, spendCents: number) =>
    ctx.seedMetricHour(campaignId, {
      platform: AdPlatform.META,
      variantCode: '',
      hour,
      spendCents,
    });

  const campaign = (id: string) =>
    ctx.prisma.adCampaign.findUniqueOrThrow({
      where: { id },
      select: {
        status: true,
        offLimitAt: true,
        deployments: {
          select: { platform: true, syncStatus: true },
          orderBy: { platform: 'asc' },
        },
      },
    });

  const alerts = (kind: AdAlertKind) =>
    ctx.prisma.adAlert.findMany({
      where: { organizationId: ctx.a.id, kind },
      select: { key: true, adCampaignId: true, data: true },
    });

  it('spent is the measured spend of the month', async () => {
    await setLimit(100000);
    const id = await seed(AdCampaignStatus.ACTIVE, { dailyBudgetCents: 3000 });
    await spend(id, new Date(2026, 11, 1, 0), 1500);
    await spend(id, new Date(2026, 11, 15, 10), 2500);
    // the last hour of November is last month's
    await spend(id, new Date(2026, 10, 30, 23), 9000);
    // another organization spends on its own
    const other = await ctx.seedCampaign(ctx.b.id, {
      status: AdCampaignStatus.ACTIVE,
    });
    await spend(other, new Date(2026, 11, 10), 7000);

    const view = await ads.limitView(ctx.a.id);

    expect(view.spentCents).toBe(4000);
    expect(view.activeDailyCents).toBe(3000);
    expect(view.reached).toBeNull();
  });

  it('two hours before the limit turns the organization off', async () => {
    await setLimit(10000);
    const id = await seed(AdCampaignStatus.ACTIVE, {
      dailyBudgetCents: 12000,
      deployed: [AdSyncStatus.SYNCED, AdSyncStatus.SYNCED],
    });
    await spend(id, new Date(2026, 11, 14, 10), 8999);

    // 89.99 + 2 hours of 120.00 a day (10.00) is still under 100.00
    expect(await limit.check(ctx.a.id)).toBe('warned');
    expect((await campaign(id)).status).toBe(AdCampaignStatus.ACTIVE);
    expect(requested).toEqual([]);

    await spend(id, new Date(2026, 11, 14, 11), 1);
    expect(await limit.check(ctx.a.id)).toBe('cut');

    expect(await campaign(id)).toEqual({
      status: AdCampaignStatus.OFF_LIMIT,
      offLimitAt: new Date(2026, 11, 15, 12),
      deployments: [
        { platform: AdPlatform.META, syncStatus: AdSyncStatus.PENDING },
        { platform: AdPlatform.GOOGLE_ADS, syncStatus: AdSyncStatus.PENDING },
      ],
    });
    expect(requested).toEqual([id]);
    expect(await alerts(AdAlertKind.LIMIT_REACHED)).toEqual([
      {
        key: `limit-reached:${ctx.a.id}:2026-12:10000`,
        adCampaignId: null,
        data: { limitCents: 10000, spentCents: 9000, campaigns: 1 },
      },
    ]);

    // the next hour finds nothing to cut and writes no second alert
    expect(await limit.check(ctx.a.id)).toBe('ok');
    expect(await alerts(AdAlertKind.LIMIT_REACHED)).toHaveLength(1);
    expect(requested).toEqual([id]);
  });

  it('a never started campaign is not cut', async () => {
    await setLimit(10000);
    const active = await seed(AdCampaignStatus.ACTIVE);
    const starting = await seed(AdCampaignStatus.APPROVED, {
      deployed: [AdSyncStatus.PENDING],
    });
    const neverStarted = await seed(AdCampaignStatus.APPROVED, {
      deployed: [],
    });
    const paused = await seed(AdCampaignStatus.PAUSED);
    await spend(active, new Date(2026, 11, 10), 10000);

    expect(await limit.check(ctx.a.id)).toBe('cut');

    expect((await campaign(active)).status).toBe(AdCampaignStatus.OFF_LIMIT);
    expect((await campaign(starting)).status).toBe(AdCampaignStatus.OFF_LIMIT);
    expect((await campaign(neverStarted)).status).toBe(
      AdCampaignStatus.APPROVED
    );
    expect((await campaign(paused)).status).toBe(AdCampaignStatus.PAUSED);
    expect([...requested].sort()).toEqual([active, starting].sort());
    expect((await alerts(AdAlertKind.LIMIT_REACHED))[0].data).toEqual({
      limitCents: 10000,
      spentCents: 10000,
      campaigns: 2,
    });
  });

  it('the warning is written once a month', async () => {
    await setLimit(10000);
    // 1.20 a day: the 2 hours of margin are 0.10
    const id = await seed(AdCampaignStatus.ACTIVE, { dailyBudgetCents: 120 });
    await spend(id, new Date(2026, 11, 3), 7999);

    expect(await limit.check(ctx.a.id)).toBe('ok');
    expect(await alerts(AdAlertKind.LIMIT_WARNING)).toEqual([]);

    await spend(id, new Date(2026, 11, 4), 1);
    expect(await limit.check(ctx.a.id)).toBe('warned');
    expect(await limit.check(ctx.a.id)).toBe('warned');

    expect(await alerts(AdAlertKind.LIMIT_WARNING)).toEqual([
      {
        key: `limit-warning:${ctx.a.id}:2026-12:10000`,
        adCampaignId: null,
        data: {
          limitCents: 10000,
          spentCents: 8000,
          warnPercent: 80,
          dailyCents: 120,
        },
      },
    ]);
    expect((await campaign(id)).status).toBe(AdCampaignStatus.ACTIVE);
  });

  // C4-10: what the ACTIVE campaigns spend a day, when the warning is written
  it('the limit warning carries the daily spend', async () => {
    await setLimit(10000);
    const id = await seed(AdCampaignStatus.ACTIVE, { dailyBudgetCents: 100 });
    await seed(AdCampaignStatus.ACTIVE, { dailyBudgetCents: 50 });
    // committed, not spending yet
    await seed(AdCampaignStatus.APPROVED, {
      dailyBudgetCents: 3000,
      deployed: [AdSyncStatus.PENDING],
    });
    await seed(AdCampaignStatus.PAUSED, { dailyBudgetCents: 5000 });
    await spend(id, new Date(2026, 11, 3), 8500);

    expect(await limit.check(ctx.a.id)).toBe('warned');

    expect(await alerts(AdAlertKind.LIMIT_WARNING)).toMatchObject([
      { data: { spentCents: 8500, dailyCents: 150 } },
    ]);
  });

  it('raising the limit brings campaigns back', async () => {
    await setLimit(10000);
    const id = await seed(AdCampaignStatus.OFF_LIMIT, {
      offLimitAt: new Date(2026, 11, 14),
    });
    await spend(id, new Date(2026, 11, 14), 9500);

    // the same limit still has no room for 10.00 a day over 17 days
    const [same] = await limit.saveLimits(ctx.a.admin, {
      rows: [
        {
          organizationId: ctx.a.id,
          limitCents: 10000,
          warnPercent: 80,
          currency: AdCurrency.USD,
        },
      ],
    });
    expect(same.limitCents).toBe(10000);
    expect((await campaign(id)).status).toBe(AdCampaignStatus.OFF_LIMIT);
    expect(requested).toEqual([]);

    const [raised] = await limit.saveLimits(ctx.a.admin, {
      rows: [
        {
          organizationId: ctx.a.id,
          limitCents: 100000,
          warnPercent: 80,
          currency: AdCurrency.USD,
        },
      ],
    });

    expect(await campaign(id)).toEqual({
      status: AdCampaignStatus.APPROVED,
      offLimitAt: null,
      deployments: [
        { platform: AdPlatform.META, syncStatus: AdSyncStatus.PENDING },
      ],
    });
    expect(requested).toEqual([id]);
    // the fresh limits count it again
    expect(raised).toMatchObject({
      limitCents: 100000,
      spentCents: 9500,
      committedDailyCents: 1000,
    });
  });

  it('lowering the limit below the projection cuts right away', async () => {
    await setLimit(100000);
    const id = await seed(AdCampaignStatus.ACTIVE, {
      dailyBudgetCents: 12000,
      deployed: [AdSyncStatus.SYNCED],
    });
    await spend(id, new Date(2026, 11, 14, 10), 9000);
    const check = vi.spyOn(limit, 'check');

    // 90.00 + 2 hours of 120.00 a day (10.00) reaches 100.00
    const [lowered] = await limit.saveLimits(ctx.a.admin, {
      rows: [
        {
          organizationId: ctx.a.id,
          limitCents: 10000,
          warnPercent: 80,
          currency: AdCurrency.USD,
        },
      ],
    });

    expect(check).toHaveBeenCalledWith(ctx.a.id);
    expect((await campaign(id)).status).toBe(AdCampaignStatus.OFF_LIMIT);
    expect(requested).toEqual([id]);
    expect(await alerts(AdAlertKind.LIMIT_REACHED)).toHaveLength(1);
    // the answer already shows the cut
    expect(lowered.reached).toMatchObject({ limitCents: 10000, offCount: 1 });
  });

  it('a failing check never fails the save', async () => {
    await setLimit(100000);
    vi.spyOn(limit, 'check').mockRejectedValue(new Error('database is down'));

    const [saved] = await limit.saveLimits(ctx.a.admin, {
      rows: [
        {
          organizationId: ctx.a.id,
          limitCents: 50000,
          warnPercent: 80,
          currency: AdCurrency.USD,
        },
      ],
    });

    expect(saved.limitCents).toBe(50000);
    expect(Logger.prototype.error).toHaveBeenCalled();
  });

  it('the 1st brings back only what fits', async () => {
    // 31 days left: 400.00 holds one 10.00 a day campaign, not two
    vi.setSystemTime(new Date(2027, 0, 1, 1));
    await setLimit(40000);
    const newer = await seed(AdCampaignStatus.OFF_LIMIT, {
      startedAt: new Date(2026, 10, 20),
      offLimitAt: new Date(2026, 11, 20),
    });
    const older = await seed(AdCampaignStatus.OFF_LIMIT, {
      startedAt: new Date(2026, 10, 1),
      offLimitAt: new Date(2026, 11, 20),
    });
    // December's spend does not count in January
    await spend(older, new Date(2026, 11, 31, 22), 39000);

    expect(await limit.check(ctx.a.id)).toBe('released');

    expect((await campaign(older)).status).toBe(AdCampaignStatus.APPROVED);
    expect((await campaign(newer)).status).toBe(AdCampaignStatus.OFF_LIMIT);
    expect(requested).toEqual([older]);
  });

  it('no limit releases everything', async () => {
    const first = await seed(AdCampaignStatus.OFF_LIMIT, {
      offLimitAt: new Date(2026, 11, 14),
    });
    const second = await seed(AdCampaignStatus.OFF_LIMIT, {
      dailyBudgetCents: 999999,
      offLimitAt: new Date(2026, 11, 14),
    });

    expect(await limit.check(ctx.a.id)).toBe('released');
    expect((await campaign(first)).status).toBe(AdCampaignStatus.APPROVED);
    expect((await campaign(second)).status).toBe(AdCampaignStatus.APPROVED);
    expect([...requested].sort()).toEqual([first, second].sort());

    expect(await limit.check(ctx.a.id)).toBe('ok');
  });

  it('a failed turn-off is alerted once', async () => {
    await setLimit(100000);
    const offLimitAt = new Date(2026, 11, 15, 11);
    const id = await seed(AdCampaignStatus.OFF_LIMIT, {
      offLimitAt,
      deployed: [AdSyncStatus.FAILED, AdSyncStatus.SYNCED],
    });
    const { id: deploymentId } =
      await ctx.prisma.adDeployment.findUniqueOrThrow({
        where: {
          adCampaignId_platform: {
            adCampaignId: id,
            platform: AdPlatform.META,
          },
        },
        select: { id: true },
      });

    // the first check also writes the LIMIT_REACHED this cut never got
    expect(await limit.check(ctx.a.id)).toBe('cut');
    expect(await limit.check(ctx.a.id)).toBe('ok');

    expect(await alerts(AdAlertKind.TURN_OFF_FAILED)).toEqual([
      {
        key: `turn-off-failed:${deploymentId}:${offLimitAt.toISOString()}`,
        adCampaignId: id,
        data: { platform: AdPlatform.META },
      },
    ]);
    // the next hour asks for the sync again
    await limit.reconcile();
    expect(requested).toContain(id);
  });

  it('reconcile asks again for stuck and failed-off campaigns', async () => {
    const now = Date.now();
    const stuck = await seed(AdCampaignStatus.ACTIVE, {
      deployed: [AdSyncStatus.PENDING],
    });
    const waiting = await seed(AdCampaignStatus.ACTIVE, {
      deployed: [AdSyncStatus.PENDING],
    });
    const pausedFailed = await seed(AdCampaignStatus.PAUSED, {
      deployed: [AdSyncStatus.FAILED],
    });
    const endedRecently = await seed(AdCampaignStatus.ENDED, {
      endedAt: new Date(now - DAY),
      deployed: [AdSyncStatus.FAILED],
    });
    const endedLongAgo = await seed(AdCampaignStatus.ENDED, {
      endedAt: new Date(now - 4 * DAY),
      deployed: [AdSyncStatus.FAILED],
    });
    // a running campaign whose platform failed is not turned off: it shows
    // Start again
    const activeFailed = await seed(AdCampaignStatus.ACTIVE, {
      deployed: [AdSyncStatus.FAILED],
    });
    const setUpdatedAt = (id: string, at: Date) =>
      ctx.prisma.adCampaign.update({
        where: { id },
        data: { updatedAt: at },
        select: { id: true },
      });
    await setUpdatedAt(stuck, new Date(now - 20 * MINUTE));
    await setUpdatedAt(waiting, new Date(now - 5 * MINUTE));
    await setUpdatedAt(activeFailed, new Date(now - 20 * MINUTE));

    await limit.reconcile();

    expect(requested).toContain(stuck);
    expect(requested).toContain(pausedFailed);
    expect(requested).toContain(endedRecently);
    expect(requested).not.toContain(waiting);
    expect(requested).not.toContain(endedLongAgo);
    expect(requested).not.toContain(activeFailed);
  });

  it('resume from OFF_LIMIT is refused', async () => {
    const id = await seed(AdCampaignStatus.OFF_LIMIT, {
      offLimitAt: new Date(2026, 11, 14),
    });

    await expect(ads.resume(ctx.a.admin, id)).rejects.toMatchObject({
      status: 409,
      message: 'It comes back when the spending limit allows it.',
    });
    expect((await campaign(id)).status).toBe(AdCampaignStatus.OFF_LIMIT);
  });

  it('pause from OFF_LIMIT is PAUSED and stays off at the release', async () => {
    await setLimit(10000);
    const paused = await seed(AdCampaignStatus.OFF_LIMIT, {
      offLimitAt: new Date(2026, 11, 14),
    });
    const ended = await seed(AdCampaignStatus.OFF_LIMIT, {
      offLimitAt: new Date(2026, 11, 14),
    });

    await ads.pause(ctx.a.admin, paused);
    await ads.end(ctx.a.admin, ended);
    expect(await campaign(paused)).toMatchObject({
      status: AdCampaignStatus.PAUSED,
      deployments: [
        { platform: AdPlatform.META, syncStatus: AdSyncStatus.PENDING },
      ],
    });
    expect((await campaign(ended)).status).toBe(AdCampaignStatus.ENDED);

    await setLimit(null);
    expect(await limit.check(ctx.a.id)).toBe('ok');
    expect((await campaign(paused)).status).toBe(AdCampaignStatus.PAUSED);
    expect((await campaign(ended)).status).toBe(AdCampaignStatus.ENDED);
  });

  it('the limit view reports the cut', async () => {
    await setLimit(10000);
    const id = await seed(AdCampaignStatus.ACTIVE, { dailyBudgetCents: 12000 });
    const other = await seed(AdCampaignStatus.ACTIVE, {
      dailyBudgetCents: 1200,
    });
    await spend(id, new Date(2026, 11, 14), 9500);

    expect(await ads.limitView(ctx.a.id)).toMatchObject({
      activeDailyCents: 13200,
      reached: null,
    });

    await limit.check(ctx.a.id);
    const view = await ads.limitView(ctx.a.id);

    expect(view.activeDailyCents).toBe(0);
    expect(view.reached).toEqual({
      at: expect.any(String),
      limitCents: 10000,
      offCount: 2,
    });

    // once nothing is off any more, the cut is not reported
    await ctx.prisma.adCampaign.updateMany({
      where: { id: { in: [id, other] } },
      data: { status: AdCampaignStatus.PAUSED },
    });
    expect((await ads.limitView(ctx.a.id)).reached).toBeNull();
  });

  it('the hourly check covers organizations with a limit and a started campaign, or one off', async () => {
    await setLimit(10000);
    await seed(AdCampaignStatus.ACTIVE);
    expect(await limit.orgs()).toContain(ctx.a.id);
    expect(await limit.orgs()).not.toContain(ctx.b.id);

    // B has no limit, but a campaign off for one
    await ctx.seedCampaign(ctx.b.id, { status: AdCampaignStatus.OFF_LIMIT });
    expect(await limit.orgs()).toContain(ctx.b.id);
  });

  it('a release that lost the race to another one counts what the other brought back', async () => {
    // 17 days left: 300.00 holds one 10.00 a day campaign, not two
    await setLimit(30000);
    const older = await seed(AdCampaignStatus.OFF_LIMIT, {
      startedAt: new Date(2026, 10, 1),
      offLimitAt: new Date(2026, 11, 14),
    });
    const newer = await seed(AdCampaignStatus.OFF_LIMIT, {
      startedAt: new Date(2026, 10, 20),
      offLimitAt: new Date(2026, 11, 14),
    });
    // another release (the hourly check, an admin saving the limits) brings
    // the older one back first, so this one's guarded write finds nothing
    const real = ctx.repository.release.bind(ctx.repository);
    vi.spyOn(ctx.repository, 'release').mockImplementationOnce(
      async (id: string) => {
        await real(id);

        return false;
      }
    );

    expect(await limit.release(ctx.a.id)).toBe(0);

    expect((await campaign(older)).status).toBe(AdCampaignStatus.APPROVED);
    expect((await campaign(newer)).status).toBe(AdCampaignStatus.OFF_LIMIT);
    expect(requested).toEqual([]);
  });

  it('a check after a cut whose alert was lost writes the alert, not a warning', async () => {
    await setLimit(10000);
    // the attempt that cut stopped before its alert: OFF_LIMIT since this
    // hour, nothing written
    const id = await seed(AdCampaignStatus.OFF_LIMIT, {
      dailyBudgetCents: 12000,
      offLimitAt: new Date(2026, 11, 15, 11, 30),
    });
    await spend(id, new Date(2026, 11, 14), 9000);

    expect(await limit.check(ctx.a.id)).toBe('cut');
    expect(await limit.check(ctx.a.id)).toBe('ok');

    expect(await alerts(AdAlertKind.LIMIT_REACHED)).toEqual([
      {
        key: `limit-reached:${ctx.a.id}:2026-12:10000`,
        adCampaignId: null,
        data: { limitCents: 10000, spentCents: 9000, campaigns: 1 },
      },
    ]);
    expect(await alerts(AdAlertKind.LIMIT_WARNING)).toEqual([]);
  });
});
