import { createHmac } from 'crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MercadoPagoSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/mercadopago.sales.provider';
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

const SECRET = 'mp-secret';

const notification = (
  overrides: Partial<AdsHookRequest> = {}
): AdsHookRequest => ({
  rawBody: undefined,
  body: { type: 'payment', action: 'payment.updated', data: { id: '123' } },
  headers: {},
  query: { 'data.id': '123', type: 'payment' },
  ...overrides,
});

const payment = (overrides: Record<string, unknown> = {}) => ({
  id: 123,
  status: 'approved',
  transaction_amount: 24.5,
  transaction_amount_refunded: 0,
  currency_id: 'brl',
  date_approved: '2026-12-01T10:05:00.000-03:00',
  metadata: {
    utm_source: 'meta',
    utm_campaign: 'camp-key',
    utm_content: 'v-a',
  },
  external_reference: 'fallback-key',
  payer: { email: 'someone@example.com' },
  ...overrides,
});

describe('MercadoPagoSalesProvider', () => {
  afterEach(() => vi.unstubAllGlobals());

  const provider = new MercadoPagoSalesProvider();

  it('connect checks the token', async () => {
    const fetchMock = vi.fn(() => json({ id: 777, nickname: 'MYSHOP' }));
    vi.stubGlobal('fetch', fetchMock);

    const connected = await provider.connect({
      apiKey: 'APP_USR-1',
      hookSecret: SECRET,
      hookUrl: 'https://x/hook',
    });

    expect(connected).toEqual({
      externalId: '777',
      name: 'MYSHOP',
      hookSecret: SECRET,
      remoteHookId: null,
    });
    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toBe('https://api.mercadopago.com/users/me');
    expect(init.headers.Authorization).toBe('Bearer APP_USR-1');
  });

  it('refuses a token Mercado Pago rejects', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => json({ message: 'invalid' }, 401))
    );

    const error = await provider
      .connect({ apiKey: 'bad', hookSecret: SECRET, hookUrl: 'u' })
      .catch((e) => e);

    expect(error).toBeInstanceOf(AdsSalesKeyError);
    expect(error.reason).toBe('KEY_REFUSED');
    expect(error.message).toBe(
      'Mercado Pago did not accept this access token.'
    );
    expect(error.message).not.toContain('bad');
  });

  it('a missing secret is refused', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const error = await provider
      .connect({ apiKey: 'APP_USR-1', hookSecret: '  ', hookUrl: 'u' })
      .catch((e) => e);

    expect(error).toBeInstanceOf(AdsSalesKeyError);
    expect(error.reason).toBe('KEY_REFUSED');
    expect(error.message).toBe('Paste the secret signature of your webhook.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('verify follows the manifest', () => {
    const sign = (manifest: string) =>
      createHmac('sha256', SECRET).update(manifest).digest('hex');
    const request = (
      query: Record<string, string>,
      headers: Record<string, string>
    ) => notification({ query, headers });

    // With request id, and the id lowercased
    const withId = request(
      { 'data.id': 'ABC123' },
      {
        'x-signature': `ts=1700,v1=${sign(
          'id:abc123;request-id:req-1;ts:1700;'
        )}`,
        'x-request-id': 'req-1',
      }
    );
    expect(provider.verify(withId, SECRET)).toBe(true);

    // Without request id the part is left out
    const withoutId = request(
      { 'data.id': '123' },
      { 'x-signature': `ts=1700,v1=${sign('id:123;ts:1700;')}` }
    );
    expect(provider.verify(withoutId, SECRET)).toBe(true);

    // Wrong secret, wrong value, missing pieces
    expect(provider.verify(withId, 'other')).toBe(false);
    expect(provider.verify(withId, null)).toBe(false);
    expect(
      provider.verify(
        request(
          { 'data.id': '123' },
          { 'x-signature': 'ts=1700,v1=deadbeef', 'x-request-id': 'req-1' }
        ),
        SECRET
      )
    ).toBe(false);
    expect(provider.verify(request({ 'data.id': '123' }, {}), SECRET)).toBe(
      false
    );
    expect(
      provider.verify(
        request({ 'data.id': '123' }, { 'x-signature': 'garbage' }),
        SECRET
      )
    ).toBe(false);
  });

  it('an approved payment is read with the token', async () => {
    const fetchMock = vi.fn(() => json(payment()));
    vi.stubGlobal('fetch', fetchMock);

    const events = await provider.events(notification(), 'APP_USR-1');

    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toBe('https://api.mercadopago.com/v1/payments/123');
    expect(init.headers.Authorization).toBe('Bearer APP_USR-1');
    expect(events).toEqual([
      {
        kind: 'PAID',
        order: {
          externalId: '123',
          paidAt: new Date('2026-12-01T10:05:00.000-03:00'),
          amountCents: 2450,
          currency: 'BRL',
          refundedCents: 0,
          utm: { source: 'meta', campaign: 'camp-key', content: 'v-a' },
          referrer: null,
        },
      },
    ]);
    expect(JSON.stringify(events)).not.toContain('someone@example.com');
  });

  it('reads the id from the body and falls back to external_reference', async () => {
    const fetchMock = vi.fn(() =>
      json(payment({ metadata: {}, external_reference: ' ref-key ' }))
    );
    vi.stubGlobal('fetch', fetchMock);

    const events = await provider.events(
      notification({ query: {}, body: { type: 'payment', data: { id: 9 } } }),
      'tok'
    );

    expect((fetchMock.mock.calls[0] as any)[0]).toContain('/v1/payments/9');
    expect((events[0] as any).order.utm).toEqual({
      source: null,
      campaign: 'ref-key',
      content: null,
    });
  });

  it('a pending payment is nothing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => json(payment({ status: 'pending' })))
    );

    expect(await provider.events(notification(), 'tok')).toEqual([]);
  });

  it('other notification types are nothing and not fetched', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(
      await provider.events(
        notification({
          body: { type: 'merchant_order', data: { id: '1' } },
          query: { 'data.id': '1', type: 'merchant_order' },
        }),
        'tok'
      )
    ).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a refunded payment is paid and refunded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        json(payment({ status: 'refunded', transaction_amount_refunded: 24.5 }))
      )
    );

    const events = await provider.events(notification(), 'tok');

    expect(events.map((e) => e.kind)).toEqual(['PAID', 'REFUNDED']);
    expect(events[1]).toEqual({
      kind: 'REFUNDED',
      externalId: '123',
      refundedCents: 2450,
    });
  });

  it('a charged-back payment is no purchase', async () => {
    // Mercado Pago leaves transaction_amount_refunded empty on a chargeback
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        json(
          payment({ status: 'charged_back', transaction_amount_refunded: 0 })
        )
      )
    );

    const events = await provider.events(notification(), 'tok');

    expect(events.map((e) => e.kind)).toEqual(['PAID', 'REFUNDED']);
    expect(events[1]).toEqual({
      kind: 'REFUNDED',
      externalId: '123',
      refundedCents: 2450,
    });
  });

  it('an amount that is not whole cents above 0 is no order', async () => {
    for (const amount of [undefined, 'abc', 0, -24.5]) {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => json(payment({ transaction_amount: amount })))
      );
      expect(await provider.events(notification(), 'tok')).toEqual([]);
    }
  });

  it('a fetch failure is nothing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('network')))
    );
    expect(await provider.events(notification(), 'tok')).toEqual([]);

    vi.stubGlobal(
      'fetch',
      vi.fn(() => json({}, 500))
    );
    expect(await provider.events(notification(), 'tok')).toEqual([]);

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.reject(new Error('bad')),
        })
      )
    );
    expect(await provider.events(notification(), 'tok')).toEqual([]);
    expect(await provider.events(notification(), null)).toEqual([]);
  });
});
