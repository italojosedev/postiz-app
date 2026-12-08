import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ModuleRef } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { TemporalService } from 'nestjs-temporal-core';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { GooglePlacesProvider } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';

const google = new GooglePlacesProvider();
const cnpj = new CnpjLookupProvider();
const manager = new ProspectSourceManager({
  get: (target: any) => (target === GooglePlacesProvider ? google : cnpj),
} as unknown as ModuleRef);

let counter = 0;
const unique = () => `${Date.now()}${++counter}`;

describe('ProspectService review', () => {
  let ctx: SalesOrgs;
  let service: ProspectService;

  beforeAll(async () => {
    ctx = await createSalesOrgs();
    service = new ProspectService(
      ctx.prospect,
      ctx.sales,
      manager,
      {} as unknown as TemporalService,
      {} as IbgeDirectory
    );
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const newSearch = async (
    orgId: string,
    options: { provider?: string; planId?: string; query?: object } = {}
  ) =>
    (
      await ctx.prospect.createSearch(orgId, ctx.a.admin, {
        planId: options.planId,
        provider: options.provider ?? 'google',
        query: { text: 'padaria', limit: 20, ...options.query },
      })
    ).id;

  const newCandidate = async (
    orgId: string,
    searchId: string,
    raw: object = {},
    patch: Prisma.ProspectCandidateUncheckedUpdateInput = {}
  ) => {
    const ref = `place-${unique()}`;
    const [id] = await ctx.prospect.createCandidates(orgId, searchId, [
      {
        sourceRef: ref,
        raw: {
          sourceRef: ref,
          name: 'Padaria Central',
          address: 'Rua A, 1',
          city: 'Sao Paulo',
          categories: ['bakery'],
          extra: {},
          ...raw,
        },
      },
    ]);
    await ctx.prospect.updateCandidate(id, {
      fitScore: 40,
      fitParts: {
        parts: [{ key: 'no_website', points: 20 }],
        disqualified: null,
      },
      ...patch,
    });
    return { id, ref };
  };

  const dealOf = async (companyId: string) => {
    const full = await ctx.sales.getCompany(ctx.a.id, companyId);
    return {
      full: full!,
      deal: await ctx.sales.getDeal(ctx.a.id, full!.deals[0].id),
    };
  };

  it('accept creates company, contact and a NEW deal owned by the reviewer', async () => {
    const search = await newSearch(ctx.a.id);
    const { id, ref } = await newCandidate(ctx.a.id, search, {
      phone: '(11) 98765-4321',
      email: 'Owner@Padaria.com.br',
      website: 'https://www.padaria.com.br',
    });

    const result = await service.accept(ctx.a.id, ctx.a.user, { ids: [id] });

    expect(result).toEqual({ accepted: [id], skipped: [] });
    const company = await ctx.sales.findCompany(ctx.a.id, { placeId: ref });
    expect(company).toMatchObject({
      name: 'Padaria Central',
      source: 'google',
      sourceRef: ref,
      legalBasis: 'LEGITIMATE_INTEREST',
      phoneKey: '5511987654321',
      domainKey: 'padaria.com.br',
    });
    const { full, deal } = await dealOf(company!.id);
    expect(full.contacts).toHaveLength(1);
    expect(full.contacts[0]).toMatchObject({
      email: 'Owner@Padaria.com.br',
      emailKey: 'owner@padaria.com.br',
      phoneKey: '5511987654321',
    });
    expect(full.deals).toHaveLength(1);
    expect(deal).toMatchObject({
      pipeline: 'NEW_BUSINESS',
      stage: 'NEW',
      ownerId: ctx.a.user,
      fitScore: 40,
      fitParts: {
        parts: [{ key: 'no_website', points: 20 }],
        disqualified: null,
      },
    });
    expect(deal!.activities.map((a) => a.kind)).toEqual(['CREATED']);
    expect(deal!.activities[0].byId).toBe(ctx.a.user);
    const [row] = await ctx.prospect.candidates(ctx.a.id, search, 'all');
    expect(row).toMatchObject({ review: 'ACCEPTED', reviewedById: ctx.a.user });
  });

  it('accept of a duplicate links the existing company and creates no second company', async () => {
    const existing = await ctx.seedCompany(ctx.a.id, {
      phoneKey: '5511911112222',
    });
    const search = await newSearch(ctx.a.id);
    const { id } = await newCandidate(ctx.a.id, search, {
      phone: '11 91111-2222',
    });

    await service.accept(ctx.a.id, ctx.a.user, { ids: [id] });

    const full = await ctx.sales.getCompany(ctx.a.id, existing);
    expect(full!.deals).toHaveLength(1);
    expect(
      await ctx.prisma.salesCompany.count({
        where: { organizationId: ctx.a.id, phoneKey: '5511911112222' },
      })
    ).toBe(1);
  });

  it('two concurrent accepts of the same id create one deal', async () => {
    const search = await newSearch(ctx.a.id);
    const { id, ref } = await newCandidate(ctx.a.id, search);

    const results = await Promise.all([
      service.accept(ctx.a.id, ctx.a.user, { ids: [id] }),
      service.accept(ctx.a.id, ctx.a.admin, { ids: [id] }),
    ]);

    expect(results.flatMap((r) => r.accepted)).toEqual([id]);
    expect(results.flatMap((r) => r.skipped)).toEqual([id]);
    const company = await ctx.sales.findCompany(ctx.a.id, { placeId: ref });
    expect(
      await ctx.prisma.salesDeal.count({
        where: { organizationId: ctx.a.id, companyId: company!.id },
      })
    ).toBe(1);
    expect(
      await ctx.prisma.salesActivity.count({
        where: { organizationId: ctx.a.id, deal: { companyId: company!.id } },
      })
    ).toBe(1);
  });

  it("accept with a planId stores the plan's Fit on the deal", async () => {
    const planId = await ctx.seedPlan(ctx.a.id, ctx.a.admin);
    await ctx.prisma.salesPlan.update({
      where: { id: planId },
      data: { icp: { categories: ['bakery'], exclude: [] } },
    });
    const search = await newSearch(ctx.a.id);
    const { id, ref } = await newCandidate(
      ctx.a.id,
      search,
      {
        signals: {
          noWebsite: false,
          siteDown: false,
          notHttps: false,
          rating: 4.8,
          reviewsCount: 120,
          openedMonthsAgo: null,
          hasPhone: false,
          hasEmail: false,
        },
      },
      { fitScore: 0 }
    );

    await service.accept(ctx.a.id, ctx.a.user, { ids: [id], planId });

    const company = await ctx.sales.findCompany(ctx.a.id, { placeId: ref });
    const { deal } = await dealOf(company!.id);
    expect(deal).toMatchObject({ planId, fitScore: 20 });
    expect((deal!.fitParts as any).parts).toContainEqual({
      key: 'icp_category',
      points: 20,
    });
  });

  it('accept with a plan of another organization is 404 and claims nothing', async () => {
    const planId = await ctx.seedPlan(ctx.b.id, ctx.b.admin);
    const search = await newSearch(ctx.a.id);
    const { id } = await newCandidate(ctx.a.id, search);

    await expect(
      service.accept(ctx.a.id, ctx.a.user, { ids: [id], planId })
    ).rejects.toMatchObject({ status: 404 });
    const row = await ctx.prisma.prospectCandidate.findUnique({
      where: { id },
    });
    expect(row!.review).toBe('PENDING');
  });

  it('accept of a csv candidate stores source csv, the origin as sourceRef and the import legal basis', async () => {
    const search = await newSearch(ctx.a.id, {
      provider: 'csv',
      query: { origin: 'Feira Sebrae 2026', legalBasis: 'CONSENT' },
    });
    const { id } = await newCandidate(ctx.a.id, search, {
      email: 'dono@loja.com.br',
    });

    await service.accept(ctx.a.id, ctx.a.user, { ids: [id] });

    const company = await ctx.prisma.salesCompany.findFirst({
      where: {
        organizationId: ctx.a.id,
        source: 'csv',
        sourceRef: 'Feira Sebrae 2026',
      },
    });
    expect(company).toMatchObject({ legalBasis: 'CONSENT', placeId: null });
  });

  it('a failing candidate is offered again and the rest of the batch is accepted', async () => {
    const search = await newSearch(ctx.a.id);
    const one = await newCandidate(ctx.a.id, search);
    const two = await newCandidate(ctx.a.id, search);
    const three = await newCandidate(ctx.a.id, search);
    const create = ctx.sales.createCompany.bind(ctx.sales);
    vi.spyOn(ctx.sales, 'createCompany').mockImplementation((org, data) => {
      if (data.sourceRef === two.ref) {
        throw new Error('boom');
      }
      return create(org, data);
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await service.accept(ctx.a.id, ctx.a.user, {
      ids: [one.id, two.id, three.id],
    });
    vi.restoreAllMocks();

    expect(result).toEqual({ accepted: [one.id, three.id], skipped: [two.id] });
    const rows = await ctx.prisma.prospectCandidate.findMany({
      where: { id: { in: [one.id, two.id, three.id] } },
    });
    expect(rows.find((r) => r.id === two.id)!.review).toBe('PENDING');
    for (const { ref } of [one, three]) {
      const company = await ctx.sales.findCompany(ctx.a.id, { placeId: ref });
      expect((await dealOf(company!.id)).full.deals).toHaveLength(1);
    }
  });

  it('discard records who and the reason', async () => {
    const search = await newSearch(ctx.a.id);
    const { id } = await newCandidate(ctx.a.id, search);

    const result = await service.discard(ctx.a.id, ctx.a.user, {
      ids: [id],
      reason: 'Not our kind of shop',
    });

    expect(result).toEqual({ discarded: [id] });
    const row = await ctx.prisma.prospectCandidate.findUnique({
      where: { id },
    });
    expect(row).toMatchObject({
      review: 'DISCARDED',
      reviewedById: ctx.a.user,
    });
    expect((row!.raw as any).discardReason).toBe('Not our kind of shop');
    expect(await service.discard(ctx.a.id, ctx.a.user, { ids: [id] })).toEqual({
      discarded: [],
    });
  });

  it("candidates of org B's search are 404 for org A", async () => {
    const search = await newSearch(ctx.b.id);
    const { id } = await newCandidate(ctx.b.id, search);

    await expect(
      service.candidates(ctx.a.id, search, 'all')
    ).rejects.toMatchObject({ status: 404 });
    expect(await service.accept(ctx.a.id, ctx.a.user, { ids: [id] })).toEqual({
      accepted: [],
      skipped: [id],
    });
    expect(await service.discard(ctx.a.id, ctx.a.user, { ids: [id] })).toEqual({
      discarded: [],
    });
    const row = await ctx.prisma.prospectCandidate.findUnique({
      where: { id },
    });
    expect(row!.review).toBe('PENDING');
  });

  it('a suppressed e-mail is not stored as a contact', async () => {
    await ctx.sales.addSuppression(ctx.a.id, {
      kind: 'EMAIL',
      valueHash: service.hashKey('EMAIL', 'no@thanks.com.br'),
      valueHint: 'n***@thanks.com.br',
      reason: 'opt-out',
    });
    const search = await newSearch(ctx.a.id);
    const { id, ref } = await newCandidate(ctx.a.id, search, {
      email: 'No@Thanks.com.br',
      phone: '11 93333-4444',
    });

    await service.accept(ctx.a.id, ctx.a.user, { ids: [id] });

    const company = await ctx.sales.findCompany(ctx.a.id, { placeId: ref });
    const { full } = await dealOf(company!.id);
    expect(full.deals).toHaveLength(1);
    expect(full.contacts).toHaveLength(1);
    expect(full.contacts[0].email).toBeNull();
    expect(full.contacts[0].phoneKey).toBe('5511933334444');
  });

  it('candidates lists the not disqualified first and reads a missing Fit as empty', async () => {
    const search = await newSearch(ctx.a.id);
    const closed = await newCandidate(
      ctx.a.id,
      search,
      {},
      { fitScore: 0, fitParts: { parts: [], disqualified: 'closed' } }
    );
    const failed = await newCandidate(
      ctx.a.id,
      search,
      {},
      { fitScore: 12, fitParts: Prisma.DbNull }
    );
    const good = await newCandidate(ctx.a.id, search, {}, { fitScore: 55 });

    const views = await service.candidates(ctx.a.id, search, 'pending');

    expect(views.map((v) => v.id)).toEqual([good.id, failed.id, closed.id]);
    expect(views[1]).toMatchObject({
      fitParts: [],
      disqualified: null,
      fitScore: 12,
    });
    expect(views[2].disqualified).toBe('closed');
    expect(views[0].source).toBe('google');
  });

  it('candidates never show the phone, e-mail or contact name the source gave', async () => {
    const search = await newSearch(ctx.a.id);
    await newCandidate(ctx.a.id, search, {
      phone: '(11) 98765-4321',
      email: 'owner@padaria.com.br',
      contactName: 'Rita',
    });

    const [view] = await service.candidates(ctx.a.id, search, 'all');

    expect(view).not.toHaveProperty('phone');
    expect(view).not.toHaveProperty('email');
    expect(view).not.toHaveProperty('contactName');
    expect(JSON.stringify(view)).not.toContain('Rita');
  });

  it('accept links the candidate to the company it made', async () => {
    const search = await newSearch(ctx.a.id);
    const { id, ref } = await newCandidate(ctx.a.id, search);

    await service.accept(ctx.a.id, ctx.a.user, { ids: [id] });

    const company = await ctx.sales.findCompany(ctx.a.id, { placeId: ref });
    expect((await ctx.prospect.getCandidate(id))!.companyId).toBe(company!.id);
  });

  it('accepting a place whose company was deleted creates a new company', async () => {
    const search = await newSearch(ctx.a.id);
    const { id, ref } = await newCandidate(ctx.a.id, search);
    const deleted = await ctx.seedCompany(ctx.a.id, { placeId: ref });
    await ctx.sales.softDeleteCompany(ctx.a.id, deleted);

    const result = await service.accept(ctx.a.id, ctx.a.user, { ids: [id] });

    expect(result).toEqual({ accepted: [id], skipped: [] });
    const company = await ctx.sales.findCompany(ctx.a.id, { placeId: ref });
    expect(company!.id).not.toBe(deleted);
  });

  it('accept of a csv candidate carries the role to the contact', async () => {
    const search = await newSearch(ctx.a.id, {
      provider: 'csv',
      query: { origin: `Feira ${unique()}`, legalBasis: 'CONSENT' },
    });
    const { id } = await newCandidate(ctx.a.id, search, {
      email: `dona-${unique()}@loja.com.br`,
      contactName: 'Clara',
      extra: { role: 'Owner' },
    });

    await service.accept(ctx.a.id, ctx.a.user, { ids: [id] });

    const contact = await ctx.prisma.salesContact.findFirst({
      where: { organizationId: ctx.a.id, name: 'Clara' },
      orderBy: { createdAt: 'desc' },
    });
    expect(contact).toMatchObject({ name: 'Clara', role: 'Owner' });
  });
});
