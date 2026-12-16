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
import dayjs from 'dayjs';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import {
  PLACES_SKUS,
  ProspectService,
  STALE_DAYS,
  WIN_BACK_DAYS,
} from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { SalesSettingsDto } from '@gitroom/nestjs-libraries/dtos/sales/sales.settings.dto';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { GooglePlacesProvider } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';
import { TemporalService } from 'nestjs-temporal-core';
import { ModuleRef } from '@nestjs/core';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { CnpjaProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpja/cnpja.provider';

const provider = new GooglePlacesProvider();
const registered = {
  identifier: 'google',
  title: 'Google Places',
  needsKey: true,
  roles: ['search' as const],
  skus: PLACES_SKUS,
  maxRadiusKm: 50,
};
// The manager resolves providers through Nest; the spec hands them over
const manager = {
  list: () => [registered],
  byRole: () => ({ ...registered, instance: provider }),
  get: () => ({ ...registered, instance: provider }),
} as unknown as ProspectSourceManager;

const month = dayjs().format('YYYY-MM');

describe('ProspectService', () => {
  let ctx: SalesOrgs;
  let service: ProspectService;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'prospect-service-spec';
    ctx = await createSalesOrgs();
    service = new ProspectService(
      ctx.prospect,
      ctx.sales,
      manager,
      {} as TemporalService,
      {} as IbgeDirectory
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const connect = () => {
    vi.spyOn(provider, 'checkConnection').mockResolvedValue({ ok: true });
    return service.saveGoogleKey(ctx.a.id, 'AIza-secret-key');
  };

  const used = (sku: string, count: number) =>
    ctx.prospect.addUsage(ctx.a.id, 'google', month, [{ sku, count }]);

  it('saveGoogleKey with a failing check returns the reason and stores nothing', async () => {
    vi.spyOn(provider, 'checkConnection').mockResolvedValue({
      ok: false,
      reason: 'Places API (New) has not been used in project',
    });

    const result = await service.saveGoogleKey(ctx.b.id, 'bad-key');

    expect(result).toEqual({
      ok: false,
      reason: 'Places API (New) has not been used in project',
    });
    expect(await ctx.prospect.getAccount(ctx.b.id, 'google')).toBeNull();
  });

  it('saveGoogleKey stores an encrypted value that is not the key', async () => {
    expect(await connect()).toEqual({ ok: true });

    const account = await ctx.prospect.getAccount(ctx.a.id, 'google');
    expect(account?.status).toBe('CONNECTED');
    expect(account?.credentials).toBeTruthy();
    expect(account?.credentials).not.toContain('AIza-secret-key');
  });

  it('testGoogleKey checks the stored key and keeps it connected', async () => {
    await connect();
    const check = vi
      .spyOn(provider, 'checkConnection')
      .mockResolvedValue({ ok: true });

    const view = await service.testGoogleKey(ctx.a.id);

    expect(check).toHaveBeenCalledWith('AIza-secret-key');
    expect(view.google.status).toBe('CONNECTED');
    expect(view.reason).toBeNull();
    expect(JSON.stringify(view)).not.toContain('AIza-secret-key');
  });

  it('testGoogleKey marks the key invalid with Google reason', async () => {
    await connect();
    vi.spyOn(provider, 'checkConnection').mockResolvedValue({
      ok: false,
      reason: 'API key expired',
    });

    const view = await service.testGoogleKey(ctx.a.id);

    expect(view.google.status).toBe('INVALID');
    expect(view.reason).toBe('API key expired');
    expect((await ctx.prospect.getAccount(ctx.a.id, 'google'))?.status).toBe(
      'INVALID'
    );
  });

  it('testGoogleKey never brings back a key removed while Google answered', async () => {
    await connect();
    vi.spyOn(provider, 'checkConnection').mockImplementation(async () => {
      await service.removeGoogleKey(ctx.a.id);
      return { ok: true };
    });

    const view = await service.testGoogleKey(ctx.a.id);

    expect(view.google.connected).toBe(false);
    expect(await ctx.prospect.getAccount(ctx.a.id, 'google')).toBeNull();
  });

  it('testGoogleKey without a stored key is a 404', async () => {
    await service.removeGoogleKey(ctx.a.id);

    await expect(service.testGoogleKey(ctx.a.id)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('sources never exposes the key', async () => {
    await connect();

    const view = await service.sources(ctx.a.id);

    expect(view.google.connected).toBe(true);
    expect(view.google.status).toBe('CONNECTED');
    expect(JSON.stringify(view)).not.toContain('AIza-secret-key');
    expect(JSON.stringify(view)).not.toContain('credentials');
  });

  it('estimate for 60 with 950 Enterprise used passes free (needs 60, 50 left)', async () => {
    await connect();
    await used('PLACE_DETAILS_ENTERPRISE', 950);

    const estimate = await service.estimate(ctx.a.id, 60);
    const line = estimate.lines.find(
      (l) => l.sku === 'PLACE_DETAILS_ENTERPRISE'
    );

    expect(line).toMatchObject({ needed: 60, used: 950, freeCap: 1000 });
    expect(
      estimate.lines.find((l) => l.sku === 'TEXT_SEARCH_PRO')?.needed
    ).toBe(3);
    expect(estimate.passesFree).toBe(true);
    expect(estimate.passesHard).toBe(true);
    expect(estimate.noKey).toBe(false);
  });

  it('estimate for 20 with 0 used does not pass free', async () => {
    await connect();

    const estimate = await service.estimate(ctx.b.id, 20);

    // Organization B has no usage at all
    expect(estimate.passesFree).toBe(false);
    expect(estimate.passesHard).toBe(false);
  });

  it('estimate passesHard when skuLimits.PLACE_DETAILS_ENTERPRISE is 1000 and 990 are used', async () => {
    const org = ctx.b.id;
    vi.spyOn(provider, 'checkConnection').mockResolvedValue({ ok: true });
    await service.saveGoogleKey(org, 'AIza-other-key');
    await ctx.prospect.addUsage(org, 'google', month, [
      { sku: 'PLACE_DETAILS_ENTERPRISE', count: 990 },
    ]);
    await service.saveSettings(org, {
      currency: 'BRL',
      readyFit: 70,
      readyEngagement: 60,
      staleDays: {},
      winBackDays: {},
      skuLimits: { PLACE_DETAILS_ENTERPRISE: 1000 },
    });

    const estimate = await service.estimate(org, 20);
    const line = estimate.lines.find(
      (l) => l.sku === 'PLACE_DETAILS_ENTERPRISE'
    );

    expect(line).toMatchObject({ used: 990, hardLimit: 1000, needed: 20 });
    expect(estimate.passesHard).toBe(true);
    expect(
      await service.assertWithinHard(
        org,
        'google',
        'PLACE_DETAILS_ENTERPRISE',
        20
      )
    ).toBe(10);

    await ctx.prospect.deleteAccount(org, 'google');
  });

  it('estimate says noKey when no account exists', async () => {
    await ctx.prospect.deleteAccount(ctx.a.id, 'google');

    const estimate = await service.estimate(ctx.a.id, 20);

    expect(estimate.noKey).toBe(true);
  });

  it('removeGoogleKey deletes the account', async () => {
    await connect();
    await service.removeGoogleKey(ctx.a.id);

    expect((await service.sources(ctx.a.id)).google).toEqual({
      connected: false,
      status: null,
      updatedAt: null,
      maxRadiusKm: 50,
    });
  });

  it('estimateSearch resolves the CNPJ source of the organization', async () => {
    const cnpja = new CnpjaProvider();
    const cnpjService = new ProspectService(
      ctx.prospect,
      ctx.sales,
      new ProspectSourceManager({
        get: () => cnpja,
      } as unknown as ModuleRef),
      {} as TemporalService,
      {
        municipality: async (code: string) =>
          code === '3550308'
            ? { code, name: 'São Paulo', state: 'SP' }
            : null,
      } as IbgeDirectory
    );
    await ctx.prospect.saveAccount(
      ctx.a.id,
      'cnpja',
      AuthService.fixedEncryption('cnpja-key'),
      'CONNECTED'
    );

    const result = await cnpjService.estimateSearch(ctx.a.id, {
      mode: 'cnpj',
      limit: 20,
      cnaes: ['5611201'],
      municipalityCode: '3550308',
    } as any);

    expect(result.provider).toBe('cnpja');
    expect(result.estimate).toEqual(
      await cnpjService.estimate(ctx.a.id, 20, 'cnpja')
    );
    expect(result.estimate.noKey).toBe(false);
    expect(result.city).toEqual({
      code: '3550308',
      name: 'São Paulo',
      state: 'SP',
    });

    await expect(
      cnpjService.estimateSearch(ctx.a.id, {
        mode: 'cnpj',
        limit: 20,
        cnaes: ['5611201'],
        municipalityCode: '0000000',
      } as any)
    ).rejects.toThrow('City not found');

    await ctx.prospect.deleteAccount(ctx.a.id, 'cnpja');
    await expect(
      cnpjService.estimateSearch(ctx.a.id, {
        mode: 'cnpj',
        limit: 20,
        cnaes: ['5611201'],
        municipalityCode: '3550308',
      } as any)
    ).rejects.toThrow('Connect a CNPJ source in Sources first');
  });

  it('estimateSearch uses the Google source for a search by name', async () => {
    await connect();

    const result = await service.estimateSearch(ctx.a.id, {
      limit: 20,
      text: 'padaria',
    } as any);

    expect(result.provider).toBe('google');
    expect(result.estimate).toEqual(await service.estimate(ctx.a.id, 20));
    expect(result.city).toBeNull();
  });

  it('usage meter is near at 800 of 1000 and full at the hard limit', async () => {
    const meter = async () =>
      (await service.sources(ctx.a.id)).usage.find(
        (m) => m.sku === 'TEXT_SEARCH_PRO'
      )!;
    const limits = (skuLimits: Record<string, number>) =>
      service.saveSettings(ctx.a.id, {
        currency: 'BRL',
        readyFit: 70,
        readyEngagement: 60,
        staleDays: {},
        winBackDays: {},
        skuLimits,
      });

    // The hard limit (1000) is below the free cap (5000), so it sets the scale
    await limits({ TEXT_SEARCH_PRO: 1000 });
    await used('TEXT_SEARCH_PRO', 799);
    expect((await meter()).state).toBe('ok');

    await used('TEXT_SEARCH_PRO', 1);
    expect(await meter()).toMatchObject({
      used: 800,
      freeCap: 5000,
      hardLimit: 1000,
      state: 'near',
    });

    await used('TEXT_SEARCH_PRO', 200);
    expect((await meter()).state).toBe('full');
    expect(
      await service.assertWithinHard(ctx.a.id, 'google', 'TEXT_SEARCH_PRO', 5)
    ).toBe(0);

    // An admin raising the hard limit lets calls through again
    await limits({ TEXT_SEARCH_PRO: 1100 });
    expect(
      await service.assertWithinHard(ctx.a.id, 'google', 'TEXT_SEARCH_PRO', 500)
    ).toBe(100);
  });

  it('settings merge constants under stored values', async () => {
    const before = await service.settings(ctx.b.id);
    expect(before.staleDays).toEqual(STALE_DAYS);
    expect(before.winBackDays).toEqual(WIN_BACK_DAYS);

    await service.saveSettings(ctx.b.id, {
      currency: 'USD',
      readyFit: 80,
      readyEngagement: 50,
      staleDays: { NEW: 2 },
      winBackDays: { PRICE: 30, TIMING: null },
      skuLimits: {},
    });

    const after = await service.settings(ctx.b.id);
    expect(after.currency).toBe('USD');
    expect(after.readyFit).toBe(80);
    expect(after.staleDays).toEqual({ ...STALE_DAYS, NEW: 2 });
    expect(after.winBackDays).toEqual({
      ...WIN_BACK_DAYS,
      PRICE: 30,
      TIMING: null,
    });
    expect(after.skuLimits).toEqual(PLACES_SKUS);
  });

  it('the settings DTO rejects unknown stages and out of range days', async () => {
    const check = (patch: object) =>
      validate(
        plainToInstance(SalesSettingsDto, {
          currency: 'BRL',
          readyFit: 70,
          readyEngagement: 60,
          staleDays: {},
          winBackDays: {},
          skuLimits: {},
          ...patch,
        })
      );

    expect(await check({})).toHaveLength(0);
    expect(await check({ winBackDays: { PRICE: null } })).toHaveLength(0);
    expect(await check({ staleDays: { WON: 5 } })).toHaveLength(1);
    expect(await check({ staleDays: { NEW: 400 } })).toHaveLength(1);
    expect(await check({ winBackDays: { PRICE: 731 } })).toHaveLength(1);
    expect(await check({ skuLimits: { TEXT_SEARCH_PRO: -1 } })).toHaveLength(1);
  });
});
