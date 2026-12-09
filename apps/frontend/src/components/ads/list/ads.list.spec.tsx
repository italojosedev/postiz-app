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
const useAdCampaigns = vi.hoisted(() => vi.fn());
const useAdCounts = vi.hoisted(() => vi.fn());
const useAdSummary = vi.hoisted(() => vi.fn());
const useAdLimits = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({
  rows: [] as any[],
  off: [] as any[],
  counts: undefined as any,
  total: undefined as any,
  summary: undefined as any,
  limits: [] as any[],
  mobile: false,
  accounts: [] as any[],
  sales: [] as any[],
  leads: [] as any[],
}));
const openModal = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: vi.fn() }),
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => vi.fn(),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal, closeCurrent: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
  useAdOrganizations: () => ({
    data: [
      { id: 'o1', name: 'ALYA' },
      { id: 'o2', name: 'Gamelo' },
    ],
  }),
  useAdCampaigns,
  useAdCounts,
  useAdSummary,
  useAdLimits,
  useAdAccounts: () => ({ data: state.accounts }),
  useAdSalesSources: () => ({ data: state.sales }),
  useAdLeadSources: () => ({ data: state.leads }),
  useAdPlatforms: () => ({
    data: [
      { platform: 'META', available: true },
      { platform: 'GOOGLE_ADS', available: true },
    ],
  }),
  useAdSalesGateways: () => ({
    data: [
      {
        gateway: 'STRIPE',
        name: 'Stripe',
        fields: ['apiKey'],
        pastesUrl: false,
      },
      { gateway: 'PAGARME', name: 'Pagar.me', fields: [], pastesUrl: true },
    ],
  }),
  adAccountActions: () => ({ auth }),
}));

import dayjs from 'dayjs';
import { AdsList } from '@gitroom/frontend/components/ads/list/ads.list';

const campaign = (over: any = {}) => ({
  id: 'c1',
  organization: { id: 'o1', name: 'ALYA' },
  currency: 'USD',
  name: 'Holiday Drop',
  objective: 'SALES',
  status: 'APPROVED',
  platforms: ['META', 'GOOGLE_ADS'],
  dailyBudgetCents: 5000,
  version: 1,
  createdByAi: false,
  createdBy: { id: 'u1', name: 'Lena Park' },
  editedBy: [],
  startedAt: null,
  hasPendingChanges: false,
  variants: [
    { id: 'v1', code: 'A', copyId: 'x', assetId: 'y' },
    { id: 'v2', code: 'B', copyId: 'x', assetId: 'z' },
  ],
  ...over,
});

const counts = (over: any = {}) => ({
  status: {
    DRAFTING: 0,
    DRAFT: 1,
    AWAITING_APPROVAL: 2,
    APPROVED: 3,
    ACTIVE: 0,
    PAUSED: 1,
    OFF_LIMIT: 0,
    ENDED: 0,
    ...over,
  },
  madeBy: { AI: 1, HUMAN: 6 },
});

// Both organizations have an ad account and a sales source
const account = (id: string, org: string, name: string) => ({
  id,
  platform: 'META',
  name,
  organization: { id: org, name },
  status: 'CONNECTED',
});
const salesSource = (id: string, org: string, name: string) => ({
  id,
  gateway: 'STRIPE',
  name,
  organization: { id: org, name },
});

