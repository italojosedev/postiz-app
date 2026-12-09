import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AdMatch, AdPlatform } from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsPaidOrder } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

const day = (d: number, h = 12) => new Date(Date.UTC(2031, 2, d, h, 0, 0));

const matched = (campaignId: string) => ({
  match: AdMatch.MATCHED,
  adCampaignId: campaignId,
  platform: AdPlatform.META,
  variantCode: 'v-01',
});

describe('AdsSalesRepository', () => {
  let ctx: AdsOrgs;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const paid = (overrides: Partial<AdsPaidOrder> = {}): AdsPaidOrder => ({
    externalId: `pi_${makeId(10)}`,
    paidAt: day(10),
    amountCents: 1000,
    currency: 'USD',
    refundedCents: 0,
    utm: { source: 'meta', campaign: 'uc_x', content: 'v-01' },
    referrer: null,
    ...overrides,
  });

  it('an order is stored once', async () => {
    const source = await ctx.seedSalesSource(ctx.a.id);
    const campaign = await ctx.seedCampaign(ctx.a.id);
    const first = paid();
    await ctx.sales.saveOrder(source, ctx.a.id, first, matched(campaign));
    await ctx.sales.saveOrder(
      source,
      ctx.a.id,
      { ...first, paidAt: day(11) },
      {
        match: AdMatch.NO_TRACKING,
        adCampaignId: null,
        platform: null,
        variantCode: null,
      }
    );

    const rows = await ctx.prisma.adOrder.findMany({
      where: { salesSourceId: source },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].paidAt).toEqual(day(10));
    expect(rows[0].match).toBe(AdMatch.MATCHED);
    expect(rows[0].adCampaignId).toBe(campaign);
  });

  it('a later refund only grows', async () => {
    const source = await ctx.seedSalesSource(ctx.a.id);
    const order = paid();
    await ctx.sales.saveOrder(source, ctx.a.id, order, {
      match: AdMatch.NO_TRACKING,
      adCampaignId: null,
      platform: null,
      variantCode: null,
    });

    expect(await ctx.sales.refund(source, order.externalId, 500)).toBe(true);
    expect(await ctx.sales.refund(source, order.externalId, 300)).toBe(true);
    expect(await ctx.sales.refund(source, 'unknown', 300)).toBe(false);

    const row = await ctx.prisma.adOrder.findFirstOrThrow({
      where: { salesSourceId: source },
    });
    expect(row.refundedCents).toBe(500);
  });

  it('confirmed counts only matched, not fully refunded, orders in the range', async () => {
    const source = await ctx.seedSalesSource(ctx.a.id);
    const campaign = await ctx.seedCampaign(ctx.a.id);
    await ctx.seedOrder(source, {
      campaign,
      paidAt: day(20),
      amountCents: 1000,
      platform: AdPlatform.META,
      variantCode: 'v-01',
    });
    await ctx.seedOrder(source, {
      campaign,
      paidAt: day(20),
      amountCents: 700,
      refundedCents: 700,
    });
    await ctx.seedOrder(source, {
      campaign,
      match: AdMatch.NO_TRACKING,
      paidAt: day(20),
      amountCents: 900,
    });
    await ctx.seedOrder(source, {
      campaign,
      paidAt: day(19),
      amountCents: 800,
    });

    const result = await ctx.sales.confirmed(
      [campaign],
      day(20, 0),
      day(21, 0)
    );
    expect(result[campaign]).toEqual({ purchases: 1, revenueCents: 1000 });

    const byOrg = await ctx.sales.confirmedByOrg(
      [ctx.a.id],
      day(20, 0),
      day(21, 0)
    );
    expect(byOrg[ctx.a.id]).toEqual({ purchases: 1, revenueCents: 1000 });

    const hours = await ctx.sales.revenueHours(
      campaign,
      day(20, 0),
      day(21, 0)
    );
    expect(hours).toEqual([{ hour: day(20, 12), revenueCents: 1000 }]);
  });

  it('a partial refund lowers revenue but keeps the purchase', async () => {
    const source = await ctx.seedSalesSource(ctx.a.id);
    const campaign = await ctx.seedCampaign(ctx.a.id);
    await ctx.seedOrder(source, {
      campaign,
      paidAt: day(10),
      amountCents: 1000,
      refundedCents: 400,
    });

    const result = await ctx.sales.confirmed(
      [campaign],
      day(10, 0),
      day(11, 0)
    );
    expect(result[campaign]).toEqual({ purchases: 1, revenueCents: 600 });
  });

  it("the source's secrets are not in the list", async () => {
    const source = await ctx.seedSalesSource(ctx.a.id);

    const rows = await ctx.sales.sourcesOf([ctx.a.id]);
    const row = rows.find((r) => r.id === source)!;
    expect(row).toBeDefined();
    expect(row).not.toHaveProperty('apiKey');
    expect(row).not.toHaveProperty('hookSecret');

    const active = await ctx.sales.activeSource(ctx.b.id);
    expect(active).toBeNull();
    const withSecrets = await ctx.sales.sourceWithSecrets(source);
    expect(withSecrets?.apiKey).toBeTruthy();
  });

  it('a retired source forgets its secrets', async () => {
    const source = await ctx.seedSalesSource(ctx.b.id);
    await ctx.sales.retireSource(source);

    const row = await ctx.prisma.adSalesSource.findUniqueOrThrow({
      where: { id: source },
    });
    expect(row.apiKey).toBeNull();
    expect(row.hookSecret).toBeNull();
    expect(row.deletedAt).not.toBeNull();
    expect(await ctx.sales.activeSource(ctx.b.id)).toBeNull();
    expect((await ctx.sales.everHadSource([ctx.b.id])).has(ctx.b.id)).toBe(
      true
    );
  });

  it('a lead is stored once and counted when matched', async () => {
    const source = await ctx.seedLeadSource(ctx.a.id);
    const campaign = await ctx.seedCampaign(ctx.a.id);
    const lead = {
      leadId: 'lead-1',
      createdAt: day(10),
      utm: { source: 'meta', campaign: 'uc_x', content: 'v-01' },
    };
    await ctx.sales.saveLead(source, ctx.a.id, lead, matched(campaign));
    await ctx.sales.saveLead(
      source,
      ctx.a.id,
      { ...lead, createdAt: day(12) },
      {
        match: AdMatch.NO_TRACKING,
        adCampaignId: null,
        platform: null,
        variantCode: null,
      }
    );
    await ctx.seedLead(source, {
      campaign: undefined,
      match: AdMatch.NO_TRACKING,
      createdAt: day(10),
    });

    const counts = await ctx.sales.leads([campaign], day(10, 0), day(11, 0));
    expect(counts[campaign]).toBe(1);
  });
});
