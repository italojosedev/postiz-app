import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { RequestContext } from '@mastra/core/request-context';
import { McpConfirmationService } from '@gitroom/nestjs-libraries/chat/mcp.confirmation.service';
import { SalesSearchStartTool } from '@gitroom/nestjs-libraries/chat/tools/sales.search.start.tool';

const call = (
  tool: any,
  input: Record<string, unknown>,
  { user = 'u1', ui }: { user?: string; ui?: string } = {}
) => {
  const requestContext = new RequestContext();
  requestContext.set('organization', JSON.stringify({ id: 'org1' }));
  requestContext.set('user', user);
  if (ui) {
    requestContext.set('ui', ui);
  }
  return tool.execute(input, { requestContext });
};

// The shape of ProspectService.estimate, hardLimit included
const line = (over: Record<string, unknown> = {}) => ({
  sku: 'PLACE_DETAILS_ENTERPRISE',
  needed: 20,
  used: 100,
  freeCap: 1000,
  hardLimit: null as number | null,
  ...over,
});

const estimate = (over: Record<string, unknown> = {}) => ({
  lines: [
    line(),
    line({
      sku: 'TEXT_SEARCH_PRO',
      needed: 1,
      used: 0,
      freeCap: 5000,
      hardLimit: 6000,
    }),
  ],
  passesFree: false,
  passesHard: false,
  noKey: false,
  ...over,
});

const input = { text: 'padaria', limit: 20 };

