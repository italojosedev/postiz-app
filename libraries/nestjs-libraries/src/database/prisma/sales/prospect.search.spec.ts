import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { fetch as undiciFetch } from 'undici';
import dayjs from 'dayjs';
import { ModuleRef } from '@nestjs/core';
import { HttpException } from '@nestjs/common';
import { SalesPlan } from '@prisma/client';
import { TemporalService } from 'nestjs-temporal-core';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import {
  CompanySignals,
  FIT_POINTS,
  ProspectService,
  SHARED_HOSTS,
  WEBSITE_MAX_BYTES,
} from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { GooglePlacesProvider } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';
import {
  ProspectSourceError,
  RawCandidate,
} from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';
import { ApplicationFailure } from '@temporalio/common';

// ::1 plays a public host, so a real redirect hop to 127.0.0.1 can be served
// locally and the guard has to refuse that hop, not the first request
vi.mock(
  '@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator',
  async (original) => {
    const actual = (await original()) as any;
    return {
      ...actual,
      isBlockedIp: (ip: string) =>
        ip === '::1' ? false : actual.isBlockedIp(ip),
    };
  }
);

const google = new GooglePlacesProvider();
const cnpj = new CnpjLookupProvider();
const manager = new ProspectSourceManager({
  get: (target: any) => (target === GooglePlacesProvider ? google : cnpj),
} as unknown as ModuleRef);

const start = vi.fn();
const temporal = {
  client: { getRawClient: () => ({ workflow: { start } }) },
} as unknown as TemporalService;

const month = dayjs().format('YYYY-MM');

const json = (body: any, status = 200) =>
  new Response(JSON.stringify(body), { status });
const html = (body: string) =>
  new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });

const raw = (overrides: Partial<RawCandidate> = {}): RawCandidate => ({
  sourceRef: 'place',
  name: 'Padaria Central',
  address: 'Rua A, 1',
  city: 'Sao Paulo',
  lat: -23.55,
  lng: -46.63,
  categories: ['bakery'],
  businessStatus: 'OPERATIONAL',
  extra: {},
  ...overrides,
});

const signals = (overrides: Partial<CompanySignals> = {}): CompanySignals => ({
  noWebsite: false,
  siteDown: false,
  notHttps: false,
  rating: 4.8,
  reviewsCount: 120,
  openedMonthsAgo: null,
  hasPhone: false,
  hasEmail: false,
  ...overrides,
});

const pointsOf = (parts: { key: string; points: number }[], key: string) =>
  parts.find((p) => p.key === key)?.points;

