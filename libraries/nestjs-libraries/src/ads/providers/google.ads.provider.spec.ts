import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoogleAdsProvider } from '@gitroom/nestjs-libraries/ads/providers/google.ads.provider';
import {
  AdsAuthExpiredError,
  AdsSyncError,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

const json = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: () => Promise.resolve(body),
  });

const adsError = (status: number, code: string, requestId = 'req-1') =>
  json(
    {
      error: {
        status: 'UNAUTHENTICATED',
        message: 'nope',
        details: [{ errors: [{ errorCode: { authenticationError: code } }] }],
      },
    },
    status,
    { 'request-id': requestId }
  );

const auth = {
  accessToken: 'old-access',
  refreshToken: 'refresh-1',
  expiresAt: null,
  userName: 'Lena Park',
};

const customerRow = (over: Record<string, unknown> = {}) => ({
  results: [
    {
      customer: {
        id: '111',
        descriptiveName: 'Shop BR',
        currencyCode: 'BRL',
        status: 'ENABLED',
        manager: false,
        ...over,
      },
    },
  ],
});

describe('GoogleAdsProvider', () => {
  const fetchMock = vi.fn();
  let provider: GoogleAdsProvider;

  beforeEach(() => {
    process.env.GOOGLE_ADS_CLIENT_ID = 'client-id';
    process.env.GOOGLE_ADS_CLIENT_SECRET = 'client-secret';
    process.env.GOOGLE_ADS_DEVELOPER_TOKEN = 'dev-token';
    process.env.FRONTEND_URL = 'https://app.example.com';
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    provider = new GoogleAdsProvider();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.GOOGLE_ADS_CLIENT_ID;
    delete process.env.GOOGLE_ADS_CLIENT_SECRET;
    delete process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    delete process.env.FRONTEND_URL;
  });

  it('available needs the id, the secret and the developer token', () => {
    expect(provider.available()).toBe(true);
    delete process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    expect(provider.available()).toBe(false);
  });

  it('authUrl asks for offline adwords access', () => {
    const url = new URL(provider.authUrl('state-1'));
    expect(url.origin + url.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth'
    );
    expect(url.searchParams.get('client_id')).toBe('client-id');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://app.example.com/ads/connect/google-ads'
    );
    expect(url.searchParams.get('scope')).toBe(
      'https://www.googleapis.com/auth/adwords openid profile'
    );
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('state')).toBe('state-1');
  });

  it('authenticate keeps the refresh token and the name', async () => {
    fetchMock
      .mockReturnValueOnce(
        json({ access_token: 'acc', refresh_token: 'ref', expires_in: 3600 })
      )
      .mockReturnValueOnce(json({ name: 'Lena Park' }));
    const result = await provider.authenticate('the-code');
    expect(result).toEqual({
      accessToken: 'acc',
      refreshToken: 'ref',
      expiresAt: null,
      userName: 'Lena Park',
    });
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://oauth2.googleapis.com/token'
    );
    const body = new URLSearchParams(fetchMock.mock.calls[0][1].body);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('the-code');
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://openidconnect.googleapis.com/v1/userinfo'
    );
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer acc');
  });

  it('no refresh token is an error', async () => {
    fetchMock.mockReturnValueOnce(
      json({ access_token: 'acc', expires_in: 3600 })
    );
    await expect(provider.authenticate('the-code')).rejects.toMatchObject({
      reason: 'ERROR',
      message: 'Google did not give offline access',
    });
  });

  const stubAccounts = (
    customers: Record<string, { customer: any; billing: any }>
  ) => {
    fetchMock.mockImplementation((url: string, init: any) => {
      if (url === 'https://www.googleapis.com/oauth2/v3/token') {
        return json({ access_token: 'fresh-access', expires_in: 3600 });
      }
      if (url.endsWith('/customers:listAccessibleCustomers')) {
        return json({
          resourceNames: Object.keys(customers).map((id) => `customers/${id}`),
        });
      }
      const id = url.match(/customers\/(\d+)\/googleAds:search/)![1];
      const query = JSON.parse(init.body).query as string;
      return json(
        query.includes('billing_setup')
          ? customers[id].billing
          : customers[id].customer
      );
    });
  };

  it('accounts skips managers and disabled accounts', async () => {
    stubAccounts({
      '111': { customer: customerRow(), billing: { results: [] } },
      '222': {
        customer: customerRow({ id: '222', manager: true }),
        billing: { results: [] },
      },
      '333': {
        customer: customerRow({ id: '333', status: 'CANCELED' }),
        billing: { results: [] },
      },
      '444': {
        customer: customerRow({
          id: '444',
          descriptiveName: 'Shop US',
          currencyCode: 'USD',
        }),
        billing: { results: [] },
      },
    });
    const result = await provider.accounts(auth);
    expect(result.pages).toEqual([]);
    expect(result.accounts).toEqual([
      {
        externalId: '111',
        name: 'Shop BR',
        currency: 'BRL',
        country: 'BR',
        fundingOk: null,
      },
      {
        externalId: '444',
        name: 'Shop US',
        currency: 'USD',
        country: 'US',
        fundingOk: null,
      },
    ]);
  });

  it('billing APPROVED is fundingOk true, none is null', async () => {
    stubAccounts({
      '111': {
        customer: customerRow(),
        billing: {
          results: [
            { billingSetup: { status: 'PENDING' } },
            { billingSetup: { status: 'APPROVED' } },
          ],
        },
      },
      '444': {
        customer: customerRow({ id: '444' }),
        billing: { results: [{ billingSetup: { status: 'PENDING' } }] },
      },
      '555': {
        customer: customerRow({ id: '555' }),
        billing: {},
      },
    });
    const result = await provider.accounts(auth);
    expect(result.accounts.map((a) => a.fundingOk)).toEqual([true, null, null]);
  });

  it('accounts skips a customer that cannot be read and keeps the others', async () => {
    fetchMock.mockImplementation((url: string, init: any) => {
      if (url === 'https://www.googleapis.com/oauth2/v3/token') {
        return json({ access_token: 'fresh-access' });
      }
      if (url.endsWith('/customers:listAccessibleCustomers')) {
        return json({ resourceNames: ['customers/999', 'customers/111'] });
      }
      if (url.includes('/customers/999/')) {
        return json(
          { error: { status: 'PERMISSION_DENIED', message: 'not enabled' } },
          403
        );
      }
      return JSON.parse(init.body).query.includes('billing_setup')
        ? json({})
        : json(customerRow({ descriptiveName: undefined }));
    });
    const result = await provider.accounts(auth);
    expect(result.accounts.map((a) => [a.externalId, a.name])).toEqual([
      ['111', '111'],
    ]);
  });

  it('an auth error on one customer still rejects', async () => {
    fetchMock
      .mockReturnValueOnce(json({ access_token: 'fresh-access' }))
      .mockReturnValueOnce(json({ resourceNames: ['customers/111'] }))
      .mockReturnValueOnce(adsError(401, 'OAUTH_TOKEN_REVOKED'));
    await expect(provider.accounts(auth)).rejects.toBeInstanceOf(
      AdsAuthExpiredError
    );
  });

  it('a refresh answer without an access token is AdsAuthExpiredError', async () => {
    fetchMock.mockReturnValueOnce(json({ expires_in: 3600 }));
    await expect(provider.accounts(auth)).rejects.toBeInstanceOf(
      AdsAuthExpiredError
    );
  });

  it('no refresh token is AdsAuthExpiredError', async () => {
    await expect(
      provider.accounts({ ...auth, refreshToken: null })
    ).rejects.toBeInstanceOf(AdsAuthExpiredError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('invalid_grant is AdsAuthExpiredError', async () => {
    fetchMock.mockReturnValueOnce(
      json({ error: 'invalid_grant', error_description: 'Token revoked' }, 400)
    );
    await expect(provider.accounts(auth)).rejects.toBeInstanceOf(
      AdsAuthExpiredError
    );
  });

  it('a revoked token on the Ads API is AdsAuthExpiredError', async () => {
    fetchMock
      .mockReturnValueOnce(json({ access_token: 'fresh-access' }))
      .mockReturnValueOnce(adsError(401, 'OAUTH_TOKEN_REVOKED'));
    await expect(provider.accounts(auth)).rejects.toBeInstanceOf(
      AdsAuthExpiredError
    );
  });

  it('rate limits and other errors keep their reason and the request id', async () => {
    fetchMock
      .mockReturnValueOnce(json({ access_token: 'fresh-access' }))
      .mockReturnValueOnce(
        json({ error: { status: 'RESOURCE_EXHAUSTED', message: 'slow' } }, 429)
      );
    await expect(provider.accounts(auth)).rejects.toMatchObject({
      reason: 'RATE_LIMITED',
    });

    fetchMock.mockReset();
    fetchMock
      .mockReturnValueOnce(json({ access_token: 'fresh-access' }))
      .mockReturnValueOnce(
        json({ error: { status: 'INTERNAL', message: 'boom' } }, 500, {
          'request-id': 'abc123',
        })
      );
    const error = await provider.accounts(auth).catch((e) => e);
    expect(error).toBeInstanceOf(AdsSyncError);
    expect(error.reason).toBe('ERROR');
    expect(error.message).toContain('abc123');
  });

  it('every Ads call carries the developer token', async () => {
    stubAccounts({
      '111': { customer: customerRow(), billing: { results: [] } },
    });
    await provider.accounts(auth);
    const adsCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).startsWith('https://googleads.googleapis.com/v26/')
    );
    expect(adsCalls).toHaveLength(3);
    for (const [, init] of adsCalls) {
      expect(init.headers['developer-token']).toBe('dev-token');
      expect(init.headers.Authorization).toBe('Bearer fresh-access');
    }
    const refresh = new URLSearchParams(fetchMock.mock.calls[0][1].body);
    expect(refresh.get('grant_type')).toBe('refresh_token');
    expect(refresh.get('refresh_token')).toBe('refresh-1');
  });
});
