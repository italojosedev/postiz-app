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
      filter.status === 'APPROVED'
        ? state.rows.filter((c) => c.status === 'APPROVED')
        : state.rows,
  }));
  useAdCounts.mockImplementation(() => ({ data: state.counts }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AdsList desktop', () => {
  it('tabs pass the status filter', () => {
    render(<AdsList />);
    expect(useAdCampaigns).toHaveBeenCalledWith({
      status: 'ALL',
      orgIds: null,
      madeBy: null,
    });
    fireEvent.click(screen.getByText('Paused'));
    expect(useAdCampaigns).toHaveBeenCalledWith({
      status: 'PAUSED',
      orgIds: null,
      madeBy: null,
    });
  });

  it('unchecking an organization removes it from the filter', () => {
    render(<AdsList />);
    fireEvent.click(screen.getByLabelText('ALYA'));
    expect(useAdCampaigns).toHaveBeenCalledWith({
      status: 'ALL',
      orgIds: ['o2'],
      madeBy: null,
    });
    expect(useAdCounts).toHaveBeenLastCalledWith(['o2'], null);
  });

  it('People unchecked filters madeBy AI', () => {
    render(<AdsList />);
    fireEvent.click(screen.getByLabelText('People'));
    expect(useAdCampaigns).toHaveBeenCalledWith({
      status: 'ALL',
      orgIds: null,
      madeBy: 'AI',
    });
    fireEvent.click(screen.getByLabelText('People'));
    fireEvent.click(screen.getByLabelText('AI agent'));
    expect(useAdCampaigns).toHaveBeenCalledWith({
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

  it('spend and ROAS read — and the Active variants tile counts approved variants', () => {
    render(<AdsList />);
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(5);
    expect(
      screen.getByText('Results appear once an ad account is connected')
    ).toBeTruthy();
    expect(screen.getByTestId('tile-variants').textContent).toContain('2');
    expect(screen.getByText('$50')).toBeTruthy();
  });

  it('no campaigns at all shows the empty state', () => {
    state.rows = [];
    state.counts = counts({
      DRAFT: 0,
      AWAITING_APPROVAL: 0,
      APPROVED: 0,
      PAUSED: 0,
    });
    render(<AdsList />);
    expect(screen.getByText('No campaigns yet')).toBeTruthy();
    fireEvent.click(screen.getAllByText('New campaign')[0]);
    expect(push).toHaveBeenCalledWith('/ads/new');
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
});
