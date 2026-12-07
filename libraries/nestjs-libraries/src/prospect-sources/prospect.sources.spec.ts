import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModuleRef } from '@nestjs/core';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { GooglePlacesProvider } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';

const json = (body: any, status = 200) =>
  new Response(JSON.stringify(body), { status });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CnpjLookupProvider helpers', () => {
  it('normalize accepts 11.222.333/0001-81', () => {
    expect(CnpjLookupProvider.normalize('11.222.333/0001-81')).toBe(
      '11222333000181'
    );
  });

  it('normalize accepts the alphanumeric example 12.ABC.345/01DE-35', () => {
    expect(CnpjLookupProvider.normalize('12.ABC.345/01DE-35')).toBe(
      '12ABC34501DE35'
    );
  });

  it('normalize rejects a wrong check digit', () => {
    expect(CnpjLookupProvider.normalize('11.222.333/0001-82')).toBeNull();
    expect(CnpjLookupProvider.normalize('12.ABC.345/01DE-36')).toBeNull();
  });

  it('extract finds the CNPJ in a footer "CNPJ: 11.222.333/0001-81" and ignores a phone number', () => {
    const html =
      '<footer>Tel (11) 91234-5678 - 11912345678<br>CNPJ: 11.222.333/0001-81</footer>';
    expect(CnpjLookupProvider.extract(html)).toBe('11222333000181');
    expect(CnpjLookupProvider.extract('<p>Tel 11 91234-5678</p>')).toBeNull();
  });
});

describe('ProspectSourceManager', () => {
  const manager = new ProspectSourceManager({
    get: (target: any) => new target(),
  } as unknown as ModuleRef);

  it("manager.byRole('search') returns google", () => {
    expect(manager.byRole('search')?.identifier).toBe('google');
    expect(manager.byRole('cnpj')?.identifier).toBe('cnpj');
    expect(manager.get('google')?.instance).toBeInstanceOf(
      GooglePlacesProvider
    );
    expect(manager.list().map((s) => s.identifier)).toEqual(
      expect.arrayContaining(['google', 'cnpj'])
    );
  });
});

describe('GooglePlacesProvider', () => {
  const provider = new GooglePlacesProvider();
  const place = (id: string) => ({
    id,
    displayName: { text: `Padaria ${id}` },
    formattedAddress: 'Rua A, 1',
    location: { latitude: -23.5, longitude: -46.6 },
    types: ['bakery'],
    businessStatus: 'OPERATIONAL',
  });

  it('google callsNeeded(60) is 3 text search pages and 60 details calls', () => {
    expect(new GooglePlacesProvider().callsNeeded(60)).toEqual([
      { sku: 'TEXT_SEARCH_PRO', count: 3 },
      { sku: 'PLACE_DETAILS_ENTERPRISE', count: 60 },
    ]);
  });

  it('google search sends the field mask and counts one TEXT_SEARCH_PRO per page', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        json({ places: [place('a'), place('b')], nextPageToken: 't1' })
      )
      .mockResolvedValueOnce(json({ places: [place('c'), place('d')] }));

    const res = await provider.search('KEY', {
      text: 'padaria',
      city: 'Sao Paulo',
      lat: -23.5,
      lng: -46.6,
      radiusKm: 2,
      limit: 10,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0] as [string, any];
    expect(url).toBe('https://places.googleapis.com/v1/places:searchText');
    expect(init.method).toBe('POST');
    expect(init.headers['X-Goog-FieldMask']).toBe(
      'places.id,places.displayName,places.formattedAddress,places.location,places.types,places.businessStatus,nextPageToken'
    );
    expect(init.headers['X-Goog-Api-Key']).toBe('KEY');
    const body = JSON.parse(init.body);
    expect(body.locationBias.circle.radius).toBe(2000);
    expect(JSON.parse((fetchMock.mock.calls[1] as any)[1].body).pageToken).toBe(
      't1'
    );
    expect(res.candidates.map((c) => c.sourceRef)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    expect(res.candidates[0]).toMatchObject({
      name: 'Padaria a',
      lat: -23.5,
      categories: ['bakery'],
    });
    expect(res.usage).toEqual([{ sku: 'TEXT_SEARCH_PRO', count: 2 }]);
  });

  it('google details stops at the first failure and counts only successful calls', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        json({
          id: 'a',
          nationalPhoneNumber: '(11) 1234-5678',
          websiteUri: 'https://a.com.br',
          rating: 4.5,
          userRatingCount: 10,
        })
      )
      .mockResolvedValueOnce(json({ error: { message: 'boom' } }, 500));

    const res = await provider.details('KEY', ['a', 'b', 'c']);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      (fetchMock.mock.calls[0] as any)[1].headers['X-Goog-FieldMask']
    ).toBe(
      'id,nationalPhoneNumber,internationalPhoneNumber,websiteUri,rating,userRatingCount'
    );
    expect(res.candidates).toHaveLength(1);
    expect(res.candidates[0]).toMatchObject({
      sourceRef: 'a',
      phone: '(11) 1234-5678',
      website: 'https://a.com.br',
      rating: 4.5,
      reviewsCount: 10,
    });
    expect(res.usage).toEqual([{ sku: 'PLACE_DETAILS_ENTERPRISE', count: 1 }]);
  });

  it("checkConnection returns Google's message for a 403 PERMISSION_DENIED", async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      json(
        {
          error: {
            code: 403,
            message: 'Places API (New) has not been used in project 1.',
            status: 'PERMISSION_DENIED',
          },
        },
        403
      )
    );
    expect(await provider.checkConnection('KEY')).toEqual({
      ok: false,
      reason: 'Places API (New) has not been used in project 1.',
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ places: [] }));
    expect(await provider.checkConnection('KEY')).toEqual({ ok: true });
  });
});

describe('CnpjLookupProvider', () => {
  it('cnpj lookup never returns partner data', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      json({
        razao_social: 'ACME LTDA',
        cnae_fiscal: 1091101,
        data_inicio_atividade: '2020-01-02',
        ddd_telefone_1: '1112345678',
        email: 'a@acme.com.br',
        municipio: 'SAO PAULO',
        qsa: [{ nome_socio: 'Fulano', cnpj_cpf_do_socio: '***123456**' }],
      })
    );
    const res = await new CnpjLookupProvider().lookupCnpj('11222333000181');
    expect(res).toEqual({
      legalName: 'ACME LTDA',
      cnae: '1091101',
      openedAt: '2020-01-02',
      phone: '1112345678',
      email: 'a@acme.com.br',
      city: 'SAO PAULO',
    });
    expect(JSON.stringify(res)).not.toMatch(/Fulano|qsa|socio/i);
  });

  it('cnpj lookup returns null for 404, 400 and invalid numbers', async () => {
    const f = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({}, 404))
      .mockResolvedValueOnce(json({}, 400));
    const p = new CnpjLookupProvider();
    expect(await p.lookupCnpj('11222333000181')).toBeNull();
    expect(await p.lookupCnpj('11222333000181')).toBeNull();
    expect(await p.lookupCnpj('123')).toBeNull();
    expect(f).toHaveBeenCalledTimes(2);
  });
});
