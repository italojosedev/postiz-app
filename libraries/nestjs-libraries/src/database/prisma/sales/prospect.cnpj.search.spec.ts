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
} from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { GooglePlacesProvider } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';
import { CnpjaProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpja/cnpja.provider';
import { CasaDosDadosProvider } from '@gitroom/nestjs-libraries/prospect-sources/casadosdados/casa.dos.dados.provider';
import { CnpjWsProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpjws/cnpj.ws.provider';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import {
  ProspectQuery,
  RawCandidate,
} from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';

const google = new GooglePlacesProvider();
const cnpj = new CnpjLookupProvider();
const cnpja = new CnpjaProvider();
const casa = new CasaDosDadosProvider();
const cnpjws = new CnpjWsProvider();
const ibge = new IbgeDirectory();
const instances = new Map<any, any>([
  [GooglePlacesProvider, google],
  [CnpjLookupProvider, cnpj],
  [CnpjaProvider, cnpja],
  [CasaDosDadosProvider, casa],
  [CnpjWsProvider, cnpjws],
]);
const manager = new ProspectSourceManager({
  get: (target: any) => instances.get(target) ?? cnpj,
} as unknown as ModuleRef);

const start = vi.fn();
const temporal = {
  client: { getRawClient: () => ({ workflow: { start } }) },
} as unknown as TemporalService;

const json = (body: any, status = 200) =>
  new Response(JSON.stringify(body), { status });

// Valid check digits, one per test that saves a company
const CNPJS = {
  mapped: '11222333000181',
  pipeline: '11222333000262',
  accepted: '11222333000343',
  ws: '11222333000424',
  casa: '11222333000505',
};

const record = (taxId: string, patch: object = {}) => ({
  taxId,
  tradeName: 'Cantina da Nonna',
  incorporationDate: '2025-03-10',
  status: { code: 'ACTIVE', label: 'Ativa' },
  address: {
    street: 'Rua Augusta',
    number: '100',
    district: 'Consolação',
    city: 'São Paulo',
    state: 'SP',
    municipality: '3550308',
  },
  phones: [{ number: '+551133334444', type: { code: 'LANDLINE' } }],
  emails: [{ address: 'contato@cantina.test', domain: 'cantina.test' }],
  primaryActivity: { code: '5611201', label: 'Restaurantes e similares' },
  company: {
    legalName: 'CANTINA DA NONNA LTDA',
    size: { code: 'MICRO', label: 'Microempresa' },
  },
  ...patch,
});

const query = (patch: Partial<ProspectQuery> = {}): ProspectQuery => ({
  text: '5611201',
  limit: 10,
  cnaes: ['5611201'],
  municipalityCode: '3550308',
  municipalityName: 'São Paulo',
  state: 'SP',
  ...patch,
});

const brasilApi = (patch: object = {}) => ({
  razao_social: 'PADARIA CENTRAL LTDA',
  nome_fantasia: 'Padaria Central',
  cnae_fiscal: 1091102,
  data_inicio_atividade: '2019-05-02',
  ddd_telefone_1: '1133335555',
  email: null,
  logradouro: 'RUA DA CONSOLACAO',
  numero: '200',
  bairro: 'CONSOLACAO',
  municipio: 'SAO PAULO',
  uf: 'SP',
  qsa: [{ nome_socio: 'Fulano' }],
  ...patch,
});

const signals = (overrides: Partial<CompanySignals> = {}): CompanySignals => ({
  noWebsite: true,
  siteDown: false,
  notHttps: false,
  rating: null,
  reviewsCount: null,
  openedMonthsAgo: null,
  hasPhone: false,
  hasEmail: false,
  ...overrides,
});

describe('CNPJ search by CNAE and city', () => {
  let ctx: SalesOrgs;
  let service: ProspectService;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'prospect-cnpj-spec';
    ctx = await createSalesOrgs();
    service = new ProspectService(
      ctx.prospect,
      ctx.sales,
      manager,
      temporal,
      ibge
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    start.mockReset();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const connect = (orgId: string, provider: string) =>
    ctx.prospect.saveAccount(
      orgId,
      provider,
      AuthService.fixedEncryption(`${provider}-key`),
      'CONNECTED'
    );

  const newSearch = async (
    orgId: string,
    provider: string,
    patch: Partial<ProspectQuery> = {}
  ) =>
    (
      await ctx.prospect.createSearch(orgId, ctx.a.admin, {
        provider,
        query: query(patch) as any,
      })
    ).id;

  describe('Providers', () => {
    it('a CNAE + city search with CNPJá maps phone, e-mail, CNAE and trade name', async () => {
      const spy = vi
        .spyOn(cnpja, 'fetch')
        .mockResolvedValueOnce(
          json({ records: [record(CNPJS.mapped)], nextCursor: null })
        );

      const { candidates, usage } = await cnpja.search(
        'cnpja-key',
        query({ cnaes: ['5611201', '5611203'] })
      );

      const url = new URL(spy.mock.calls[0][0]);
      expect(url.origin + url.pathname).toBe(
        'https://api.cnpja.com/v2/establishments'
      );
      expect(url.searchParams.get('primaryActivity.code.in')).toBe(
        '5611201,5611203'
      );
      expect(url.searchParams.get('address.municipality.in')).toBe('3550308');
      expect(url.searchParams.get('status.code.in')).toBe('ACTIVE');
      expect(url.searchParams.get('limit')).toBe('10');
      expect(candidates).toEqual([
        {
          sourceRef: CNPJS.mapped,
          cnpj: CNPJS.mapped,
          name: 'Cantina da Nonna',
          address: 'Rua Augusta, 100, Consolação',
          city: 'São Paulo',
          lat: null,
          lng: null,
          phone: '+551133334444',
          categories: ['5611201', 'Restaurantes e similares'],
          extra: {
            legalName: 'CANTINA DA NONNA LTDA',
            email: 'contato@cantina.test',
            size: 'Microempresa',
            openedAt: '2025-03-10',
          },
        },
      ]);
      expect(usage).toEqual([{ sku: 'cnpja-search', count: 1 }]);
    });

    it('CNPJá follows nextCursor until the limit and sends the key without a prefix', async () => {
      const spy = vi
        .spyOn(cnpja, 'fetch')
        .mockResolvedValueOnce(
          json({
            records: [record(CNPJS.mapped), record(CNPJS.pipeline)],
            nextCursor: 'cursor-1',
          })
        )
        .mockResolvedValueOnce(
          json({
            records: [record(CNPJS.accepted), record(CNPJS.ws)],
            nextCursor: 'cursor-2',
          })
        );

      const { candidates, usage } = await cnpja.search(
        'cnpja-key',
        query({ limit: 3 })
      );

      expect(spy).toHaveBeenCalledTimes(2);
      expect(new URL(spy.mock.calls[0][0]).searchParams.get('limit')).toBe('3');
      expect(spy.mock.calls[1][0]).toBe(
        'https://api.cnpja.com/v2/establishments?cursor=cursor-1'
      );
      for (const [, init] of spy.mock.calls) {
        expect((init!.headers as Record<string, string>).Authorization).toBe(
          'cnpja-key'
        );
      }
      expect(candidates.map((c) => c.cnpj)).toEqual([
        CNPJS.mapped,
        CNPJS.pipeline,
        CNPJS.accepted,
      ]);
      // CNPJá meters every record it returned, the last page included
      expect(usage).toEqual([{ sku: 'cnpja-search', count: 4 }]);
    });

    it("Casa dos Dados sends the city without accents and excludes accountants' e-mails", async () => {
      const spy = vi.spyOn(casa, 'fetch').mockResolvedValueOnce(
        json({
          total: 1,
          cnpjs: [
            {
              cnpj: CNPJS.casa,
              razao_social: 'PIZZARIA BELLA LTDA',
              nome_fantasia: '',
              data_abertura: '2024-11-01',
              porte_empresa: { codigo: '01', descricao: 'MICRO EMPRESA' },
              endereco: {
                logradouro: 'RUA DOS PINHEIROS',
                numero: '50',
                bairro: 'PINHEIROS',
                municipio: 'SAO PAULO',
                uf: 'SP',
              },
              atividade_principal: {
                codigo: '5620104',
                descricao: 'Fornecimento de alimentos',
              },
            },
          ],
        })
      );

      const { candidates } = await casa.search(
        'casa-key',
        query({ cnaes: ['5620104'] })
      );

      const [url, init] = spy.mock.calls[0];
      expect(url).toBe('https://api.casadosdados.com.br/v5/cnpj/pesquisa');
      expect(init!.method).toBe('POST');
      expect((init!.headers as Record<string, string>)['api-key']).toBe(
        'casa-key'
      );
      expect(JSON.parse(init!.body as string)).toMatchObject({
        codigo_atividade_principal: ['5620104'],
        incluir_atividade_secundaria: false,
        municipio: ['sao paulo'],
        uf: ['sp'],
        situacao_cadastral: ['ATIVA'],
        mais_filtros: { excluir_email_contab: true },
        pagina: 1,
      });
      expect(candidates[0]).toMatchObject({
        sourceRef: CNPJS.casa,
        cnpj: CNPJS.casa,
        // no trade name: the legal name
        name: 'PIZZARIA BELLA LTDA',
        categories: ['5620104', 'Fornecimento de alimentos'],
        lat: null,
        lng: null,
        extra: {
          legalName: 'PIZZARIA BELLA LTDA',
          size: 'MICRO EMPRESA',
          openedAt: '2024-11-01',
        },
      });
    });

    it('CNPJ.ws on a free plan says search needs Premium', async () => {
      vi.spyOn(cnpjws, 'fetch').mockResolvedValue(
        json(
          {
            statusCode: 403,
            message: 'Recurso não disponível para plano gratuito',
            error: 'Forbidden',
          },
          403
        )
      );

      expect(await cnpjws.checkConnection('ws-key')).toEqual({
        ok: false,
        reason: 'This CNPJ.ws plan has no company search (Premium only)',
      });
      expect(
        await service.saveSourceKey(ctx.b.id, ctx.b.admin, 'cnpjws', 'ws-key')
      ).toEqual({
        ok: false,
        reason: 'This CNPJ.ws plan has no company search (Premium only)',
      });
      expect(await ctx.prospect.getAccount(ctx.b.id, 'cnpjws')).toBeNull();
    });

    it('the lookup falls back to minhareceita when BrasilAPI answers 429', async () => {
      const spy = vi
        .spyOn(cnpj, 'fetch')
        .mockResolvedValueOnce(json({ message: 'Too many requests' }, 429))
        .mockResolvedValueOnce(json(brasilApi()));

      const found = await cnpj.lookupCnpj(CNPJS.mapped);

      expect(spy.mock.calls.map(([url]) => url)).toEqual([
        `https://brasilapi.com.br/api/cnpj/v1/${CNPJS.mapped}`,
        `https://minhareceita.org/${CNPJS.mapped}`,
      ]);
      expect(found).toMatchObject({
        name: 'Padaria Central',
        legalName: 'PADARIA CENTRAL LTDA',
        phone: '1133335555',
        address: 'RUA DA CONSOLACAO, 200, CONSOLACAO',
        city: 'SAO PAULO',
      });
      expect(JSON.stringify(found)).not.toMatch(/Fulano|qsa/);
    });

    it('the IBGE city list is fetched once and matches without accents', async () => {
      const directory = new IbgeDirectory();
      const uf = (sigla: string) => ({
        'regiao-imediata': { 'regiao-intermediaria': { UF: { sigla } } },
      });
      const spy = vi.spyOn(directory, 'fetch').mockResolvedValueOnce(
        json([
          { id: 3550308, nome: 'São Paulo', ...uf('SP') },
          { id: 3304557, nome: 'Rio de Janeiro', ...uf('RJ') },
          { id: 2611606, nome: 'Recife', ...uf('PE') },
        ])
      );

      expect(await directory.municipalities('sao paulo')).toEqual([
        { code: '3550308', name: 'São Paulo', state: 'SP' },
      ]);
      expect(await directory.municipalities('SÃO')).toHaveLength(1);
      expect(await directory.municipality('3304557')).toEqual({
        code: '3304557',
        name: 'Rio de Janeiro',
        state: 'RJ',
      });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][0]).toBe(
        'https://servicodados.ibge.gov.br/api/v1/localidades/municipios'
      );

      vi.spyOn(directory, 'fetch').mockResolvedValueOnce(
        json([
          { id: '5611201', descricao: 'RESTAURANTES E SIMILARES' },
          { id: '1091102', descricao: 'PADARIA E CONFEITARIA' },
        ])
      );
      expect(await directory.cnaes('5611')).toEqual([
        { code: '5611201', label: 'RESTAURANTES E SIMILARES' },
      ]);
      expect(await directory.cnaes('padaria')).toEqual([
        { code: '1091102', label: 'PADARIA E CONFEITARIA' },
      ]);

      const down = new IbgeDirectory();
      vi.spyOn(down, 'fetch').mockResolvedValueOnce(json({}, 500));
      await expect(down.municipalities('recife')).rejects.toMatchObject({
        status: 503,
        message: 'The IBGE list is not available right now',
      });
    });
  });

  describe('Service', () => {
    it('the IBGE lookups go through the service, and a list that is down is a 503', async () => {
      vi.spyOn(ibge, 'municipalities').mockResolvedValue([
        { code: '3550308', name: 'São Paulo', state: 'SP' },
      ]);
      vi.spyOn(ibge, 'cnaes').mockRejectedValue(
        new HttpException('The IBGE list is not available right now', 503)
      );

      expect(await service.municipalities('sao')).toEqual([
        { code: '3550308', name: 'São Paulo', state: 'SP' },
      ]);
      expect(ibge.municipalities).toHaveBeenCalledWith('sao');
      await expect(service.cnaes('5611')).rejects.toMatchObject({
        status: 503,
        message: 'The IBGE list is not available right now',
      });
    });

    it('a CNPJ search without a connected source is refused', async () => {
      await expect(
        service.startSearch(ctx.b.id, ctx.b.user, {
          mode: 'cnpj',
          cnaes: ['5611201'],
          municipalityCode: '3550308',
          limit: 50,
        } as any)
      ).rejects.toMatchObject({
        status: 400,
        message: 'Connect a CNPJ source in Sources first',
      });
      expect(start).not.toHaveBeenCalled();
    });

    it('a source key is stored encrypted and never returned', async () => {
      vi.spyOn(cnpja, 'fetch').mockResolvedValue(
        json({ records: [], nextCursor: null })
      );

      await expect(
        service.saveSourceKey(ctx.a.id, ctx.a.user, 'cnpja', 'cnpja-secret')
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        service.saveSourceKey(ctx.a.id, ctx.a.admin, 'cnpj', 'no-key-needed')
      ).rejects.toMatchObject({ status: 400 });

      expect(
        await service.saveSourceKey(
          ctx.a.id,
          ctx.a.admin,
          'cnpja',
          'cnpja-secret'
        )
      ).toEqual({ ok: true });

      const stored = await ctx.prisma.prospectSourceAccount.findFirst({
        where: { organizationId: ctx.a.id, provider: 'cnpja' },
      });
      expect(stored!.credentials).not.toContain('cnpja-secret');
      expect(AuthService.fixedDecryption(stored!.credentials)).toBe(
        'cnpja-secret'
      );

      const view = await service.setCnpjProvider(
        ctx.a.id,
        ctx.a.admin,
        'cnpja'
      );
      expect(JSON.stringify(view)).not.toContain('cnpja-secret');
      expect(JSON.stringify(view)).not.toContain('credentials');
      expect(view.cnpjSearch.find((s) => s.provider === 'cnpja')).toMatchObject(
        {
          title: 'CNPJá',
          plans: ['free', 'paid'],
          signupUrl: 'https://cnpja.com',
          connected: true,
          status: 'CONNECTED',
          isDefault: true,
        }
      );
      // CNPJá has a free cap, so it always has a meter; the paid-only
      // sources have one only once connected
      const skus = view.usage.map((meter) => meter.sku);
      expect(skus).toContain('cnpja-search');
      expect(skus).not.toContain('casadosdados-search');

      const tested = await service.testSourceKey(
        ctx.a.id,
        ctx.a.admin,
        'cnpja'
      );
      expect(tested.reason).toBeNull();
      expect(JSON.stringify(tested)).not.toContain('cnpja-secret');

      // the default must be a connected source
      await expect(
        service.setCnpjProvider(ctx.a.id, ctx.a.admin, 'casadosdados')
      ).rejects.toMatchObject({ status: 400 });
    });

    it('a CNPJ search starts the search workflow with the city IBGE names', async () => {
      start.mockResolvedValue({});
      vi.spyOn(ibge, 'municipality').mockResolvedValue({
        code: '3550308',
        name: 'São Paulo',
        state: 'SP',
      });

      // CNPJá is organization A's default since the test above
      const { id } = (await service.startSearch(ctx.a.id, ctx.a.user, {
        mode: 'cnpj',
        cnaes: ['5611201', '5611203'],
        municipalityCode: '3550308',
        limit: 150,
      } as any)) as { id: string };

      expect(start.mock.calls[0][0]).toBe('salesProspectSearchWorkflow');
      const search = await ctx.prospect.getSearch(ctx.a.id, id);
      expect(search?.provider).toBe('cnpja');
      expect(search?.query).toMatchObject({
        cnaes: ['5611201', '5611203'],
        municipalityCode: '3550308',
        municipalityName: 'São Paulo',
        state: 'SP',
        limit: 150,
      });

      // a search by name keeps its limit of 60
      await expect(
        service.startSearch(ctx.a.id, ctx.a.user, {
          text: 'padaria',
          limit: 150,
        } as any)
      ).rejects.toMatchObject({ status: 400 });
    });

    it('CNPJá 402 ends the search with the quota reason', async () => {
      await connect(ctx.a.id, 'cnpja');
      const searchId = await newSearch(ctx.a.id, 'cnpja');
      vi.spyOn(cnpja, 'fetch').mockResolvedValueOnce(
        json({ status: 402, code: 'QUOTA_EXCEEDED' }, 402)
      );

      await expect(service.runSearch({ searchId })).rejects.toThrow(
        'Your CNPJá quota for this month is used up'
      );
      expect(await ctx.prospect.getSearch(ctx.a.id, searchId)).toMatchObject({
        status: 'FAILED',
        failure: 'Your CNPJá quota for this month is used up',
      });
    });

    it('CNPJ.ws results get name and phone from the public lookup', async () => {
      await connect(ctx.a.id, 'cnpjws');
      const searchId = await newSearch(ctx.a.id, 'cnpjws');
      const search = vi.spyOn(cnpjws, 'fetch').mockResolvedValueOnce(
        json({
          paginacao: { proximo_cursor: null },
          data: [CNPJS.ws],
        })
      );

      const { candidateIds } = await service.runSearch({ searchId });

      const url = new URL(search.mock.calls[0][0]);
      expect(url.origin + url.pathname).toBe(
        'https://comercial.cnpj.ws/v2/pesquisa'
      );
      expect(url.searchParams.get('atividade_principal_id')).toBe('5611201');
      expect(url.searchParams.get('cidade_id')).toBe('3550308');
      expect(url.searchParams.get('situacao_cadastral')).toBe('Ativa');
      expect(
        (search.mock.calls[0][1]!.headers as Record<string, string>).x_api_token
      ).toBe('cnpjws-key');
      expect(
        (await ctx.prospect.getCandidate(candidateIds[0]))?.raw
      ).toMatchObject({ name: '', cnpj: CNPJS.ws });

      vi.spyOn(cnpj, 'fetch').mockResolvedValueOnce(
        json(brasilApi({ nome_fantasia: '' }))
      );
      await service.enrichCandidate({ candidateId: candidateIds[0] });

      expect(
        (await ctx.prospect.getCandidate(candidateIds[0]))?.raw
      ).toMatchObject({
        // no trade name: the legal name
        name: 'PADARIA CENTRAL LTDA',
        phone: '1133335555',
        address: 'RUA DA CONSOLACAO, 200, CONSOLACAO',
      });
    });

    it('a CNPJ already in the pipeline is a duplicate', async () => {
      const companyId = await ctx.seedCompany(ctx.a.id, {
        cnpj: CNPJS.pipeline,
      });
      const dealId = await ctx.seedDeal(ctx.a.id, {
        companyId,
        stage: 'MEETING',
      });
      const searchId = await newSearch(ctx.a.id, 'cnpja');
      vi.spyOn(cnpja, 'fetch').mockResolvedValueOnce(
        json({ records: [record(CNPJS.pipeline)], nextCursor: null })
      );
      vi.spyOn(cnpj, 'fetch').mockResolvedValue(json({}, 404));

      const { candidateIds } = await service.runSearch({ searchId });
      await service.enrichCandidate({ candidateId: candidateIds[0] });

      const candidate = await ctx.prospect.getCandidate(candidateIds[0]);
      expect(candidate?.duplicateOfDealId).toBe(dealId);
      expect(candidate?.companyId).toBe(companyId);
    });

    it('a company accepted from a CNPJ search has source cnpj', async () => {
      const searchId = await newSearch(ctx.a.id, 'cnpja');
      vi.spyOn(cnpja, 'fetch').mockResolvedValueOnce(
        json({ records: [record(CNPJS.accepted)], nextCursor: null })
      );
      vi.spyOn(cnpj, 'fetch').mockResolvedValue(json({}, 404));
      const { candidateIds } = await service.runSearch({ searchId });
      await service.enrichCandidate({ candidateId: candidateIds[0] });

      const [view] = await service.candidates(ctx.a.id, searchId, 'all');
      expect(view.source).toBe('cnpj');

      const { accepted } = await service.accept(ctx.a.id, ctx.a.user, {
        ids: candidateIds,
      });
      expect(accepted).toEqual(candidateIds);

      const company = await ctx.prisma.salesCompany.findFirst({
        where: { organizationId: ctx.a.id, cnpj: CNPJS.accepted },
        include: { contacts: true },
      });
      expect(company).toMatchObject({
        source: 'cnpj',
        sourceRef: CNPJS.accepted,
        placeId: null,
        name: 'Cantina da Nonna',
        legalName: 'CANTINA DA NONNA LTDA',
      });
      // the e-mail CNPJá returned becomes the contact's
      expect(company?.contacts[0]).toMatchObject({
        email: 'contato@cantina.test',
        source: 'cnpj',
      });
    });

    const casaCompany = (cnpj: string) => ({
      cnpj,
      razao_social: 'PIZZARIA BELLA LTDA',
      nome_fantasia: 'Pizzaria Bella',
      atividade_principal: { codigo: '5620104', descricao: 'Pizzaria' },
    });
    const casaMeter = async (orgId: string) =>
      (await service.sources(orgId)).usage.find(
        (meter) => meter.sku === 'casadosdados-search'
      );

    it('a paid-only source is not shown as full and needs no limit', async () => {
      // organization B has connected no paid CNPJ source
      expect(await casaMeter(ctx.b.id)).toBeUndefined();
      expect(
        (await service.sources(ctx.b.id)).usage.map((meter) => meter.sku)
      ).not.toContain('cnpjws-search');

      await connect(ctx.b.id, 'casadosdados');
      expect(await casaMeter(ctx.b.id)).toMatchObject({
        used: 0,
        freeCap: 0,
        hardLimit: null,
        state: 'ok',
      });
      // no default limit the settings form could save back as 0
      expect(
        (await service.settings(ctx.b.id)).skuLimits['casadosdados-search']
      ).toBeUndefined();

      start.mockResolvedValue({});
      vi.spyOn(ibge, 'municipality').mockResolvedValue({
        code: '3550308',
        name: 'São Paulo',
        state: 'SP',
      });
      const started = await service.startSearch(ctx.b.id, ctx.b.user, {
        mode: 'cnpj',
        provider: 'casadosdados',
        cnaes: ['5620104'],
        municipalityCode: '3550308',
        limit: 200,
      } as any);
      expect(started).toEqual({ id: expect.any(String) });

      vi.spyOn(casa, 'fetch').mockResolvedValueOnce(
        json({ total: 1, cnpjs: [casaCompany(CNPJS.casa)] })
      );
      const { candidateIds } = await service.runSearch({
        searchId: (started as { id: string }).id,
      });
      expect(candidateIds).toHaveLength(1);
      expect(await casaMeter(ctx.b.id)).toMatchObject({
        used: 1,
        hardLimit: null,
        state: 'ok',
      });
    });

    it('an admin limit stops a Casa dos Dados search', async () => {
      const month = dayjs().format('YYYY-MM');
      await ctx.sales.saveSettings(ctx.b.id, {
        skuLimits: { 'casadosdados-search': 5 },
      });
      // 1 record from the test above, 2 more: 3 of 5 used
      await ctx.prospect.addUsage(ctx.b.id, 'casadosdados', month, [
        { sku: 'casadosdados-search', count: 2 },
      ]);
      expect(await casaMeter(ctx.b.id)).toMatchObject({
        used: 3,
        hardLimit: 5,
        state: 'ok',
      });

      const refused = await service.startSearch(ctx.b.id, ctx.b.user, {
        mode: 'cnpj',
        provider: 'casadosdados',
        cnaes: ['5620104'],
        municipalityCode: '3550308',
        limit: 10,
      } as any);
      expect(refused).toMatchObject({ ok: false, reason: 'HARD_LIMIT' });
      expect(start).not.toHaveBeenCalled();

      // a search already started asks only for what is left
      const searchId = await newSearch(ctx.b.id, 'casadosdados', {
        limit: 10,
      });
      const spy = vi
        .spyOn(casa, 'fetch')
        .mockResolvedValueOnce(json({ total: 0, cnpjs: [] }));
      await service.runSearch({ searchId });
      expect(JSON.parse(spy.mock.calls[0][1]!.body as string).limite).toBe(2);

      await ctx.prospect.addUsage(ctx.b.id, 'casadosdados', month, [
        { sku: 'casadosdados-search', count: 2 },
      ]);
      expect((await casaMeter(ctx.b.id))?.state).toBe('full');
      await expect(
        service.runSearch({
          searchId: await newSearch(ctx.b.id, 'casadosdados'),
        })
      ).rejects.toThrow('The monthly limit set in Sources is reached');
    });

    it('an ICP CNAE code scores the category points', () => {
      const company: RawCandidate & { signals: CompanySignals } = {
        sourceRef: CNPJS.mapped,
        cnpj: CNPJS.mapped,
        name: 'Cantina da Nonna',
        address: '',
        city: 'São Paulo',
        lat: null,
        lng: null,
        categories: ['5611201', 'Restaurantes e similares'],
        extra: {},
        signals: signals(),
      };
      const plan = (categories: string[]) =>
        ({ icp: { categories } } as unknown as SalesPlan);
      const icpPoints = (categories: string[]) =>
        service
          .fitFor(company, plan(categories), {
            customer: false,
            suppressed: false,
          })
          .parts.find((part) => part.key === 'icp_category')?.points;

      expect(icpPoints(['5611-2/01'])).toBe(FIT_POINTS.icp_category);
      expect(icpPoints(['5611201'])).toBe(FIT_POINTS.icp_category);
      expect(icpPoints(['4781-4/00'])).toBe(0);
    });
  });
});
