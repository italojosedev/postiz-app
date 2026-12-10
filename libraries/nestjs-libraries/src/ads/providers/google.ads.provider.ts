import { Injectable, Logger } from '@nestjs/common';
import { AdPlatform } from '@prisma/client';
import { uniqBy } from 'lodash';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import {
  AdDeployedText,
  AdsAuth,
  AdsAuthExpiredError,
  AdsInsightHour,
  AdsInsightsInput,
  AdsProvider,
  AdsRemoteAccount,
  AdsRemotePage,
  AdsSyncError,
  AdsSyncInput,
  AdsSyncState,
  AdWantedStatus,
  adTrackingUrl,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';
import { OpenaiService } from '@gitroom/nestjs-libraries/openai/openai.service';

dayjs.extend(utc);
dayjs.extend(timezone);

const GOOGLE_ADS_API_VERSION = 'v26';
const GOOGLE_ADS_SCOPES =
  'https://www.googleapis.com/auth/adwords openid profile';
const GOOGLE_RATE_LIMIT_CODES = [
  'RESOURCE_EXHAUSTED',
  'RESOURCE_TEMPORARILY_EXHAUSTED',
];
const GOOGLE_AUTH_EXPIRED_CODES = [
  'OAUTH_TOKEN_REVOKED',
  'OAUTH_TOKEN_INVALID',
  'OAUTH_TOKEN_DISABLED',
];
// C1-7 / C1-6a: what a responsive search ad and its ad group take, and the
// least they need to serve
const GOOGLE_TEXT_LIMITS = {
  headlines: 5,
  headlineMax: 30,
  descriptions: 4,
  descriptionMax: 90,
  keywords: 10,
  keywordMax: 80,
};
const GOOGLE_MIN_HEADLINES = 3;
const GOOGLE_MIN_DESCRIPTIONS = 2;
const GOOGLE_MIN_KEYWORDS = 1;
// What Google refuses besides the length, per kind of text: a headline with
// "!", a keyword of more than 10 words or with one of its banned characters
const GOOGLE_KEYWORD_MAX_WORDS = 10;
const GOOGLE_KEYWORD_BANNED = /[!@%,*();<>?|]/;
const GOOGLE_NOT_ALLOWED: Record<
  AdDeployedText['kind'],
  (text: string) => boolean
> = {
  HEADLINE: (text) => text.includes('!'),
  DESCRIPTION: () => false,
  KEYWORD: (text) =>
    text.split(/\s+/).length > GOOGLE_KEYWORD_MAX_WORDS ||
    GOOGLE_KEYWORD_BANNED.test(text),
};
// C1-9: AdAccount.country to its geo target constant
const GOOGLE_GEO_TARGETS: Record<string, number> = { US: 2840, BR: 2076 };
// Google targets ages by bucket; the last one has no upper end
const GOOGLE_AGE_RANGES = [
  { type: 'AGE_RANGE_18_24', min: 18, max: 24 },
  { type: 'AGE_RANGE_25_34', min: 25, max: 34 },
  { type: 'AGE_RANGE_35_44', min: 35, max: 44 },
  { type: 'AGE_RANGE_45_54', min: 45, max: 54 },
  { type: 'AGE_RANGE_55_64', min: 55, max: 64 },
  { type: 'AGE_RANGE_65_UP', min: 65, max: Infinity },
];

// What a Google sync keeps in AdDeployment.externalIds: the resource names
// of what was created, the last budget and the last status sent
interface GoogleExternalIds {
  budget?: string;
  campaign?: string;
  adGroup?: string;
  ad?: string;
  budgetCents?: number;
  status?: AdWantedStatus;
}

type GoogleMutate = (operations: unknown[]) => Promise<any>;

@Injectable()
export class GoogleAdsProvider implements AdsProvider {
  private readonly _logger = new Logger(GoogleAdsProvider.name);
  platform: AdPlatform = AdPlatform.GOOGLE_ADS;
  name = 'Google Ads';
  needsPage = false;
  utmSource = 'google';
  // One ad per campaign: the variant code is not told apart
  variantTracked = false;

  constructor(private _openaiService: OpenaiService) {}

  // Google sunset the developer token on 2026-09-09: API access now belongs
  // to the Cloud project of the OAuth client, so the client is all it needs
  available() {
    return (
      !!process.env.GOOGLE_ADS_CLIENT_ID &&
      !!process.env.GOOGLE_ADS_CLIENT_SECRET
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
        // No developer-token header: Google ignores it now and will start
        // rejecting it in a later API version
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }
    );
    const answer = await response.json().catch(() => ({}));
    if (!response.ok || answer?.error) {
      const errors: any[] = (answer?.error?.details || []).flatMap(
        (detail: any) => detail?.errors || []
      );
      const codes = errors.map(
        (error) => error?.errorCode?.authenticationError
      );
      const quotaCodes = errors.map((error) => error?.errorCode?.quotaError);
      const message = answer?.error?.message || 'Google Ads call failed';
      if (codes.some((code) => GOOGLE_AUTH_EXPIRED_CODES.includes(code))) {
        throw new AdsAuthExpiredError(message);
      }
      if (
        response.status === 429 ||
        GOOGLE_RATE_LIMIT_CODES.includes(answer?.error?.status) ||
        quotaCodes.some((code) => GOOGLE_RATE_LIMIT_CODES.includes(code))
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
      // a person the platform does not name is still shown as someone
      userName: me.name || `${this.name} user`,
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

  // Per hour for the last `days` dates in the customer's time zone. Google
  // Search runs one ad for every variant, so the rows have no variant (C2-2)
  async insights(input: AdsInsightsInput): Promise<AdsInsightHour[]> {
    const ids = input.state.externalIds as GoogleExternalIds;
    if (!ids.campaign) {
      return [];
    }
    if (!input.account.refreshToken) {
      throw new AdsAuthExpiredError(
        'Google access needs to be connected again'
      );
    }
    const accessToken = await this._access(input.account.refreshToken);
    const search = (body: { query: string; pageToken?: string }) =>
      this._ads(
        `/customers/${input.account.externalId}/googleAds:search`,
        accessToken,
        body
      );

    const customer = await search({
      query: 'SELECT customer.time_zone FROM customer',
    });
    const zone: string | undefined = customer.results?.[0]?.customer?.timeZone;
    if (!zone) {
      throw new AdsSyncError(
        'ERROR',
        'Google did not say the account time zone'
      );
    }
    const today = dayjs().tz(zone);
    const query = `SELECT segments.date, segments.hour, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions FROM campaign WHERE campaign.resource_name = '${
      ids.campaign
    }' AND segments.date BETWEEN '${today
      .subtract(input.days - 1, 'day')
      .format('YYYY-MM-DD')}' AND '${today.format('YYYY-MM-DD')}'`;

    const hours = new Map<string, AdsInsightHour>();
    let pageToken: string | undefined;
    do {
      const page = await search(pageToken ? { query, pageToken } : { query });
      for (const row of page.results || []) {
        const hour = dayjs
          .tz(
            `${row.segments.date} ${String(row.segments.hour).padStart(
              2,
              '0'
            )}:00`,
            zone
          )
          .utc()
          .toDate();
        const key = hour.toISOString();
        const sum = hours.get(key) ?? {
          hour,
          variantCode: '',
          spendCents: 0,
          impressions: 0,
          clicks: 0,
          claimedPurchases: 0,
        };
        sum.spendCents += Math.round(
          Number(row.metrics.costMicros || 0) / 10000
        );
        sum.impressions += Number(row.metrics.impressions || 0);
        sum.clicks += Number(row.metrics.clicks || 0);
        sum.claimedPurchases += Math.round(
          Number(row.metrics.conversions || 0)
        );
        hours.set(key, sum);
      }
      pageToken = page.nextPageToken || undefined;
    } while (pageToken);
    return [...hours.values()];
  }

  // Creates the campaign in one atomic mutate, then sets budget and status;
  // what was created is saved at once so a retry never creates it again
  async sync(input: AdsSyncInput): Promise<AdsSyncState> {
    const stored = input.state.externalIds as GoogleExternalIds;
    const wanted = input.campaign.wanted;
    // Nothing exists yet, so there is nothing to pause
    if (wanted === 'PAUSED' && !stored.campaign) {
      return input.state;
    }

    const ids: GoogleExternalIds = { ...stored };
    const state: AdsSyncState = {
      nativeType: 'SEARCH',
      externalIds: ids as unknown as Record<string, unknown>,
      texts: [...(input.state.texts || [])],
      // C1-10: Google Search does not target interests
      interests: [],
    };
    const save = () => input.save(state);

    // One access token for the whole sync, asked for at the first call
    let access: Promise<string> | undefined;
    const mutate: GoogleMutate = async (operations) => {
      if (!input.account.refreshToken) {
        throw new AdsAuthExpiredError(
          'Google access needs to be connected again'
        );
      }
      access ??= this._access(input.account.refreshToken);
      return this._ads(
        `/customers/${input.account.externalId}/googleAds:mutate`,
        await access,
        { mutateOperations: operations, partialFailure: false }
      );
    };

    if (wanted === 'ACTIVE' && !ids.campaign) {
      await this._create(input, state, ids, mutate, save);
    }

    // Pausing first, so a budget edit Google refuses never keeps it spending
    if (wanted === 'PAUSED') {
      await this._status(input, ids, mutate, save);
      await this._budget(input, ids, mutate, save);
    } else {
      await this._budget(input, ids, mutate, save);
      await this._status(input, ids, mutate, save);
    }
    return state;
  }

  // Budget, campaign, location, ad group, ages and the ad in one mutate with
  // temporary ids: Google creates all of it or nothing. The campaign starts
  // PAUSED and is enabled by the status step
  private async _create(
    input: AdsSyncInput,
    state: AdsSyncState,
    ids: GoogleExternalIds,
    mutate: GoogleMutate,
    save: () => Promise<void>
  ) {
    const { campaign } = input;
    const geoTarget = GOOGLE_GEO_TARGETS[input.account.country];
    if (!geoTarget) {
      throw new AdsSyncError(
        'ERROR',
        `Google Ads cannot target ${input.account.country} yet`
      );
    }
    if (!input.variants.length) {
      throw new AdsSyncError(
        'NOT_ENOUGH_TEXT',
        'Google needs an enabled copy to write its texts'
      );
    }

    // Stored before the mutate, so a failed mutate never asks again
    if (!state.texts.length) {
      state.texts = await this._texts(input);
      await save();
    }
    const sent = (kind: AdDeployedText['kind']) =>
      state.texts
        .filter((text) => text.kind === kind && text.sent)
        .map(({ text }) => ({ text }));
    const headlines = sent('HEADLINE');
    const descriptions = sent('DESCRIPTION');
    const keywords = sent('KEYWORD');
    if (
      headlines.length < GOOGLE_MIN_HEADLINES ||
      descriptions.length < GOOGLE_MIN_DESCRIPTIONS
    ) {
      throw new AdsSyncError(
        'NOT_ENOUGH_TEXT',
        `Google needs ${GOOGLE_MIN_HEADLINES} headlines of up to ${GOOGLE_TEXT_LIMITS.headlineMax} characters and ${GOOGLE_MIN_DESCRIPTIONS} descriptions of up to ${GOOGLE_TEXT_LIMITS.descriptionMax}`
      );
    }
    // A search ad group without keywords does not serve
    if (keywords.length < GOOGLE_MIN_KEYWORDS) {
      throw new AdsSyncError(
        'NOT_ENOUGH_TEXT',
        `Google needs a keyword of up to ${GOOGLE_TEXT_LIMITS.keywordMax} characters`
      );
    }

    const customer = `customers/${input.account.externalId}`;
    const budget = `${customer}/campaignBudgets/-1`;
    const campaignName = `${customer}/campaigns/-2`;
    const adGroup = `${customer}/adGroups/-3`;
    // Names are unique in an account: the tracking key keeps two campaigns
    // with the same name apart
    const name = `${campaign.name} (${campaign.trackingKey})`;
    const excludedAges = GOOGLE_AGE_RANGES.filter(
      (range) => range.max < campaign.ageMin || range.min > campaign.ageMax
    );

    const answer = await mutate([
      {
        campaignBudgetOperation: {
          create: {
            resourceName: budget,
            name,
            amountMicros: this._micros(input.dailyBudgetCents),
            deliveryMethod: 'STANDARD',
            explicitlyShared: false,
          },
        },
      },
      {
        campaignOperation: {
          create: {
            resourceName: campaignName,
            name,
            status: 'PAUSED',
            advertisingChannelType: 'SEARCH',
            campaignBudget: budget,
            // Maximize Clicks (C1-6)
            targetSpend: {},
            networkSettings: {
              targetGoogleSearch: true,
              targetSearchNetwork: true,
            },
            containsEuPoliticalAdvertising:
              'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
            // C1-9: the ads run for people in the country
            geoTargetTypeSetting: { positiveGeoTargetType: 'PRESENCE' },
          },
        },
      },
      {
        campaignCriterionOperation: {
          create: {
            campaign: campaignName,
            location: { geoTargetConstant: `geoTargetConstants/${geoTarget}` },
          },
        },
      },
      {
        adGroupOperation: {
          create: {
            resourceName: adGroup,
            name: `Ages ${campaign.ageMin} to ${campaign.ageMax}`,
            campaign: campaignName,
            status: 'ENABLED',
            type: 'SEARCH_STANDARD',
          },
        },
      },
      ...excludedAges.map((range) => ({
        adGroupCriterionOperation: {
          create: { adGroup, negative: true, ageRange: { type: range.type } },
        },
      })),
      ...keywords.map(({ text }) => ({
        adGroupCriterionOperation: {
          create: { adGroup, keyword: { text, matchType: 'BROAD' } },
        },
      })),
      {
        adGroupAdOperation: {
          create: {
            adGroup,
            status: 'ENABLED',
            ad: {
              finalUrls: [
                adTrackingUrl(
                  campaign.landingUrl,
                  this.utmSource,
                  campaign.trackingKey,
                  input.variants[0].code
                ),
              ],
              responsiveSearchAd: { headlines, descriptions },
            },
          },
        },
      },
    ]);

    const results: any[] = answer?.mutateOperationResponses || [];
    const named = (key: string): string | undefined =>
      results.find((result) => result?.[key]?.resourceName)?.[key].resourceName;
    const created = {
      budget: named('campaignBudgetResult'),
      campaign: named('campaignResult'),
      adGroup: named('adGroupResult'),
      ad: named('adGroupAdResult'),
    };
    if (Object.values(created).some((resourceName) => !resourceName)) {
      throw new AdsSyncError(
        'ERROR',
        'Google answered without the names of the new campaign'
      );
    }
    Object.assign(ids, created, {
      budgetCents: input.dailyBudgetCents,
      status: 'PAUSED',
    });
    await save();
  }

  // C1-7 / C1-6a: the agent writes the texts and keywords from the enabled
  // copies; one over its limit or that Google would refuse is kept and left
  // out, never cut or changed. Two of a kind that differ only in case are one
  private async _texts(input: AdsSyncInput): Promise<AdDeployedText[]> {
    const copies = uniqBy(
      input.variants.map((variant) => ({
        name: variant.copyName,
        text: variant.copyText,
      })),
      (copy) => JSON.stringify(copy)
    );
    const answer = await this._openaiService
      .shortAdTexts(copies, GOOGLE_TEXT_LIMITS)
      .catch((err) => {
        this._logger.error(`Could not write the Google texts: ${err}`);
        return null;
      });
    if (!answer) {
      throw new AdsSyncError('ERROR', 'Could not write the Google texts');
    }

    const texts = (
      kind: AdDeployedText['kind'],
      written: string[],
      count: number,
      max: number
    ): AdDeployedText[] =>
      uniqBy(written.map((text) => text.trim()).filter(Boolean), (text) =>
        text.toLowerCase()
      )
        .slice(0, count)
        .map((text) => {
          const reason =
            text.length > max
              ? 'TOO_LONG'
              : GOOGLE_NOT_ALLOWED[kind](text)
              ? 'NOT_ALLOWED'
              : null;
          return { kind, text, max, sent: !reason, reason };
        });

    return [
      ...texts(
        'HEADLINE',
        answer.headlines,
        GOOGLE_TEXT_LIMITS.headlines,
        GOOGLE_TEXT_LIMITS.headlineMax
      ),
      ...texts(
        'DESCRIPTION',
        answer.descriptions,
        GOOGLE_TEXT_LIMITS.descriptions,
        GOOGLE_TEXT_LIMITS.descriptionMax
      ),
      ...texts(
        'KEYWORD',
        answer.keywords,
        GOOGLE_TEXT_LIMITS.keywords,
        GOOGLE_TEXT_LIMITS.keywordMax
      ),
    ];
  }

  // Google counts money in millionths of the currency unit; int64 is a string
  private _micros(cents: number) {
    return String(cents * 10000);
  }

  private async _budget(
    input: AdsSyncInput,
    ids: GoogleExternalIds,
    mutate: GoogleMutate,
    save: () => Promise<void>
  ) {
    if (!ids.budget || ids.budgetCents === input.dailyBudgetCents) {
      return;
    }
    await mutate([
      {
        campaignBudgetOperation: {
          update: {
            resourceName: ids.budget,
            amountMicros: this._micros(input.dailyBudgetCents),
          },
          updateMask: 'amountMicros',
        },
      },
    ]);
    ids.budgetCents = input.dailyBudgetCents;
    await save();
  }

  // Only the campaign is switched: its ad group and ad stay ENABLED
  private async _status(
    input: AdsSyncInput,
    ids: GoogleExternalIds,
    mutate: GoogleMutate,
    save: () => Promise<void>
  ) {
    const wanted = input.campaign.wanted;
    if (!ids.campaign || ids.status === wanted) {
      return;
    }
    await mutate([
      {
        campaignOperation: {
          update: {
            resourceName: ids.campaign,
            status: wanted === 'ACTIVE' ? 'ENABLED' : 'PAUSED',
          },
          updateMask: 'status',
        },
      },
    ]);
    ids.status = wanted;
    await save();
  }
}
