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
import { AuthService } from '@gitroom/helpers/auth/auth.service';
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
import { RawCandidate } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';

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

const json = (body: any, status = 200) =>
  new Response(JSON.stringify(body), { status });

// IBGE's centroid and box of Bom Jesus do Galho (MG) and of cities around
// it. The centroid is about 10 km from the town itself (TOWN); from the edge
// of the box, Caratinga is about 11 km away, Ipatinga 12 km and Governador
// Valadares 85 km
const CENTRE = { lat: -19.7423, lng: -42.351 };
const BOUNDS = {
  south: -19.9373,
  west: -42.5242,
  north: -19.5149,
  east: -42.2051,
};
const TOWN = { lat: -19.8266, lng: -42.3164 };
const CITIES = [
  {
    id: 3107802,
    nome: 'Bom Jesus do Galho',
    uf: 'MG',
    at: CENTRE,
    box: BOUNDS,
  },
  {
    id: 3113404,
    nome: 'Caratinga',
    uf: 'MG',
    at: { lat: -19.7121, lng: -42.102 },
    box: { south: -19.9384, west: -42.5218, north: -19.4395, east: -41.7782 },
  },
  {
    id: 3131307,
    nome: 'Ipatinga',
    uf: 'MG',
    at: { lat: -19.439, lng: -42.6009 },
    box: { south: -19.5218, west: -42.706, north: -19.3682, east: -42.4927 },
  },
  {
    id: 3127701,
    nome: 'Governador Valadares',
    uf: 'MG',
    at: { lat: -18.7834, lng: -41.9636 },
    box: { south: -19.0384, west: -42.3397, north: -18.5515, east: -41.5397 },
  },
  {
    id: 2201903,
    nome: 'Bom Jesus',
    uf: 'PI',
    at: { lat: -9.2457, lng: -44.5402 },
    box: { south: -9.5861, west: -45.3119, north: -8.9435, east: -43.7822 },
  },
  {
    id: 2401800,
    nome: 'Bom Jesus',
    uf: 'RN',
    at: { lat: -6.2182, lng: -35.3836 },
    box: { south: -6.2732, west: -35.4364, north: -6.1585, east: -35.3394 },
  },
  {
    id: 2510600,
    nome: "Olho d'Água",
    uf: 'PB',
    at: { lat: -7.22, lng: -37.75 },
    box: { south: -7.3, west: -37.85, north: -7.15, east: -37.65 },
  },
  {
    id: 3550308,
    nome: 'São Paulo',
    uf: 'SP',
    at: { lat: -23.6501, lng: -46.6481 },
    box: { south: -24.0084, west: -46.8262, north: -23.3563, east: -46.3651 },
  },
];

// The IBGE city list and the areas, by URL
const ibgeFetch = (url: string) =>
  Promise.resolve(
    url.includes('/malhas/')
      ? json(
          CITIES.map((city) => ({
            id: String(city.id),
            centroide: { latitude: city.at.lat, longitude: city.at.lng },
            'regiao-limitrofe': [
              { latitude: city.box.north, longitude: city.box.west },
              { latitude: city.box.south, longitude: city.box.east },
            ],
          }))
        )
      : json(
          CITIES.map((city) => ({
            id: city.id,
            nome: city.nome,
            'regiao-imediata': {
              'regiao-intermediaria': { UF: { sigla: city.uf } },
            },
          }))
        )
  );

const CSV_HEADER =
  'title,place_id,category,address,website,phone,review_count,review_rating,latitude,longitude,status,emails';
const csv = (...rows: string[]) =>
  new Response([CSV_HEADER, ...rows].join('\n'), { status: 200 });

const raw = (overrides: Partial<RawCandidate> = {}): RawCandidate => ({
  sourceRef: 'place',
  name: 'Ótica',
  address: 'Rua A, 1',
  city: '',
  lat: CENTRE.lat,
  lng: CENTRE.lng,
  categories: ['optician'],
  businessStatus: 'OPERATIONAL',
  extra: {},
  ...overrides,
});

