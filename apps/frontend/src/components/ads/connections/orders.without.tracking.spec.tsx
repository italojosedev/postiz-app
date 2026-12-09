// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

const push = vi.hoisted(() => vi.fn());
const openModal = vi.hoisted(() => vi.fn());
const useAdOrdersWithoutTracking = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ view: undefined as any, mobile: false }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useParams: () => ({ id: 's1' }),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal, closeCurrent: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
  useAdSalesGateways: () => ({
    data: [
      {
        gateway: 'STRIPE',
        name: 'Stripe',
        fields: ['apiKey'],
        pastesUrl: false,
      },
    ],
  }),
  useAdOrdersWithoutTracking,
}));

import { OrdersWithoutTracking } from '@gitroom/frontend/components/ads/connections/orders.without.tracking';

const order = (n: number, over: any = {}) => ({
  externalId: `pi_3Qk00000000${n}`,
  paidAt: `2026-11-${String(29 - n).padStart(2, '0')}T18:12:00.000Z`,
  amountCents: 2900,
  currency: 'USD',
  match: 'NO_TRACKING',
  campaignName: null,
  utmCampaign: null,
  referrer: null,
  ...over,
});

const view = () => ({
  source: {
    id: 's1',
    name: 'Gamelo Inc.',
    gateway: 'STRIPE',
    organization: { id: 'o1', name: 'Gamelo' },
  },
  currency: 'USD',
  range: { from: '2026-11-07T00:00:00.000Z', to: '2026-12-07T00:00:00.000Z' },
  paid: 214,
  matched: 198,
  without: 16,
  notCreditedCents: 41200,
  variantMissing: 2,
  orders: [
    order(0),
    order(1, {
      match: 'VARIANT_MISSING',
      campaignName: 'Engine 2.0 launch',
      utmCampaign: 'k1',
      referrer: 'https://www.instagram.com/p/1',
    }),
    order(2, {
      match: 'NOT_FROM_POSTIZ',
      utmCampaign: 'newsletter-nov',
    }),
    order(3, { match: 'OTHER_CURRENCY', currency: 'EUR' }),
    order(4),
    order(5, {
      match: 'VARIANT_MISSING',
      campaignName: 'Engine 2.0 launch',
      utmCampaign: 'k1',
    }),
    order(6),
    order(7),
    order(8),
  ],
});

beforeEach(() => {
  state.mobile = false;
  state.view = view();
  useAdOrdersWithoutTracking.mockImplementation(() => ({ data: state.view }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('OrdersWithoutTracking', () => {
  it('orders without tracking shows the tiles and the reasons', () => {
    render(<OrdersWithoutTracking />);
    expect(useAdOrdersWithoutTracking).toHaveBeenCalledWith('s1', '30d');
    expect(
      screen.getByText('‹ Connections · Gamelo Inc. on Stripe')
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Paid orders Stripe sent that could not be matched to an ad. They count for no campaign.'
      )
    ).toBeTruthy();
    expect(screen.getByTestId('tile-paid').textContent).toContain('214');
    expect(screen.getByTestId('tile-matched').textContent).toContain('198');
    expect(screen.getByTestId('tile-without').textContent).toContain('16');
    expect(screen.getByTestId('tile-revenue').textContent).toContain('$412.00');

    // rows 0, 4 and 6 of the first 7
    expect(screen.getAllByText('No tracking fields at all')).toHaveLength(3);
    expect(
      screen.getAllByText('Variant missing: campaign is Engine 2.0 launch')
    ).toHaveLength(2);
    expect(
      screen.getByText('Campaign is not from Postiz: “newsletter-nov”')
    ).toBeTruthy();
    expect(
      screen.getByText('Paid in EUR, the campaigns spend in USD')
    ).toBeTruthy();
    expect(screen.getByText('instagram.com')).toBeTruthy();
    expect(screen.getAllByText('Not sent').length).toBeGreaterThan(0);

    expect(screen.getByText('2 lost their variant on the way.')).toBeTruthy();
    fireEvent.click(screen.getByText('How to pass it at checkout'));
    expect(openModal.mock.calls[0][0].title).toBe(
      'How to pass them at checkout'
    );

    fireEvent.click(screen.getByText('‹ Connections · Gamelo Inc. on Stripe'));
    expect(push).toHaveBeenCalledWith('/ads/connections');
  });

  it('the variant line is hidden when no order lost its variant', () => {
    state.view = { ...view(), variantMissing: 0 };
    render(<OrdersWithoutTracking />);
    expect(screen.queryByText(/lost their variant/)).toBeNull();
  });

  it('show all reveals every row', () => {
    render(<OrdersWithoutTracking />);
    expect(screen.getAllByTestId('order-row')).toHaveLength(7);
    expect(screen.getByText('Showing 7 of 9')).toBeTruthy();
    fireEvent.click(screen.getByText('Show all'));
    expect(screen.getAllByTestId('order-row')).toHaveLength(9);
    expect(screen.queryByText('Show all')).toBeNull();
  });

  it('a currency the browser cannot format reads as plain text', () => {
    state.view = {
      ...view(),
      orders: [
        order(0, { match: 'OTHER_CURRENCY', currency: '', amountCents: 1250 }),
        order(1, { match: 'OTHER_CURRENCY', currency: 'R$', amountCents: 990 }),
      ],
    };
    render(<OrdersWithoutTracking />);
    const rows = screen.getAllByTestId('order-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('12.50');
    expect(rows[1].textContent).toContain('9.90 R$');
  });

  it('the range asks the orders again', () => {
    render(<OrdersWithoutTracking />);
    fireEvent.change(screen.getByLabelText('Range'), {
      target: { value: '7d' },
    });
    expect(useAdOrdersWithoutTracking).toHaveBeenLastCalledWith('s1', '7d');
  });
});
