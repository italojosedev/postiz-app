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
import { ModuleRef } from '@nestjs/core';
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
import { GmapsScraperProvider } from '@gitroom/nestjs-libraries/prospect-sources/gmaps/gmaps.scraper.provider';

const google = new GooglePlacesProvider();
const cnpj = new CnpjLookupProvider();
const scraper = new GmapsScraperProvider();
const manager = new ProspectSourceManager({
  get: (target: any) =>
    target === GooglePlacesProvider
      ? google
      : target === GmapsScraperProvider
      ? scraper
      : cnpj,
} as unknown as ModuleRef);

const start = vi.fn();
const temporal = {
  client: { getRawClient: () => ({ workflow: { start } }) },
} as unknown as TemporalService;

const CSV_HEADER =
  'title,place_id,category,address,website,phone,review_count,review_rating,latitude,longitude,status,emails';
const csv = (...rows: string[]) =>
  new Response([CSV_HEADER, ...rows].join('\n'), { status: 200 });
const json = (body: any, status = 200) =>
  new Response(JSON.stringify(body), { status });

describe('Free scraper source', () => {
  let ctx: SalesOrgs;
  let service: ProspectService;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'prospect-scraper-spec';
    ctx = await createSalesOrgs();
    service = new ProspectService(
      ctx.prospect,
      ctx.sales,
      manager,
      temporal,
      {} as IbgeDirectory
    );
  });

  beforeEach(() => {
    process.env.GMAPS_SCRAPER_URL = 'http://scraper.test';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    start.mockReset();
    delete process.env.GMAPS_SCRAPER_URL;
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const dto = (patch: object = {}) => ({
    text: 'padaria',
    city: 'Sao Paulo',
    limit: 20,
    confirm: 'use_scraper' as const,
    ...patch,
  });

  const newSearch = async (orgId: string, jobId?: string) =>
    (
      await ctx.prospect.createSearch(orgId, ctx.a.admin, {
        provider: 'gmaps-scraper',
        query: { text: 'padaria', city: 'Sao Paulo', limit: 20, jobId },
      })
    ).id;

  it('without GMAPS_SCRAPER_URL the scraper is not available', async () => {
    delete process.env.GMAPS_SCRAPER_URL;

    expect((await service.sources(ctx.a.id)).scraper).toEqual({
      available: false,
      on: false,
      optInAt: null,
      optInBy: null,
      maxRadiusKm: 100,
    });
    await expect(
      service.setScraper(ctx.a.id, ctx.a.admin, true)
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.startSearch(ctx.a.id, ctx.a.user, dto())
    ).rejects.toMatchObject({ status: 400 });
  });

  it('use_scraper without the opt-in is refused', async () => {
    await expect(
      service.startSearch(ctx.a.id, ctx.a.user, dto())
    ).rejects.toMatchObject({
      status: 400,
      message: 'Turn on the free scraper in Sources first',
    });
    expect(start).not.toHaveBeenCalled();
  });

  it('turning the scraper on stores who and when', async () => {
    await expect(
      service.setScraper(ctx.a.id, ctx.a.user, true)
    ).rejects.toMatchObject({ status: 403 });

    const before = Date.now();
    const view = await service.setScraper(ctx.a.id, ctx.a.admin, true);

    expect(view.scraper).toMatchObject({
      available: true,
      on: true,
      optInBy: 'Admin',
    });
    expect(new Date(view.scraper.optInAt!).getTime()).toBeGreaterThanOrEqual(
      before - 1000
    );
    const account = await ctx.prisma.prospectSourceAccount.findFirst({
      where: { organizationId: ctx.a.id, provider: 'gmaps-scraper' },
    });
    expect(account).toMatchObject({
      credentials: '',
      status: 'CONNECTED',
      scraperOptInById: ctx.a.admin,
    });

    const off = await service.setScraper(ctx.a.id, ctx.a.admin, false);
    expect(off.scraper.on).toBe(false);
    expect(
      (
        await ctx.prisma.prospectSourceAccount.findFirst({
          where: { organizationId: ctx.a.id, provider: 'gmaps-scraper' },
        })
      )?.deletedAt
    ).not.toBeNull();
  });

  it('use_scraper with no Google key starts the scraper workflow', async () => {
    start.mockResolvedValue({});
    await service.setScraper(ctx.b.id, ctx.b.admin, true);

    const { id } = (await service.startSearch(ctx.b.id, ctx.b.user, dto())) as {
      id: string;
    };

    const [name, options] = start.mock.calls[0];
    expect(name).toBe('salesScraperSearchWorkflow');
    expect(options).toMatchObject({
      workflowId: `sales_search_${id}`,
      args: [{ searchId: id }],
    });
    expect((await ctx.prospect.getSearch(ctx.b.id, id))?.provider).toBe(
      'gmaps-scraper'
    );
  });

  it('the CSV row maps place_id, phone, website, rating and emails', async () => {
    await service.setScraper(ctx.a.id, ctx.a.admin, true);
    const searchId = await newSearch(ctx.a.id);
    const spy = vi
      .spyOn(scraper, 'fetch')
      .mockResolvedValueOnce(json({ id: 'job-1' }))
      .mockResolvedValueOnce(json({ Status: 'working' }))
      .mockResolvedValueOnce(json({ Status: 'ok' }))
      .mockResolvedValueOnce(
        csv(
          'Padaria Central,ChIJ-1,Bakery,"Rua A, 1",https://padaria.test,+55 11 3000-0000,120,4.6,-23.55,-46.63,OPERATIONAL,"a@padaria.test,b@padaria.test"'
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    await service.startScraper({ searchId });
    expect(spy.mock.calls[0][0]).toBe('/api/v1/jobs');
    expect(JSON.parse(spy.mock.calls[0][1]!.body as string)).toMatchObject({
      keywords: ['padaria em Sao Paulo'],
      lang: 'pt',
      depth: 1,
      email: true,
    });
    expect(
      (await ctx.prospect.getSearch(ctx.a.id, searchId))?.query
    ).toMatchObject({ jobId: 'job-1' });

    expect(await service.checkScraper({ searchId })).toEqual({
      status: 'running',
    });
    expect(await service.checkScraper({ searchId })).toEqual({
      status: 'done',
    });

    const { candidateIds } = await service.collectScraper({ searchId });

    expect(candidateIds).toHaveLength(1);
    expect(spy.mock.calls[4]).toEqual([
      '/api/v1/jobs/job-1',
      { method: 'DELETE' },
    ]);
    const [candidate] = await ctx.prospect.candidates(
      ctx.a.id,
      searchId,
      'all'
    );
    expect(candidate.sourceRef).toBe('ChIJ-1');
    expect(candidate.raw).toMatchObject({
      name: 'Padaria Central',
      phone: '+55 11 3000-0000',
      website: 'https://padaria.test',
      rating: 4.6,
      reviewsCount: 120,
      categories: ['Bakery'],
      extra: { emails: ['a@padaria.test', 'b@padaria.test'] },
    });
  });

  it('a scraper result with the same place_id as a pipeline company is a duplicate', async () => {
    await service.setScraper(ctx.a.id, ctx.a.admin, true);
    const companyId = await ctx.seedCompany(ctx.a.id, {
      placeId: 'ChIJ-in-pipeline',
    });
    const dealId = await ctx.seedDeal(ctx.a.id, {
      companyId,
      stage: 'MEETING',
    });
    const searchId = await newSearch(ctx.a.id, 'job-2');
    vi.spyOn(scraper, 'fetch')
      .mockResolvedValueOnce(
        csv(
          'Padaria Velha,ChIJ-in-pipeline,Bakery,Rua B,,+55 11 3111-0000,10,4.2,-23.5,-46.6,OPERATIONAL,x@velha.test'
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    const { candidateIds } = await service.collectScraper({ searchId });
    await service.enrichCandidate({ candidateId: candidateIds[0] });

    const candidate = await ctx.prospect.getCandidate(candidateIds[0]);
    expect(candidate?.duplicateOfDealId).toBe(dealId);
    expect(candidate?.companyId).toBe(companyId);
    // the e-mail the scraper found fills the company's
    expect((candidate?.raw as any).email).toBe('x@velha.test');
  });

  it('a search runs start, check, collect and enrich while the opt-in is on, and stops when it is turned off', async () => {
    await service.setScraper(ctx.a.id, ctx.a.admin, true);
    const searchId = await newSearch(ctx.a.id);
    vi.spyOn(scraper, 'fetch')
      .mockResolvedValueOnce(json({ id: 'job-4' }))
      .mockResolvedValueOnce(json({ Status: 'ok' }))
      .mockResolvedValueOnce(
        csv(
          'Padaria Nova,ChIJ-new,Bakery,Rua C,,,5,4.0,-23.5,-46.6,OPERATIONAL,'
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(json({ Status: 'ok' }));

    await service.startScraper({ searchId });
    await service.checkScraper({ searchId });
    const { candidateIds } = await service.collectScraper({ searchId });
    await service.enrichCandidate({ candidateId: candidateIds[0] });
    expect(
      (await ctx.prospect.getCandidate(candidateIds[0]))?.fitScore
    ).toBeDefined();

    await service.setScraper(ctx.a.id, ctx.a.admin, false);
    await expect(service.checkScraper({ searchId })).rejects.toThrow(
      'The source of this search is not connected'
    );
    expect((await ctx.prospect.getSearch(ctx.a.id, searchId))?.status).toBe(
      'FAILED'
    );
  });

  it('a failed job fails the search with its reason', async () => {
    await service.setScraper(ctx.a.id, ctx.a.admin, true);
    const searchId = await newSearch(ctx.a.id, 'job-3');
    vi.spyOn(scraper, 'fetch').mockResolvedValueOnce(
      json({ Status: 'failed' })
    );

    await expect(service.checkScraper({ searchId })).rejects.toThrow(
      'The scraper did not finish'
    );

    const search = await ctx.prospect.getSearch(ctx.a.id, searchId);
    expect(search).toMatchObject({
      status: 'FAILED',
      failure: 'The scraper did not finish',
    });
  });
});
