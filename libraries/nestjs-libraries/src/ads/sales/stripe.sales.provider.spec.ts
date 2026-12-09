import { createHmac } from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StripeSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/stripe.sales.provider';
import {
  AdsHookRequest,
  AdsSalesKeyError,
} from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';

const json = (body: unknown, status = 200) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });

const WHSEC = 'whsec_1';
const now = () => Math.floor(Date.now() / 1000);

const sign = (t: number, rawBody: string, secret = WHSEC) =>
  createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');

const hook = (
  body: unknown,
  headers: Record<string, string | undefined> = {}
): AdsHookRequest => ({
  rawBody: Buffer.from(JSON.stringify(body)),
  body,
  headers,
  query: {},
});

const signed = (body: unknown, t = now(), header?: (v1: string) => string) => {
  const raw = JSON.stringify(body);
  const v1 = sign(t, raw);
  return hook(body, {
    'stripe-signature': header ? header(v1) : `t=${t},v1=${v1}`,
  });
};

const session = (overrides: Record<string, unknown> = {}) => ({
  id: 'evt_1',
  type: 'checkout.session.completed',
  created: 1_700_000_000,
  data: {
    object: {
      id: 'cs_1',
      payment_status: 'paid',
      amount_total: 12990,
      currency: 'brl',
      payment_intent: 'pi_1',
      client_reference_id: null,
      metadata: {
        utm_source: 'meta',
        utm_campaign: 'camp-key',
        utm_content: 'v-a',
        referrer: 'https://shop.example.com/lp',
      },
      customer_details: { email: 'someone@example.com', name: 'Someone' },
      ...overrides,
    },
  },
});

