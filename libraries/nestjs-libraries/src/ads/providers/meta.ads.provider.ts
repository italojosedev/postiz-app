import { Injectable } from '@nestjs/common';
import { AdPlatform } from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import {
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
  AdsSyncVariant,
  AdWantedStatus,
  adTrackingUrl,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

const META_ADS_API_VERSION = 'v25.0';
const META_ADS_SCOPES =
  'ads_management,ads_read,pages_show_list,business_management';
dayjs.extend(utc);
dayjs.extend(timezone);

const META_RATE_LIMIT_CODES = [4, 17, 613, 80000, 80003, 80004, 80014];
const META_OPTIMIZATION_GOALS: Record<string, string> = {
  OUTCOME_AWARENESS: 'REACH',
  OUTCOME_TRAFFIC: 'LANDING_PAGE_VIEWS',
  OUTCOME_SALES: 'OFFSITE_CONVERSIONS',
  OUTCOME_LEADS: 'OFFSITE_CONVERSIONS',
};
const META_PIXEL_EVENTS: Record<string, string> = {
  OUTCOME_SALES: 'PURCHASE',
  OUTCOME_LEADS: 'LEAD',
};

// What a Meta sync keeps in AdDeployment.externalIds; `status` is the last
// status sent to each campaign / ad set / ad id
interface MetaExternalIds {
  campaignId?: string;
  adSetId?: string;
  pixelId?: string;
  budgetCents?: number;
  ads: Record<string, string>;
  creatives: Record<string, string>;
  media: Record<string, { hash?: string; videoId?: string }>;
  status: Record<string, AdWantedStatus>;
}

@Injectable()
export class MetaAdsProvider implements AdsProvider {
  platform: AdPlatform = AdPlatform.META;
  name = 'Meta';
  // object_story_spec.page_id is mandatory on every Meta ad
  needsPage = true;
  utmSource = 'meta';
  variantTracked = true;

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
      expiresAt: long.expires_in
        ? new Date(Date.now() + long.expires_in * 1000)
        : null,
      // a person the platform does not name is still shown as someone
      userName: me.name || `${this.name} user`,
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

  // Graph form post: nested objects travel as JSON strings
  private _post(path: string, token: string, fields: Record<string, unknown>) {
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined) {
        continue;
      }
      body.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    }
    return this._graph(path, token, {}, { method: 'POST', body });
  }

  // A create that answers no id must fail before anything is stored
  private async _postNew(
    path: string,
    token: string,
    fields: Record<string, unknown>
  ): Promise<string> {
    const created = await this._post(path, token, fields);
    if (!created?.id) {
      throw new AdsSyncError(
        'ERROR',
        `Meta answered no id for ${path.split('/').pop()}`
      );
    }
    return String(created.id);
  }

  // Per ad and hour for the last `days` dates in the account's time zone;
  // rows of the same hour and variant are summed
  async insights(input: AdsInsightsInput): Promise<AdsInsightHour[]> {
    const ids = input.state.externalIds as Partial<MetaExternalIds>;
    if (!ids.campaignId) {
      return [];
    }
    const { externalId: act, accessToken: token } = input.account;
    const account = await this._graph(`/${act}`, token, {
      fields: 'timezone_name',
    });
    const zone: string | undefined = account.timezone_name;
    if (!zone) {
      throw new AdsSyncError('ERROR', 'Meta did not say the account time zone');
    }
    const today = dayjs().tz(zone);
    const codes = new Map(
      Object.entries(ids.ads || {}).map(([code, adId]) => [adId, code])
    );

    const hours = new Map<string, AdsInsightHour>();
    let page = await this._graph(`/${ids.campaignId}/insights`, token, {
      level: 'ad',
      breakdowns: 'hourly_stats_aggregated_by_advertiser_time_zone',
      time_increment: '1',
      time_range: JSON.stringify({
        since: today.subtract(input.days - 1, 'day').format('YYYY-MM-DD'),
        until: today.format('YYYY-MM-DD'),
      }),
      fields: 'ad_id,spend,impressions,inline_link_clicks,actions',
      limit: '500',
    });
    while (page) {
      for (const row of page.data || []) {
        const hour = dayjs
          .tz(
            `${row.date_start} ${String(
              row.hourly_stats_aggregated_by_advertiser_time_zone
            ).slice(0, 2)}:00`,
            zone
          )
          .utc()
          .toDate();
        const variantCode = codes.get(String(row.ad_id)) ?? '';
        const key = `${hour.toISOString()}|${variantCode}`;
        const sum = hours.get(key) ?? {
          hour,
          variantCode,
          spendCents: 0,
          impressions: 0,
          clicks: 0,
          claimedPurchases: 0,
        };
        sum.spendCents += Math.round(Number(row.spend || 0) * 100);
        sum.impressions += Number(row.impressions || 0);
        sum.clicks += Number(row.inline_link_clicks || 0);
        sum.claimedPurchases += Number(
          (row.actions || []).find(
            (action: any) =>
              action.action_type === 'offsite_conversion.fb_pixel_purchase'
          )?.value || 0
        );
        hours.set(key, sum);
      }
      // the next page link carries its own query and token
      const next = page.paging?.next ? new URL(page.paging.next) : null;
      page = next
        ? await this._graph(
            next.pathname.replace(`/${META_ADS_API_VERSION}`, ''),
            null,
            Object.fromEntries(next.searchParams)
          )
        : null;
    }
    return [...hours.values()];
  }

  // Creates what is missing, then sets budget and status; every created id is
  // saved at once so a retry after any failure reuses it
  async sync(input: AdsSyncInput): Promise<AdsSyncState> {
    const stored = input.state.externalIds as Partial<MetaExternalIds>;
    const wanted = input.campaign.wanted;
    // Nothing exists yet, so there is nothing to pause
    if (wanted === 'PAUSED' && !stored.campaignId) {
      return input.state;
    }
    if (wanted === 'ACTIVE' && !input.account.pageId) {
      throw new AdsSyncError('ERROR', 'Meta needs a Facebook Page to run ads');
    }

    const ids: MetaExternalIds = {
      ...stored,
      ads: { ...stored.ads },
      creatives: { ...stored.creatives },
      media: { ...stored.media },
      status: { ...stored.status },
    };
    const state: AdsSyncState = {
      nativeType: input.state.nativeType,
      externalIds: ids as unknown as Record<string, unknown>,
      texts: [],
      interests: [...(input.state.interests || [])],
    };
    const save = () => input.save(state);

    if (wanted === 'ACTIVE') {
      await this._create(input, state, ids, save);
    }

    // Pausing first, so a budget edit Meta refuses never keeps it spending
    if (wanted === 'PAUSED') {
      await this._status(input, ids, save);
      await this._budget(input, ids, save);
    } else {
      await this._budget(input, ids, save);
      await this._status(input, ids, save);
    }
    return state;
  }

  private async _create(
    input: AdsSyncInput,
    state: AdsSyncState,
    ids: MetaExternalIds,
    save: () => Promise<void>
  ) {
    const { externalId: act, accessToken: token } = input.account;
    const { campaign } = input;

    if (!state.nativeType) {
      state.nativeType = await this._nativeType(input, ids);
    }

    if (!state.interests.length && campaign.interests.length) {
      for (const label of campaign.interests) {
        const found = await this._graph('/search', token, {
          type: 'adinterest',
          q: label,
          limit: '1',
        });
        state.interests.push({
          label,
          ids: (found.data || [])
            .slice(0, 1)
            .map((interest: any) => String(interest.id)),
        });
      }
    }

    if (!ids.campaignId) {
      const campaignId = await this._postNew(`/${act}/campaigns`, token, {
        name: campaign.name,
        objective: state.nativeType,
        status: 'PAUSED',
        special_ad_categories: [],
        // the budget lives on the ad set
        is_adset_budget_sharing_enabled: false,
      });
      ids.campaignId = campaignId;
      ids.status[campaignId] = 'PAUSED';
      await save();
    }

    if (!ids.adSetId) {
      const interestIds = state.interests.flatMap((interest) => interest.ids);
      const adSetId = await this._postNew(`/${act}/adsets`, token, {
        name: `Ages ${campaign.ageMin} to ${campaign.ageMax}`,
        campaign_id: ids.campaignId,
        daily_budget: input.dailyBudgetCents,
        billing_event: 'IMPRESSIONS',
        optimization_goal: META_OPTIMIZATION_GOALS[state.nativeType],
        bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
        destination_type:
          state.nativeType === 'OUTCOME_TRAFFIC' ? 'WEBSITE' : undefined,
        promoted_object: this._promotedObject(input, state, ids),
        targeting: {
          age_min: campaign.ageMin,
          age_max: campaign.ageMax,
          geo_locations: { countries: [input.account.country] },
          ...(interestIds.length
            ? {
                flexible_spec: [
                  { interests: interestIds.map((id) => ({ id })) },
                ],
              }
            : {}),
          // keep the age and interests the campaign asked for
          targeting_automation: { advantage_audience: 0 },
        },
        status: 'PAUSED',
      });
      ids.adSetId = adSetId;
      ids.budgetCents = input.dailyBudgetCents;
      ids.status[adSetId] = 'PAUSED';
      await save();
    }

    for (const variant of input.variants) {
      if (ids.ads[variant.code]) {
        continue;
      }
      if (!ids.creatives[variant.code]) {
        const media = await this._media(input, variant, ids, save);
        const link = adTrackingUrl(
          campaign.landingUrl,
          this.utmSource,
          campaign.trackingKey,
          variant.code
        );
        const creativeId = await this._postNew(`/${act}/adcreatives`, token, {
          object_story_spec: {
            page_id: input.account.pageId,
            ...(media.videoId
              ? {
                  video_data: {
                    video_id: media.videoId,
                    image_url: await this._videoThumbnail(
                      input,
                      variant,
                      media.videoId
                    ),
                    message: variant.copyText,
                    call_to_action: { type: 'LEARN_MORE', value: { link } },
                  },
                }
              : {
                  link_data: {
                    message: variant.copyText,
                    link,
                    image_hash: media.hash,
                  },
                }),
          },
        });
        ids.creatives[variant.code] = creativeId;
        await save();
      }
      const adId = await this._postNew(`/${act}/ads`, token, {
        name: variant.code,
        adset_id: ids.adSetId,
        creative: { creative_id: ids.creatives[variant.code] },
        status: 'PAUSED',
      });
      ids.ads[variant.code] = adId;
      ids.status[adId] = 'PAUSED';
      await save();
    }
  }

  // Sales and leads point at the pixel; awareness speaks as the Page
  private _promotedObject(
    input: AdsSyncInput,
    state: AdsSyncState,
    ids: MetaExternalIds
  ) {
    const pixelEvent = META_PIXEL_EVENTS[state.nativeType];
    if (pixelEvent && ids.pixelId) {
      return { pixel_id: ids.pixelId, custom_event_type: pixelEvent };
    }
    if (state.nativeType === 'OUTCOME_AWARENESS') {
      return { page_id: input.account.pageId };
    }
    return undefined;
  }

  // A video creative needs its thumbnail, which exists once Meta finished
  // processing the upload; until then the sync fails and is retried
  private async _videoThumbnail(
    input: AdsSyncInput,
    variant: AdsSyncVariant,
    videoId: string
  ): Promise<string> {
    const video = await this._graph(`/${videoId}`, input.account.accessToken, {
      fields: 'status,picture',
    });
    if (video.status?.video_status !== 'ready' || !video.picture) {
      throw new AdsSyncError(
        'ERROR',
        `The video ${variant.asset.name} is still being processed by Meta.`
      );
    }
    return video.picture;
  }

  // Meta takes an image as base64 bytes
  private async _imageBytes(variant: AdsSyncVariant) {
    const failed = () =>
      new AdsSyncError(
        'ERROR',
        `Could not download the image ${variant.asset.name}`
      );
    const response = await fetch(variant.asset.url).catch(() => {
      throw failed();
    });
    if (!response.ok) {
      throw failed();
    }
    return Buffer.from(await response.arrayBuffer()).toString('base64');
  }

  // C1-5: sales and leads need the account's pixel, else they run as traffic
  private async _nativeType(input: AdsSyncInput, ids: MetaExternalIds) {
    if (input.campaign.objective === 'AWARENESS') {
      return 'OUTCOME_AWARENESS';
    }
    const pixels = await this._graph(
      `/${input.account.externalId}/adspixels`,
      input.account.accessToken,
      { fields: 'id', limit: '1' }
    );
    const pixelId = pixels.data?.[0]?.id;
    if (!pixelId) {
      return 'OUTCOME_TRAFFIC';
    }
    ids.pixelId = String(pixelId);
    return input.campaign.objective === 'SALES'
      ? 'OUTCOME_SALES'
      : 'OUTCOME_LEADS';
  }

  // One upload per asset url, shared by the variants that use it
  private async _media(
    input: AdsSyncInput,
    variant: AdsSyncVariant,
    ids: MetaExternalIds,
    save: () => Promise<void>
  ) {
    const { externalId: act, accessToken: token } = input.account;
    const url = variant.asset.url;
    if (!ids.media[url]) {
      if (variant.asset.kind === 'VIDEO') {
        const videoId = await this._postNew(`/${act}/advideos`, token, {
          file_url: url,
        });
        ids.media[url] = { videoId };
      } else {
        const image = await this._post(`/${act}/adimages`, token, {
          bytes: await this._imageBytes(variant),
        });
        const hash = Object.values<any>(image.images || {})[0]?.hash;
        if (!hash) {
          throw new AdsSyncError(
            'ERROR',
            `Meta did not take the image ${variant.asset.name}`
          );
        }
        ids.media[url] = { hash };
      }
      await save();
    }
    return ids.media[url];
  }

  private async _budget(
    input: AdsSyncInput,
    ids: MetaExternalIds,
    save: () => Promise<void>
  ) {
    if (!ids.adSetId || ids.budgetCents === input.dailyBudgetCents) {
      return;
    }
    await this._post(`/${ids.adSetId}`, input.account.accessToken, {
      daily_budget: input.dailyBudgetCents,
    });
    ids.budgetCents = input.dailyBudgetCents;
    await save();
  }

  // Pausing goes top-down so spending stops with the first call; activating
  // goes bottom-up so the campaign goes live last. The ad of a variant that is
  // no longer enabled is paused.
  private async _status(
    input: AdsSyncInput,
    ids: MetaExternalIds,
    save: () => Promise<void>
  ) {
    const wanted = input.campaign.wanted;
    const enabled = new Set(input.variants.map((variant) => variant.code));
    const ads = Object.entries(ids.ads).map(
      ([code, id]): [string, AdWantedStatus] => [
        id,
        wanted === 'ACTIVE' && enabled.has(code) ? 'ACTIVE' : 'PAUSED',
      ]
    );
    const parents: [string, AdWantedStatus][] = [
      ids.campaignId,
      ids.adSetId,
    ].flatMap((id) => (id ? [[id, wanted] as [string, AdWantedStatus]] : []));
    const ordered =
      wanted === 'PAUSED'
        ? [...parents, ...ads]
        : [...ads, ...parents.reverse()];

    for (const [id, status] of ordered) {
      if (ids.status[id] === status) {
        continue;
      }
      await this._post(`/${id}`, input.account.accessToken, { status });
      ids.status[id] = status;
      await save();
    }
  }
}
