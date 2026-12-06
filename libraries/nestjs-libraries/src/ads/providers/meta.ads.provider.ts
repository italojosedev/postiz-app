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

const META_ADS_API_VERSION = 'v25.0';
const META_ADS_SCOPES =
  'ads_management,ads_read,pages_show_list,business_management';
const META_RATE_LIMIT_CODES = [4, 17, 613, 80004];

@Injectable()
export class MetaAdsProvider implements AdsProvider {
  platform: AdPlatform = AdPlatform.META;
  name = 'Meta';
  // object_story_spec.page_id is mandatory on every Meta ad
  needsPage = true;

  available() {
    return !!process.env.META_ADS_APP_ID && !!process.env.META_ADS_APP_SECRET;
  }

  private _redirectUri() {
    return `${process.env.FRONTEND_URL}/ads/connect/meta`;
  }

  authUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: process.env.META_ADS_APP_ID!,
      redirect_uri: this._redirectUri(),
      state,
      scope: META_ADS_SCOPES,
    });
    return `https://www.facebook.com/${META_ADS_API_VERSION}/dialog/oauth?${params.toString()}`;
  }

  private async _graph(
    path: string,
    token: string | null,
    params: Record<string, string> = {},
    init?: RequestInit
  ) {
    const query = new URLSearchParams(params);
    if (token) {
      query.set('access_token', token);
    }
    const response = await fetch(
      `https://graph.facebook.com/${META_ADS_API_VERSION}${path}?${query.toString()}`,
      init
    );
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.error) {
      const code = body?.error?.code;
      const message =
        body?.error?.message || `Meta answered ${response.status}`;
      if (code === 190) {
        throw new AdsAuthExpiredError(message);
      }
      throw new AdsSyncError(
        META_RATE_LIMIT_CODES.includes(code) ? 'RATE_LIMITED' : 'ERROR',
        message
      );
    }
    return body;
  }

  async authenticate(code: string): Promise<AdsAuth> {
    const credentials = {
      client_id: process.env.META_ADS_APP_ID!,
      client_secret: process.env.META_ADS_APP_SECRET!,
    };
    const short = await this._graph('/oauth/access_token', null, {
      ...credentials,
      redirect_uri: this._redirectUri(),
      code,
    });
    const long = await this._graph('/oauth/access_token', null, {
      ...credentials,
      grant_type: 'fb_exchange_token',
      fb_exchange_token: short.access_token,
    });
    const me = await this._graph('/me', long.access_token, { fields: 'name' });
    return {
      accessToken: long.access_token,
      refreshToken: null,
      expiresAt: new Date(Date.now() + long.expires_in * 1000),
      userName: me.name,
    };
  }

  async accounts(
    auth: AdsAuth
  ): Promise<{ accounts: AdsRemoteAccount[]; pages: AdsRemotePage[] }> {
    const accounts = await this._graph('/me/adaccounts', auth.accessToken, {
      fields:
        'account_id,name,currency,account_status,business_country_code,funding_source',
      limit: '100',
    });
    const pages = await this._graph('/me/accounts', auth.accessToken, {
      fields: 'id,name',
      limit: '100',
    });
    return {
      accounts: (accounts.data || [])
        .filter((account: any) => account.account_status === 1)
        .map((account: any) => ({
          externalId: `act_${account.account_id}`,
          name: account.name,
          currency: account.currency,
          country: account.business_country_code ?? null,
          fundingOk: !!account.funding_source,
        })),
      pages: (pages.data || []).map((page: any) => ({
        id: page.id,
        name: page.name,
      })),
    };
  }

  // Stub: the real sync comes in a later task
  async sync(_input: AdsSyncInput): Promise<AdsSyncState> {
    throw new Error('Not built yet');
  }
}