describe('ProspectService search', () => {
  let ctx: SalesOrgs;
  let service: ProspectService;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'prospect-search-spec';
    ctx = await createSalesOrgs();
    service = new ProspectService(
      ctx.prospect,
      ctx.sales,
      manager,
      temporal,
      {} as IbgeDirectory
    );
    for (const org of [ctx.a.id, ctx.b.id]) {
      await ctx.prospect.saveAccount(
        org,
        'google',
        AuthService.fixedEncryption('AIza-search-key'),
        'CONNECTED'
      );
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    start.mockReset();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const usedOf = async (orgId: string, sku: string) =>
    (await ctx.prospect.usage(orgId, month))
      .filter((u) => u.sku === sku)
      .reduce((sum, u) => sum + u.count, 0);

  const newSearch = async (orgId: string, planId?: string) =>
    (
      await ctx.prospect.createSearch(orgId, ctx.a.admin, {
        planId,
        provider: 'google',
        query: { text: 'padaria', city: 'Sao Paulo', limit: 20 },
      })
    ).id;

  describe('Starting a search', () => {
    const dto = (patch: object = {}) => ({
      text: 'padaria',
      city: 'Sao Paulo',
      limit: 20,
      ...patch,
    });

    it('startSearch over the free cap without confirm returns PASSES_FREE and creates no search', async () => {
      await ctx.prospect.addUsage(ctx.b.id, 'google', month, [
        { sku: 'PLACE_DETAILS_ENTERPRISE', count: 990 },
      ]);
      const before = (await ctx.prospect.listSearches(ctx.b.id)).length;

      const result = await service.startSearch(ctx.b.id, ctx.b.user, dto());

      expect(result).toMatchObject({ ok: false, reason: 'PASSES_FREE' });
      expect((result as any).estimate.passesFree).toBe(true);
      expect((await ctx.prospect.listSearches(ctx.b.id)).length).toBe(before);
      expect(start).not.toHaveBeenCalled();
    });

    it('startSearch with continue_on_key over the hard limit returns HARD_LIMIT', async () => {
      // 990 of the 1000 Enterprise calls are used, the hard limit is the cap
      const result = await service.startSearch(
        ctx.b.id,
        ctx.b.user,
        dto({ confirm: 'continue_on_key' })
      );

      expect(result).toMatchObject({ ok: false, reason: 'HARD_LIMIT' });
      expect(start).not.toHaveBeenCalled();
    });

    it('startSearch starts the workflow with id sales_search_{id}', async () => {
      start.mockResolvedValue({});

      const result = (await service.startSearch(
        ctx.a.id,
        ctx.a.user,
        dto({ limit: 5 })
      )) as { id: string };

      expect(result.id).toBeTruthy();
      expect(start).toHaveBeenCalledTimes(1);
      const [name, options] = start.mock.calls[0];
      expect(name).toBe('salesProspectSearchWorkflow');
      expect(options).toMatchObject({
        workflowId: `sales_search_${result.id}`,
        taskQueue: 'main',
        args: [{ searchId: result.id }],
      });
      expect(options.typedSearchAttributes).toBeDefined();

      const search = await ctx.prospect.getSearch(ctx.a.id, result.id);
      expect(search).toMatchObject({
        status: 'RUNNING',
        provider: 'google',
        createdById: ctx.a.user,
      });
      expect(search?.query).toMatchObject({ text: 'padaria', limit: 5 });
    });

    it('startSearch marks FAILED and throws 503 when Temporal is down', async () => {
      start.mockRejectedValue(new Error('connect ECONNREFUSED'));
      const log = vi
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);

      const error = await service
        .startSearch(ctx.a.id, ctx.a.user, dto({ limit: 5 }))
        .catch((err) => err);

      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(503);
      const [latest] = await ctx.prospect.listSearches(ctx.a.id, 1);
      expect(latest).toMatchObject({
        status: 'FAILED',
        failure: 'Could not start the search',
      });
      // the reason Temporal refused is for the logs only
      expect(log).toHaveBeenCalledTimes(1);
      expect(latest.finishedAt).toBeTruthy();
    });
  });

  describe('Search and enrichment', () => {
    it('runSearch skips a place discarded in an earlier search', async () => {
      const earlier = await newSearch(ctx.a.id);
      const [old] = await ctx.prospect.createCandidates(ctx.a.id, earlier, [
        {
          sourceRef: 'p-discarded',
          raw: raw({ sourceRef: 'p-discarded' }) as any,
        },
      ]);
      await ctx.prospect.review(ctx.a.id, [old], 'DISCARDED', ctx.a.user);

      const searchId = await newSearch(ctx.a.id);
      const spy = vi.spyOn(google, 'search').mockResolvedValue({
        candidates: [
          raw({ sourceRef: 'p-discarded' }),
          raw({ sourceRef: 'p-new', name: 'Padaria Nova' }),
        ],
        usage: [{ sku: 'TEXT_SEARCH_PRO', count: 1 }],
      });
      const textBefore = await usedOf(ctx.a.id, 'TEXT_SEARCH_PRO');

      const { candidateIds } = await service.runSearch({ searchId });

      expect(spy).toHaveBeenCalledWith(
        'AIza-search-key',
        expect.objectContaining({ text: 'padaria', limit: 20 })
      );
      expect(candidateIds).toHaveLength(1);
      const created = await ctx.prospect.candidates(ctx.a.id, searchId, 'all');
      expect(created.map((c) => c.sourceRef)).toEqual(['p-new']);
      expect((created[0].raw as any).name).toBe('Padaria Nova');
      expect(await usedOf(ctx.a.id, 'TEXT_SEARCH_PRO')).toBe(textBefore + 1);
      expect((await ctx.prospect.getSearch(ctx.a.id, searchId))?.found).toBe(1);
    });

    it("runSearch with Google answering 429 on page 2 records one TEXT_SEARCH_PRO and fails the search with Google's message", async () => {
      const searchId = await newSearch(ctx.a.id);
      const message =
        "Quota exceeded for quota metric 'SearchTextRequest' and limit 'SearchTextRequest per minute'";
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          json({
            places: [{ id: 'q1', displayName: { text: 'Q1' } }],
            nextPageToken: 'next',
          })
        )
        .mockResolvedValueOnce(
          json(
            { error: { code: 429, message, status: 'RESOURCE_EXHAUSTED' } },
            429
          )
        );
      const textBefore = await usedOf(ctx.a.id, 'TEXT_SEARCH_PRO');

      await expect(service.runSearch({ searchId })).rejects.toThrow(message);

      expect(await usedOf(ctx.a.id, 'TEXT_SEARCH_PRO')).toBe(textBefore + 1);
      expect(await ctx.prospect.getSearch(ctx.a.id, searchId)).toMatchObject({
        status: 'FAILED',
        failure: message,
      });
      expect(
        await ctx.prospect.candidates(ctx.a.id, searchId, 'all')
      ).toHaveLength(0);
    });

    it('enrichCandidate finds the CNPJ in the homepage and fills legalName and openedAt', async () => {
      const searchId = await newSearch(ctx.a.id);
      const [candidateId] = await ctx.prospect.createCandidates(
        ctx.a.id,
        searchId,
        [{ sourceRef: 'p-cnpj', raw: raw({ sourceRef: 'p-cnpj' }) as any }]
      );
      vi.spyOn(google, 'details').mockResolvedValue({
        candidates: [
          {
            ...raw({ sourceRef: 'p-cnpj', name: '', address: '', city: '' }),
            categories: [],
            phone: '(11) 98765-4321',
            website: 'https://padaria-central.example/',
            rating: 4.6,
            reviewsCount: 80,
          },
        ],
        usage: [{ sku: 'PLACE_DETAILS_ENTERPRISE', count: 1 }],
      });
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(
          html('<footer>Padaria Central - CNPJ: 11.222.333/0001-81</footer>')
        );
      const opened = dayjs().subtract(3, 'month').format('YYYY-MM-DD');
      const lookup = vi.spyOn(cnpj, 'lookupCnpj').mockResolvedValue({
        legalName: 'PADARIA CENTRAL LTDA',
        cnae: '1091101',
        openedAt: opened,
        email: 'Contato@Padaria-Central.example',
        city: 'SAO PAULO',
      });
      const detailsBefore = await usedOf(ctx.a.id, 'PLACE_DETAILS_ENTERPRISE');

      await service.enrichCandidate({ candidateId });

      expect(fetchSpy.mock.calls[0][0]).toBe(
        'https://padaria-central.example/'
      );
      expect(lookup).toHaveBeenCalledWith('11222333000181');
      const candidate = await ctx.prospect.getCandidate(candidateId);
      const stored = candidate!.raw as any;
      expect(stored).toMatchObject({
        name: 'Padaria Central',
        city: 'Sao Paulo',
        phone: '(11) 98765-4321',
        website: 'https://padaria-central.example/',
        cnpj: '11222333000181',
        legalName: 'PADARIA CENTRAL LTDA',
        openedAt: opened,
        email: 'Contato@Padaria-Central.example',
      });
      expect(stored.signals).toMatchObject({
        noWebsite: false,
        siteDown: false,
        notHttps: false,
        openedMonthsAgo: 3,
        hasPhone: true,
        hasEmail: true,
      });
      const fit = candidate!.fitParts as any;
      expect(pointsOf(fit.parts, 'new_company')).toBe(FIT_POINTS.new_company);
      expect(fit.disqualified).toBeNull();
      // new_company 10 + has_phone 5 + has_email 10
      expect(candidate!.fitScore).toBe(25);
      expect(candidate!.duplicateOfDealId).toBeNull();
      expect(await usedOf(ctx.a.id, 'PLACE_DETAILS_ENTERPRISE')).toBe(
        detailsBefore + 1
      );
    });

    it('enrichCandidate marks a place already in the pipeline as duplicateOfDealId', async () => {
      const companyId = await ctx.seedCompany(ctx.a.id, {
        placeId: 'p-in-pipeline',
      });
      const dealId = await ctx.seedDeal(ctx.a.id, {
        companyId,
        stage: 'MEETING',
      });
      const searchId = await newSearch(ctx.a.id);
      const [candidateId] = await ctx.prospect.createCandidates(
        ctx.a.id,
        searchId,
        [
          {
            sourceRef: 'p-in-pipeline',
            raw: raw({ sourceRef: 'p-in-pipeline' }) as any,
          },
        ]
      );
      vi.spyOn(google, 'details').mockResolvedValue({
        candidates: [
          raw({ sourceRef: 'p-in-pipeline', name: '', categories: [] }),
        ],
        usage: [{ sku: 'PLACE_DETAILS_ENTERPRISE', count: 1 }],
      });

      await service.enrichCandidate({ candidateId });

      const candidate = await ctx.prospect.getCandidate(candidateId);
      expect(candidate?.duplicateOfDealId).toBe(dealId);
      expect(candidate?.companyId).toBe(companyId);
      expect((candidate?.raw as any).signals.noWebsite).toBe(true);
    });

    // One enrichment whose details answer `website`; fetch must stay unused
    const enrichWithWebsite = async (sourceRef: string, website: string) => {
      const searchId = await newSearch(ctx.a.id);
      const [candidateId] = await ctx.prospect.createCandidates(
        ctx.a.id,
        searchId,
        [{ sourceRef, raw: raw({ sourceRef }) as any }]
      );
      vi.spyOn(google, 'details').mockResolvedValue({
        candidates: [
          {
            ...raw({ sourceRef, name: '', categories: [] }),
            website,
            rating: 4.8,
            reviewsCount: 120,
          },
        ],
        usage: [{ sku: 'PLACE_DETAILS_ENTERPRISE', count: 1 }],
      });
      await service.enrichCandidate({ candidateId });
      return (await ctx.prospect.getCandidate(candidateId))!;
    };

    it('two candidates with instagram.com/padaria-a and instagram.com/padaria-b are not duplicates', async () => {
      // a company stored with the shared host as its domain, in a live deal
      const companyId = await ctx.seedCompany(ctx.a.id, {
        website: 'https://instagram.com/padaria-a',
        domainKey: 'instagram.com',
      });
      await ctx.seedDeal(ctx.a.id, { companyId, stage: 'NEW' });
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      const candidate = await enrichWithWebsite(
        'p-insta-b',
        'https://www.instagram.com/padaria-b'
      );

      expect(candidate.duplicateOfDealId).toBeNull();
      expect(candidate.companyId).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect((candidate.raw as any).website).toBe(
        'https://www.instagram.com/padaria-b'
      );
      expect((candidate.raw as any).signals).toMatchObject({
        noWebsite: true,
        siteDown: false,
        notHttps: false,
      });
    });

    it('a website on wa.me scores no_website', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      const candidate = await enrichWithWebsite(
        'p-wa-me',
        'https://wa.me/5511987654321'
      );

      const fit = candidate.fitParts as any;
      expect(pointsOf(fit.parts, 'no_website')).toBe(FIT_POINTS.no_website);
      expect(pointsOf(fit.parts, 'site_down')).toBe(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("Google refusing the details (billing off) fails the search with Google's reason, counts what was spent and is not retried", async () => {
      const searchId = await newSearch(ctx.a.id);
      const [first, second] = await ctx.prospect.createCandidates(
        ctx.a.id,
        searchId,
        ['p-billing-1', 'p-billing-2'].map((sourceRef) => ({
          sourceRef,
          raw: raw({ sourceRef }) as any,
        }))
      );
      const message =
        'This API method requires billing to be enabled. Please enable billing on project #1';
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          json({ id: 'p-billing-1', nationalPhoneNumber: '(11) 3333-4444' })
        )
        .mockResolvedValueOnce(
          json(
            { error: { code: 403, message, status: 'PERMISSION_DENIED' } },
            403
          )
        );
      const detailsBefore = await usedOf(ctx.a.id, 'PLACE_DETAILS_ENTERPRISE');

      // the first place answers, the second one hits the billing stop
      await service.enrichCandidate({ candidateId: first });
      const failure = await service
        .enrichCandidate({ candidateId: second })
        .catch((err) => err);

      expect(failure).toBeInstanceOf(ApplicationFailure);
      expect(failure).toMatchObject({
        message,
        type: 'prospect_search_stop',
        nonRetryable: true,
      });
      expect(await ctx.prospect.getSearch(ctx.a.id, searchId)).toMatchObject({
        status: 'FAILED',
        failure: message,
      });
      expect(await usedOf(ctx.a.id, 'PLACE_DETAILS_ENTERPRISE')).toBe(
        detailsBefore + 1
      );
      // the workflow's finish step can no longer turn it into DONE
      await service.finishSearch({ searchId });
      expect((await ctx.prospect.getSearch(ctx.a.id, searchId))?.status).toBe(
        'FAILED'
      );
    });

    it('Google details answering 429 throws a ProspectSourceError with its message and the calls made', async () => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(json({ id: 'ok-1' }))
        .mockResolvedValueOnce(
          json({ error: { code: 429, message: 'Quota exceeded' } }, 429)
        );

      const failure = await google
        .details('AIza', ['ok-1', 'quota-2'])
        .catch((err) => err);

      expect(failure).toBeInstanceOf(ProspectSourceError);
      expect(failure.message).toBe('Quota exceeded');
      expect(failure.usage).toEqual([
        { sku: 'PLACE_DETAILS_ENTERPRISE', count: 1 },
      ]);
    });
  });

  describe('Fit', () => {
    const plan = {
      icp: {
        categories: ['Bakery'],
        lat: -23.55,
        lng: -46.63,
        radiusKm: 5,
        exclude: ['gas_station'],
      },
    } as unknown as SalesPlan;
    const ctxNone = { customer: false, suppressed: false };

    it('fitFor without a plan gives 0 for icp rows and sums no_website 20 + low_rating 15 + has_phone 5 = 40', () => {
      const fit = service.fitFor(
        {
          ...raw({ rating: 3.5, reviewsCount: 40, phone: '11 98765-4321' }),
          signals: signals({
            noWebsite: true,
            rating: 3.5,
            reviewsCount: 40,
            hasPhone: true,
          }),
        },
        null,
        ctxNone
      );

      expect(fit.score).toBe(40);
      expect(fit.disqualified).toBeNull();
      expect(pointsOf(fit.parts, 'no_website')).toBe(20);
      expect(pointsOf(fit.parts, 'low_rating')).toBe(15);
      expect(pointsOf(fit.parts, 'has_phone')).toBe(5);
      expect(pointsOf(fit.parts, 'icp_category')).toBe(0);
      expect(pointsOf(fit.parts, 'in_radius')).toBe(0);
    });

    it('fitFor with a plan adds icp_category 20 and in_radius 10', () => {
      // About 1.5 km from the plan's centre
      const company = {
        ...raw({ lat: -23.56, lng: -46.62, rating: 4.9, reviewsCount: 300 }),
        signals: signals({ rating: 4.9, reviewsCount: 300 }),
      };

      const fit = service.fitFor(company, plan, ctxNone);

      expect(pointsOf(fit.parts, 'icp_category')).toBe(20);
      expect(pointsOf(fit.parts, 'in_radius')).toBe(10);
      expect(fit.score).toBe(30);

      // 30 km away, and a plan without a centre compares the city
      expect(
        pointsOf(
          service.fitFor({ ...company, lat: -23.8, lng: -46.9 }, plan, ctxNone)
            .parts,
          'in_radius'
        )
      ).toBe(0);
      const byCity = (city: string) =>
        pointsOf(
          service.fitFor(
            company,
            {
              icp: { categories: [], city, exclude: [] },
            } as unknown as SalesPlan,
            ctxNone
          ).parts,
          'in_radius'
        );
      expect(byCity(' São Paulo')).toBe(10);
      expect(byCity('Campinas')).toBe(0);
    });

    it('fitFor of a CLOSED_PERMANENTLY place is 0 with disqualified closed', () => {
      const fit = service.fitFor(
        {
          ...raw({ businessStatus: 'CLOSED_PERMANENTLY' }),
          signals: signals({ noWebsite: true, hasPhone: true }),
        },
        plan,
        ctxNone
      );

      expect(fit.score).toBe(0);
      expect(fit.disqualified).toBe('closed');
      // the parts stay, so the "why" can still be shown
      expect(pointsOf(fit.parts, 'no_website')).toBe(20);

      const excluded = service.fitFor(
        { ...raw({ categories: ['GAS_STATION'] }), signals: signals() },
        plan,
        ctxNone
      );
      expect(excluded).toMatchObject({ score: 0, disqualified: 'out_of_icp' });
      expect(
        service.fitFor({ ...raw(), signals: signals() }, null, {
          customer: true,
          suppressed: false,
        }).disqualified
      ).toBe('customer');
      expect(
        service.fitFor({ ...raw(), signals: signals() }, null, {
          customer: false,
          suppressed: true,
        }).disqualified
      ).toBe('suppressed');
    });
  });

  describe('Fit categories', () => {
    const icp = (categories: string[], exclude: string[] = []) =>
      ({ icp: { categories, exclude } } as unknown as SalesPlan);
    const category = (types: string[], plan: SalesPlan) =>
      service.fitFor(
        { ...raw({ categories: types }), signals: signals() },
        plan,
        { customer: false, suppressed: false }
      );

    it('a Google type beauty_salon matches the plan categories "Salon" and "Salão de beleza"', () => {
      for (const label of ['Salon', 'salão de beleza', 'Beauty salon']) {
        expect(
          pointsOf(
            category(['beauty_salon'], icp([label])).parts,
            'icp_category'
          )
        ).toBe(FIT_POINTS.icp_category);
      }
      expect(
        pointsOf(
          category(['dental_clinic', 'health'], icp(['Clinic'])).parts,
          'icp_category'
        )
      ).toBe(FIT_POINTS.icp_category);
    });

    it('a category matches whole words only', () => {
      expect(
        pointsOf(category(['barber_shop'], icp(['Bar'])).parts, 'icp_category')
      ).toBe(0);
      expect(
        pointsOf(category(['bakery'], icp(['Gym'])).parts, 'icp_category')
      ).toBe(0);
    });

    it('an exclude value disqualifies a matching Google type', () => {
      expect(
        category(['hospital', 'health'], icp(['Clinic'], ['Hospital']))
      ).toMatchObject({ score: 0, disqualified: 'out_of_icp' });
      expect(
        category(['dental_clinic'], icp(['Clinic'], ['Hospital'])).disqualified
      ).toBeNull();
    });
  });

  describe('Website check', () => {
    it('checkWebsite of a website without a scheme fetches it over https', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async () => html('<html>Acme</html>'));

      expect(await service.checkWebsite('acme.com.br')).toEqual({
        ok: true,
        https: true,
        status: 200,
        cnpj: null,
      });
      expect(fetchSpy.mock.calls[0][0]).toBe('https://acme.com.br/');
      expect((await service.checkWebsite('www.acme.com.br/contato')).ok).toBe(
        true
      );
      expect(fetchSpy.mock.calls[1][0]).toBe('https://www.acme.com.br/contato');
    });

    it('checkWebsite refuses a redirect to 127.0.0.1', async () => {
      const hits: string[] = [];
      const server = http.createServer((req, res) => {
        hits.push(req.url || '');
        if (req.url === '/') {
          const { port } = server.address() as AddressInfo;
          res.writeHead(302, { location: `http://127.0.0.1:${port}/admin` });
          return res.end();
        }
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end('CNPJ: 11.222.333/0001-81');
      });
      await new Promise<void>((resolve) => server.listen(0, '::', resolve));
      const { port } = server.address() as AddressInfo;
      // The real fetch, from the same undici the guard's dispatcher comes
      // from: a Node newer than production bundles an undici that refuses it
      vi.spyOn(globalThis, 'fetch').mockImplementation(undiciFetch as any);

      try {
        const result = await service.checkWebsite(`http://[::1]:${port}/`);

        expect(result).toEqual({
          ok: false,
          https: false,
          status: null,
          cnpj: null,
        });
        expect(hits).toEqual(['/']);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });

    it('checkWebsite stops after 512 KB', async () => {
      const chunk = new TextEncoder().encode('a'.repeat(64 * 1024));
      let sent = 0;
      let cancelled = false;
      // An endless page, the way a 50 MB body looks to the reader
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          sent += chunk.byteLength;
          controller.enqueue(chunk);
        },
        cancel() {
          cancelled = true;
        },
      });
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(body, { headers: { 'content-type': 'text/html' } })
      );

      const result = await service.checkWebsite('https://big.example/');

      expect(result).toEqual({
        ok: true,
        https: true,
        status: 200,
        cnpj: null,
      });
      expect(cancelled).toBe(true);
      expect(sent).toBeLessThanOrEqual(
        WEBSITE_MAX_BYTES + 2 * chunk.byteLength
      );
    });

    it('checkWebsite times out at 5 s', async () => {
      vi.useFakeTimers();
      // AbortSignal.timeout runs on Node's own timers, rebuilt here on the
      // faked setTimeout so the clock can be moved
      const timeout = vi
        .spyOn(AbortSignal, 'timeout')
        .mockImplementation((ms: number) => {
          const controller = new AbortController();
          setTimeout(
            () =>
              controller.abort(
                new DOMException('The operation timed out', 'TimeoutError')
              ),
            ms
          );
          return controller.signal;
        });
      vi.spyOn(globalThis, 'fetch').mockImplementation(
        (_input, init: any) =>
          new Promise((_resolve, reject) =>
            init.signal.addEventListener('abort', () =>
              reject(init.signal.reason)
            )
          )
      );
      let settled = false;

      const pending = service
        .checkWebsite('https://slow.example/')
        .finally(() => (settled = true));
      await vi.advanceTimersByTimeAsync(4999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      expect(await pending).toEqual({
        ok: false,
        https: true,
        status: null,
        cnpj: null,
      });
      expect(timeout).toHaveBeenCalledWith(5000);
    });

    it('checkWebsite never fetches a non-http URL and reads no CNPJ outside HTML', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('CNPJ: 11.222.333/0001-81', {
          headers: { 'content-type': 'text/plain' },
        })
      );

      expect(await service.checkWebsite('file:///etc/passwd')).toEqual({
        ok: false,
        https: false,
        status: null,
        cnpj: null,
      });
      expect(fetchSpy).not.toHaveBeenCalled();
      // a page that is not HTML is no website the business can be judged on
      expect(await service.checkWebsite('http://plain.example/')).toEqual({
        ok: false,
        https: false,
        status: 200,
        cnpj: null,
      });
    });

    it('checkWebsite of a 200 PDF is ok:false', async () => {
      let cancelled = false;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(
            new TextEncoder().encode('%PDF-1.7 CNPJ: 11.222.333/0001-81')
          );
        },
        cancel() {
          cancelled = true;
        },
      });
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(body, {
          status: 200,
          headers: { 'content-type': 'application/pdf' },
        })
      );

      expect(
        await service.checkWebsite('https://menu.example/menu.pdf')
      ).toEqual({ ok: false, https: true, status: 200, cnpj: null });
      expect(cancelled).toBe(true);

      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('<html><body>Padaria</body></html>', {
          headers: { 'content-type': 'application/xhtml+xml; charset=utf-8' },
        })
      );
      expect((await service.checkWebsite('https://xhtml.example/')).ok).toBe(
        true
      );
    });
  });

  describe('Failing a search', () => {
    it('a non-stop failure stores "The search failed" and logs the real error', async () => {
      const searchId = await newSearch(ctx.a.id);
      const internal =
        'Invalid `prisma.prospectCandidate.create()` invocation: Unique constraint failed on the fields: (`id`)';
      const log = vi
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);

      await service.failSearch({ searchId, reason: internal });

      expect(await ctx.prospect.getSearch(ctx.a.id, searchId)).toMatchObject({
        status: 'FAILED',
        failure: 'The search failed',
      });
      expect(log).toHaveBeenCalledWith(
        `Prospect search ${searchId} failed:`,
        internal
      );
      expect(
        JSON.stringify(await service.getSearch(ctx.a.id, searchId))
      ).not.toContain('prisma');
    });

    it('a stop reason written for the customer is shown as it is', async () => {
      const searchId = await newSearch(ctx.a.id);
      const log = vi
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);

      await service.failSearch({
        searchId,
        reason: 'The monthly limit set in Sources is reached',
        customer: true,
      });

      expect((await service.getSearch(ctx.a.id, searchId)).failure).toBe(
        'The monthly limit set in Sources is reached'
      );
      expect(log).not.toHaveBeenCalled();
    });
  });

  describe('Finishing a search', () => {
    it('finishSearch never turns a FAILED search into DONE, and failSearch never turns a DONE one into FAILED', async () => {
      const failed = await newSearch(ctx.a.id);
      await service.failSearch({
        searchId: failed,
        reason: 'The search did not finish',
        customer: true,
      });
      await service.finishSearch({ searchId: failed });
      expect(await ctx.prospect.getSearch(ctx.a.id, failed)).toMatchObject({
        status: 'FAILED',
        failure: 'The search did not finish',
      });

      const done = await newSearch(ctx.a.id);
      await service.finishSearch({ searchId: done });
      await service.failSearch({
        searchId: done,
        reason: 'late',
        customer: true,
      });
      expect(await ctx.prospect.getSearch(ctx.a.id, done)).toMatchObject({
        status: 'DONE',
        failure: null,
      });
    });

    it('finishSearch and failSearch of a missing search do not throw', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await expect(
        service.finishSearch({ searchId: 'no-such-search' })
      ).resolves.toBeUndefined();
      await expect(
        service.failSearch({ searchId: 'no-such-search', reason: 'x' })
      ).resolves.toBeUndefined();
    });
  });

  describe('Reading a search', () => {
    it('getSearch marks a 31-minute RUNNING search FAILED', async () => {
      const searchId = await newSearch(ctx.a.id);
      await ctx.prisma.prospectSearch.update({
        where: { id: searchId },
        data: { createdAt: dayjs().subtract(31, 'minute').toDate() },
      });

      const view = await service.getSearch(ctx.a.id, searchId);

      expect(view).toMatchObject({
        id: searchId,
        status: 'FAILED',
        failure: 'The search did not finish',
        found: 0,
        enriched: 0,
      });
      expect((await ctx.prospect.getSearch(ctx.a.id, searchId))?.status).toBe(
        'FAILED'
      );

      // a fresh one stays RUNNING, and org B cannot read org A's search
      const fresh = await newSearch(ctx.a.id);
      expect((await service.getSearch(ctx.a.id, fresh)).status).toBe('RUNNING');
      await expect(service.getSearch(ctx.b.id, fresh)).rejects.toThrow(
        HttpException
      );
    });

    it("searches lists only the org's searches, newest first, with enriched counts and a stale RUNNING one FAILED", async () => {
      const stale = await newSearch(ctx.b.id);
      await ctx.prisma.prospectSearch.update({
        where: { id: stale },
        data: { createdAt: dayjs().subtract(31, 'minute').toDate() },
      });
      const newest = await newSearch(ctx.b.id);
      const [scored, , alsoScored] = await ctx.prospect.createCandidates(
        ctx.b.id,
        newest,
        ['p1', 'p2', 'p3'].map((sourceRef) => ({
          sourceRef,
          raw: { name: sourceRef },
        }))
      );
      for (const id of [scored, alsoScored]) {
        await ctx.prospect.updateCandidate(id, {
          fitParts: { parts: [], disqualified: null },
        });
      }
      const otherOrg = await newSearch(ctx.a.id);

      const views = await service.searches(ctx.b.id);

      expect(views[0]).toMatchObject({
        id: newest,
        status: 'RUNNING',
        enriched: 2,
      });
      expect(views.find((view) => view.id === stale)).toMatchObject({
        status: 'FAILED',
        failure: 'The search did not finish',
        enriched: 0,
      });
      expect((await ctx.prospect.getSearch(ctx.b.id, stale))?.status).toBe(
        'FAILED'
      );
      expect(views.map((view) => view.id)).not.toContain(otherOrg);
      const times = views.map((view) => view.createdAt);
      expect(times).toEqual([...times].sort().reverse());
    });
  });

  describe('Keys', () => {
    it('normalizeKey gives one phone key for "(11) 98765-4321" and "5511987654321"', () => {
      expect(service.normalizeKey('PHONE', '(11) 98765-4321')).toBe(
        '5511987654321'
      );
      expect(service.normalizeKey('PHONE', '5511987654321')).toBe(
        '5511987654321'
      );
      expect(service.normalizeKey('PHONE', '(11) 3456-7890')).toBe(
        '551134567890'
      );
      expect(service.normalizeKey('PHONE', '98765-432')).toBeNull();
      expect(service.hashKey('PHONE', '5511987654321')).toBe(
        service.hashKey(
          'PHONE',
          service.normalizeKey('PHONE', '(11) 98765-4321')!
        )
      );
      expect(service.hintFor('PHONE', '5511987654321')).toBe(
        '+55 11 ****-4321'
      );
    });

    it('normalizeKey trims and lowercases an e-mail', () => {
      expect(service.normalizeKey('EMAIL', '  Joao@ACME.com.br ')).toBe(
        'joao@acme.com.br'
      );
      expect(service.normalizeKey('EMAIL', 'not-an-email')).toBeNull();
      expect(service.hintFor('EMAIL', 'joao@acme.com.br')).toBe(
        'j***@acme.com.br'
      );
    });

    it('normalizeKey takes the domain without www.', () => {
      expect(
        service.normalizeKey('DOMAIN', 'https://www.ACME.com.br/contato')
      ).toBe('acme.com.br');
      expect(service.normalizeKey('DOMAIN', 'acme.com.br')).toBe('acme.com.br');
      expect(service.hintFor('DOMAIN', 'acme.com.br')).toBe('acme.com.br');
    });

    it("normalizeKey('DOMAIN','https://www.instagram.com/x') is null", () => {
      expect(
        service.normalizeKey('DOMAIN', 'https://www.instagram.com/x')
      ).toBeNull();
      expect(
        service.normalizeKey('DOMAIN', 'https://pt-br.facebook.com/padaria')
      ).toBeNull();
      expect(service.normalizeKey('DOMAIN', 'wa.me/5511987654321')).toBeNull();
      expect(SHARED_HOSTS).toContain('linktr.ee');
      // a business's own site on a look-alike host is still its own
      expect(service.normalizeKey('DOMAIN', 'https://notinstagram.com')).toBe(
        'notinstagram.com'
      );
    });

    it('hashKey is the sha256 hex of kind:key', () => {
      expect(service.hashKey('EMAIL', 'joao@acme.com.br')).toMatch(
        /^[0-9a-f]{64}$/
      );
      expect(service.hashKey('EMAIL', 'joao@acme.com.br')).not.toBe(
        service.hashKey('DOMAIN', 'joao@acme.com.br')
      );
    });
  });
});
