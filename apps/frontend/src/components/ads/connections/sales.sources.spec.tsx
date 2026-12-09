// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());
const openModal = vi.hoisted(() => vi.fn());
const mutateSales = vi.hoisted(() => vi.fn());
const mutateLeads = vi.hoisted(() => vi.fn());
const sourceActions = vi.hoisted(() => ({
  connect: vi.fn(),
  disconnect: vi.fn(),
  connectLead: vi.fn(),
  disconnectLead: vi.fn(),
}));
const state = vi.hoisted(() => ({
  mobile: false,
  sales: [] as any[],
  leads: [] as any[],
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: confirm,
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => vi.fn(),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal, closeCurrent: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
  useAdAccounts: () => ({ data: [] as any[], mutate: vi.fn() }),
  useAdPlatforms: () => ({
    data: [
      { platform: 'META', available: true },
      { platform: 'GOOGLE_ADS', available: true },
    ],
  }),
  useAdOrganizations: () => ({
    data: [
      { id: 'o1', name: 'Gamelo', adsCurrency: 'USD' },
      { id: 'o2', name: 'ALYA', adsCurrency: 'USD' },
      { id: 'o3', name: 'MuniUp', adsCurrency: 'USD' },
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
  useAdSalesSources: () => ({ data: state.sales, mutate: mutateSales }),
  useAdLeadSources: () => ({ data: state.leads, mutate: mutateLeads }),
  adAccountActions: () => ({ auth: vi.fn(), disconnect: vi.fn() }),
  adSourceActions: () => sourceActions,
}));

import { AdsConnections } from '@gitroom/frontend/components/ads/connections/connections';

const sales = (over: any = {}) => ({
  id: 's1',
  organization: { id: 'o1', name: 'Gamelo' },
  gateway: 'STRIPE',
  name: 'Gamelo Inc.',
  externalLabel: 'acct_1N … 4Xq2',
  currency: 'USD',
  connectedBy: 'Lena Park',
  connectedAt: '2026-11-12T10:00:00.000Z',
  lastOrderAt: new Date().toISOString(),
  orders30: 214,
  matched30: 198,
  recent: { total: 20, tracked: 17 },
  hookUrl: null,
  ...over,
});

const lead = (over: any = {}) => ({
  id: 'l1',
  organization: { id: 'o1', name: 'Gamelo' },
  name: 'Student sign-up form',
  connectedBy: 'Lena Park',
  connectedAt: '2026-11-29T10:00:00.000Z',
  lastLeadAt: null,
  leads30: 86,
  matched30: 81,
  hookUrl: 'https://api.example.com/ads-hooks/leads/token',
  ...over,
});

beforeEach(() => {
  state.mobile = false;
  state.sales = [sales()];
  state.leads = [lead()];
  sourceActions.disconnect.mockResolvedValue({ ok: true, data: { ok: true } });
  sourceActions.disconnectLead.mockResolvedValue({
    ok: true,
    data: { ok: true },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Connections: sales and lead sources', () => {
  it('connections lists sales and lead sources with their counts', () => {
    render(<AdsConnections />);
    const salesSection = screen.getByRole('region', { name: 'Sales sources' });
    within(salesSection).getByText('Gamelo Inc.');
    within(salesSection).getByText('Stripe · acct_1N … 4Xq2 · USD');
    within(salesSection).getByText('Lena Park');
    within(salesSection).getByText('214');
    within(salesSection).getByText('198 with tracking');
    within(salesSection).getByText('Receiving');
    within(salesSection).getByText(/^Last order /);
    fireEvent.click(within(salesSection).getByText('16 without tracking'));
    expect(push).toHaveBeenCalledWith('/ads/connections/sales/s1');

    const leadSection = screen.getByRole('region', { name: 'Lead sources' });
    within(leadSection).getByText('Student sign-up form');
    within(leadSection).getByText('86');
    within(leadSection).getByText('81 with tracking');
    within(leadSection).getByText('Waiting for the first lead');
  });

  it('a sales source with no order yet waits for the first one', () => {
    state.sales = [sales({ lastOrderAt: null, orders30: 0, matched30: 0 })];
    render(<AdsConnections />);
    expect(screen.getByText('Waiting for the first order')).toBeTruthy();
    expect(screen.queryByText(/without tracking/)).toBeNull();
  });

  it('an organization without a sales source gets the dashed row', () => {
    render(<AdsConnections />);
    const salesSection = screen.getByRole('region', { name: 'Sales sources' });
    const missing = within(salesSection).getAllByTestId('no-source');
    expect(missing).toHaveLength(2);
    within(missing[0]).getByText('No sales source');
    within(missing[0]).getByText(
      'Only Awareness campaigns can run without one.'
    );
    within(missing[0]).getByText('ALYA');
    within(missing[1]).getByText('MuniUp');

    fireEvent.click(within(missing[0]).getByText('Connect'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stripe' }));
    expect(openModal).toHaveBeenCalledTimes(1);
    expect(openModal.mock.calls[0][0].title).toBe('Connect Stripe');

    const leadSection = screen.getByRole('region', { name: 'Lead sources' });
    const noLead = within(leadSection).getByTestId('no-source');
    within(noLead).getByText('No lead source');
    within(noLead).getByText('ALYA, MuniUp');
  });

  it('disconnect asks first', async () => {
    render(<AdsConnections />);
    const salesSection = screen.getByRole('region', { name: 'Sales sources' });
    confirm.mockResolvedValueOnce(false);
    fireEvent.click(within(salesSection).getByText('Disconnect'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toBe(
      'Disconnect Gamelo Inc.? Orders stop arriving. Past results stay in Postiz.'
    );
    expect(sourceActions.disconnect).not.toHaveBeenCalled();

    confirm.mockResolvedValueOnce(true);
    fireEvent.click(within(salesSection).getByText('Disconnect'));
    await waitFor(() =>
      expect(sourceActions.disconnect).toHaveBeenCalledWith('s1')
    );
    expect(mutateSales).toHaveBeenCalled();

    const leadSection = screen.getByRole('region', { name: 'Lead sources' });
    confirm.mockResolvedValueOnce(true);
    fireEvent.click(within(leadSection).getByText('Disconnect'));
    await waitFor(() =>
      expect(sourceActions.disconnectLead).toHaveBeenCalledWith('l1')
    );
    expect(confirm.mock.calls[2][0]).toBe(
      'Disconnect Student sign-up form? Leads stop arriving. Past results stay in Postiz.'
    );
    expect(mutateLeads).toHaveBeenCalled();
  });

  it('mobile shows both sections, the link and the + menu entries', () => {
    state.mobile = true;
    render(<AdsConnections />);
    expect(
      screen.getByText('Stripe · Gamelo · 214 orders, 198 with tracking')
    ).toBeTruthy();
    fireEvent.click(screen.getByText('16 without tracking'));
    expect(push).toHaveBeenCalledWith('/ads/connections/sales/s1');
    expect(screen.getByText('ALYA has no sales source')).toBeTruthy();
    expect(
      screen.getByText('Webhook · Gamelo · 86 leads, 81 with tracking')
    ).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Connect an account'));
    expect(screen.getByText('Connect a gateway')).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pagar.me' }));
    expect(openModal.mock.calls[0][0].title).toBe('Connect Pagar.me');

    fireEvent.click(screen.getByLabelText('Connect an account'));
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Connect a lead source' })
    );
    expect(openModal.mock.calls[1][0].title).toBe('Connect a lead source');
  });
});
