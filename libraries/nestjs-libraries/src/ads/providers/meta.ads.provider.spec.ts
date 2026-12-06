import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetaAdsProvider } from '@gitroom/nestjs-libraries/ads/providers/meta.ads.provider';
import {
  AdsAuthExpiredError,
  AdsSyncError,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

const json = (body: unknown, status = 200) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });

const graphError = (code: number, message: string) =>
  json({ error: { code, message } }, 400);

const auth = {
  accessToken: 'long-token',
  refreshToken: null,
  expiresAt: null,
  userName: 'Lena Park',
};

describe('MetaAdsProvider', () => {
  const fetchMock = vi.fn();
  let provider: MetaAdsProvider;

  beforeEach(() => {
    process.env.META_ADS_APP_ID = 'app-id';
    process.env.META_ADS_APP_SECRET = 'app-secret';
    process.env.FRONTEND_URL = 'https://app.example.com';
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    provider = new MetaAdsProvider();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.META_ADS_APP_ID;
    delete process.env.META_ADS_APP_SECRET;
    delete process.env.FRONTEND_URL;
  });

  it('available is false without the env', () => {
    expect(provider.available()).toBe(true);
    delete process.env.META_ADS_APP_SECRET;
    expect(provider.available()).toBe(false);
    delete process.env.META_ADS_APP_ID;
    expect(provider.available()).toBe(false);
  });

  it('authUrl has the ads scopes and the redirect', () => {
    const url = new URL(provider.authUrl('state-1'));
    expect(url.origin + url.pathname).toBe(
      'https://www.facebook.com/v25.0/dialog/oauth'
    );
    expect(url.searchParams.get('client_id')).toBe('app-id');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://app.example.com/ads/connect/meta'
    );
    expect(url.searchParams.get('state')).toBe('state-1');
    expect(url.searchParams.get('scope')).toBe(
      'ads_management,ads_read,pages_show_list,business_management'
    );
  });

  it('authenticate exchanges for a long-lived token and reads the name', async () => {
    fetchMock
      .mockImplementationOnce(() => json({ access_token: 'short-token' }))
      .mockImplementationOnce(() =>
        json({ access_token: 'long-token', expires_in: 5184000 })
      )
      .mockImplementationOnce(() => json({ name: 'Lena Park', id: '1' }));

    const before = Date.now();
    const result = await provider.authenticate('the-code');

    const first = new URL(fetchMock.mock.calls[0][0]);
    expect(first.pathname).toBe('/v25.0/oauth/access_token');
    expect(first.searchParams.get('code')).toBe('the-code');
    expect(first.searchParams.get('redirect_uri')).toBe(
      'https://app.example.com/ads/connect/meta'
    );
    const second = new URL(fetchMock.mock.calls[1][0]);
    expect(second.searchParams.get('grant_type')).toBe('fb_exchange_token');
    expect(second.searchParams.get('fb_exchange_token')).toBe('short-token');
    const third = new URL(fetchMock.mock.calls[2][0]);
    expect(third.pathname).toBe('/v25.0/me');
    expect(third.searchParams.get('fields')).toBe('name');
    expect(third.searchParams.get('access_token')).toBe('long-token');

    expect(result.accessToken).toBe('long-token');
    expect(result.refreshToken).toBeNull();
    expect(result.userName).toBe('Lena Park');
    const delta = result.expiresAt!.getTime() - before;
    expect(Math.abs(delta - 5184000 * 1000)).toBeLessThan(5000);
  });

  it('accounts keeps active accounts with currency, country and funding', async () => {
    fetchMock
      .mockImplementationOnce(() =>
        json({
          data: [
            {
              account_id: '111',
              name: 'Shop BR',
              currency: 'BRL',
              account_status: 1,
              business_country_code: 'BR',
              funding_source: '999',
            },
            {
              account_id: '222',
              name: 'Disabled',
              currency: 'USD',
              account_status: 2,
              funding_source: '999',
            },
            {
              account_id: '333',
              name: 'No card',
              currency: 'USD',
              account_status: 1,
            },
          ],
        })
      )
      .mockImplementationOnce(() => json({ data: [] }));

    const result = await provider.accounts(auth);

    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe('/v25.0/me/adaccounts');
    expect(url.searchParams.get('fields')).toBe(
      'account_id,name,currency,account_status,business_country_code,funding_source'
    );
    expect(url.searchParams.get('limit')).toBe('100');
    expect(url.searchParams.get('access_token')).toBe('long-token');
    expect(result.accounts).toEqual([
      {
        externalId: 'act_111',
        name: 'Shop BR',
        currency: 'BRL',
        country: 'BR',
        fundingOk: true,
      },
      {
        externalId: 'act_333',
        name: 'No card',
        currency: 'USD',
        country: null,
        fundingOk: false,
      },
    ]);
  });

  it('accounts lists the Pages', async () => {
    fetchMock
      .mockImplementationOnce(() => json({ data: [] }))
      .mockImplementationOnce(() =>
        json({ data: [{ id: 'p1', name: 'My Page', extra: 'x' }] })
      );

    const result = await provider.accounts(auth);

    const url = new URL(fetchMock.mock.calls[1][0]);
    expect(url.pathname).toBe('/v25.0/me/accounts');
    expect(url.searchParams.get('fields')).toBe('id,name');
    expect(url.searchParams.get('limit')).toBe('100');
    expect(result.pages).toEqual([{ id: 'p1', name: 'My Page' }]);
  });

  it('a 190 error is AdsAuthExpiredError', async () => {
    fetchMock.mockImplementation(() => graphError(190, 'Token expired'));
    await expect(provider.accounts(auth)).rejects.toBeInstanceOf(
      AdsAuthExpiredError
    );
  });

  it('a 17 error is RATE_LIMITED', async () => {
    fetchMock.mockImplementation(() => graphError(17, 'Too many calls'));
    const error = await provider.accounts(auth).catch((e) => e);
    expect(error).toBeInstanceOf(AdsSyncError);
    expect(error.reason).toBe('RATE_LIMITED');
    expect(error.message).toBe('Too many calls');
  });

  it('any other failure is an ERROR sync error', async () => {
    fetchMock.mockImplementation(() => graphError(100, 'Bad field'));
    const error = await provider.accounts(auth).catch((e) => e);
    expect(error).toBeInstanceOf(AdsSyncError);
    expect(error.reason).toBe('ERROR');
  });
});
