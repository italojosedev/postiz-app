import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ModuleRef } from '@nestjs/core';
import { SalesLostReason } from '@prisma/client';
import { TemporalService } from 'nestjs-temporal-core';
import dayjs from 'dayjs';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { GooglePlacesProvider } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';

const google = new GooglePlacesProvider();
const cnpj = new CnpjLookupProvider();
const manager = new ProspectSourceManager({
  get: (target: any) => (target === GooglePlacesProvider ? google : cnpj),
} as unknown as ModuleRef);

const status = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 200;
  } catch (err: any) {
    return err.getStatus?.() ?? 500;
  }
};

describe('SalesService win-back', () => {
  let ctx: SalesOrgs;
  let service: SalesService;

  beforeAll(async () => {
    ctx = await createSalesOrgs();
    service = new SalesService(
      new ProspectService(
        ctx.prospect,
        ctx.sales,
        manager,
        {} as unknown as TemporalService,
        {} as IbgeDirectory
      ),
      ctx.sales,
      ctx.outreach
    );
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const lost = (orgId: string, reason: SalesLostReason, daysAgo: number) =>
    ctx.seedDeal(orgId, {
      stage: 'LOST',
      lostReason: reason,
      stageChangedAt: dayjs().subtract(daysAgo, 'day').toDate(),
    });

  const winBackOf = (id: string) =>
    ctx.prisma.salesDeal.findMany({ where: { winBackOfId: id } });

  it('a PRICE loss 61 days ago creates one ELIGIBLE win-back deal', async () => {
    const id = await lost(ctx.a.id, 'PRICE', 61);
    const original = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });

    await service.sweepWinBack();

    const [deal, ...rest] = await winBackOf(id);
    expect(rest).toHaveLength(0);
    expect(deal.pipeline).toBe('WIN_BACK');
    expect(deal.winBackStage).toBe('ELIGIBLE');
    expect(deal.stage).toBeNull();
    expect(deal.companyId).toBe(original.companyId);
    expect(deal.ownerId).toBe(original.ownerId);
    expect(deal.organizationId).toBe(ctx.a.id);
    expect(
      await ctx.prisma.salesActivity.count({
        where: { dealId: { in: [id, deal.id] }, kind: 'WIN_BACK' },
      })
    ).toBe(2);
  });

  it('a PRICE loss 59 days ago creates none', async () => {
    const id = await lost(ctx.a.id, 'PRICE', 59);

    await service.sweepWinBack();

    expect(await winBackOf(id)).toHaveLength(0);
  });

  it('NOT_ICP never creates one', async () => {
    const id = await lost(ctx.a.id, 'NOT_ICP', 1000);

    await service.sweepWinBack();

    expect(await winBackOf(id)).toHaveLength(0);
  });

  it('running the sweep twice creates one', async () => {
    const id = await lost(ctx.a.id, 'TIMING', 100);

    await service.sweepWinBack();
    await service.sweepWinBack();

    expect(await winBackOf(id)).toHaveLength(1);
  });

  it('a unique-constraint clash from another run is skipped', async () => {
    const id = await lost(ctx.a.id, 'TIMING', 100);
    const original = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });
    await service.sweepWinBack();
    // a run that read the batch before the first one wrote its row
    const spy = vi
      .spyOn(ctx.sales, 'lostDealsForWinBack')
      .mockResolvedValueOnce([{ ...original, lostReason: 'TIMING' as const }])
      .mockResolvedValueOnce([]);

    await service.sweepWinBack();
    spy.mockRestore();

    expect(await winBackOf(id)).toHaveLength(1);
    expect(
      await ctx.prisma.salesActivity.count({
        where: { dealId: id, kind: 'WIN_BACK' },
      })
    ).toBe(1);
  });

  it('one deal that fails is logged and the sweep goes on with the rest', async () => {
    const bad = await lost(ctx.a.id, 'TIMING', 100);
    const good = await lost(ctx.a.id, 'TIMING', 100);
    const create = ctx.sales.createDeal.bind(ctx.sales);
    vi.spyOn(ctx.sales, 'createDeal').mockImplementation((org, data) => {
      if (data.winBackOfId === bad) {
        throw new Error('connection reset');
      }
      return create(org, data);
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await service.sweepWinBack();
    expect(log).toHaveBeenCalledWith(
      `Win-back of deal ${bad} failed:`,
      expect.any(Error)
    );
    vi.restoreAllMocks();

    expect(result.failed).toBe(1);
    expect(result.created).toBeGreaterThanOrEqual(1);
    expect(await winBackOf(bad)).toHaveLength(0);
    expect(await winBackOf(good)).toHaveLength(1);

    // the next run picks the failed one up again
    await service.sweepWinBack();
    expect(await winBackOf(bad)).toHaveLength(1);
  });

  it('the LOST deal is unchanged after the sweep', async () => {
    const id = await lost(ctx.a.id, 'COMPETITOR', 200);
    const before = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });

    await service.sweepWinBack();

    const after = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });
    expect(await winBackOf(id)).toHaveLength(1);
    expect(after.stage).toBe('LOST');
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(after.stageChangedAt).toEqual(before.stageChangedAt);
    expect(after.lostReason).toBe(before.lostReason);
  });

  it('settings winBackDays PRICE 30 wins over the constant', async () => {
    await ctx.sales.saveSettings(ctx.b.id, { winBackDays: { PRICE: 30 } });
    const id = await lost(ctx.b.id, 'PRICE', 31);
    const other = await lost(ctx.a.id, 'PRICE', 31);

    await service.sweepWinBack();

    expect(await winBackOf(id)).toHaveLength(1);
    expect(await winBackOf(other)).toHaveLength(0);
  });

  it('a settings value of null means never', async () => {
    await ctx.sales.saveSettings(ctx.b.id, { winBackDays: { TIMING: null } });
    const id = await lost(ctx.b.id, 'TIMING', 500);

    await service.sweepWinBack();

    expect(await winBackOf(id)).toHaveLength(0);
  });

  it('a batch of only not-yet-due deals ends', async () => {
    const ids = await Promise.all(
      [1, 2, 3, 4, 5].map(() => lost(ctx.a.id, 'PRICE', 5))
    );
    const original = ctx.sales.lostDealsForWinBack.bind(ctx.sales);
    const spy = vi
      .spyOn(ctx.sales, 'lostDealsForWinBack')
      .mockImplementation((now, _take, after) => original(now, 2, after));

    await service.sweepWinBack();
    const calls = spy.mock.calls.length;
    spy.mockRestore();

    expect(calls).toBeLessThan(1000);
    for (const id of ids) {
      expect(await winBackOf(id)).toHaveLength(0);
    }
  });

  it('reopen creates a NEW deal with reopenedFromId and moves the win-back deal to REOPENED', async () => {
    const id = await lost(ctx.a.id, 'PRICE', 61);
    await service.sweepWinBack();
    const [winBack] = await winBackOf(id);

    const view = await service.reopen(ctx.a.id, ctx.a.admin, winBack.id);

    expect(view.pipeline).toBe('NEW_BUSINESS');
    expect(view.stage).toBe('NEW');
    expect(view.reopenedFrom).toEqual({ id: winBack.id });
    const moved = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id: winBack.id },
    });
    expect(moved.winBackStage).toBe('REOPENED');
    const original = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });
    expect(original.stage).toBe('LOST');
    expect(
      await ctx.prisma.salesActivity.count({
        where: { dealId: view.id, kind: 'REOPENED' },
      })
    ).toBe(1);
  });

  it('reopening twice is 409 and creates one deal', async () => {
    const id = await lost(ctx.a.id, 'PRICE', 61);
    await service.sweepWinBack();
    const [winBack] = await winBackOf(id);

    const results = await Promise.all([
      status(service.reopen(ctx.a.id, ctx.a.admin, winBack.id)),
      status(service.reopen(ctx.a.id, ctx.a.admin, winBack.id)),
    ]);

    expect(results.sort()).toEqual([200, 409]);
    expect(
      await ctx.prisma.salesDeal.count({
        where: { reopenedFromId: winBack.id },
      })
    ).toBe(1);
  });

  it('reopen of a deal in another organization is 404', async () => {
    const id = await lost(ctx.a.id, 'PRICE', 61);
    await service.sweepWinBack();
    const [winBack] = await winBackOf(id);

    expect(
      await status(service.reopen(ctx.b.id, ctx.b.admin, winBack.id))
    ).toBe(404);
  });

  it('addToWinBack of a LOST deal is 409', async () => {
    const id = await lost(ctx.a.id, 'PRICE', 1);

    expect(await status(service.addToWinBack(ctx.a.id, ctx.a.admin, id))).toBe(
      409
    );
    expect(await winBackOf(id)).toHaveLength(0);
  });

  it('addToWinBack of a WON deal creates one, a second call is 409', async () => {
    const id = await ctx.seedDeal(ctx.a.id, { stage: 'WON' });

    const view = await service.addToWinBack(ctx.a.id, ctx.a.admin, id);

    expect(view.pipeline).toBe('WIN_BACK');
    expect(view.winBackStage).toBe('ELIGIBLE');
    expect(view.winBackOf).toEqual({ id });
    expect(await status(service.addToWinBack(ctx.a.id, ctx.a.admin, id))).toBe(
      409
    );
    expect(await winBackOf(id)).toHaveLength(1);
  });
});
