import { Injectable } from '@nestjs/common';
import { AdPlatform } from '@prisma/client';
import {
  AdsAuth,
  AdsAuthExpiredError,
  AdsProvider,
  AdsRemoteAccount,
  AdsRemotePage,
  AdsSyncError,
  AdsSyncInput,
  AdsSyncState,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

const GOOGLE_ADS_API_VERSION = 'v26';
const GOOGLE_ADS_SCOPES =
  'https://www.googleapis.com/auth/adwords openid profile';
const GOOGLE_AUTH_EXPIRED_CODES = [
  'OAUTH_TOKEN_REVOKED',
  'OAUTH_TOKEN_INVALID',
  'OAUTH_TOKEN_DISABLED',
];

@Injectable()
export class GoogleAdsProvider implements AdsProvider {
  platform: AdPlatform = AdPlatform.GOOGLE_ADS;
  name = 'Google Ads';
  needsPage = false;

  available() {
    return (
      !!process.env.GOOGLE_ADS_CLIENT_ID &&
      !!process.env.GOOGLE_ADS_CLIENT_SECRET &&
      !!process.env.GOOGLE_ADS_DEVELOPER_TOKEN
    );
  }

  private _redirectUri() {
    return `${process.env.FRONTEND_URL}/ads/connect/google-ads`;
  }

  authUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_ADS_CLIENT_ID!,
      redirect_uri: this._redirectUri(),
      response_type: 'code',
      scope: GOOGLE_ADS_SCOPES,
      access_type: 'offline',
      prompt: 'consent',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  private async _token(params: Record<string, string>, url: string) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_ADS_CLIENT_ID!,
        client_secret: process.env.GOOGLE_ADS_CLIENT_SECRET!,
        ...params,
      }).toString(),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.error) {
      if (body?.error === 'invalid_grant') {
        throw new AdsAuthExpiredError('Google access was revoked');
      }
      throw new AdsSyncError(
        'ERROR',
        `Google answered ${response.status} on sign in`
      );
    }
    return body;
  }

  private async _access(refreshToken: string): Promise<string> {
    const body = await this._token(
      { grant_type: 'refresh_token', refresh_token: refreshToken },
      'https://www.googleapis.com/oauth2/v3/token'
    );
    if (!body.access_token) {
      throw new AdsAuthExpiredError('Google gave no access token');
    }
    return body.access_token;
  }

  private async _ads(path: string, accessToken: string, body?: unknown) {
    const response = await fetch(
      `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}${path}`,
      {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'developer-token': process.env.GOOGLE_ADS_DEVELOPER_TOKEN!,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }
    );
    const answer = await response.json().catch(() => ({}));
    if (!response.ok || answer?.error) {
      const codes: string[] = (answer?.error?.details || []).flatMap(
        (detail: any) =>
          (detail?.errors || []).map(
            (error: any) => error?.errorCode?.authenticationError
          )
      );
      const message = answer?.error?.message || 'Google Ads call failed';
      if (codes.some((code) => GOOGLE_AUTH_EXPIRED_CODES.includes(code))) {
        throw new AdsAuthExpiredError(message);
      }
      if (
        response.status === 429 ||
        answer?.error?.status === 'RESOURCE_EXHAUSTED'
      ) {
        throw new AdsSyncError('RATE_LIMITED', message);
      }
      const requestId = response.headers?.get('request-id');
      throw new AdsSyncError(
        'ERROR',
        `${message} (Google answered ${response.status}${
          requestId ? `, request-id ${requestId}` : ''
        })`
      );
    }
    return answer;
  }

  async authenticate(code: string): Promise<AdsAuth> {
    const token = await this._token(
      {
        grant_type: 'authorization_code',
        redirect_uri: this._redirectUri(),
        code,
      },
      'https://oauth2.googleapis.com/token'
    );
    if (!token.refresh_token) {
      throw new AdsSyncError('ERROR', 'Google did not give offline access');
    }
    const response = await fetch(
      'https://openidconnect.googleapis.com/v1/userinfo',
      { headers: { Authorization: `Bearer ${token.access_token}` } }
    );
    const me = await response.json().catch(() => ({}));
    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      // the access token is short-lived and refreshed on every use
      expiresAt: null,
      userName: me.name,
    };
  }

  async accounts(
    auth: AdsAuth
  ): Promise<{ accounts: AdsRemoteAccount[]; pages: AdsRemotePage[] }> {
    if (!auth.refreshToken) {
      throw new AdsAuthExpiredError(
        'Google access needs to be connected again'
      );
    }
    const accessToken = await this._access(auth.refreshToken);
    const listed = await this._ads(
      '/customers:listAccessibleCustomers',
      accessToken
    );
    const accounts: AdsRemoteAccount[] = [];
    for (const resourceName of listed.resourceNames || []) {
      const id = String(resourceName).replace('customers/', '');
      try {
        const details = await this._ads(
          `/customers/${id}/googleAds:search`,
          accessToken,
          {
            query:
              'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.status, customer.manager FROM customer',
          }
        );
        const customer = details.results?.[0]?.customer;
        if (!customer || customer.manager || customer.status !== 'ENABLED') {
          continue;
        }
        const billing = await this._ads(
          `/customers/${id}/googleAds:search`,
          accessToken,
          { query: 'SELECT billing_setup.status FROM billing_setup' }
        );
        accounts.push({
          externalId: String(customer.id ?? id),
          name: customer.descriptiveName || String(customer.id ?? id),
          currency: customer.currencyCode,
          country: customer.currencyCode === 'BRL' ? 'BR' : 'US',
          fundingOk: (billing.results || []).some(
            (row: any) => row.billingSetup?.status === 'APPROVED'
          )
            ? true
            : null,
        });
      } catch (error) {
        // a canceled or manager-only customer answers 403: skip just that one
        if (error instanceof AdsSyncError && error.reason === 'ERROR') {
          continue;
        }
        throw error;
      }
    }
    return { accounts, pages: [] };
  }

  // Stub: the real sync comes in a later task
  async sync(_input: AdsSyncInput): Promise<AdsSyncState> {
    throw new Error('Not built yet');
  }
}
