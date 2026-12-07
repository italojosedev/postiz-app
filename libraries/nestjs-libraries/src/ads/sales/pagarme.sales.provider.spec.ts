import { afterEach, describe, expect, it, vi } from 'vitest';
import { PagarmeSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/pagarme.sales.provider';
import { AdsHookRequest } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';

const hook = (body: unknown): AdsHookRequest => ({
  rawBody: Buffer.from(JSON.stringify(body)),
  body,
  headers: {},
  query: {},
});

const paid = () => ({
  id: 'hook_1',
  type: 'order.paid',
  data: {
    id: 'or_1',
    amount: 12990,
    currency: 'brl',
    closed_at: '2026-12-01T10:00:00',
    charges: [{ id: 'ch_1', paid_at: '2026-12-01T10:05:00Z' }],
    metadata: {
      utm_source: ' meta ',
      utm_campaign: 'camp-key',
      utm_content: 'v-a',
      referrer: 'https://shop.example.com/lp',
    },
    customer: { name: 'Someone', email: 'someone@example.com' },
  },
});

describe('PagarmeSalesProvider', () => {
  afterEach(() => vi.unstubAllGlobals());

  const provider = new PagarmeSalesProvider();

  it('connects without calling Pagar.me', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const connected = await provider.connect({
      apiKey: null,
      hookSecret: null,
      hookUrl: 'https://x/hook',
    });

    expect(connected).toEqual({
      externalId: '',
      name: 'Pagar.me',
      hookSecret: null,
      remoteHookId: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(provider.fields).toEqual([]);
    expect(provider.pastesUrl).toBe(true);
    expect(provider.verify(hook({}), null)).toBe(true);
  });

  it('a paid order becomes an order', async () => {
    const events = await provider.events(hook(paid()));

    expect(events).toEqual([
      {
        kind: 'PAID',
        order: {
          externalId: 'or_1',
          paidAt: new Date('2026-12-01T10:05:00Z'),
          amountCents: 12990,
          currency: 'BRL',
          refundedCents: 0,
          utm: { source: 'meta', campaign: 'camp-key', content: 'v-a' },
          referrer: 'https://shop.example.com/lp',
        },
      },
    ]);
  });

  it('reads a time without offset as UTC and falls back to closed_at', async () => {
    const body = paid();
    body.data.charges = [];
    const [event] = await provider.events(hook(body));

    expect((event as any).order.paidAt).toEqual(
      new Date('2026-12-01T10:00:00Z')
    );
  });

  it('customer data is never kept', async () => {
    const events = await provider.events(hook(paid()));

    const text = JSON.stringify(events);
    expect(text).not.toContain('someone@example.com');
    expect(text).not.toContain('Someone');
  });

  it('an amount that is not whole centavos above 0 is no order', async () => {
    for (const amount of [undefined, 'abc', 0, -100, 12.5]) {
      const body = paid() as any;
      body.data.amount = amount;
      expect(await provider.events(hook(body))).toEqual([]);
    }
  });

  it('a refund points at its order', async () => {
    const events = await provider.events(
      hook({
        type: 'charge.refunded',
        data: { id: 'ch_1', amount: 5000, order: { id: 'or_1' } },
      })
    );

    expect(events).toEqual([
      { kind: 'REFUNDED', externalId: 'or_1', refundedCents: 5000 },
    ]);
  });

  it('other events are nothing', async () => {
    expect(
      await provider.events(hook({ type: 'order.created', data: { id: 'x' } }))
    ).toEqual([]);
    expect(await provider.events(hook(null))).toEqual([]);
  });
});