beforeEach(() => {
  state.mobile = false;
  state.accounts = [
    account('a1', 'o1', 'ALYA Store'),
    account('a2', 'o2', 'Gamelo Ads'),
  ];
  state.sales = [
    salesSource('s1', 'o1', 'ALYA Inc.'),
    salesSource('s2', 'o2', 'Gamelo Inc.'),
  ];
  state.leads = [];
  auth.mockResolvedValue({ ok: false, status: 0 });
  state.rows = [
    campaign(),
    campaign({
      id: 'c2',
      name: 'Spring teaser',
      organization: { id: 'o2', name: 'Gamelo' },
      createdByAi: true,
      dailyBudgetCents: 3000,
      createdBy: null,
      status: 'AWAITING_APPROVAL',
      variants: [{ id: 'v3', code: 'A', copyId: 'x', assetId: 'y' }],
    }),
  ];
  state.counts = counts();
  state.off = [];
  state.summary = {
    spend: [{ currency: 'USD', cents: 0 }],
    purchases: null,
    roas: [{ currency: 'USD', roas: null }],
  };
  state.limits = [];
  useAdCampaigns.mockImplementation((filter: any) => ({
    data:
      filter.status === 'APPROVED' || filter.status === 'ACTIVE'
        ? state.rows.filter((c) => c.status === filter.status)
        : filter.status === 'OFF_LIMIT' && !filter.range
        ? state.off
        : state.rows,
  }));
  useAdSummary.mockImplementation(() => ({ data: state.summary }));
  useAdLimits.mockImplementation(() => ({ data: state.limits }));
  state.total = counts();
  useAdCounts.mockImplementation((orgIds: any, madeBy: any) => ({
    data: orgIds === null && madeBy === null ? state.total : state.counts,
  }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AdsList desktop', () => {
  it('tabs pass the status filter', () => {
    render(<AdsList />);
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'ALL',
      orgIds: null,
      madeBy: null,
      range: '7d',
    });
    fireEvent.click(screen.getByText('Paused'));
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'PAUSED',
      orgIds: null,
      madeBy: null,
      range: '7d',
    });
  });

  it('unchecking an organization removes it from the filter', () => {
    render(<AdsList />);
    fireEvent.click(screen.getByLabelText('ALYA'));
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'ALL',
      orgIds: ['o2'],
      madeBy: null,
      range: '7d',
    });
    expect(useAdCounts).toHaveBeenLastCalledWith(['o2'], null);
  });

  it('People unchecked filters madeBy AI', () => {
    render(<AdsList />);
    fireEvent.click(screen.getByLabelText('People'));
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'ALL',
      orgIds: null,
      madeBy: 'AI',
      range: '7d',
    });
    fireEvent.click(screen.getByLabelText('People'));
    fireEvent.click(screen.getByLabelText('AI agent'));
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'ALL',
      orgIds: null,
      madeBy: 'HUMAN',
      range: '7d',
    });
  });

  it('a row click navigates to /ads/{id}', () => {
    render(<AdsList />);
    fireEvent.click(screen.getByText('Spring teaser'));
    expect(push).toHaveBeenCalledWith('/ads/c2');
  });

  it('a DRAFTING row opens the form while the agent writes', () => {
    state.rows = [
      campaign({ id: 'c3', name: 'Agent at work', status: 'DRAFTING' }),
    ];
    render(<AdsList />);
    fireEvent.click(screen.getByText('Agent at work'));
    expect(push).toHaveBeenCalledWith('/ads/c3/edit');
  });

  it('purchases and ROAS read — and the Active variants tile counts approved variants', () => {
    render(<AdsList />);
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(5);
    expect(
      screen.getByText('Purchases appear once a sales source is connected')
    ).toBeTruthy();
    expect(screen.getByTestId('tile-variants').textContent).toContain('2');
    expect(screen.getByText('$50')).toBeTruthy();
  });

  it('the Active tab counts and lists the ACTIVE campaigns', () => {
    state.counts = counts({ ACTIVE: 4 });
    state.total = state.counts;
    render(<AdsList />);
    const tab = screen.getByRole('button', { name: /^Active/ });
    expect(tab.textContent).toBe('Active4');
    fireEvent.click(tab);
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'ACTIVE',
      orgIds: null,
      madeBy: null,
      range: '7d',
    });
  });

  it('the Active variants tile counts active campaigns as approved ones', () => {
    state.rows = [
      ...state.rows,
      campaign({
        id: 'c4',
        name: 'Running now',
        status: 'ACTIVE',
        variants: [
          { id: 'v4', code: 'A', copyId: 'x', assetId: 'y' },
          { id: 'v5', code: 'B', copyId: 'x', assetId: 'z' },
          { id: 'v6', code: 'C', copyId: 'w', assetId: 'y' },
        ],
      }),
    ];
    render(<AdsList />);
    expect(screen.getByTestId('tile-variants').textContent).toContain('5');
    // the status reads Active in the table
    expect(
      screen.getByText('Running now').closest('button')?.textContent
    ).toContain('Active');
  });

  it('no campaigns at all shows the empty state', () => {
    state.rows = [];
    state.total = counts({
      DRAFT: 0,
      AWAITING_APPROVAL: 0,
      APPROVED: 0,
      PAUSED: 0,
    });
    state.counts = state.total;
    render(<AdsList />);
    expect(screen.getByText('No campaigns yet')).toBeTruthy();
    fireEvent.click(screen.getAllByText('New campaign')[0]);
    expect(push).toHaveBeenCalledWith('/ads/new');
  });
});

