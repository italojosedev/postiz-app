import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ModuleRef } from '@nestjs/core';
import { TemporalService } from 'nestjs-temporal-core';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { SalesPlanDto } from '@gitroom/nestjs-libraries/dtos/sales/sales.plan.dto';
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

const planBody = (overrides: Record<string, unknown> = {}) => ({
  name: 'Agencies in Sao Paulo',
  preset: 'digital_services',
  goalCents: 5_000_000,
  ticketCents: 250_000,
  currency: 'BRL',
  period: 'MONTH',
  cycleDays: 30,
  rates: { reply: 10, meeting: 30, proposal: 50, won: 30 },
  icp: {
    categories: ['Advertising agency'],
    city: 'Sao Paulo',
    lat: -23.55,
    lng: -46.63,
    radiusKm: 20,
    exclude: ['Franchise'],
  },
  markdown: '# Offers\n- Social media management',
  ...overrides,
});

const dto = (overrides: Record<string, unknown> = {}) =>
  plainToInstance(SalesPlanDto, planBody(overrides));

describe('SalesService plans', () => {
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

  const actualOf = async (planId: string) =>
    (await service.plan(ctx.a.id, planId)).actual;

  it('createPlan stores rates and icp', async () => {
    const created = await service.createPlan(ctx.a.id, ctx.a.admin, dto());

    const row = await ctx.prisma.salesPlan.findUniqueOrThrow({
      where: { id: created.id },
    });
    expect(row.organizationId).toBe(ctx.a.id);
    expect(row.createdById).toBe(ctx.a.admin);
    expect(row.rates).toEqual({
      reply: 10,
      meeting: 30,
      proposal: 50,
      won: 30,
    });
    expect(row.icp).toMatchObject({
      categories: ['Advertising agency'],
      radiusKm: 20,
      exclude: ['Franchise'],
    });
    expect(created.rates.won).toBe(30);
    expect(created.icp.city).toBe('Sao Paulo');
    expect(created.actual).toEqual({
      contacts: 0,
      replies: 0,
      meetings: 0,
      proposals: 0,
      won: 0,
    });
    expect((await service.plans(ctx.a.id)).map((p) => p.id)).toContain(
      created.id
    );

    const updated = await service.updatePlan(
      ctx.a.id,
      created.id,
      dto({
        name: 'Renamed',
        rates: { reply: 20, meeting: 30, proposal: 50, won: 30 },
      })
    );
    expect(updated.name).toBe('Renamed');
    expect(updated.rates.reply).toBe(20);
  });

  it('rates of 0 are 400', async () => {
    const errors = await validate(
      dto({ rates: { reply: 0, meeting: 30, proposal: 50, won: 30 } })
    );
    expect(errors.map((error) => error.property)).toContain('rates');
    expect(await validate(dto())).toHaveLength(0);
  });

  it('actual counts a deal at MEETING as a contact, a reply and a meeting', async () => {
    const planId = await ctx.seedPlan(ctx.a.id, ctx.a.admin);
    await ctx.seedDeal(ctx.a.id, {
      planId,
      stage: 'MEETING',
      furthestStage: 'MEETING',
    });

    expect(await actualOf(planId)).toEqual({
      contacts: 1,
      replies: 1,
      meetings: 1,
      proposals: 0,
      won: 0,
    });
  });

  it('actual counts a LOST deal whose furthestStage was PROPOSAL as a proposal', async () => {
    const planId = await ctx.seedPlan(ctx.a.id, ctx.a.admin);
    await ctx.seedDeal(ctx.a.id, {
      planId,
      stage: 'LOST',
      furthestStage: 'PROPOSAL',
      lostReason: 'PRICE',
    });
    await ctx.seedDeal(ctx.a.id, {
      planId,
      stage: 'WON',
      furthestStage: 'WON',
    });

    expect(await actualOf(planId)).toEqual({
      contacts: 2,
      replies: 2,
      meetings: 2,
      proposals: 2,
      won: 1,
    });
  });

  it('actual ignores deals created before the period', async () => {
    const planId = await ctx.seedPlan(ctx.a.id, ctx.a.admin);
    await ctx.seedDeal(ctx.a.id, {
      planId,
      createdAt: new Date(
        Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1) - 1
      ),
    });
    await ctx.seedDeal(ctx.a.id, { planId });
    // win-back deals are not new business
    await ctx.seedDeal(ctx.a.id, { planId, pipeline: 'WIN_BACK' });

    expect((await actualOf(planId)).contacts).toBe(1);
  });

  it('actual of a QUARTER plan starts at the first day of the quarter', async () => {
    const planId = await ctx.seedPlan(ctx.a.id, ctx.a.admin);
    await ctx.prisma.salesPlan.update({
      where: { id: planId },
      data: { period: 'QUARTER' },
    });
    const now = new Date('2026-11-15T10:00:00Z');
    await ctx.seedDeal(ctx.a.id, {
      planId,
      createdAt: new Date('2026-10-01T00:00:00Z'),
    });
    await ctx.seedDeal(ctx.a.id, {
      planId,
      createdAt: new Date('2026-09-30T23:59:59Z'),
    });

    expect((await service.plan(ctx.a.id, planId, now)).actual.contacts).toBe(1);
  });

  it("deletePlan keeps the deal's planId", async () => {
    const planId = await ctx.seedPlan(ctx.a.id, ctx.a.admin);
    const dealId = await ctx.seedDeal(ctx.a.id, { planId });

    await service.deletePlan(ctx.a.id, planId);

    const deal = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id: dealId },
    });
    expect(deal.planId).toBe(planId);
    expect((await service.plans(ctx.a.id)).map((p) => p.id)).not.toContain(
      planId
    );
    expect(await status(service.plan(ctx.a.id, planId))).toBe(404);
    expect(await status(service.deletePlan(ctx.a.id, planId))).toBe(404);
    expect((await service.deal(ctx.a.id, dealId)).plan).toEqual({
      id: planId,
      name: 'Deleted plan',
    });
    expect(
      (await service.deals(ctx.a.id, { pipeline: 'NEW_BUSINESS' })).find(
        (view) => view.id === dealId
      )?.plan?.name
    ).toBe('Deleted plan');
  });

  it('plan of org B is 404 for org A', async () => {
    const planId = await ctx.seedPlan(ctx.b.id, ctx.b.admin);

    expect(await status(service.plan(ctx.a.id, planId))).toBe(404);
    expect(await status(service.updatePlan(ctx.a.id, planId, dto()))).toBe(404);
    expect(await status(service.deletePlan(ctx.a.id, planId))).toBe(404);
    expect(
      (await ctx.prisma.salesPlan.findUniqueOrThrow({ where: { id: planId } }))
        .deletedAt
    ).toBeNull();
  });
});
