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
import { NotFoundException } from '@nestjs/common';
import {
  AdAlertKind,
  AdCampaignStatus,
  AdObjective,
  AdPlatform,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsRoasService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.roas.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { AdsProposalService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';

const HOUR = 60 * 60 * 1000;
// 12:30 UTC: the alert key carries the hour, 12
const NOW = new Date(Date.UTC(2026, 11, 15, 12, 30));

// The UTC hour that starts this many hours before (or after, negative) the
// hour of NOW
const hour = (hoursAgo: number) =>
  new Date(Date.UTC(2026, 11, 15, 12) - hoursAgo * HOUR);

describe('AdsRoasService', () => {
  let ctx: AdsOrgs;
  let ads: AdsService;
  let roas: AdsRoasService;
  let requested: string[];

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
    roas = new AdsRoasService(
      ads,
      ctx.repository,
      ctx.metrics,
      ctx.sales,
      {} as AdsProposalService
    );
  });

  beforeEach(async () => {
    requested = [];
    const orgs = { organizationId: { in: [ctx.a.id, ctx.b.id] } };
    // orders point at their source and their campaign
    await ctx.prisma.adOrder.deleteMany({ where: orgs });
    await ctx.prisma.adSalesSource.deleteMany({ where: orgs });
    // metric hours go with their campaign
    await ctx.prisma.adCampaign.deleteMany({ where: orgs });
    await ctx.prisma.adAlert.deleteMany({ where: orgs });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  interface CampaignOptions {
    orgId?: string;
    status?: AdCampaignStatus;
    objective?: AdObjective;
    startedHoursAgo?: number;
  }

  // An ACTIVE Sales campaign of organization A, started 3 days ago
  const campaign = async (options: CampaignOptions = {}) => {
    const id = await ctx.seedCampaign(options.orgId ?? ctx.a.id, {
      status: options.status ?? AdCampaignStatus.ACTIVE,
      objective: options.objective ?? AdObjective.SALES,
    });
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: {
        startedAt: new Date(
          Date.now() - (options.startedHoursAgo ?? 72) * HOUR
        ),
      },
      select: { id: true },
    });

    return id;
  };

  const spend = (campaignId: string, hoursAgo: number, spendCents: number) =>
    ctx.seedMetricHour(campaignId, {
      platform: AdPlatform.META,
      variantCode: 'v-01',
      hour: hour(hoursAgo),
      spendCents,
    });

  const order = (
    sourceId: string,
    campaignId: string,
    hoursAgo: number,
    amountCents: number
  ) =>
    ctx.seedOrder(sourceId, {
      campaign: campaignId,
      paidAt: new Date(Date.now() - hoursAgo * HOUR),
      amountCents,
      platform: AdPlatform.META,
      variantCode: 'v-01',
    });

  const alerts = (campaignId: string) =>
    ctx.prisma.adAlert.findMany({
      where: { adCampaignId: campaignId, kind: AdAlertKind.LOSING_MONEY },
      orderBy: { createdAt: 'asc' },
      select: {
        organizationId: true,
        key: true,
        data: true,
        choice: true,
        choiceById: true,
        choiceAt: true,
        createdAt: true,
      },
    });

  const later = (hours: number) =>
    vi.setSystemTime(new Date(NOW.getTime() + hours * HOUR));

  it('below 1.0 for 48 hours raises the alert', async () => {
    const source = await ctx.seedSalesSource(ctx.a.id);
    const losing = await campaign();
    await spend(losing, 10, 1000);
    await spend(losing, 30, 500);
    await order(source, losing, 5, 900);
    // before the window: neither counts
    await spend(losing, 50, 100000);
    await order(source, losing, 60, 50000);
    // break-even is not below 1.0
    const even = await campaign();
    await spend(even, 10, 1000);
    await order(source, even, 5, 1000);
    // nothing spent, nothing judged
    await campaign();

    const result = await roas.check(ctx.a.id);

    expect(result).toEqual({ alerted: [losing] });
    expect(await alerts(losing)).toMatchObject([
      {
        organizationId: ctx.a.id,
        key: `losing-money:${losing}:2026-12-15T12`,
        data: {
          roas: 0.6,
          spentCents: 1500,
          revenueCents: 900,
          currency: 'USD',
        },
        choice: null,
      },
    ]);
    expect(await alerts(even)).toEqual([]);
  });

  it('a campaign younger than 48 hours is not judged', async () => {
    await ctx.seedSalesSource(ctx.a.id);
    // started after the window opened (12:00 on the 13th): 48 hours ago at
    // 12:30 is still too young
    const young = await campaign({ startedHoursAgo: 48 });
    await spend(young, 10, 1000);
    const old = await campaign({ startedHoursAgo: 48.5 });
    await spend(old, 10, 1000);

    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [old] });
    expect(await alerts(young)).toEqual([]);
  });

  it('one alert per losing stretch', async () => {
    await ctx.seedSalesSource(ctx.a.id);
    // spend and no order at all: ROAS 0
    const id = await campaign();
    await spend(id, 10, 1000);

    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [id] });
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });
    // still losing the next hours: the open alert waits for a choice
    later(1);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });
    later(30);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });

    const rows = await alerts(id);
    expect(rows).toHaveLength(1);
    expect(rows[0].data).toEqual({
      roas: 0,
      spentCents: 1000,
      revenueCents: 0,
      currency: 'USD',
    });
  });

  it('keep running silences it for 48 hours', async () => {
    await ctx.seedSalesSource(ctx.a.id);
    const id = await campaign();
    await spend(id, 10, 1000);
    // still spending after the choice, in every window checked below
    await spend(id, -10, 1000);
    await roas.check(ctx.a.id);

    expect(await roas.choose(ctx.a.admin, id, 'KEEP')).toEqual({ ok: true });
    // already chosen
    expect(await roas.choose(ctx.a.admin, id, 'TURN_OFF')).toEqual({
      ok: false,
      reason: 'NO_ALERT',
    });
    expect(
      await ctx.prisma.adCampaign.findUniqueOrThrow({
        where: { id },
        select: { status: true },
      })
    ).toEqual({ status: AdCampaignStatus.ACTIVE });
    expect(requested).toEqual([]);

    later(47);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });
    later(49);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [id] });

    const rows = await alerts(id);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      choice: 'KEEP',
      choiceById: ctx.a.admin,
      choiceAt: NOW,
    });
    expect(rows[1]).toMatchObject({
      key: `losing-money:${id}:2026-12-17T13`,
      choice: null,
    });
  });

  it('turn off only pauses the campaign', async () => {
    await ctx.seedSalesSource(ctx.a.id);
    const id = await campaign();
    await spend(id, 10, 1000);
    await roas.check(ctx.a.id);

    // admins only
    await expect(
      roas.choose(ctx.a.user, id, 'TURN_OFF')
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      roas.choose(ctx.b.admin, id, 'TURN_OFF')
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(await roas.choose(ctx.a.admin, id, 'TURN_OFF')).toEqual({
      ok: true,
    });

    expect(
      await ctx.prisma.adCampaign.findUniqueOrThrow({
        where: { id },
        select: { status: true, endedAt: true },
      })
    ).toEqual({ status: AdCampaignStatus.PAUSED, endedAt: null });
    expect(requested).toEqual([id]);
    expect(await alerts(id)).toMatchObject([
      { choice: 'TURN_OFF', choiceById: ctx.a.admin, choiceAt: NOW },
    ]);
    // paused: nothing left to choose
    expect(await roas.choose(ctx.a.admin, id, 'KEEP')).toEqual({
      ok: false,
      reason: 'NO_ALERT',
    });
  });

  it('awareness and paused campaigns are not judged', async () => {
    await ctx.seedSalesSource(ctx.a.id);
    const awareness = await campaign({ objective: AdObjective.AWARENESS });
    await spend(awareness, 10, 1000);
    const leads = await campaign({ objective: AdObjective.LEAD_GENERATION });
    await spend(leads, 10, 1000);
    const paused = await campaign({ status: AdCampaignStatus.PAUSED });
    await spend(paused, 10, 1000);

    expect(await roas.orgs()).not.toContain(ctx.a.id);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });
    expect(
      await ctx.prisma.adAlert.count({ where: { organizationId: ctx.a.id } })
    ).toBe(0);
    // and nothing to choose without an alert
    expect(await roas.choose(ctx.a.admin, paused, 'KEEP')).toEqual({
      ok: false,
      reason: 'NO_ALERT',
    });
  });

  it('an organization without a sales source is not judged', async () => {
    // A disconnected its source; B never had one
    await ctx.seedSalesSource(ctx.a.id, { deleted: true });
    const a = await campaign();
    await spend(a, 10, 1000);
    const b = await campaign({ orgId: ctx.b.id });
    await spend(b, 10, 1000);

    const orgs = await roas.orgs();
    expect(orgs).not.toContain(ctx.a.id);
    expect(orgs).not.toContain(ctx.b.id);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });
    expect(await roas.check(ctx.b.id)).toEqual({ alerted: [] });

    // connected again, A is judged
    await ctx.seedSalesSource(ctx.a.id);
    expect(await roas.orgs()).toContain(ctx.a.id);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [a] });
  });

  it('the view carries the open alert', async () => {
    await ctx.seedSalesSource(ctx.a.id);
    const kept = await campaign();
    await spend(kept, 10, 1000);
    const paused = await campaign();
    await spend(paused, 10, 1000);
    const fine = await campaign();
    await roas.check(ctx.a.id);
    const [alert] = await alerts(kept);

    expect((await ads.get(ctx.a.admin, kept)).losingMoney).toEqual({
      at: alert.createdAt.toISOString(),
      roas: 0,
      spentCents: 1000,
      revenueCents: 0,
    });
    expect((await ads.get(ctx.a.admin, fine)).losingMoney).toBeNull();
    const list = await ads.list(ctx.a.admin, {});
    expect(list.find(({ id }) => id === kept)?.losingMoney).toEqual({
      at: alert.createdAt.toISOString(),
      roas: 0,
      spentCents: 1000,
      revenueCents: 0,
    });

    // after a choice
    await roas.choose(ctx.a.admin, kept, 'KEEP');
    expect((await ads.get(ctx.a.admin, kept)).losingMoney).toBeNull();

    // the banner shows while the campaign is ACTIVE
    await ads.pause(ctx.a.admin, paused);
    expect((await ads.get(ctx.a.admin, paused)).losingMoney).toBeNull();
  });

  // C4-9: an open alert is refreshed or closed on every check
  it('an open loss alert takes the new numbers', async () => {
    await ctx.seedSalesSource(ctx.a.id);
    const id = await campaign();
    await spend(id, 10, 1000);
    // the running hour: counted from the next check on
    await spend(id, 0, 500);
    await roas.check(ctx.a.id);

    later(1);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });

    const rows = await alerts(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      key: `losing-money:${id}:2026-12-15T12`,
      data: { roas: 0, spentCents: 1500, revenueCents: 0, currency: 'USD' },
      choice: null,
    });
    expect((await ads.get(ctx.a.admin, id)).losingMoney).toMatchObject({
      at: rows[0].createdAt.toISOString(),
      spentCents: 1500,
    });
  });

  it('a recovered campaign closes its alert', async () => {
    const source = await ctx.seedSalesSource(ctx.a.id);
    const id = await campaign();
    await spend(id, 10, 1000);
    await roas.check(ctx.a.id);
    // the sales arrive after the alert
    await order(source, id, 5, 1000);

    later(1);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });

    expect(await alerts(id)).toMatchObject([
      {
        data: { spentCents: 1000, revenueCents: 0 },
        choice: 'RECOVERED',
        choiceById: null,
        choiceAt: new Date(NOW.getTime() + HOUR),
      },
    ]);
    expect((await ads.get(ctx.a.admin, id)).losingMoney).toBeNull();
    // nothing left to choose
    expect(await roas.choose(ctx.a.admin, id, 'KEEP')).toEqual({
      ok: false,
      reason: 'NO_ALERT',
    });
  });

  it('a paused campaign closes its alert', async () => {
    await ctx.seedSalesSource(ctx.a.id);
    const id = await campaign();
    await spend(id, 10, 1000);
    await roas.check(ctx.a.id);
    await ads.pause(ctx.a.admin, id);

    // its only Sales campaign is paused: still checked while the alert is
    // open
    expect(await roas.orgs()).toContain(ctx.a.id);
    later(1);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });

    expect(await alerts(id)).toMatchObject([
      {
        choice: 'OFF',
        choiceById: null,
        choiceAt: new Date(NOW.getTime() + HOUR),
      },
    ]);
    expect(await roas.orgs()).not.toContain(ctx.a.id);
  });

  it('a disconnected source closes every open alert', async () => {
    await ctx.seedSalesSource(ctx.a.id);
    const first = await campaign();
    await spend(first, 10, 1000);
    const second = await campaign();
    await spend(second, 10, 1000);
    expect((await roas.check(ctx.a.id)).alerted.sort()).toEqual(
      [first, second].sort()
    );
    await ctx.prisma.adSalesSource.updateMany({
      where: { organizationId: ctx.a.id },
      data: { deletedAt: new Date() },
    });

    expect(await roas.orgs()).toContain(ctx.a.id);
    later(1);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });

    expect(await alerts(first)).toMatchObject([{ choice: 'OFF' }]);
    expect(await alerts(second)).toMatchObject([{ choice: 'OFF' }]);
    expect(await roas.orgs()).not.toContain(ctx.a.id);
  });

  it('a closed alert silences the next one for 48 hours', async () => {
    const source = await ctx.seedSalesSource(ctx.a.id);
    const id = await campaign();
    await spend(id, 10, 1000);
    await roas.check(ctx.a.id);
    await order(source, id, 5, 1000);
    // closed at 13:30
    later(1);
    await roas.check(ctx.a.id);
    // losing again from 17:00
    await spend(id, -5, 10000);

    later(10);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });
    // at 13:30 on the 17th the window opens at 13:00 on the 15th, before the
    // close
    later(49);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });
    later(50);
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [id] });

    expect(await alerts(id)).toMatchObject([
      { choice: 'RECOVERED' },
      {
        key: `losing-money:${id}:2026-12-17T14`,
        data: { spentCents: 10000, revenueCents: 0 },
        choice: null,
      },
    ]);
  });

  // At 12:30 the window is the 48 whole hours [10:00 on the 13th, 12:00 on
  // the 15th): the hour still running counts next hour, like the chart
  describe('the window is 48 whole hours', () => {
    it('spend of hour H-48 counts, of the running hour H does not', async () => {
      const source = await ctx.seedSalesSource(ctx.a.id);
      const id = await campaign();
      await spend(id, 48, 1000);
      await spend(id, 0, 99000);
      await order(source, id, 24, 600);

      expect(await roas.check(ctx.a.id)).toEqual({ alerted: [id] });
      expect((await alerts(id))[0].data).toMatchObject({
        spentCents: 1000,
        revenueCents: 600,
      });
    });

    it('an order at H-48:10 counts, one at H:10 does not', async () => {
      const source = await ctx.seedSalesSource(ctx.a.id);
      const id = await campaign();
      await spend(id, 10, 1000);
      await ctx.seedOrder(source, {
        campaign: id,
        paidAt: new Date(hour(48).getTime() + 10 * 60 * 1000),
        amountCents: 400,
      });
      await ctx.seedOrder(source, {
        campaign: id,
        paidAt: new Date(hour(0).getTime() + 10 * 60 * 1000),
        amountCents: 5000,
      });

      expect(await roas.check(ctx.a.id)).toEqual({ alerted: [id] });
      expect((await alerts(id))[0].data).toMatchObject({
        spentCents: 1000,
        revenueCents: 400,
      });
    });

    it('spend and revenue are read over the same aligned range', async () => {
      await ctx.seedSalesSource(ctx.a.id);
      const id = await campaign();
      const totals = vi.spyOn(ctx.metrics, 'campaignTotals');
      const confirmed = vi.spyOn(ctx.sales, 'confirmed');

      await roas.check(ctx.a.id);

      const range = [hour(48), hour(0)];
      expect(totals).toHaveBeenCalledWith([id], ...range);
      expect(confirmed).toHaveBeenCalledWith([id], ...range);
    });
  });
});