describe('AdsList empty states', () => {
  const none = () =>
    counts({ DRAFT: 0, AWAITING_APPROVAL: 0, APPROVED: 0, PAUSED: 0 });

  it('the empty list shows the connection steps', () => {
    state.rows = [];
    state.total = none();
    state.counts = state.total;
    state.accounts = [account('a1', 'o1', 'ALYA Store')];
    state.sales = [];
    render(<AdsList />);
    expect(screen.queryByText('No campaigns yet')).toBeNull();
    expect(
      screen.getByText('Two connections before the first campaign')
    ).toBeTruthy();
    // Step 1: Meta is done with the account name, Google Ads is not
    const meta = screen.getByTestId('step-META');
    expect(meta.textContent).toContain('Connected');
    expect(meta.textContent).toContain('ALYA Store');
    fireEvent.click(screen.getByText('Connect Google Ads'));
    expect(auth).toHaveBeenCalledWith('GOOGLE_ADS', undefined);
    // Step 2: every gateway can be connected
    fireEvent.click(screen.getByText('Connect Stripe'));
    expect(openModal.mock.calls[0][0].title).toBe('Connect Stripe');
    expect(screen.getByText('Connect Pagar.me')).toBeTruthy();
    // Step 3
    fireEvent.click(screen.getByText('Connect a lead source'));
    expect(openModal.mock.calls[1][0].title).toBe('Connect a lead source');
    expect(
      screen.getByText('Nothing is spent until a person approves a campaign.')
    ).toBeTruthy();
    // New campaign is not locked (C3-14)
    fireEvent.click(screen.getByText('New campaign'));
    expect(push).toHaveBeenCalledWith('/ads/new');
  });

  it('a done step reads Connected with the source name', () => {
    state.rows = [];
    state.total = none();
    state.counts = state.total;
    state.sales = [salesSource('s1', 'o1', 'ALYA Inc.')];
    render(<AdsList />);
    const stripe = screen.getByTestId('step-STRIPE');
    expect(stripe.textContent).toContain('Connected');
    expect(stripe.textContent).toContain('ALYA Inc.');
    expect(screen.getByText('Connect Pagar.me')).toBeTruthy();
  });

  it('the phone shows the connection steps too', () => {
    state.mobile = true;
    state.rows = [];
    state.total = none();
    state.counts = state.total;
    state.accounts = [];
    render(<AdsList />);
    expect(
      screen.getByText('Two connections before the first campaign')
    ).toBeTruthy();
    expect(screen.queryByText('No campaigns yet')).toBeNull();
  });

  const zero = () =>
    counts({ DRAFT: 0, AWAITING_APPROVAL: 0, APPROVED: 0, PAUSED: 0 });

  it('unchecking every organization keeps the tiles and shows the filtered-empty message', () => {
    state.counts = zero();
    render(<AdsList />);
    fireEvent.click(screen.getByLabelText('ALYA'));
    fireEvent.click(screen.getByLabelText('Gamelo'));
    expect(screen.queryByText('No campaigns yet')).toBeNull();
    expect(screen.getByTestId('tile-variants')).toBeTruthy();
    expect(screen.getByText('No campaigns in All campaigns.')).toBeTruthy();
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'ALL',
      orgIds: [],
      madeBy: null,
      range: '7d',
    });
  });

  it('No campaigns yet only when the unfiltered total is zero', () => {
    state.rows = [];
    state.counts = zero();
    state.total = counts();
    const { unmount } = render(<AdsList />);
    expect(screen.queryByText('No campaigns yet')).toBeNull();
    unmount();
    state.total = zero();
    render(<AdsList />);
    expect(screen.getByText('No campaigns yet')).toBeTruthy();
  });

  it('mobile shows the filtered-empty message when a tab has no rows', () => {
    state.mobile = true;
    render(<AdsList />);
    state.rows = [];
    fireEvent.click(screen.getByText(/^Paused/));
    expect(screen.queryByText('No campaigns yet')).toBeNull();
    expect(screen.getByText('No campaigns in Paused.')).toBeTruthy();
  });
});

