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
const state = vi.hoisted(() => ({
  rows: [] as any[],
  counts: undefined as any,
  total: undefined as any,
  mobile: false,
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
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
}));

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

beforeEach(() => {
  state.mobile = false;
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
  useAdCampaigns.mockImplementation((filter: any) => ({
    data:
      filter.status === 'APPROVED' || filter.status === 'ACTIVE'
        ? state.rows.filter((c) => c.status === filter.status)
        : state.rows,
  }));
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
    });
    fireEvent.click(screen.getByText('Paused'));
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'PAUSED',
      orgIds: null,
      madeBy: null,
    });
  });

  it('unchecking an organization removes it from the filter', () => {
    render(<AdsList />);
    fireEvent.click(screen.getByLabelText('ALYA'));
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'ALL',
      orgIds: ['o2'],
      madeBy: null,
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
    });
    fireEvent.click(screen.getByLabelText('People'));
    fireEvent.click(screen.getByLabelText('AI agent'));
    expect(useAdCampaigns).toHaveBeenLastCalledWith({
      status: 'ALL',
      orgIds: null,
      madeBy: 'HUMAN',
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

  it('spend and ROAS read — and the Active variants tile counts approved variants', () => {
    render(<AdsList />);
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(5);
    expect(
      screen.getByText('Results appear once an ad account is connected')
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
