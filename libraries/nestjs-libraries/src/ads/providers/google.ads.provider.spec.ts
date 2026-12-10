import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoogleAdsProvider } from '@gitroom/nestjs-libraries/ads/providers/google.ads.provider';
import {
  AdsAuthExpiredError,
  AdsSyncError,
  AdsSyncInput,
  AdsSyncState,
  AdsSyncVariant,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';
import { OpenaiService } from '@gitroom/nestjs-libraries/openai/openai.service';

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
  const openai = { shortAdTexts: vi.fn() };
  let provider: GoogleAdsProvider;

  beforeEach(() => {
    process.env.GOOGLE_ADS_CLIENT_ID = 'client-id';
    process.env.GOOGLE_ADS_CLIENT_SECRET = 'client-secret';
    process.env.GOOGLE_ADS_DEVELOPER_TOKEN = 'dev-token';
    process.env.FRONTEND_URL = 'https://app.example.com';
    fetchMock.mockReset();
    openai.shortAdTexts.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    provider = new GoogleAdsProvider(openai as unknown as OpenaiService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.GOOGLE_ADS_CLIENT_ID;
    delete process.env.GOOGLE_ADS_CLIENT_SECRET;
    delete process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    delete process.env.FRONTEND_URL;
  });

  it('available needs only the OAuth client id and secret', () => {
    expect(provider.available()).toBe(true);
    delete process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    expect(provider.available()).toBe(true);
    delete process.env.GOOGLE_ADS_CLIENT_SECRET;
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

  it('authenticate names the person after the platform when Google gives no name', async () => {
    fetchMock
      .mockReturnValueOnce(json({ access_token: 'acc', refresh_token: 'ref' }))
      .mockReturnValueOnce(json({ sub: '1' }));

    const result = await provider.authenticate('the-code');

    expect(result.userName).toBe('Google Ads user');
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
      expect(init.headers['developer-token']).toBeUndefined();
      expect(init.headers.Authorization).toBe('Bearer fresh-access');
    }
    const refresh = new URLSearchParams(fetchMock.mock.calls[0][1].body);
    expect(refresh.get('grant_type')).toBe('refresh_token');
    expect(refresh.get('refresh_token')).toBe('refresh-1');
  });

  describe('sync', () => {
    interface AdsCall {
      url: string;
      body: any;
    }

    let calls: AdsCall[];
    let saved: AdsSyncState[];

    const MUTATE =
      'https://googleads.googleapis.com/v26/customers/111/googleAds:mutate';
    const TOKEN = 'https://www.googleapis.com/oauth2/v3/token';

    const mutates = () => calls.filter((call) => call.url === MUTATE);
    const operations = (call: AdsCall) => call.body.mutateOperations as any[];
    const ofKind = (call: AdsCall, kind: string) =>
      operations(call)
        .filter((operation) => operation[kind])
        .map((operation) => operation[kind]);

    // Real resource names for the temporary ids of a create; an update
    // answers its own resource name
    const created: Record<string, string> = {
      campaignBudgetOperation: 'customers/111/campaignBudgets/901',
      campaignOperation: 'customers/111/campaigns/902',
      adGroupOperation: 'customers/111/adGroups/903',
      adGroupAdOperation: 'customers/111/adGroupAds/903~904',
    };

    // Answers the token refresh and every mutate the way Google does: one
    // result per operation, in order. A mutate route answers instead when
    // given (an error, say)
    const stubAds = (mutateRoute?: (call: AdsCall) => Promise<unknown>) => {
      calls = [];
      fetchMock.mockImplementation((url: string, init?: any) => {
        if (url === TOKEN) {
          calls.push({ url, body: new URLSearchParams(init.body) });
          return json({ access_token: 'fresh-access' });
        }
        const call: AdsCall = { url, body: JSON.parse(init.body) };
        calls.push(call);
        if (url !== MUTATE) {
          return json({ error: { message: `No route for ${url}` } }, 404);
        }
        if (mutateRoute) {
          return mutateRoute(call);
        }
        return json({
          mutateOperationResponses: operations(call).map((operation) => {
            const [kind, value] = Object.entries(operation)[0] as [string, any];
            return {
              [kind.replace('Operation', 'Result')]: {
                resourceName: value.update
                  ? value.update.resourceName
                  : created[kind] ?? `customers/111/criteria/${kind}`,
              },
            };
          }),
        });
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
        copyText: 'The summer kit has everything for the beach',
        asset: {
          kind: 'VIDEO',
          url: 'https://cdn.example.com/b.mp4',
          name: 'b.mp4',
        },
      },
      {
        code: 'C1',
        copyName: 'Short',
        copyText: 'Buy the summer kit',
        asset: {
          kind: 'IMAGE',
          url: 'https://cdn.example.com/c.jpg',
          name: 'c.jpg',
        },
      },
    ];

    // 34 characters
    const LONG_HEADLINE = 'A headline of thirty-four letters!';

    // 81 characters
    const LONG_KEYWORD = `summer kit ${'x'.repeat(70)}`;

    const modelTexts = {
      headlines: [
        'Summer kit is here',
        'Everything for the beach',
        'Free shipping today',
        LONG_HEADLINE,
      ],
      descriptions: [
        'The summer kit has everything for the beach, in one box.',
        'Order today and get it this week.',
      ],
      keywords: ['summer kit', 'beach kit', LONG_KEYWORD],
    };

    const maxOf = { HEADLINE: 30, DESCRIPTION: 90, KEYWORD: 80 };

    const sentText = (kind: keyof typeof maxOf, text: string) => ({
      kind,
      text,
      max: maxOf[kind],
      sent: true,
      reason: null,
    });

    const storedTexts: AdsSyncState['texts'] = [
      ...modelTexts.headlines.slice(0, 3).map((t) => sentText('HEADLINE', t)),
      ...modelTexts.descriptions.map((t) => sentText('DESCRIPTION', t)),
      ...modelTexts.keywords.slice(0, 2).map((t) => sentText('KEYWORD', t)),
    ];

    const running = {
      budget: 'customers/111/campaignBudgets/901',
      campaign: 'customers/111/campaigns/902',
      adGroup: 'customers/111/adGroups/903',
      ad: 'customers/111/adGroupAds/903~904',
      budgetCents: 1500,
      status: 'ACTIVE',
    };

    // what a finished first sync stored
    const runningState = (
      externalIds: Record<string, unknown> = running
    ): Partial<AdsSyncState> => ({
      nativeType: 'SEARCH',
      externalIds: { ...externalIds },
      texts: storedTexts.map((text) => ({ ...text })),
    });

    const syncInput = (
      overrides: {
        campaign?: Partial<AdsSyncInput['campaign']>;
        state?: Partial<AdsSyncState>;
        variants?: AdsSyncVariant[];
        dailyBudgetCents?: number;
        country?: string;
      } = {}
    ): AdsSyncInput => ({
      account: {
        externalId: '111',
        accessToken: 'stale-access',
        refreshToken: 'refresh-1',
        country: overrides.country ?? 'BR',
        pageId: null,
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

    beforeEach(() => {
      saved = [];
      openai.shortAdTexts.mockResolvedValue(modelTexts);
    });

    it('writes the texts once and keeps over-limit ones as left out', async () => {
      stubAds();

      const result = await provider.sync(syncInput());

      expect(LONG_HEADLINE).toHaveLength(34);
      expect(LONG_KEYWORD).toHaveLength(81);
      expect(openai.shortAdTexts).toHaveBeenCalledTimes(1);
      const [copies, limits] = openai.shortAdTexts.mock.calls[0];
      // the copies of the enabled variants, each one once
      expect(copies).toEqual([
        { name: 'Short', text: 'Buy the summer kit' },
        { name: 'Long', text: 'The summer kit has everything for the beach' },
      ]);
      expect(limits).toEqual({
        headlines: 5,
        headlineMax: 30,
        descriptions: 4,
        descriptionMax: 90,
        keywords: 10,
        keywordMax: 80,
      });
      expect(result.texts).toEqual([
        ...storedTexts.slice(0, 3),
        {
          kind: 'HEADLINE',
          text: LONG_HEADLINE,
          max: 30,
          sent: false,
          reason: 'TOO_LONG',
        },
        ...storedTexts.slice(3),
        {
          kind: 'KEYWORD',
          text: LONG_KEYWORD,
          max: 80,
          sent: false,
          reason: 'TOO_LONG',
        },
      ]);
      // stored before the mutate, so a failed mutate keeps them
      expect(saved[0].texts).toEqual(result.texts);
      expect(saved[0].externalIds).toEqual({});
      // the text left out is not sent
      const [ad] = ofKind(mutates()[0], 'adGroupAdOperation');
      expect(ad.create.ad.responsiveSearchAd).toEqual({
        headlines: modelTexts.headlines.slice(0, 3).map((text) => ({ text })),
        descriptions: modelTexts.descriptions.map((text) => ({ text })),
      });

      // a later sync never asks for texts again
      await provider.sync(syncInput({ state: result }));
      expect(openai.shortAdTexts).toHaveBeenCalledTimes(1);
    });

    it('fewer than 3 sendable headlines is NOT_ENOUGH_TEXT', async () => {
      stubAds();
      openai.shortAdTexts.mockResolvedValue({
        headlines: ['Summer kit is here', LONG_HEADLINE, 'Free shipping today'],
        descriptions: modelTexts.descriptions,
        keywords: modelTexts.keywords,
      });

      const error = await provider.sync(syncInput()).catch((e) => e);

      expect(error).toBeInstanceOf(AdsSyncError);
      expect(error.reason).toBe('NOT_ENOUGH_TEXT');
      expect(mutates()).toHaveLength(0);
      // kept, so the Platforms tab can show them
      expect(saved).toHaveLength(1);
      expect(
        saved[0].texts
          .filter((text) => text.kind === 'HEADLINE')
          .map((text) => text.sent)
      ).toEqual([true, false, true]);
    });

    it('fewer than 2 sendable descriptions is NOT_ENOUGH_TEXT', async () => {
      stubAds();
      openai.shortAdTexts.mockResolvedValue({
        headlines: modelTexts.headlines,
        descriptions: ['Order today and get it this week.', 'x'.repeat(91)],
        keywords: modelTexts.keywords,
      });

      const error = await provider.sync(syncInput()).catch((e) => e);

      expect(error.reason).toBe('NOT_ENOUGH_TEXT');
      expect(mutates()).toHaveLength(0);
    });

    it('leaves out a headline with "!" as NOT_ALLOWED; too long wins', async () => {
      stubAds();
      openai.shortAdTexts.mockResolvedValue({
        ...modelTexts,
        headlines: [...modelTexts.headlines, 'Big summer sale!'],
      });

      const result = await provider.sync(syncInput());

      const headlines = result.texts.filter((text) => text.kind === 'HEADLINE');
      expect(headlines.slice(3)).toEqual([
        // ends in "!" and is 34 characters: too long is the reason shown
        {
          kind: 'HEADLINE',
          text: LONG_HEADLINE,
          max: 30,
          sent: false,
          reason: 'TOO_LONG',
        },
        {
          kind: 'HEADLINE',
          text: 'Big summer sale!',
          max: 30,
          sent: false,
          reason: 'NOT_ALLOWED',
        },
      ]);
      const [ad] = ofKind(mutates()[0], 'adGroupAdOperation');
      expect(
        ad.create.ad.responsiveSearchAd.headlines.map(
          (headline: { text: string }) => headline.text
        )
      ).toEqual(modelTexts.headlines.slice(0, 3));
    });

    it('leaves out keywords of more than 10 words or with a banned character', async () => {
      stubAds();
      const elevenWords =
        'one two three four five six seven eight nine ten eleven';
      const tenWords = 'one two three four five six seven eight nine ten';
      openai.shortAdTexts.mockResolvedValue({
        ...modelTexts,
        keywords: ['summer kit', elevenWords, 'kit @ beach', tenWords],
      });

      const result = await provider.sync(syncInput());

      expect(
        result.texts
          .filter((text) => text.kind === 'KEYWORD')
          .map(({ text, sent, reason }) => [text, sent, reason])
      ).toEqual([
        ['summer kit', true, null],
        [elevenWords, false, 'NOT_ALLOWED'],
        ['kit @ beach', false, 'NOT_ALLOWED'],
        [tenWords, true, null],
      ]);
      expect(
        ofKind(mutates()[0], 'adGroupCriterionOperation')
          .filter((criterion) => criterion.create.keyword)
          .map((criterion) => criterion.create.keyword.text)
      ).toEqual(['summer kit', tenWords]);
    });

    it.each(['!', '@', '%', ',', '*', '(', ')', ';', '<', '>', '?', '|'])(
      'a keyword with "%s" is NOT_ALLOWED',
      async (character) => {
        stubAds();
        openai.shortAdTexts.mockResolvedValue({
          ...modelTexts,
          keywords: ['summer kit', `beach${character}kit`],
        });

        const result = await provider.sync(syncInput());

        expect(result.texts[result.texts.length - 1]).toMatchObject({
          kind: 'KEYWORD',
          sent: false,
          reason: 'NOT_ALLOWED',
        });
      }
    );

    it('keeps one of two texts of a kind that differ only in case', async () => {
      stubAds();
      openai.shortAdTexts.mockResolvedValue({
        headlines: [...modelTexts.headlines.slice(0, 3), 'SUMMER KIT IS HERE'],
        descriptions: modelTexts.descriptions,
        keywords: ['Summer kit', 'summer kit', 'beach kit'],
      });

      const result = await provider.sync(syncInput());

      expect(
        result.texts
          .filter((text) => text.kind !== 'DESCRIPTION')
          .map(({ text }) => text)
      ).toEqual([
        ...modelTexts.headlines.slice(0, 3),
        'Summer kit',
        'beach kit',
      ]);
    });

    it('only sendable texts count for the minimums', async () => {
      stubAds();
      openai.shortAdTexts.mockResolvedValue({
        ...modelTexts,
        headlines: [
          'Summer kit is here',
          'Free shipping today',
          'Sale!',
          'Now!',
        ],
      });

      const headlines = await provider.sync(syncInput()).catch((e) => e);
      expect(headlines.reason).toBe('NOT_ENOUGH_TEXT');

      stubAds();
      saved = [];
      openai.shortAdTexts.mockResolvedValue({
        ...modelTexts,
        keywords: ['kit, beach', 'kit?'],
      });
      const keywords = await provider.sync(syncInput()).catch((e) => e);
      expect(keywords.reason).toBe('NOT_ENOUGH_TEXT');
      expect(mutates()).toHaveLength(0);
      expect(saved).toHaveLength(1);
    });

    it('no sendable keyword is NOT_ENOUGH_TEXT and no mutate', async () => {
      stubAds();
      openai.shortAdTexts.mockResolvedValue({
        ...modelTexts,
        keywords: [LONG_KEYWORD],
      });

      const error = await provider.sync(syncInput()).catch((e) => e);

      expect(error).toBeInstanceOf(AdsSyncError);
      expect(error.reason).toBe('NOT_ENOUGH_TEXT');
      expect(mutates()).toHaveLength(0);
      // stored before failing, the long one left out
      expect(saved).toHaveLength(1);
      expect(saved[0].texts.filter((text) => text.kind === 'KEYWORD')).toEqual([
        {
          kind: 'KEYWORD',
          text: LONG_KEYWORD,
          max: 80,
          sent: false,
          reason: 'TOO_LONG',
        },
      ]);
    });

    it('a stored set without enough texts fails again without the model', async () => {
      stubAds();
      const texts = storedTexts.map((text) =>
        text.kind === 'HEADLINE'
          ? { ...text, sent: false, reason: 'TOO_LONG' as const }
          : text
      );

      const error = await provider
        .sync(syncInput({ state: { texts } }))
        .catch((e) => e);

      expect(error.reason).toBe('NOT_ENOUGH_TEXT');
      expect(openai.shortAdTexts).not.toHaveBeenCalled();
      expect(calls).toHaveLength(0);
    });

    it('no enabled variant is NOT_ENOUGH_TEXT without the model', async () => {
      stubAds();

      const error = await provider
        .sync(syncInput({ variants: [] }))
        .catch((e) => e);

      expect(error.reason).toBe('NOT_ENOUGH_TEXT');
      expect(openai.shortAdTexts).not.toHaveBeenCalled();
      expect(calls).toHaveLength(0);
    });

    it('no answer from the model is a retryable ERROR and creates nothing', async () => {
      stubAds();
      openai.shortAdTexts.mockResolvedValueOnce(null);

      const empty = await provider.sync(syncInput()).catch((e) => e);
      expect(empty).toBeInstanceOf(AdsSyncError);
      expect(empty.reason).toBe('ERROR');
      expect(empty.message).toBe('Could not write the Google texts');

      const logged = vi
        .spyOn((provider as any)._logger, 'error')
        .mockImplementation(() => undefined);
      openai.shortAdTexts.mockRejectedValueOnce(new Error('timeout'));
      const failed = await provider.sync(syncInput()).catch((e) => e);
      expect(failed.reason).toBe('ERROR');
      expect(failed.message).toBe('Could not write the Google texts');
      // the cause is logged, the reader sees the plain message
      expect(String(logged.mock.calls[0][0])).toContain('timeout');

      expect(calls).toHaveLength(0);
      expect(saved).toHaveLength(0);
    });

    it('creates budget, campaign, location, ad group, ages and the ad in one mutate, PAUSED', async () => {
      stubAds();

      const result = await provider.sync(
        syncInput({ campaign: { wanted: 'ACTIVE' } })
      );

      const [create] = mutates();
      expect(create.body.partialFailure).toBe(false);
      expect(
        operations(create).map((operation) => Object.keys(operation)[0])
      ).toEqual([
        'campaignBudgetOperation',
        'campaignOperation',
        'campaignCriterionOperation',
        'adGroupOperation',
        'adGroupCriterionOperation',
        'adGroupCriterionOperation',
        'adGroupCriterionOperation',
        'adGroupCriterionOperation',
        'adGroupCriterionOperation',
        'adGroupAdOperation',
      ]);

      const [budget] = ofKind(create, 'campaignBudgetOperation');
      expect(budget.create).toEqual({
        resourceName: 'customers/111/campaignBudgets/-1',
        name: 'Summer kit (trk-9)',
        amountMicros: '15000000',
        deliveryMethod: 'STANDARD',
        explicitlyShared: false,
      });

      const [campaign] = ofKind(create, 'campaignOperation');
      expect(campaign.create).toEqual({
        resourceName: 'customers/111/campaigns/-2',
        name: 'Summer kit (trk-9)',
        status: 'PAUSED',
        advertisingChannelType: 'SEARCH',
        campaignBudget: 'customers/111/campaignBudgets/-1',
        targetSpend: {},
        networkSettings: {
          targetGoogleSearch: true,
          targetSearchNetwork: true,
        },
        containsEuPoliticalAdvertising:
          'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
        // C1-9: shown to people in the country, not to those interested in it
        geoTargetTypeSetting: { positiveGeoTargetType: 'PRESENCE' },
      });

      const [location] = ofKind(create, 'campaignCriterionOperation');
      expect(location.create).toEqual({
        campaign: 'customers/111/campaigns/-2',
        location: { geoTargetConstant: 'geoTargetConstants/2076' },
      });

      const [adGroup] = ofKind(create, 'adGroupOperation');
      expect(adGroup.create).toEqual({
        resourceName: 'customers/111/adGroups/-3',
        name: 'Ages 25 to 45',
        campaign: 'customers/111/campaigns/-2',
        status: 'ENABLED',
        type: 'SEARCH_STANDARD',
      });

      // 25 to 45 keeps 25-34, 35-44 and 45-54; the rest is excluded. Then
      // the keywords that fit, broad match (C1-6a)
      expect(
        ofKind(create, 'adGroupCriterionOperation').map(
          (criterion) => criterion.create
        )
      ).toEqual([
        ...['AGE_RANGE_18_24', 'AGE_RANGE_55_64', 'AGE_RANGE_65_UP'].map(
          (type) => ({
            adGroup: 'customers/111/adGroups/-3',
            negative: true,
            ageRange: { type },
          })
        ),
        ...['summer kit', 'beach kit'].map((text) => ({
          adGroup: 'customers/111/adGroups/-3',
          keyword: { text, matchType: 'BROAD' },
        })),
      ]);

      const [ad] = ofKind(create, 'adGroupAdOperation');
      expect(ad.create.adGroup).toBe('customers/111/adGroups/-3');
      expect(ad.create.status).toBe('ENABLED');
      expect(Object.keys(ad.create.ad)).toEqual([
        'finalUrls',
        'responsiveSearchAd',
      ]);

      // no images or videos on Google Search (C1-6)
      expect(JSON.stringify(create.body)).not.toContain('cdn.example.com');

      expect(result.nativeType).toBe('SEARCH');
      expect(result.interests).toEqual([]);
      expect(result.externalIds).toEqual(running);
      // every resource name stored at once, right after the create
      expect(saved[1].externalIds).toEqual({ ...running, status: 'PAUSED' });
    });

    it('US runs in geo target 2840; a country outside the map fails', async () => {
      stubAds();
      await provider.sync(syncInput({ country: 'US' }));
      const [location] = ofKind(mutates()[0], 'campaignCriterionOperation');
      expect(location.create.location.geoTargetConstant).toBe(
        'geoTargetConstants/2840'
      );

      stubAds();
      openai.shortAdTexts.mockClear();
      const error = await provider
        .sync(syncInput({ country: 'PT' }))
        .catch((e) => e);
      expect(error).toBeInstanceOf(AdsSyncError);
      expect(error.reason).toBe('ERROR');
      expect(error.message).toBe('Google Ads cannot target PT yet');
      expect(calls).toHaveLength(0);
      expect(openai.shortAdTexts).not.toHaveBeenCalled();
    });

    it('excludes no age when the campaign takes every age', async () => {
      stubAds();

      await provider.sync(syncInput({ campaign: { ageMin: 18, ageMax: 65 } }));

      expect(
        ofKind(mutates()[0], 'adGroupCriterionOperation').filter(
          (criterion) => criterion.create.ageRange
        )
      ).toEqual([]);
    });

    it('budget micros are cents × 10000', async () => {
      stubAds();

      await provider.sync(syncInput({ dailyBudgetCents: 1234 }));

      const [budget] = ofKind(mutates()[0], 'campaignBudgetOperation');
      // 12.34 a day is 12,340,000 micros; int64 travels as a string
      expect(budget.create.amountMicros).toBe('12340000');
    });

    it('retries reuse the ids already created', async () => {
      stubAds();

      const result = await provider.sync(
        syncInput({ state: runningState({ ...running, status: 'PAUSED' }) })
      );

      expect(openai.shortAdTexts).not.toHaveBeenCalled();
      expect(mutates()).toHaveLength(1);
      expect(operations(mutates()[0])).toEqual([
        {
          campaignOperation: {
            update: {
              resourceName: 'customers/111/campaigns/902',
              status: 'ENABLED',
            },
            updateMask: 'status',
          },
        },
      ]);
      expect(result.externalIds).toEqual(running);
    });

    it('a failed create mutate keeps the texts and the retry does not ask again', async () => {
      stubAds(() =>
        json(
          { error: { status: 'INVALID_ARGUMENT', message: 'bad field' } },
          400
        )
      );

      const error = await provider.sync(syncInput()).catch((e) => e);
      expect(error).toBeInstanceOf(AdsSyncError);
      expect(saved).toHaveLength(1);
      expect(saved[0].externalIds).toEqual({});

      stubAds();
      await provider.sync(syncInput({ state: saved[0] }));
      expect(openai.shortAdTexts).toHaveBeenCalledTimes(1);
      expect(ofKind(mutates()[0], 'campaignOperation')[0].create).toBeDefined();
    });

    it('a create answer without its resource names stores none', async () => {
      stubAds(() => json({ mutateOperationResponses: [] }));

      const error = await provider.sync(syncInput()).catch((e) => e);

      expect(error).toBeInstanceOf(AdsSyncError);
      expect(error.reason).toBe('ERROR');
      expect(saved.every((state) => !state.externalIds.campaign)).toBe(true);
      expect(mutates()).toHaveLength(1);
    });

    it('a budget change updates only the budget', async () => {
      stubAds();

      const result = await provider.sync(
        syncInput({ state: runningState(), dailyBudgetCents: 2500 })
      );

      expect(mutates()).toHaveLength(1);
      expect(operations(mutates()[0])).toEqual([
        {
          campaignBudgetOperation: {
            update: {
              resourceName: 'customers/111/campaignBudgets/901',
              amountMicros: '25000000',
            },
            updateMask: 'amountMicros',
          },
        },
      ]);
      expect(result.externalIds.budgetCents).toBe(2500);
      expect(saved[saved.length - 1].externalIds.budgetCents).toBe(2500);
    });

    it('wanted ACTIVE enables the campaign', async () => {
      stubAds();

      const result = await provider.sync(syncInput());

      const all = mutates();
      expect(all).toHaveLength(2);
      // created PAUSED, enabled by its own call once everything exists
      expect(ofKind(all[0], 'campaignOperation')[0].create.status).toBe(
        'PAUSED'
      );
      expect(operations(all[1])).toEqual([
        {
          campaignOperation: {
            update: {
              resourceName: 'customers/111/campaigns/902',
              status: 'ENABLED',
            },
            updateMask: 'status',
          },
        },
      ]);
      expect(result.externalIds.status).toBe('ACTIVE');
      expect(saved[saved.length - 1].externalIds.status).toBe('ACTIVE');
    });

    it('wanted PAUSED pauses before a budget change', async () => {
      stubAds();

      const result = await provider.sync(
        syncInput({
          campaign: { wanted: 'PAUSED' },
          state: runningState(),
          variants: [],
          dailyBudgetCents: 900,
        })
      );

      const [pause, budget] = mutates();
      expect(operations(pause)[0].campaignOperation.update.status).toBe(
        'PAUSED'
      );
      expect(
        operations(budget)[0].campaignBudgetOperation.update.amountMicros
      ).toBe('9000000');
      expect(result.externalIds.status).toBe('PAUSED');
    });

    it('wanted PAUSED with nothing created creates nothing', async () => {
      stubAds();
      const input = syncInput({ campaign: { wanted: 'PAUSED' } });

      const result = await provider.sync(input);

      expect(calls).toHaveLength(0);
      expect(saved).toHaveLength(0);
      expect(openai.shortAdTexts).not.toHaveBeenCalled();
      expect(result).toEqual(input.state);
    });

    it('a second sync with nothing changed calls nothing', async () => {
      stubAds();

      const result = await provider.sync(syncInput({ state: runningState() }));

      expect(calls).toHaveLength(0);
      expect(saved).toHaveLength(0);
      expect(openai.shortAdTexts).not.toHaveBeenCalled();
      expect(result.externalIds).toEqual(running);
    });

    it('the final url carries utm_source=google', async () => {
      stubAds();

      await provider.sync(syncInput());

      const [ad] = ofKind(mutates()[0], 'adGroupAdOperation');
      expect(ad.create.ad.finalUrls).toHaveLength(1);
      const url = new URL(ad.create.ad.finalUrls[0]);
      expect(url.origin + url.pathname).toBe('https://shop.example.com/kit');
      expect(url.searchParams.get('ref')).toBe('home');
      expect(url.searchParams.get('utm_source')).toBe('google');
      expect(url.searchParams.get('utm_campaign')).toBe('trk-9');
      // the code of the first variant
      expect(url.searchParams.get('utm_content')).toBe('A1');
    });

    it('a sync refreshes the access token once and sends the developer token', async () => {
      stubAds();

      await provider.sync(syncInput());

      expect(calls[0].url).toBe(TOKEN);
      expect(calls[0].body.get('refresh_token')).toBe('refresh-1');
      expect(calls.filter((call) => call.url === TOKEN)).toHaveLength(1);
      const sent = fetchMock.mock.calls.filter(([url]) => url === MUTATE);
      expect(sent).toHaveLength(2);
      for (const [, init] of sent) {
        expect(init.method).toBe('POST');
        expect(init.headers.Authorization).toBe('Bearer fresh-access');
        expect(init.headers['developer-token']).toBeUndefined();
      }
    });

    it('no refresh token is AdsAuthExpiredError', async () => {
      stubAds();
      const input = syncInput({ state: runningState(), dailyBudgetCents: 900 });
      input.account.refreshToken = null;

      await expect(provider.sync(input)).rejects.toBeInstanceOf(
        AdsAuthExpiredError
      );
      expect(calls).toHaveLength(0);
    });

    it('OAUTH_TOKEN_REVOKED is AdsAuthExpiredError', async () => {
      stubAds(() => adsError(401, 'OAUTH_TOKEN_REVOKED'));

      await expect(provider.sync(syncInput())).rejects.toBeInstanceOf(
        AdsAuthExpiredError
      );
      expect(mutates()).toHaveLength(1);
      expect(saved.every((state) => !state.externalIds.campaign)).toBe(true);
    });
  });

  describe('insights', () => {
    const SEARCH =
      'https://googleads.googleapis.com/v26/customers/111/googleAds:search';
    const CAMPAIGN = 'customers/111/campaigns/902';

    const insightsInput = (campaign?: string) => ({
      account: {
        externalId: '111',
        accessToken: 'old-access',
        refreshToken: 'refresh-1',
        country: 'BR',
        pageId: null,
      },
      state: {
        nativeType: 'SEARCH',
        externalIds: { campaign },
        texts: [],
        interests: [],
      },
      days: 3,
    });

    const row = (metrics: Record<string, unknown> = {}) => ({
      segments: { date: '2026-12-05', hour: 14 },
      metrics: {
        costMicros: '12340000',
        impressions: '1000',
        clicks: '25',
        conversions: 0,
        ...metrics,
      },
    });

    // the token, the time zone, then each results page in order
    const stubInsights = (pages: unknown[]) => {
      const queue = [...pages];
      fetchMock.mockImplementation((url: string, init?: any) => {
        if (url === 'https://www.googleapis.com/oauth2/v3/token') {
          return json({ access_token: 'fresh-access' });
        }
        if (JSON.parse(init.body).query.includes('customer.time_zone')) {
          return json({
            results: [{ customer: { timeZone: 'America/Sao_Paulo' } }],
          });
        }
        return json(queue.shift());
      });
    };

    const searches = () =>
      fetchMock.mock.calls
        .filter(([url]) => url === SEARCH)
        .map(([, init]) => JSON.parse(init.body))
        .filter((body) => !body.query.includes('customer.time_zone'));

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-07T15:00:00.000Z'));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('insights reads the campaign per date and hour', async () => {
      stubInsights([{ results: [row({ costMicros: '12345000' })] }]);

      const hours = await provider.insights(insightsInput(CAMPAIGN));

      const [body] = searches();
      expect(body.query).toBe(
        `SELECT segments.date, segments.hour, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions FROM campaign WHERE campaign.resource_name = '${CAMPAIGN}' AND segments.date BETWEEN '2026-12-05' AND '2026-12-07'`
      );
      expect(body.pageSize).toBeUndefined();
      for (const [url, init] of fetchMock.mock.calls.filter(
        ([url]) => url === SEARCH
      )) {
        expect(url).toBe(SEARCH);
        expect(init.headers['developer-token']).toBeUndefined();
        expect(init.headers.Authorization).toBe('Bearer fresh-access');
      }
      expect(hours).toEqual([
        {
          hour: new Date('2026-12-05T17:00:00.000Z'),
          variantCode: '',
          spendCents: 1235,
          impressions: 1000,
          clicks: 25,
          claimedPurchases: 0,
        },
      ]);
    });

    it('conversions are rounded into claimed purchases', async () => {
      stubInsights([{ results: [row({ conversions: 2.6 })] }]);

      const hours = await provider.insights(insightsInput(CAMPAIGN));

      expect(hours[0].claimedPurchases).toBe(3);
    });

    it('pages are followed', async () => {
      stubInsights([
        { results: [row()], nextPageToken: 'next-1' },
        {
          results: [row({ clicks: '5' })].map((r) => ({
            ...r,
            segments: { date: '2026-12-06', hour: 9 },
          })),
        },
      ]);

      const hours = await provider.insights(insightsInput(CAMPAIGN));

      expect(searches()).toHaveLength(2);
      expect(searches()[1].pageToken).toBe('next-1');
      expect(searches()[1].query).toBe(searches()[0].query);
      expect(hours).toHaveLength(2);
    });

    it('no campaign reads nothing', async () => {
      expect(await provider.insights(insightsInput())).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a revoked token throws AdsAuthExpiredError', async () => {
      fetchMock.mockImplementation((url: string) =>
        url === 'https://www.googleapis.com/oauth2/v3/token'
          ? json({ access_token: 'fresh-access' })
          : adsError(401, 'OAUTH_TOKEN_REVOKED')
      );

      await expect(
        provider.insights(insightsInput(CAMPAIGN))
      ).rejects.toBeInstanceOf(AdsAuthExpiredError);
    });

    it('RESOURCE_EXHAUSTED throws RATE_LIMITED', async () => {
      fetchMock.mockImplementation((url: string) =>
        url === 'https://www.googleapis.com/oauth2/v3/token'
          ? json({ access_token: 'fresh-access' })
          : json(
              { error: { status: 'RESOURCE_EXHAUSTED', message: 'slow down' } },
              429
            )
      );

      await expect(
        provider.insights(insightsInput(CAMPAIGN))
      ).rejects.toMatchObject({ reason: 'RATE_LIMITED' });
    });

    it('a missing time zone fails instead of guessing', async () => {
      fetchMock.mockImplementation((url: string) =>
        url === 'https://www.googleapis.com/oauth2/v3/token'
          ? json({ access_token: 'fresh-access' })
          : json({ results: [{ customer: {} }] })
      );

      await expect(
        provider.insights(insightsInput(CAMPAIGN))
      ).rejects.toMatchObject({
        reason: 'ERROR',
        message: 'Google did not say the account time zone',
      });
      expect(searches()).toHaveLength(0);
    });

    it('a temporarily exhausted quota throws RATE_LIMITED', async () => {
      fetchMock.mockImplementation((url: string) =>
        url === 'https://www.googleapis.com/oauth2/v3/token'
          ? json({ access_token: 'fresh-access' })
          : json(
              {
                error: {
                  status: 'UNAVAILABLE',
                  message: 'busy',
                  details: [
                    {
                      errors: [
                        {
                          errorCode: {
                            quotaError: 'RESOURCE_TEMPORARILY_EXHAUSTED',
                          },
                        },
                      ],
                    },
                  ],
                },
              },
              503
            )
      );

      await expect(
        provider.insights(insightsInput(CAMPAIGN))
      ).rejects.toMatchObject({ reason: 'RATE_LIMITED' });
    });
  });
});