describe('AdsList mobile', () => {
  it('renders cards and the + goes to /ads/new', () => {
    state.mobile = true;
    render(<AdsList />);
    expect(screen.getByText('Holiday Drop')).toBeTruthy();
    expect(screen.getByText('Spring teaser')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('New campaign'));
    expect(push).toHaveBeenCalledWith('/ads/new');
    fireEvent.click(screen.getByText('Spring teaser'));
    expect(push).toHaveBeenCalledWith('/ads/c2');
  });

  it('the mobile tabs have Active and its count', () => {
    state.mobile = true;
    state.counts = counts({ ACTIVE: 4 });
    state.total = state.counts;
    render(<AdsList />);
    fireEvent.click(screen.getByText('Active 4'));
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'ACTIVE',
      orgIds: null,
      madeBy: null,
      range: '7d',
    });
  });

  it('a DRAFTING card opens the form while the agent writes', () => {
    state.mobile = true;
    state.rows = [
      campaign({ id: 'c3', name: 'Agent at work', status: 'DRAFTING' }),
    ];
    render(<AdsList />);
    fireEvent.click(screen.getByText('Agent at work'));
    expect(push).toHaveBeenCalledWith('/ads/c3/edit');
  });
});

describe('AdsList results and the spending limit', () => {
  const gamelo = (over: any = {}) => ({
    organization: { id: 'o2', name: 'Gamelo' },
    currency: 'USD',
    limitCents: 60000,
    warnPercent: 80,
    spentCents: 60320,
    committedDailyCents: 0,
    activeDailyCents: 0,
    runningCount: 0,
    daysLeft: 3,
    resetsOn: '2027-01-01',
    currencyLocked: true,
    reached: {
      at: dayjs().hour(14).minute(10).toISOString(),
      limitCents: 60000,
      offCount: 2,
    },
    ...over,
  });
  const text = (element: HTMLElement) =>
    (element.textContent || '').replace(/\s/g, ' ');

  it('the list shows the range spend per campaign', () => {
    state.rows = [
      campaign({
        status: 'ACTIVE',
        metrics: {
          spendCents: 21240,
          impressions: 9000,
          clicks: 30,
          cpcCents: 708,
        },
      }),
      campaign({ id: 'c2', name: 'Spring teaser', metrics: null }),
    ];
    render(<AdsList />);
    expect(
      screen.getByText('Holiday Drop').closest('button')?.textContent
    ).toContain('$212.40');
    expect(useAdSummary).toHaveBeenLastCalledWith(null, '7d');
    fireEvent.change(screen.getByLabelText('Range'), {
      target: { value: '30d' },
    });
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'ALL',
      orgIds: null,
      madeBy: null,
      range: '30d',
    });
    expect(useAdSummary).toHaveBeenLastCalledWith(null, '30d');
  });

  const results = (over: any = {}) => ({
    spendCents: 21240,
    impressions: 9000,
    clicks: 30,
    cpcCents: 708,
    purchases: null,
    revenueCents: null,
    roas: null,
    leads: null,
    cplCents: null,
    ...over,
  });
  const losing = () => ({
    at: '2026-12-07T15:00:00.000Z',
    roas: 0.7,
    spentCents: 21240,
    revenueCents: 14870,
  });

  it('the list shows purchases, ROAS and losing money', () => {
    state.summary = {
      spend: [{ currency: 'USD', cents: 128460 }],
      purchases: 212,
      roas: [{ currency: 'USD', roas: 2.3 }],
    };
    state.rows = [
      campaign({
        status: 'ACTIVE',
        name: 'Engine 2.0 launch',
        metrics: results({ purchases: 6, revenueCents: 14870, roas: 0.7 }),
        losingMoney: losing(),
      }),
      campaign({
        id: 'c2',
        status: 'ACTIVE',
        metrics: results({ purchases: 9, revenueCents: 72215, roas: 3.4 }),
        losingMoney: null,
      }),
    ];
    const { unmount } = render(<AdsList />);
    expect(text(screen.getByTestId('tile-purchases'))).toContain('212');
    expect(text(screen.getByTestId('tile-roas'))).toContain('2.3');
    expect(
      screen.queryByText('Purchases appear once a sales source is connected')
    ).toBeNull();
    const engine = screen.getByText('Engine 2.0 launch').closest('button')!;
    expect(text(engine)).toContain('0.7');
    expect(text(engine)).toContain('Losing money');
    const holiday = screen.getByText('Holiday Drop').closest('button')!;
    expect(text(holiday)).toContain('3.4');
    expect(text(holiday)).not.toContain('Losing money');
    unmount();

    // #17
    state.mobile = true;
    render(<AdsList />);
    expect(screen.getByText('212')).toBeTruthy();
    expect(screen.getByText('2.3')).toBeTruthy();
    const card = screen.getByText('Engine 2.0 launch').closest('button')!;
    expect(text(card)).toContain('0.7');
    expect(text(card)).toContain('Losing money');
  });

  it('ROAS is n/a outside Sales', () => {
    state.rows = [
      campaign({
        status: 'ACTIVE',
        objective: 'AWARENESS',
        metrics: results(),
      }),
      campaign({
        id: 'c2',
        name: 'Spring teaser',
        status: 'ACTIVE',
        metrics: results(),
      }),
    ];
    const { unmount } = render(<AdsList />);
    expect(text(screen.getByText('Holiday Drop').closest('button')!)).toContain(
      'n/a'
    );
    // a Sales campaign without a confirmed ROAS is a dash
    const sales = text(screen.getByText('Spring teaser').closest('button')!);
    expect(sales).not.toContain('n/a');
    expect(sales).toContain('—');
    unmount();

    state.mobile = true;
    render(<AdsList />);
    expect(text(screen.getByText('Holiday Drop').closest('button')!)).toContain(
      'n/a'
    );
  });

  it('the ROAS tile names the currency of each ROAS', () => {
    state.summary = {
      spend: [
        { currency: 'USD', cents: 4000 },
        { currency: 'BRL', cents: 12000 },
      ],
      purchases: 3,
      roas: [
        { currency: 'USD', roas: 2.36 },
        { currency: 'BRL', roas: 0.8 },
      ],
    };
    render(<AdsList />);
    expect(text(screen.getByTestId('tile-roas'))).toContain(
      '2.3 USD · 0.8 BRL'
    );
  });

  it('the spend tile splits currencies', () => {
    state.summary = {
      spend: [
        { currency: 'USD', cents: 4000 },
        { currency: 'BRL', cents: 12000 },
      ],
    };
    render(<AdsList />);
    expect(text(screen.getByTestId('tile-spend'))).toContain(
      '$40.00 · R$ 120,00'
    );
  });

  it('the banner shows when an organization reached its limit', () => {
    state.limits = [gamelo()];
    state.off = [
      campaign({
        id: 'c5',
        status: 'OFF_LIMIT',
        organization: { id: 'o2', name: 'Gamelo' },
        platforms: ['META', 'GOOGLE_ADS'],
      }),
    ];
    render(<AdsList />);
    const banner = screen.getByRole('alert');
    expect(text(banner)).toContain('Gamelo reached its spending limit');
    expect(text(banner)).toContain(
      `$600.00 for ${dayjs().format(
        'MMMM'
      )} was reached today at 2:10 PM. Postiz turned off 2 campaigns on Meta and Google Ads. They come back on Jan 1 if their daily budget fits the monthly limit, or sooner if an admin raises the limit.`
    );
    // the rail card says when, and what went over
    expect(
      screen.getByText(
        `Reached on ${dayjs().format(
          'MMM D'
        )} at 2:10 PM. $3.20 went over in the last hour before the cut.`
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        'While Gamelo is at its limit, new campaigns and V2 proposals for it cannot be approved. Other organizations are not affected.'
      )
    ).toBeTruthy();
    fireEvent.click(screen.getByText('See what ran'));
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'OFF_LIMIT',
      orgIds: null,
      madeBy: null,
      range: '7d',
    });
    fireEvent.click(screen.getByText('Raise the limit'));
    expect(push).toHaveBeenCalledWith('/ads/limits');
  });

  it('the banner leaves the platforms out while it does not know them', () => {
    state.limits = [gamelo()];
    state.off = [];
    render(<AdsList />);
    expect(text(screen.getByRole('alert'))).toContain(
      'Postiz turned off 2 campaigns. They come back on Jan 1 if their daily budget fits the monthly limit, or sooner if an admin raises the limit.'
    );
    expect(text(screen.getByRole('alert'))).not.toContain(' on .');
  });

  it('the banner says 1 campaign in the singular', () => {
    const reached = gamelo().reached;
    state.limits = [gamelo({ reached: { ...reached, offCount: 1 } })];
    state.off = [
      campaign({
        id: 'c5',
        status: 'OFF_LIMIT',
        organization: { id: 'o2', name: 'Gamelo' },
        platforms: ['META'],
      }),
    ];
    render(<AdsList />);
    expect(text(screen.getByRole('alert'))).toContain(
      'Postiz turned off 1 campaign on Meta. It comes back on Jan 1 if its daily budget fits the monthly limit, or sooner if an admin raises the limit.'
    );
  });

  it('the banner says 1 campaign without platforms in the singular', () => {
    const reached = gamelo().reached;
    state.limits = [gamelo({ reached: { ...reached, offCount: 1 } })];
    state.off = [];
    render(<AdsList />);
    expect(text(screen.getByRole('alert'))).toContain(
      'Postiz turned off 1 campaign. It comes back on Jan 1 if its daily budget fits the monthly limit, or sooner if an admin raises the limit.'
    );
  });

  it('no banner while no organization reached its limit', () => {
    state.limits = [gamelo({ reached: null, spentCents: 1000 })];
    render(<AdsList />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/is at its limit/)).toBeNull();
  });

  it('the off-limit tab lists OFF_LIMIT campaigns', () => {
    state.counts = counts({ OFF_LIMIT: 2 });
    state.total = state.counts;
    render(<AdsList />);
    const tab = screen.getByRole('button', { name: /^Off, limit reached/ });
    expect(tab.textContent).toBe('Off, limit reached2');
    fireEvent.click(tab);
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'OFF_LIMIT',
      orgIds: null,
      madeBy: null,
      range: '7d',
    });
  });

  it('mobile shows the spend of 7 days and the banner', () => {
    state.mobile = true;
    state.limits = [gamelo()];
    state.rows = [
      campaign({
        metrics: {
          spendCents: 13920,
          impressions: 1,
          clicks: 0,
          cpcCents: null,
        },
      }),
    ];
    render(<AdsList />);
    expect(screen.getByText('Spend, 7 days')).toBeTruthy();
    expect(screen.getByText('$139.20')).toBeTruthy();
    expect(useAdSummary).toHaveBeenLastCalledWith(null, '7d');
    expect(text(screen.getByRole('alert'))).toContain(
      'Gamelo reached its spending limit'
    );
    fireEvent.click(screen.getByText('Off, limit reached 0'));
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'OFF_LIMIT',
      orgIds: null,
      madeBy: null,
      range: '7d',
    });
  });
});