describe('StripeSalesProvider', () => {
  const fetchMock = vi.fn();
  let provider: StripeSalesProvider;
  const input = {
    apiKey: 'rk_live_x',
    hookSecret: null,
    hookUrl: 'https://api.example.com/ads-hooks/sales/tok',
  };

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    provider = new StripeSalesProvider();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('describes itself', () => {
    expect(provider.gateway).toBe('STRIPE');
    expect(provider.name).toBe('Stripe');
    expect(provider.fields).toEqual(['apiKey']);
    expect(provider.pastesUrl).toBe(false);
  });

  it('a secret key is refused', async () => {
    await expect(
      provider.connect({ ...input, apiKey: 'sk_live_x' })
    ).rejects.toMatchObject({ reason: 'NOT_RESTRICTED' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('connect creates the webhook and keeps its secret', async () => {
    fetchMock
      .mockReturnValueOnce(json({ id: 'we_1', secret: WHSEC }))
      .mockReturnValueOnce(
        json({
          id: 'acct_1',
          business_profile: { name: 'Loja Lena' },
          settings: { dashboard: { display_name: 'Lena Store' } },
        })
      );

    const connected = await provider.connect(input);

    expect(connected).toEqual({
      externalId: 'acct_1',
      name: 'Loja Lena',
      hookSecret: 'whsec_1',
      remoteHookId: 'we_1',
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.stripe.com/v1/webhook_endpoints');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer rk_live_x');
    const body = new URLSearchParams(init.body as string);
    expect(body.get('url')).toBe(input.hookUrl);
    expect(body.getAll('enabled_events[]')).toEqual([
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'charge.refunded',
    ]);
    expect(body.get('description')).toBe('Postiz Ads');
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://api.stripe.com/v1/account'
    );
  });

  it('connect without account access is still named Stripe', async () => {
    fetchMock
      .mockReturnValueOnce(json({ id: 'we_1', secret: WHSEC }))
      .mockReturnValueOnce(
        json({ error: { type: 'invalid_request_error' } }, 403)
      );

    const connected = await provider.connect(input);

    expect(connected.name).toBe('Stripe');
    expect(connected.externalId).toBe('');
    expect(connected.remoteHookId).toBe('we_1');
  });

  it('a refused key says so', async () => {
    fetchMock.mockReturnValueOnce(
      json({ error: { type: 'authentication_error', message: 'Invalid' } }, 401)
    );

    const error = await provider.connect(input).catch((e) => e);

    expect(error).toBeInstanceOf(AdsSalesKeyError);
    expect(error.reason).toBe('KEY_REFUSED');
    expect(error.message).toBe('Stripe did not accept this key.');
  });

  it('a key without webhook access says what to grant', async () => {
    fetchMock.mockReturnValueOnce(
      json({ error: { type: 'invalid_request_error' } }, 403)
    );

    const error = await provider.connect(input).catch((e) => e);

    expect(error).toBeInstanceOf(AdsSalesKeyError);
    expect(error.reason).toBe('KEY_REFUSED');
    expect(error.message).toBe(
      'This key cannot create webhooks. Give it Write access to Webhook Endpoints.'
    );
  });

  it('verify accepts any matching v1', () => {
    const body = session();
    const t = now();
    expect(provider.verify(signed(body), WHSEC)).toBe(true);
    expect(
      provider.verify(
        signed(body, t, (v1) => `v0=abc,t=${t},v1=${'0'.repeat(64)},v1=${v1}`),
        WHSEC
      )
    ).toBe(true);
    expect(
      provider.verify(
        signed(body, t, (v1) => `v1=${v1},foo=bar,t=${t}`),
        WHSEC
      )
    ).toBe(true);
  });

  it('verify rejects an old or wrong signature', () => {
    const body = session();
    expect(provider.verify(signed(body, now() - 301), WHSEC)).toBe(false);
    expect(provider.verify(signed(body), 'whsec_other')).toBe(false);
    expect(provider.verify(signed(body), null)).toBe(false);
    expect(provider.verify(hook(body), WHSEC)).toBe(false);
    expect(
      provider.verify(
        { ...signed(body), rawBody: Buffer.from('{"tampered":true}') },
        WHSEC
      )
    ).toBe(false);
    expect(
      provider.verify({ ...signed(body), rawBody: undefined }, WHSEC)
    ).toBe(false);
  });

  it('a paid session becomes an order', async () => {
    const events = await provider.events(hook(session()), null);

    expect(events).toEqual([
      {
        kind: 'PAID',
        order: {
          externalId: 'pi_1',
          paidAt: new Date(1_700_000_000 * 1000),
          amountCents: 12990,
          currency: 'BRL',
          refundedCents: 0,
          utm: { source: 'meta', campaign: 'camp-key', content: 'v-a' },
          referrer: 'https://shop.example.com/lp',
        },
      },
    ]);
    expect(JSON.stringify(events)).not.toContain('example.com/someone');
    expect(JSON.stringify(events)).not.toContain('Someone');
  });

  it('an unpaid session is nothing', async () => {
    const events = await provider.events(
      hook(session({ payment_status: 'unpaid' })),
      null
    );
    expect(events).toEqual([]);
  });

  it('the async success is an order', async () => {
    const body = {
      ...session({ payment_intent: null }),
      type: 'checkout.session.async_payment_succeeded',
    };
    const events = await provider.events(hook(body), null);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: 'PAID',
      order: { externalId: 'cs_1', amountCents: 12990 },
    });
  });

  it('fallbacks fill the tracking fields', async () => {
    const events = await provider.events(
      hook(
        session({
          client_reference_id: ' camp-ref ',
          metadata: { utm_source: '  ', utm_campaign: '' },
          marketing_attributions: [
            { utm_source: 'google', utm_content: 'v-b' },
            { utm_source: 'other', utm_content: 'v-c' },
          ],
        })
      ),
      null
    );

    expect(events[0]).toMatchObject({
      order: {
        utm: { source: 'google', campaign: 'camp-ref', content: 'v-b' },
        referrer: null,
      },
    });
  });

  it('a refund carries the cumulative amount', async () => {
    const events = await provider.events(
      hook({
        id: 'evt_2',
        type: 'charge.refunded',
        created: 1_700_000_500,
        data: { object: { payment_intent: 'pi_1', amount_refunded: 5000 } },
      }),
      null
    );

    expect(events).toEqual([
      { kind: 'REFUNDED', externalId: 'pi_1', refundedCents: 5000 },
    ]);
  });

  it('an unknown event is nothing', async () => {
    const events = await provider.events(
      hook({ id: 'evt_3', type: 'customer.created', data: { object: {} } }),
      null
    );
    expect(events).toEqual([]);
  });

  it('disconnect deletes the endpoint and never throws', async () => {
    fetchMock.mockReturnValueOnce(json({ deleted: true }));
    await provider.disconnect({ apiKey: 'rk_live_x', remoteHookId: 'we_1' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.stripe.com/v1/webhook_endpoints/we_1');
    expect(init.method).toBe('DELETE');
    expect(init.headers.Authorization).toBe('Bearer rk_live_x');

    fetchMock.mockReturnValueOnce(json({ error: {} }, 500));
    await expect(
      provider.disconnect({ apiKey: 'rk_live_x', remoteHookId: 'we_1' })
    ).resolves.toBeUndefined();

    fetchMock.mockRejectedValueOnce(new Error('network'));
    await expect(
      provider.disconnect({ apiKey: 'rk_live_x', remoteHookId: 'we_1' })
    ).resolves.toBeUndefined();
  });

  it('disconnect without a key or endpoint calls nothing', async () => {
    await provider.disconnect({ apiKey: null, remoteHookId: 'we_1' });
    await provider.disconnect({ apiKey: 'rk_live_x', remoteHookId: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
