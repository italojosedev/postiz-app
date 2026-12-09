import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetaAdsProvider } from '@gitroom/nestjs-libraries/ads/providers/meta.ads.provider';
import {
  AdsAuthExpiredError,
  AdsSyncError,
  AdsSyncInput,
  AdsSyncState,
  AdsSyncVariant,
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

  it('authenticate names the person after the platform when Meta gives no name', async () => {
    fetchMock
      .mockImplementationOnce(() => json({ access_token: 'short-token' }))
      .mockImplementationOnce(() => json({ access_token: 'long-token' }))
      .mockImplementationOnce(() => json({ id: '1' }));

    const result = await provider.authenticate('the-code');

    expect(result.userName).toBe('Meta user');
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

  it.each([4, 613, 80004])('a %s error is RATE_LIMITED', async (code) => {
    fetchMock.mockImplementation(() => graphError(code, 'Slow down'));
    const error = await provider.accounts(auth).catch((e) => e);
    expect(error).toBeInstanceOf(AdsSyncError);
    expect(error.reason).toBe('RATE_LIMITED');
  });

  it('a 190 inside an HTTP 200 body is AdsAuthExpiredError', async () => {
    fetchMock.mockImplementation(() =>
      json({ error: { code: 190, message: 'Session expired' } })
    );
    await expect(provider.accounts(auth)).rejects.toBeInstanceOf(
      AdsAuthExpiredError
    );
  });

  it('authenticate has no expiry when Meta sends none', async () => {
    fetchMock
      .mockImplementationOnce(() => json({ access_token: 'short-token' }))
      .mockImplementationOnce(() => json({ access_token: 'long-token' }))
      .mockImplementationOnce(() => json({ name: 'Lena Park', id: '1' }));

    const result = await provider.authenticate('the-code');

    expect(result.expiresAt).toBeNull();
  });

  describe('sync', () => {
    interface GraphCall {
      method: string;
      path: string;
      query: URLSearchParams;
      body: URLSearchParams;
    }
    type Route = (call: GraphCall) => unknown;

    let calls: GraphCall[];
    let saved: AdsSyncState[];

    const field = (call: GraphCall, name: string) =>
      JSON.parse(call.body.get(name)!);

    const posts = (path: string) =>
      calls.filter((call) => call.method === 'POST' && call.path === path);

    const activations = () =>
      calls
        .filter((call) => call.body.get('status') === 'ACTIVE')
        .map((call) => call.path);

    const counter = (prefix: string) => {
      let next = 0;
      return () => ({ id: `${prefix}${++next}` });
    };

    const graphCalls = () =>
      calls.filter((call) => !call.path.startsWith('https://'));

    const downloads = () =>
      calls.filter((call) => call.path.startsWith('https://'));

    const imageBytes = (url: string) =>
      Buffer.from(`image-of-${url}`).toString('base64');

    // Answers by method + path and records every call; a POST on an object
    // id (status or budget update) answers success. A url outside the Graph
    // API is an asset download, recorded with the full url as path.
    const stubGraph = (
      overrides: Record<string, Route> = {},
      assetStatus = 200
    ) => {
      const routes: Record<string, Route> = {
        'GET /act_1/adspixels': () => ({ data: [{ id: 'px1' }] }),
        'GET /search': (call) => ({
          data: [
            { id: `int-${call.query.get('q')}`, name: call.query.get('q') },
          ],
        }),
        'POST /act_1/campaigns': () => ({ id: 'camp1' }),
        'POST /act_1/adsets': () => ({ id: 'set1' }),
        'POST /act_1/adimages': () => ({
          images: { bytes: { hash: 'hash-a' } },
        }),
        'POST /act_1/advideos': () => ({ id: 'vid1' }),
        'GET /vid1': () => ({
          status: { video_status: 'ready' },
          picture: 'https://fb.example.com/thumb-vid1.jpg',
        }),
        'POST /act_1/adcreatives': counter('cre'),
        'POST /act_1/ads': counter('ad'),
        ...overrides,
      };
      calls = [];
      fetchMock.mockImplementation((url: string, init?: RequestInit) => {
        const parsed = new URL(url);
        if (parsed.host !== 'graph.facebook.com') {
          calls.push({
            method: init?.method || 'GET',
            path: url,
            query: parsed.searchParams,
            body: new URLSearchParams(),
          });
          return Promise.resolve({
            ok: assetStatus === 200,
            status: assetStatus,
            arrayBuffer: () =>
              Promise.resolve(new TextEncoder().encode(`image-of-${url}`)),
          });
        }
        const call: GraphCall = {
          method: init?.method || 'GET',
          path: parsed.pathname.replace('/v25.0', ''),
          query: parsed.searchParams,
          body: new URLSearchParams((init?.body as URLSearchParams) || ''),
        };
        calls.push(call);
        const route = routes[`${call.method} ${call.path}`];
        if (route) {
          return json(route(call));
        }
        if (call.method === 'POST' && !call.path.startsWith('/act_')) {
          return json({ success: true });
        }
        return graphError(100, `No route for ${call.method} ${call.path}`);
      });
    };

    const variants: AdsSyncVariant[] = [
      {
        code: 'A1',
        copyName: 'Short',
        copyText: 'Buy the summer kit',
        asset: {
          kind: 'IMAGE',
          url: 'https://cdn.example.com/a.jpg',
          name: 'a.jpg',
        },
      },
      {
        code: 'B1',
        copyName: 'Long',
        copyText: 'Watch the summer kit',
        asset: {
          kind: 'VIDEO',
          url: 'https://cdn.example.com/b.mp4',
          name: 'b.mp4',
        },
      },
    ];

    const created = {
      campaignId: 'camp1',
      adSetId: 'set1',
      pixelId: 'px1',
      budgetCents: 1500,
      ads: { A1: 'ad1', B1: 'ad2' },
      creatives: { A1: 'cre1', B1: 'cre2' },
      media: {
        'https://cdn.example.com/a.jpg': { hash: 'hash-a' },
        'https://cdn.example.com/b.mp4': { videoId: 'vid1' },
      },
      status: {
        camp1: 'ACTIVE',
        set1: 'ACTIVE',
        ad1: 'ACTIVE',
        ad2: 'ACTIVE',
      },
    };

    const syncInput = (
      overrides: {
        campaign?: Partial<AdsSyncInput['campaign']>;
        state?: Partial<AdsSyncState>;
        variants?: AdsSyncVariant[];
        dailyBudgetCents?: number;
      } = {}
    ): AdsSyncInput => ({
      account: {
        externalId: 'act_1',
        accessToken: 'ads-token',
        refreshToken: null,
        country: 'BR',
        pageId: 'page-1',
      },
      campaign: {
        name: 'Summer kit',
        objective: 'SALES',
        trackingKey: 'trk-9',
        landingUrl: 'https://shop.example.com/kit?ref=home',
        ageMin: 25,
        ageMax: 45,
        interests: ['Yoga'],
        wanted: 'ACTIVE',
        ...overrides.campaign,
      },
      dailyBudgetCents: overrides.dailyBudgetCents ?? 1500,
      currency: 'BRL',
      variants: overrides.variants ?? variants,
      state: {
        nativeType: '',
        externalIds: {},
        texts: [],
        interests: [],
        ...overrides.state,
      },
      save: async (state) => {
        saved.push(JSON.parse(JSON.stringify(state)));
      },
    });

    // what a finished first sync stored
    const runningState = (
      externalIds: Record<string, unknown> = created
    ): Partial<AdsSyncState> => ({
      nativeType: 'OUTCOME_SALES',
      externalIds: JSON.parse(JSON.stringify(externalIds)),
      interests: [{ label: 'Yoga', ids: ['int-Yoga'] }],
    });

    beforeEach(() => {
      saved = [];
    });

    it('creates campaign, ad set, one creative and one ad per variant, all PAUSED, then activates', async () => {
      stubGraph();

      const result = await provider.sync(syncInput());

      expect(
        graphCalls().every(
          (call) => call.query.get('access_token') === 'ads-token'
        )
      ).toBe(true);
      // the token never goes to the asset host
      expect(downloads().map((call) => call.path)).toEqual([
        'https://cdn.example.com/a.jpg',
      ]);
      expect(downloads()[0].query.has('access_token')).toBe(false);

      const [campaign] = posts('/act_1/campaigns');
      expect(campaign.body.get('name')).toBe('Summer kit');
      expect(campaign.body.get('objective')).toBe('OUTCOME_SALES');
      expect(campaign.body.get('status')).toBe('PAUSED');
      expect(field(campaign, 'special_ad_categories')).toEqual([]);
      expect(field(campaign, 'is_adset_budget_sharing_enabled')).toBe(false);

      const [adSet] = posts('/act_1/adsets');
      expect(adSet.body.get('name')).toBe('Ages 25 to 45');
      expect(adSet.body.get('campaign_id')).toBe('camp1');
      expect(adSet.body.get('daily_budget')).toBe('1500');
      expect(adSet.body.get('billing_event')).toBe('IMPRESSIONS');
      expect(adSet.body.get('optimization_goal')).toBe('OFFSITE_CONVERSIONS');
      expect(adSet.body.get('bid_strategy')).toBe('LOWEST_COST_WITHOUT_CAP');
      expect(adSet.body.get('status')).toBe('PAUSED');
      expect(adSet.body.has('destination_type')).toBe(false);
      expect(field(adSet, 'promoted_object')).toEqual({
        pixel_id: 'px1',
        custom_event_type: 'PURCHASE',
      });
      expect(field(adSet, 'targeting')).toEqual({
        age_min: 25,
        age_max: 45,
        geo_locations: { countries: ['BR'] },
        flexible_spec: [{ interests: [{ id: 'int-Yoga' }] }],
        targeting_automation: { advantage_audience: 0 },
      });

      const [image] = posts('/act_1/adimages');
      expect(image.body.get('bytes')).toBe(
        imageBytes('https://cdn.example.com/a.jpg')
      );
      expect(image.body.has('url')).toBe(false);
      const [video] = posts('/act_1/advideos');
      expect(video.body.get('file_url')).toBe('https://cdn.example.com/b.mp4');
      const thumbnail = calls.find((call) => call.path === '/vid1')!;
      expect(thumbnail.method).toBe('GET');
      expect(thumbnail.query.get('fields')).toBe('status,picture');

      const creatives = posts('/act_1/adcreatives');
      expect(creatives).toHaveLength(2);
      const imageSpec = field(creatives[0], 'object_story_spec');
      expect(imageSpec.page_id).toBe('page-1');
      expect(imageSpec.link_data.message).toBe('Buy the summer kit');
      expect(imageSpec.link_data.image_hash).toBe('hash-a');
      const videoSpec = field(creatives[1], 'object_story_spec');
      expect(videoSpec.page_id).toBe('page-1');
      expect(videoSpec.video_data.video_id).toBe('vid1');
      expect(videoSpec.video_data.image_url).toBe(
        'https://fb.example.com/thumb-vid1.jpg'
      );
      expect(videoSpec.video_data.message).toBe('Watch the summer kit');
      expect(videoSpec.video_data.call_to_action.type).toBe('LEARN_MORE');

      const ads = posts('/act_1/ads');
      expect(ads.map((ad) => ad.body.get('name'))).toEqual(['A1', 'B1']);
      expect(ads.every((ad) => ad.body.get('adset_id') === 'set1')).toBe(true);
      expect(ads.every((ad) => ad.body.get('status') === 'PAUSED')).toBe(true);
      expect(field(ads[0], 'creative')).toEqual({ creative_id: 'cre1' });
      expect(field(ads[1], 'creative')).toEqual({ creative_id: 'cre2' });

      // activated only after everything exists, the campaign last
      const firstActivation = calls.findIndex(
        (call) => call.body.get('status') === 'ACTIVE'
      );
      const lastCreate = calls
        .map((call) => call.path)
        .lastIndexOf('/act_1/ads');
      expect(firstActivation).toBeGreaterThan(lastCreate);
      expect(activations()).toEqual(['/ad1', '/ad2', '/set1', '/camp1']);
      // the ad set was created with the budget: no budget update
      expect(posts('/set1').some((call) => call.body.has('daily_budget'))).toBe(
        false
      );

      expect(result).toEqual({
        nativeType: 'OUTCOME_SALES',
        externalIds: created,
        texts: [],
        interests: [{ label: 'Yoga', ids: ['int-Yoga'] }],
      });
    });

    it('saves after every created object so a failure keeps the ids', async () => {
      stubGraph({
        'POST /act_1/adcreatives': () => ({
          error: { code: 100, message: 'Bad creative' },
        }),
      });

      const error = await provider.sync(syncInput()).catch((e) => e);

      expect(error).toBeInstanceOf(AdsSyncError);
      expect(saved[0].externalIds).toMatchObject({ campaignId: 'camp1' });
      expect(saved[0].nativeType).toBe('OUTCOME_SALES');
      expect(saved[saved.length - 1].externalIds).toMatchObject({
        campaignId: 'camp1',
        adSetId: 'set1',
        media: {
          'https://cdn.example.com/a.jpg': { hash: 'hash-a' },
        },
      });
    });

    it('a create answer without an id fails before anything is stored', async () => {
      stubGraph({ 'POST /act_1/campaigns': () => ({}) });

      const error = await provider.sync(syncInput()).catch((e) => e);

      expect(error).toBeInstanceOf(AdsSyncError);
      expect(error.reason).toBe('ERROR');
      expect(saved).toHaveLength(0);
      expect(posts('/act_1/adsets')).toHaveLength(0);
    });

    it('an image that cannot be downloaded fails naming it', async () => {
      stubGraph({}, 404);

      const error = await provider.sync(syncInput()).catch((e) => e);

      expect(error).toBeInstanceOf(AdsSyncError);
      expect(error.reason).toBe('ERROR');
      expect(error.message).toContain('a.jpg');
      expect(posts('/act_1/adimages')).toHaveLength(0);
    });

    it('a cached image hash skips the download', async () => {
      stubGraph();

      await provider.sync(
        syncInput({
          state: runningState({
            campaignId: 'camp1',
            adSetId: 'set1',
            pixelId: 'px1',
            budgetCents: 1500,
            media: { 'https://cdn.example.com/a.jpg': { hash: 'hash-a' } },
            status: { camp1: 'ACTIVE', set1: 'ACTIVE' },
          }),
          variants: [variants[0]],
        })
      );

      expect(downloads()).toHaveLength(0);
      expect(posts('/act_1/adimages')).toHaveLength(0);
      expect(
        field(posts('/act_1/adcreatives')[0], 'object_story_spec').link_data
          .image_hash
      ).toBe('hash-a');
    });

    it('a video Meta is still processing fails without a creative', async () => {
      stubGraph({
        'GET /vid1': () => ({ status: { video_status: 'processing' } }),
      });

      const error = await provider
        .sync(syncInput({ variants: [variants[1]] }))
        .catch((e) => e);

      expect(error).toBeInstanceOf(AdsSyncError);
      expect(error.reason).toBe('ERROR');
      expect(error.message).toBe(
        'The video b.mp4 is still being processed by Meta.'
      );
      expect(posts('/act_1/adcreatives')).toHaveLength(0);
      // the upload is kept, so the retry does not upload it again
      expect(saved[saved.length - 1].externalIds).toMatchObject({
        media: { 'https://cdn.example.com/b.mp4': { videoId: 'vid1' } },
      });
    });

    it('a retry with the video uploaded reads its thumbnail and makes the creative', async () => {
      stubGraph();

      await provider.sync(
        syncInput({
          state: runningState({
            campaignId: 'camp1',
            adSetId: 'set1',
            pixelId: 'px1',
            budgetCents: 1500,
            media: { 'https://cdn.example.com/b.mp4': { videoId: 'vid1' } },
            status: { camp1: 'ACTIVE', set1: 'ACTIVE' },
          }),
          variants: [variants[1]],
        })
      );

      expect(posts('/act_1/advideos')).toHaveLength(0);
      expect(calls.some((call) => call.path === '/vid1')).toBe(true);
      expect(
        field(posts('/act_1/adcreatives')[0], 'object_story_spec').video_data
          .image_url
      ).toBe('https://fb.example.com/thumb-vid1.jpg');
    });

    it('retries reuse the ids already created', async () => {
      stubGraph();

      await provider.sync(
        syncInput({
          state: runningState({
            campaignId: 'camp1',
            adSetId: 'set1',
            pixelId: 'px1',
            budgetCents: 1500,
            status: { camp1: 'PAUSED', set1: 'PAUSED' },
          }),
        })
      );

      expect(posts('/act_1/campaigns')).toHaveLength(0);
      expect(posts('/act_1/adsets')).toHaveLength(0);
      expect(calls.some((call) => call.path === '/act_1/adspixels')).toBe(
        false
      );
      expect(calls.some((call) => call.path === '/search')).toBe(false);
      const ads = posts('/act_1/ads');
      expect(ads).toHaveLength(2);
      expect(ads[0].body.get('adset_id')).toBe('set1');
    });

    it('uses OUTCOME_TRAFFIC when the account has no pixel', async () => {
      stubGraph({ 'GET /act_1/adspixels': () => ({ data: [] }) });

      const result = await provider.sync(
        syncInput({ campaign: { objective: 'LEAD_GENERATION' } })
      );

      const pixels = calls.find((call) => call.path === '/act_1/adspixels')!;
      expect(pixels.query.get('fields')).toBe('id');
      expect(pixels.query.get('limit')).toBe('1');
      expect(posts('/act_1/campaigns')[0].body.get('objective')).toBe(
        'OUTCOME_TRAFFIC'
      );
      const [adSet] = posts('/act_1/adsets');
      expect(adSet.body.get('optimization_goal')).toBe('LANDING_PAGE_VIEWS');
      expect(adSet.body.get('destination_type')).toBe('WEBSITE');
      expect(adSet.body.has('promoted_object')).toBe(false);
      expect(result.nativeType).toBe('OUTCOME_TRAFFIC');
      expect(result.externalIds.pixelId).toBeUndefined();
    });

    it('OUTCOME_SALES with the pixel', async () => {
      stubGraph();

      const result = await provider.sync(syncInput());

      expect(posts('/act_1/campaigns')[0].body.get('objective')).toBe(
        'OUTCOME_SALES'
      );
      expect(result.nativeType).toBe('OUTCOME_SALES');
      expect(result.externalIds.pixelId).toBe('px1');
    });

    it('uses OUTCOME_LEADS with the pixel for lead generation', async () => {
      stubGraph();

      await provider.sync(
        syncInput({ campaign: { objective: 'LEAD_GENERATION' } })
      );

      expect(posts('/act_1/campaigns')[0].body.get('objective')).toBe(
        'OUTCOME_LEADS'
      );
      expect(field(posts('/act_1/adsets')[0], 'promoted_object')).toEqual({
        pixel_id: 'px1',
        custom_event_type: 'LEAD',
      });
    });

    it('uses OUTCOME_AWARENESS with REACH and reads no pixel', async () => {
      stubGraph();

      await provider.sync(syncInput({ campaign: { objective: 'AWARENESS' } }));

      expect(calls.some((call) => call.path === '/act_1/adspixels')).toBe(
        false
      );
      expect(posts('/act_1/campaigns')[0].body.get('objective')).toBe(
        'OUTCOME_AWARENESS'
      );
      const [adSet] = posts('/act_1/adsets');
      expect(adSet.body.get('optimization_goal')).toBe('REACH');
      expect(adSet.body.has('destination_type')).toBe(false);
      expect(field(adSet, 'promoted_object')).toEqual({ page_id: 'page-1' });
    });

    it('a new variant adds only its ad', async () => {
      stubGraph({
        'POST /act_1/adcreatives': () => ({ id: 'cre3' }),
        'POST /act_1/ads': () => ({ id: 'ad3' }),
      });
      const third: AdsSyncVariant = {
        code: 'C1',
        copyName: 'Short',
        copyText: 'Third copy',
        asset: {
          kind: 'IMAGE',
          url: 'https://cdn.example.com/a.jpg',
          name: 'a.jpg',
        },
      };

      const result = await provider.sync(
        syncInput({ state: runningState(), variants: [...variants, third] })
      );

      expect(posts('/act_1/campaigns')).toHaveLength(0);
      expect(posts('/act_1/adsets')).toHaveLength(0);
      // the image was already uploaded for A1
      expect(posts('/act_1/adimages')).toHaveLength(0);
      expect(posts('/act_1/advideos')).toHaveLength(0);
      expect(posts('/act_1/adcreatives')).toHaveLength(1);
      const ads = posts('/act_1/ads');
      expect(ads).toHaveLength(1);
      expect(ads[0].body.get('name')).toBe('C1');
      expect(activations()).toEqual(['/ad3']);
      expect(result.externalIds.ads).toEqual({
        A1: 'ad1',
        B1: 'ad2',
        C1: 'ad3',
      });
    });

    it('a budget change updates only the ad set budget', async () => {
      stubGraph();

      const result = await provider.sync(
        syncInput({ state: runningState(), dailyBudgetCents: 2500 })
      );

      expect(calls).toHaveLength(1);
      expect(calls[0].method).toBe('POST');
      expect(calls[0].path).toBe('/set1');
      expect(calls[0].body.get('daily_budget')).toBe('2500');
      expect(result.externalIds.budgetCents).toBe(2500);
      expect(saved[saved.length - 1].externalIds.budgetCents).toBe(2500);
    });

    it('wanted PAUSED pauses without creating ads when they exist', async () => {
      stubGraph();

      const result = await provider.sync(
        syncInput({
          campaign: { wanted: 'PAUSED' },
          state: runningState(),
          variants: [],
        })
      );

      expect(calls.every((call) => call.method === 'POST')).toBe(true);
      expect(calls.every((call) => call.body.get('status') === 'PAUSED')).toBe(
        true
      );
      // the campaign first, so spending stops with the first call
      expect(calls.map((call) => call.path)).toEqual([
        '/camp1',
        '/set1',
        '/ad1',
        '/ad2',
      ]);
      expect(result.externalIds.status).toEqual({
        camp1: 'PAUSED',
        set1: 'PAUSED',
        ad1: 'PAUSED',
        ad2: 'PAUSED',
      });
    });

    it('pausing goes before a budget change', async () => {
      stubGraph();

      await provider.sync(
        syncInput({
          campaign: { wanted: 'PAUSED' },
          state: runningState(),
          variants: [],
          dailyBudgetCents: 900,
        })
      );

      expect(calls[0].path).toBe('/camp1');
      expect(calls[0].body.get('status')).toBe('PAUSED');
      const last = calls[calls.length - 1];
      expect(last.path).toBe('/set1');
      expect(last.body.get('daily_budget')).toBe('900');
    });

    it('wanted PAUSED with nothing created creates nothing', async () => {
      stubGraph();
      const input = syncInput({ campaign: { wanted: 'PAUSED' } });

      const result = await provider.sync(input);

      expect(calls).toHaveLength(0);
      expect(saved).toHaveLength(0);
      expect(result).toEqual(input.state);
    });

    it('a second sync with nothing changed calls nothing', async () => {
      stubGraph();

      await provider.sync(syncInput({ state: runningState() }));

      expect(calls).toHaveLength(0);
    });

    it('pauses the ad of a variant that is no longer enabled', async () => {
      stubGraph();

      await provider.sync(
        syncInput({ state: runningState(), variants: [variants[0]] })
      );

      expect(calls.map((call) => [call.path, call.body.get('status')])).toEqual(
        [['/ad2', 'PAUSED']]
      );
    });

    it('tracking link has utm_source=meta and the variant code', async () => {
      stubGraph();

      await provider.sync(syncInput());

      const [image, video] = posts('/act_1/adcreatives').map((call) =>
        field(call, 'object_story_spec')
      );
      const imageLink = new URL(image.link_data.link);
      expect(imageLink.origin + imageLink.pathname).toBe(
        'https://shop.example.com/kit'
      );
      expect(imageLink.searchParams.get('ref')).toBe('home');
      expect(imageLink.searchParams.get('utm_source')).toBe('meta');
      expect(imageLink.searchParams.get('utm_campaign')).toBe('trk-9');
      expect(imageLink.searchParams.get('utm_content')).toBe('A1');
      const videoLink = new URL(video.video_data.call_to_action.value.link);
      expect(videoLink.searchParams.get('utm_source')).toBe('meta');
      expect(videoLink.searchParams.get('utm_content')).toBe('B1');
    });

    it('an unmatched interest is left out and listed', async () => {
      stubGraph({
        'GET /search': (call) =>
          call.query.get('q') === 'Yoga'
            ? { data: [{ id: 'int-Yoga', name: 'Yoga' }] }
            : { data: [] },
      });

      const result = await provider.sync(
        syncInput({ campaign: { interests: ['Yoga', 'Zzzqx'] } })
      );

      const searches = calls.filter((call) => call.path === '/search');
      expect(searches.map((call) => call.query.get('q'))).toEqual([
        'Yoga',
        'Zzzqx',
      ]);
      expect(searches[0].query.get('type')).toBe('adinterest');
      expect(searches[0].query.get('limit')).toBe('1');
      expect(
        field(posts('/act_1/adsets')[0], 'targeting').flexible_spec
      ).toEqual([{ interests: [{ id: 'int-Yoga' }] }]);
      expect(result.interests).toEqual([
        { label: 'Yoga', ids: ['int-Yoga'] },
        { label: 'Zzzqx', ids: [] },
      ]);
    });

    it('sends no flexible_spec when no interest matched', async () => {
      stubGraph({ 'GET /search': () => ({ data: [] }) });

      await provider.sync(syncInput());

      expect(field(posts('/act_1/adsets')[0], 'targeting')).not.toHaveProperty(
        'flexible_spec'
      );
    });

    it('refuses to create anything without a Facebook Page', async () => {
      stubGraph();
      const input = syncInput();
      input.account.pageId = null;

      const error = await provider.sync(input).catch((e) => e);

      expect(error).toBeInstanceOf(AdsSyncError);
      expect(calls).toHaveLength(0);
    });

    it('a 190 during sync is AdsAuthExpiredError', async () => {
      stubGraph({
        'POST /act_1/campaigns': () => ({
          error: { code: 190, message: 'Token expired' },
        }),
      });

      await expect(provider.sync(syncInput())).rejects.toBeInstanceOf(
        AdsAuthExpiredError
      );
      expect(posts('/act_1/adsets')).toHaveLength(0);
    });
  });

  describe('insights', () => {
    const insightsInput = (campaignId?: string) => ({
      account: {
        externalId: 'act_1',
        accessToken: 'long-token',
        refreshToken: null,
        country: 'BR',
        pageId: 'page-1',
      },
      state: {
        nativeType: 'OUTCOME_TRAFFIC',
        externalIds: { campaignId, ads: { 'v-01': 'ad-1', 'v-02': 'ad-2' } },
        texts: [],
        interests: [],
      },
      days: 3,
    });

    const row = (extra: Record<string, unknown> = {}) => ({
      ad_id: 'ad-2',
      date_start: '2026-12-05',
      hourly_stats_aggregated_by_advertiser_time_zone: '14:00:00 - 14:59:59',
      spend: '12.34',
      impressions: '1000',
      inline_link_clicks: '25',
      ...extra,
    });

    // the time zone answer first, then each insights page in order
    const stubInsights = (pages: unknown[], timezone = 'America/Sao_Paulo') => {
      const queue = [...pages];
      fetchMock.mockImplementation((url: string) => {
        if (new URL(url).pathname.endsWith('/act_1')) {
          return json({ timezone_name: timezone });
        }
        return json(queue.shift());
      });
    };

    const insightCalls = () =>
      fetchMock.mock.calls
        .map(([url]) => new URL(url))
        .filter((url) => url.pathname.endsWith('/insights'));

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-07T15:00:00.000Z'));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('insights reads the campaign per ad and hour', async () => {
      stubInsights([{ data: [row()] }]);

      const hours = await provider.insights(insightsInput('cmp-1'));

      const [call] = insightCalls();
      expect(call.pathname).toBe('/v25.0/cmp-1/insights');
      expect(call.searchParams.get('level')).toBe('ad');
      expect(call.searchParams.get('breakdowns')).toBe(
        'hourly_stats_aggregated_by_advertiser_time_zone'
      );
      expect(call.searchParams.get('time_increment')).toBe('1');
      expect(call.searchParams.get('time_range')).toBe(
        JSON.stringify({ since: '2026-12-05', until: '2026-12-07' })
      );
      expect(call.searchParams.get('fields')).toBe(
        'ad_id,spend,impressions,inline_link_clicks,actions'
      );
      expect(call.searchParams.get('limit')).toBe('500');
      expect(hours).toEqual([
        {
          hour: new Date('2026-12-05T17:00:00.000Z'),
          variantCode: 'v-02',
          spendCents: 1234,
          impressions: 1000,
          clicks: 25,
          claimedPurchases: 0,
        },
      ]);
    });

    it('an unknown ad still counts', async () => {
      stubInsights([{ data: [row({ ad_id: 'by-hand' })] }]);

      const hours = await provider.insights(insightsInput('cmp-1'));

      expect(hours).toHaveLength(1);
      expect(hours[0].variantCode).toBe('');
      expect(hours[0].spendCents).toBe(1234);
    });

    it('rows of the same hour and code are summed', async () => {
      stubInsights([
        {
          data: [
            row({ ad_id: 'x' }),
            row({
              ad_id: 'y',
              impressions: undefined,
              inline_link_clicks: '5',
            }),
          ],
        },
      ]);

      const hours = await provider.insights(insightsInput('cmp-1'));

      expect(hours).toHaveLength(1);
      expect(hours[0]).toMatchObject({
        variantCode: '',
        spendCents: 2468,
        impressions: 1000,
        clicks: 30,
      });
    });

    it('claimed purchases come from the pixel purchase action', async () => {
      stubInsights([
        {
          data: [
            row({
              actions: [
                { action_type: 'link_click', value: '25' },
                {
                  action_type: 'offsite_conversion.fb_pixel_purchase',
                  value: '3',
                },
              ],
            }),
          ],
        },
      ]);

      const hours = await provider.insights(insightsInput('cmp-1'));

      expect(hours[0].claimedPurchases).toBe(3);
    });

    it('pages are followed', async () => {
      stubInsights([
        {
          data: [row()],
          paging: {
            next: 'https://graph.facebook.com/v25.0/cmp-1/insights?after=abc&access_token=long-token',
          },
        },
        {
          data: [
            row({
              ad_id: 'ad-1',
              hourly_stats_aggregated_by_advertiser_time_zone:
                '15:00:00 - 15:59:59',
            }),
          ],
        },
      ]);

      const hours = await provider.insights(insightsInput('cmp-1'));

      expect(insightCalls()).toHaveLength(2);
      expect(insightCalls()[1].searchParams.get('after')).toBe('abc');
      expect(hours.map((hour) => hour.variantCode).sort()).toEqual([
        'v-01',
        'v-02',
      ]);
    });

    it('no campaign id reads nothing', async () => {
      const hours = await provider.insights(insightsInput());

      expect(hours).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a missing time zone fails instead of guessing', async () => {
      fetchMock.mockImplementation((url: string) =>
        new URL(url).pathname.endsWith('/act_1')
          ? json({ id: 'act_1' })
          : json({ data: [row()] })
      );

      await expect(
        provider.insights(insightsInput('cmp-1'))
      ).rejects.toMatchObject({
        reason: 'ERROR',
        message: 'Meta did not say the account time zone',
      });
      expect(insightCalls()).toHaveLength(0);
    });

    it('an expired token throws AdsAuthExpiredError', async () => {
      fetchMock.mockImplementation(() => graphError(190, 'Token expired'));

      await expect(
        provider.insights(insightsInput('cmp-1'))
      ).rejects.toBeInstanceOf(AdsAuthExpiredError);
    });

    it('a rate limit throws RATE_LIMITED', async () => {
      fetchMock.mockImplementation(() => graphError(80004, 'Too many calls'));

      const error = await provider
        .insights(insightsInput('cmp-1'))
        .catch((e) => e);

      expect(error).toBeInstanceOf(AdsSyncError);
      expect(error.reason).toBe('RATE_LIMITED');
    });

    it('a half-hour time zone keeps its offset', async () => {
      stubInsights(
        [
          {
            data: [
              row({
                hourly_stats_aggregated_by_advertiser_time_zone:
                  '09:00:00 - 09:59:59',
              }),
            ],
          },
        ],
        'Asia/Kolkata'
      );

      const hours = await provider.insights(insightsInput('cmp-1'));

      expect(hours[0].hour).toEqual(new Date('2026-12-05T03:30:00.000Z'));
    });
  });
});