describe('salesSearchStartTool', () => {
  let prospect: any;
  let search: any;

  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://app.postiz.test';
    prospect = {
      estimateSearch: vi
        .fn()
        .mockResolvedValue({ provider: 'google', estimate: estimate() }),
      startSearch: vi.fn().mockResolvedValue({ id: 's1' }),
    };
    search = new SalesSearchStartTool(
      {
        getOrgsByUserId: vi.fn().mockResolvedValue([
          {
            id: 'org1',
            salesEnabled: true,
            users: [{ disabled: false, role: 'USER' }],
          },
        ]),
      } as any,
      prospect,
      new McpConfirmationService()
    ).run();
  });

  it('a search within the free tier previews, then starts with the token', async () => {
    const { output: preview } = await call(search, { ...input, planId: 'p1' });

    expect(prospect.startSearch).not.toHaveBeenCalled();
    expect(preview.confirmation.token).toBeTruthy();
    expect(preview.confirmation.preview).toEqual({
      provider: 'google',
      mode: 'places',
      text: 'padaria',
      limit: 20,
      planId: 'p1',
      quota: [
        { sku: 'PLACE_DETAILS_ENTERPRISE', usedAfter: 120, freeCap: 1000 },
        { sku: 'TEXT_SEARCH_PRO', usedAfter: 1, freeCap: 5000 },
      ],
    });

    const confirmed = {
      ...input,
      planId: 'p1',
      confirmationToken: preview.confirmation.token,
    };
    const { output } = await call(search, confirmed);

    expect(output).toEqual({ search: { id: 's1' } });
    expect(prospect.startSearch).toHaveBeenCalledTimes(1);
    const [orgId, userId, body] = prospect.startSearch.mock.calls[0];
    expect([orgId, userId]).toEqual(['org1', 'u1']);
    expect(body).toMatchObject({ text: 'padaria', limit: 20, planId: 'p1' });
    expect(body.confirm).toBeUndefined();

    const again = await call(search, confirmed);
    expect(again.output.errors).toContain('confirmation token is invalid');
    expect(prospect.startSearch).toHaveBeenCalledTimes(1);
  });

  it('a search by name previews where it runs', async () => {
    const { output } = await call(search, {
      ...input,
      city: 'Campinas',
      lat: -22.9,
      lng: -47.06,
      radiusKm: 5,
    });

    expect(output.confirmation.preview).toMatchObject({
      text: 'padaria',
      city: 'Campinas',
      lat: -22.9,
      lng: -47.06,
      radiusKm: 5,
    });
  });

  describe('by CNAE and city', () => {
    const cnpjInput = {
      mode: 'cnpj',
      cnaes: ['5611-2/01', '5611201', '4721102'],
      municipalityCode: '3550308',
      limit: 50,
    };
    const resolved = (provider: string) => ({
      provider,
      estimate: estimate(),
      city: { code: '3550308', name: 'São Paulo', state: 'SP' },
    });

    beforeEach(() => {
      prospect.estimateSearch.mockResolvedValue(resolved('cnpja'));
    });

    it('previews the source, the CNAEs and the city', async () => {
      const { output } = await call(search, cnpjInput);

      expect(output.confirmation.preview).toMatchObject({
        provider: 'cnpja',
        mode: 'cnpj',
        cnaes: ['5611201', '4721102'],
        municipalityCode: '3550308',
        city: 'São Paulo (SP)',
        limit: 50,
      });
    });

    it('an unknown city comes back as errors and no token is issued', async () => {
      prospect.estimateSearch.mockRejectedValue(
        new HttpException('City not found', 400)
      );

      const { output } = await call(search, cnpjInput);

      expect(output).toEqual({ errors: 'City not found' });
    });

    it('starts the search on the source of the preview', async () => {
      const { output: preview } = await call(search, cnpjInput);

      const { output } = await call(search, {
        ...cnpjInput,
        confirmationToken: preview.confirmation.token,
      });

      expect(output).toEqual({ search: { id: 's1' } });
      expect(prospect.startSearch.mock.calls[0][2]).toMatchObject({
        mode: 'cnpj',
        provider: 'cnpja',
        municipalityCode: '3550308',
      });
    });

    it('the source changing after the preview refuses the token', async () => {
      const { output: preview } = await call(search, cnpjInput);
      prospect.estimateSearch.mockResolvedValue(resolved('casadosdados'));

      const { output } = await call(search, {
        ...cnpjInput,
        confirmationToken: preview.confirmation.token,
      });

      expect(output.errors).toContain('confirmation token is invalid');
      expect(prospect.startSearch).not.toHaveBeenCalled();
    });
  });

  it('a changed search after the preview invalidates the token', async () => {
    const { output: preview } = await call(search, input);

    const { output } = await call(search, {
      ...input,
      limit: 40,
      confirmationToken: preview.confirmation.token,
    });

    expect(output.errors).toContain('invalid');
    expect(prospect.startSearch).not.toHaveBeenCalled();
  });

  it('a paid-only source gets no token', async () => {
    prospect.estimateSearch.mockResolvedValue({
      provider: 'casadosdados',
      estimate: estimate({
        lines: [line({ freeCap: 0, used: 0, needed: 50 })],
      }),
    });

    const { output } = await call(search, input);

    expect(output.confirmation).toBeUndefined();
    expect(output.errors).toContain(
      'are started in the app at https://app.postiz.test/sales'
    );
    expect(prospect.startSearch).not.toHaveBeenCalled();
  });

  it('passing the free quota gets no token', async () => {
    prospect.estimateSearch.mockResolvedValue({
      provider: 'google',
      estimate: estimate({
        lines: [line({ used: 990 })],
        passesFree: true,
      }),
    });

    const { output } = await call(search, input);

    expect(output.confirmation).toBeUndefined();
    expect(output.errors).toContain('Searches past the free quota');
    expect(prospect.startSearch).not.toHaveBeenCalled();
  });

  it('no key or the hard limit gets no token', async () => {
    for (const over of [{ noKey: true }, { passesHard: true }, { lines: [] }]) {
      prospect.estimateSearch.mockResolvedValue({
        provider: 'google',
        estimate: estimate(over),
      });

      const { output } = await call(search, input);

      expect(output.confirmation).toBeUndefined();
      expect(output.errors).toContain('Searches past the free quota');
    }
    expect(prospect.startSearch).not.toHaveBeenCalled();
  });

  it('the free quota used up after the preview refuses the token too', async () => {
    const { output: preview } = await call(search, input);
    prospect.estimateSearch.mockResolvedValue({
      provider: 'google',
      estimate: estimate({
        lines: [line({ used: 995 })],
        passesFree: true,
      }),
    });

    const { output } = await call(search, {
      ...input,
      confirmationToken: preview.confirmation.token,
    });

    expect(output.errors).toContain('Searches past the free quota');
    expect(prospect.startSearch).not.toHaveBeenCalled();
  });

  it('confirm in the input is refused', async () => {
    for (const confirm of ['continue_on_key', 'use_scraper', 'anything']) {
      const { output } = await call(search, { ...input, confirm });

      expect(output.errors).toBe(
        'Searches past the free quota, on a paid key or with the scraper, are started in the app at https://app.postiz.test/sales.'
      );
    }
    expect(prospect.estimateSearch).not.toHaveBeenCalled();
    expect(prospect.startSearch).not.toHaveBeenCalled();
  });

  it('a search that does not validate comes back as errors before any token', async () => {
    const { output } = await call(search, { text: '', limit: 0 });

    expect(output.errors).toContain('limit');
    expect(prospect.estimateSearch).not.toHaveBeenCalled();
  });

  it('a CNPJ source that is not connected comes back as errors', async () => {
    prospect.estimateSearch.mockRejectedValue(
      new HttpException('Connect a CNPJ source in Sources first', 400)
    );

    const { output } = await call(search, input);

    expect(output).toEqual({
      errors: 'Connect a CNPJ source in Sources first',
    });
  });

  it('a quota change after the preview comes back as the service reason', async () => {
    const { output: preview } = await call(search, input);
    prospect.startSearch.mockResolvedValue({
      ok: false,
      reason: 'PASSES_FREE',
      estimate: estimate({ passesFree: true }),
    });

    const { output } = await call(search, {
      ...input,
      confirmationToken: preview.confirmation.token,
    });

    expect(output.errors).toContain('PASSES_FREE');
    expect(output.search).toBeUndefined();
  });

  it('the in-app chat needs the token too', async () => {
    const { output: preview } = await call(search, input, { ui: 'true' });

    expect(preview.confirmation.token).toBeTruthy();
    expect(prospect.startSearch).not.toHaveBeenCalled();

    const { output } = await call(
      search,
      { ...input, confirmationToken: preview.confirmation.token },
      { ui: 'true' }
    );
    expect(output).toEqual({ search: { id: 's1' } });
  });

  it('an API key connection is refused', async () => {
    const { output } = await call(search, input, { user: '' });

    expect(output.errors).toContain('connect with OAuth');
    expect(prospect.estimateSearch).not.toHaveBeenCalled();
  });
});
