import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SalesStage, SalesSuppressionKind } from '@prisma/client';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';

describe('Sales repositories', () => {
  let ctx: SalesOrgs;

  beforeAll(async () => {
    ctx = await createSalesOrgs();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('findCompany matches placeId before cnpj before phone before domain', async () => {
    const byDomain = await ctx.seedCompany(ctx.a.id, {
      domainKey: 'order.test',
    });
    const byPhone = await ctx.seedCompany(ctx.a.id, {
      phoneKey: '5511900000001',
    });
    const byCnpj = await ctx.seedCompany(ctx.a.id, { cnpj: '11111111000191' });
    const byPlace = await ctx.seedCompany(ctx.a.id, { placeId: 'place-order' });
    const keys: {
      placeId?: string;
      cnpj?: string;
      phoneKey?: string;
      domainKey?: string;
    } = {
      placeId: 'place-order',
      cnpj: '11111111000191',
      phoneKey: '5511900000001',
      domainKey: 'order.test',
    };

    expect((await ctx.sales.findCompany(ctx.a.id, keys))?.id).toBe(byPlace);
    delete keys.placeId;
    expect((await ctx.sales.findCompany(ctx.a.id, keys))?.id).toBe(byCnpj);
    delete keys.cnpj;
    expect((await ctx.sales.findCompany(ctx.a.id, keys))?.id).toBe(byPhone);
    delete keys.phoneKey;
    expect((await ctx.sales.findCompany(ctx.a.id, keys))?.id).toBe(byDomain);
  });

  it('findCompany ignores another org and deleted rows', async () => {
    await ctx.seedCompany(ctx.b.id, { placeId: 'place-other-org' });
    await ctx.seedCompany(ctx.a.id, {
      placeId: 'place-deleted',
      deletedAt: new Date(),
    });

    expect(
      await ctx.sales.findCompany(ctx.a.id, { placeId: 'place-other-org' })
    ).toBeNull();
    expect(
      await ctx.sales.findCompany(ctx.a.id, { placeId: 'place-deleted' })
    ).toBeNull();
  });

  it('moveDeal returns false when the stage already changed', async () => {
    const id = await ctx.seedDeal(ctx.a.id);

    expect(
      await ctx.sales.moveDeal(
        ctx.a.id,
        id,
        'stage',
        SalesStage.NEW,
        SalesStage.REPLIED,
        {}
      )
    ).toBe(true);
    expect(
      await ctx.sales.moveDeal(
        ctx.a.id,
        id,
        'stage',
        SalesStage.NEW,
        SalesStage.MEETING,
        {}
      )
    ).toBe(false);
    expect((await ctx.sales.getDeal(ctx.a.id, id))?.stage).toBe(
      SalesStage.REPLIED
    );
  });

  it('review returns only the ids it changed when two calls race', async () => {
    const { id: searchId } = await ctx.prospect.createSearch(
      ctx.a.id,
      ctx.a.user,
      { provider: 'google', query: { text: 'bakery', limit: 10 } }
    );
    const ids = await ctx.prospect.createCandidates(ctx.a.id, searchId, [
      { sourceRef: 'r1', raw: {} },
      { sourceRef: 'r2', raw: {} },
      { sourceRef: 'r3', raw: {} },
    ]);

    const [first, second] = await Promise.all([
      ctx.prospect.review(ctx.a.id, ids, 'ACCEPTED', ctx.a.user),
      ctx.prospect.review(ctx.a.id, ids, 'DISCARDED', ctx.a.admin),
    ]);

    expect([...first, ...second].sort()).toEqual([...ids].sort());
    expect(first.filter((id) => second.includes(id))).toEqual([]);
    expect(
      await ctx.prospect.review(ctx.b.id, ids, 'ACCEPTED', ctx.b.user)
    ).toEqual([]);
  });

  it('addUsage increments the same month row', async () => {
    await ctx.prospect.addUsage(ctx.a.id, 'google', '2026-12', [
      { sku: 'TEXT_SEARCH_PRO', count: 3 },
    ]);
    await ctx.prospect.addUsage(ctx.a.id, 'google', '2026-12', [
      { sku: 'TEXT_SEARCH_PRO', count: 4 },
      { sku: 'PLACE_DETAILS_ENTERPRISE', count: 1 },
    ]);

    const rows = await ctx.prospect.usage(ctx.a.id, '2026-12');
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.sku === 'TEXT_SEARCH_PRO')?.count).toBe(7);
    expect(await ctx.prospect.usage(ctx.b.id, '2026-12')).toEqual([]);
  });

  it('saveAccount returns only the id', async () => {
    const saved = await ctx.prospect.saveAccount(
      ctx.a.id,
      'google',
      'enc',
      'CONNECTED'
    );

    expect(Object.keys(saved)).toEqual(['id']);
    const again = await ctx.prospect.saveAccount(
      ctx.a.id,
      'google',
      'enc2',
      'INVALID'
    );
    expect(again.id).toBe(saved.id);
    expect(await ctx.prospect.getAccount(ctx.a.id, 'google')).toMatchObject({
      status: 'INVALID',
      credentials: 'enc2',
    });
  });

  it('accounts never includes credentials', async () => {
    await ctx.prospect.saveAccount(ctx.a.id, 'google', 'secret', 'CONNECTED');

    const rows = await ctx.prospect.accounts(ctx.a.id);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual([
        'provider',
        'scraperOptInAt',
        'scraperOptInById',
        'status',
        'updatedAt',
      ]);
    }
    expect(await ctx.prospect.accounts(ctx.b.id)).toEqual([]);
  });

  it('addSuppression twice keeps one row', async () => {
    const entry = {
      kind: SalesSuppressionKind.EMAIL,
      valueHash: 'hash-1',
      valueHint: 'j***@acme.com.br',
      reason: 'asked',
    };
    await ctx.sales.addSuppression(ctx.a.id, entry);
    await ctx.sales.addSuppression(ctx.a.id, entry);

    expect(await ctx.sales.listSuppression(ctx.a.id)).toHaveLength(1);
    expect(
      await ctx.sales.suppressed(ctx.a.id, SalesSuppressionKind.EMAIL, [
        'hash-1',
        'nope',
      ])
    ).toEqual(['hash-1']);
  });

  it('lostDealsForWinBack skips a deal that already has a win-back', async () => {
    const old = new Date(Date.now() - 1000 * 60 * 60 * 24 * 200);
    const lost = await ctx.seedDeal(ctx.a.id, {
      stage: SalesStage.LOST,
      lostReason: 'PRICE',
      stageChangedAt: old,
    });
    const handled = await ctx.seedDeal(ctx.a.id, {
      stage: SalesStage.LOST,
      lostReason: 'PRICE',
      stageChangedAt: old,
    });
    const { companyId } = (await ctx.sales.getDeal(ctx.a.id, handled))!;
    await ctx.sales.createDeal(ctx.a.id, {
      companyId,
      pipeline: 'WIN_BACK',
      winBackStage: 'ELIGIBLE',
      winBackOfId: handled,
      ownerId: ctx.a.user,
    });

    const ids = (await ctx.sales.lostDealsForWinBack(new Date(), 100)).map(
      (d) => d.id
    );
    expect(ids).toContain(lost);
    expect(ids).not.toContain(handled);
  });
});