describe('IbgeDirectory centre and nearby', () => {
  it('finds a typed city by its exact name, with or without its UF', async () => {
    const directory = new IbgeDirectory();
    const spy = vi.spyOn(directory, 'fetch').mockImplementation(ibgeFetch);

    expect(await directory.centre('bom jesus do galho')).toEqual({
      status: 'found',
      municipality: {
        code: '3107802',
        name: 'Bom Jesus do Galho',
        state: 'MG',
      },
      ...CENTRE,
      bounds: BOUNDS,
    });
    expect(await directory.centre('Sao Paulo, sp')).toMatchObject({
      status: 'found',
      municipality: { code: '3550308' },
    });
    expect(await directory.centre('Bom Jesus - RN')).toMatchObject({
      status: 'found',
      municipality: { code: '2401800', state: 'RN' },
    });
    expect(await directory.centre('Bom Jesus/PI')).toMatchObject({
      status: 'found',
      municipality: { code: '2201903', state: 'PI' },
    });
    // a curly apostrophe is the same as a straight one
    expect(await directory.centre('Olho d’Água, PB')).toMatchObject({
      status: 'found',
      municipality: { code: '2510600' },
    });
    // the list and the areas are read once each
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('a name shared by several cities is ambiguous, an unknown one is not found', async () => {
    const directory = new IbgeDirectory();
    vi.spyOn(directory, 'fetch').mockImplementation(ibgeFetch);

    expect(await directory.centre('Bom Jesus')).toEqual({
      status: 'ambiguous',
      options: [
        { code: '2201903', name: 'Bom Jesus', state: 'PI' },
        { code: '2401800', name: 'Bom Jesus', state: 'RN' },
      ],
    });
    // part of a name is not a city
    expect(await directory.centre('Bom Jesus do')).toEqual({
      status: 'not_found',
    });
    expect(await directory.centre('Caratinga, SP')).toEqual({
      status: 'not_found',
    });
  });

  it('nearby counts the radius from the edge of the centre city, nearest first', async () => {
    const directory = new IbgeDirectory();
    vi.spyOn(directory, 'fetch').mockImplementation(ibgeFetch);

    const cities = await directory.nearby({ ...CENTRE, bounds: BOUNDS }, 100);

    expect(cities.map((city) => city.name)).toEqual([
      'Bom Jesus do Galho',
      'Caratinga',
      'Ipatinga',
      'Governador Valadares',
    ]);
    expect(cities[0].distanceKm).toBe(0);
    expect(cities[1].distanceKm).toBeGreaterThan(10);
    expect(cities[1].distanceKm).toBeLessThan(12);
  });

  it('without a box, nearby counts the radius from the point', async () => {
    const directory = new IbgeDirectory();
    vi.spyOn(directory, 'fetch').mockImplementation(ibgeFetch);

    const cities = await directory.nearby(CENTRE, 30);

    expect(cities.map((city) => city.name)).toEqual([
      'Bom Jesus do Galho',
      'Caratinga',
    ]);
  });
});

describe('ProspectService search radius', () => {
  let ctx: SalesOrgs;
  let service: ProspectService;
  const ibge = new IbgeDirectory();

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'prospect-radius-spec';
    process.env.GMAPS_SCRAPER_URL = 'http://scraper.test';
    ctx = await createSalesOrgs();
    service = new ProspectService(
      ctx.prospect,
      ctx.sales,
      manager,
      temporal,
      ibge
    );
    // a has a Google key, b uses the free scraper
    await ctx.prospect.saveAccount(
      ctx.a.id,
      'google',
      AuthService.fixedEncryption('AIza-radius-key'),
      'CONNECTED'
    );
    await service.setScraper(ctx.b.id, ctx.b.admin, true);
  });

  beforeEach(() => {
    process.env.GMAPS_SCRAPER_URL = 'http://scraper.test';
    // each test reads the IBGE lists afresh
    (ibge as any)._lists = {};
    vi.spyOn(ibge, 'fetch').mockImplementation(ibgeFetch);
    start.mockResolvedValue({});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    start.mockReset();
  });

  afterAll(async () => {
    delete process.env.GMAPS_SCRAPER_URL;
    await ctx.cleanup();
  });

  const scraperDto = (patch: object = {}) => ({
    text: 'óticas',
    city: 'Bom Jesus do Galho',
    radiusKm: 100,
    limit: 60,
    confirm: 'use_scraper' as const,
    ...patch,
  });

  const queryOf = async (orgId: string, id: string) =>
    (await ctx.prospect.getSearch(orgId, id))?.query as Record<string, any>;

  it('a search on the scraper gets the IBGE centre of the typed city and up to 100 km', async () => {
    const { id } = (await service.startSearch(
      ctx.b.id,
      ctx.b.user,
      scraperDto()
    )) as { id: string };

    const query = await queryOf(ctx.b.id, id);
    expect(query).toMatchObject({
      text: 'óticas',
      city: 'Bom Jesus do Galho',
      ...CENTRE,
      bounds: BOUNDS,
      radiusKm: 100,
    });
    // the cities are found when the job starts, not kept on the search
    expect(query.municipalities).toBeUndefined();
  });

  it('a search on Google refuses a radius over 50 km, before any work', async () => {
    const refused = {
      status: 400,
      message: 'This source searches at most 50 km around the city',
    };
    for (const city of ['Bom Jesus do Galho, MG', 'Atlantis']) {
      await expect(
        service.startSearch(ctx.a.id, ctx.a.user, {
          text: 'óticas',
          city,
          radiusKm: 100,
          limit: 20,
        })
      ).rejects.toMatchObject(refused);
    }
    // the assistant's preview refuses it too, so no token is issued
    await expect(
      service.estimateSearch(ctx.a.id, {
        text: 'óticas',
        city: 'Caratinga',
        radiusKm: 80,
        limit: 20,
      })
    ).rejects.toMatchObject(refused);
    expect(start).not.toHaveBeenCalled();
  });

  it('an unknown or ambiguous city, or IBGE down, searches by the name as before', async () => {
    const byName = async (city: string) => {
      const { id } = (await service.startSearch(ctx.a.id, ctx.a.user, {
        text: 'óticas',
        city,
        radiusKm: 50,
        limit: 20,
      })) as { id: string };
      return queryOf(ctx.a.id, id);
    };

    expect((await byName('Atlantis')).lat).toBeUndefined();
    expect((await byName('Bom Jesus')).lat).toBeUndefined();

    vi.spyOn(ibge, 'fetch').mockResolvedValue(json({}, 500));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await byName('Caratinga')).lat).toBeUndefined();
  });

  it('coordinates sent by the caller are the centre, with no IBGE lookup', async () => {
    const spy = vi.spyOn(ibge, 'centre');
    const { id } = (await service.startSearch(ctx.a.id, ctx.a.user, {
      text: 'óticas',
      city: 'Caratinga',
      lat: -19.79,
      lng: -42.14,
      radiusKm: 30,
      limit: 20,
    })) as { id: string };

    expect(await queryOf(ctx.a.id, id)).toMatchObject({
      lat: -19.79,
      lng: -42.14,
      radiusKm: 30,
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('the scraper job searches city by city inside the radius, nearest first', async () => {
    const { id: searchId } = (await service.startSearch(
      ctx.b.id,
      ctx.b.user,
      scraperDto()
    )) as { id: string };
    const spy = vi
      .spyOn(scraper, 'fetch')
      .mockResolvedValueOnce(json({ id: 'job-radius' }));

    await service.startScraper({ searchId });

    const body = JSON.parse(spy.mock.calls[0][1]!.body as string);
    expect(body).toMatchObject({
      keywords: [
        'óticas em Bom Jesus do Galho, MG',
        'óticas em Caratinga, MG',
        'óticas em Ipatinga, MG',
        'óticas em Governador Valadares, MG',
      ],
      depth: 1,
      email: true,
      max_time: 1080,
    });
    // a radius covered city by city sends no map position
    expect(body.lat).toBeUndefined();
    expect(body.radius).toBeUndefined();
  });

  it('a scraper job searches at most 25 cities', async () => {
    const spy = vi
      .spyOn(scraper, 'fetch')
      .mockResolvedValueOnce(json({ id: 'job-cap' }));

    await scraper.startJob('', {
      text: 'óticas',
      ...CENTRE,
      radiusKm: 100,
      limit: 60,
      municipalities: Array.from({ length: 40 }, (_v, i) => ({
        name: `Cidade ${i}`,
        state: 'MG',
      })),
    });

    const { keywords } = JSON.parse(spy.mock.calls[0][1]!.body as string);
    expect(keywords).toHaveLength(25);
    expect(keywords[24]).toBe('óticas em Cidade 24, MG');
  });

  it('without IBGE the scraper job falls back to one search around the centre', async () => {
    const { id: searchId } = (await service.startSearch(
      ctx.b.id,
      ctx.b.user,
      scraperDto()
    )) as { id: string };
    vi.spyOn(ibge, 'nearby').mockRejectedValue(new Error('IBGE is down'));
    const spy = vi
      .spyOn(scraper, 'fetch')
      .mockResolvedValueOnce(json({ id: 'job-fallback' }));

    await service.startScraper({ searchId });

    expect(JSON.parse(spy.mock.calls[0][1]!.body as string)).toMatchObject({
      keywords: ['óticas em Bom Jesus do Galho'],
      lat: String(CENTRE.lat),
      lon: String(CENTRE.lng),
      radius: 100000,
    });
  });

  it('the scraper keeps the places inside the radius, nearest first, up to the limit', async () => {
    const searchId = (
      await ctx.prospect.createSearch(ctx.b.id, ctx.b.admin, {
        provider: 'gmaps-scraper',
        query: {
          text: 'óticas',
          city: 'Bom Jesus do Galho',
          ...CENTRE,
          bounds: BOUNDS,
          radiusKm: 100,
          limit: 2,
          jobId: 'job-collect',
        },
      })
    ).id;
    vi.spyOn(scraper, 'fetch')
      .mockResolvedValueOnce(
        csv(
          'Ótica Paulista,ChIJ-sp,Optician,Rua SP,,,1,4,-23.55,-46.63,OPERATIONAL,',
          'Ótica Ipatinga,ChIJ-ipatinga,Optician,Rua I,,,1,4,-19.47,-42.65,OPERATIONAL,',
          'Ótica Caratinga,ChIJ-caratinga,Optician,Rua C,,,1,4,-19.79,-42.14,OPERATIONAL,',
          `Ótica do Bruno,ChIJ-town,Optician,Rua B,,,1,4,${TOWN.lat},${TOWN.lng},OPERATIONAL,`
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    const { candidateIds } = await service.collectScraper({ searchId });

    const saved = await ctx.prospect.candidates(ctx.b.id, searchId, 'all');
    const refOf = new Map(saved.map((c) => [c.id, c.sourceRef]));
    expect(candidateIds.map((id) => refOf.get(id))).toEqual([
      'ChIJ-town',
      'ChIJ-caratinga',
    ]);
  });

  it('a small radius around a city keeps the whole town, though its centroid is 10 km away', async () => {
    const searchId = (
      await ctx.prospect.createSearch(ctx.a.id, ctx.a.admin, {
        provider: 'google',
        query: {
          text: 'óticas',
          city: 'Bom Jesus do Galho',
          ...CENTRE,
          bounds: BOUNDS,
          radiusKm: 5,
          limit: 20,
        },
      })
    ).id;
    vi.spyOn(google, 'search').mockResolvedValue({
      candidates: [
        raw({ sourceRef: 'g-town', ...TOWN }),
        raw({ sourceRef: 'g-caratinga', lat: -19.79, lng: -42.14 }),
      ],
      usage: [{ sku: 'TEXT_SEARCH_PRO', count: 1 }],
    });

    await service.runSearch({ searchId });

    const saved = await ctx.prospect.candidates(ctx.a.id, searchId, 'all');
    expect(saved.map((c) => c.sourceRef)).toEqual(['g-town']);
  });

  it("a Google search around the caller's point drops the places outside the radius", async () => {
    const searchId = (
      await ctx.prospect.createSearch(ctx.a.id, ctx.a.admin, {
        provider: 'google',
        query: { text: 'óticas', ...CENTRE, radiusKm: 30, limit: 20 },
      })
    ).id;
    vi.spyOn(google, 'search').mockResolvedValue({
      candidates: [
        raw({ sourceRef: 'g-far', lat: -19.47, lng: -42.65 }),
        raw({ sourceRef: 'g-near', lat: -19.79, lng: -42.14 }),
        raw({ sourceRef: 'g-unplaced', lat: null, lng: null }),
      ],
      usage: [{ sku: 'TEXT_SEARCH_PRO', count: 1 }],
    });

    await service.runSearch({ searchId });

    const saved = await ctx.prospect.candidates(ctx.a.id, searchId, 'all');
    expect(saved.map((c) => c.sourceRef).sort()).toEqual([
      'g-near',
      'g-unplaced',
    ]);
  });

  it('Google is asked around the whole city plus the radius, at most 50 km', async () => {
    const radiusOf = async (query: object) => {
      const spy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(json({ places: [] }));
      await google.search('AIza-radius-key', {
        text: 'óticas',
        limit: 20,
        ...query,
      });
      const body = JSON.parse(spy.mock.calls[0][1]!.body as string);
      spy.mockRestore();
      return body.locationBias.circle.radius;
    };

    // the farthest corner of the box is about 31 km from the centroid
    const city = await radiusOf({ ...CENTRE, bounds: BOUNDS, radiusKm: 5 });
    expect(city).toBeGreaterThan(35_000);
    expect(city).toBeLessThan(37_000);
    expect(await radiusOf({ ...CENTRE, bounds: BOUNDS, radiusKm: 50 })).toBe(
      50_000
    );
    expect(await radiusOf({ ...CENTRE, radiusKm: 30 })).toBe(30_000);
  });

  it('centre answers the city found, without its coordinates', async () => {
    expect(await service.centre('Bom Jesus do Galho')).toEqual({
      status: 'found',
      municipality: {
        code: '3107802',
        name: 'Bom Jesus do Galho',
        state: 'MG',
      },
    });
    expect(await service.centre('Bom Jesus')).toMatchObject({
      status: 'ambiguous',
    });
  });
});
