// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());
const mutate = vi.hoisted(() => vi.fn());
const actions = vi.hoisted(() => ({
  auth: vi.fn(),
  callback: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
}));
const state = vi.hoisted(() => ({
  mobile: false,
  accounts: [] as any[],
  error: undefined as any,
  platforms: [] as any[],
  platformsError: undefined as any,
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
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
  useAdAccounts: () => ({
    data: state.error ? undefined : state.accounts,
    error: state.error,
    mutate,
  }),
  useAdPlatforms: () => ({
    data: state.platformsError ? undefined : state.platforms,
    error: state.platformsError,
  }),
  adAccountActions: () => actions,
  useAdOrganizations: () => ({ data: [] as any[] }),
  useAdSalesGateways: () => ({ data: [] as any[] }),
  useAdSalesSources: () => ({ data: [] as any[], mutate: vi.fn() }),
  useAdLeadSources: () => ({ data: [] as any[], mutate: vi.fn() }),
  adSourceActions: () => ({}),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeCurrent: vi.fn() }),
}));

import { AdsConnections } from '@gitroom/frontend/components/ads/connections/connections';

const account = (id: string, over: any = {}) => ({
  id,
  platform: 'META',
  externalId: 'act_1042 … 7781',
  name: 'Gamelo Ads',
  organization: { id: 'o1', name: 'Gamelo' },
  currency: 'USD',
  country: 'US',
  pageName: 'Gamelo',
  connectedBy: { id: 'u1', name: 'Lena Park' },
  connectedAt: '2026-11-12T10:00:00.000Z',
  status: 'CONNECTED',
  expiredAt: null,
  campaigns: { running: 1, paused: 1 },
  ...over,
});

const expired = () =>
  account('a2', {
    platform: 'GOOGLE_ADS',
    externalId: '7304418000',
    name: 'ALYA',
    organization: { id: 'o2', name: 'ALYA' },
    connectedBy: { id: 'u2', name: 'Tomás Reyes' },
    status: 'EXPIRED',
    expiredAt: '2026-11-27T10:00:00.000Z',
    campaigns: { running: 1, paused: 0 },
  });

// auth() sends the person to the platform; jsdom cannot navigate
const location = { href: '' };
Object.defineProperty(window, 'location', { value: location });

beforeEach(() => {
  location.href = '';
  state.mobile = false;
  state.error = undefined;
  state.platformsError = undefined;
  state.accounts = [account('a1')];
  state.platforms = [
    { platform: 'META', available: true },
    { platform: 'GOOGLE_ADS', available: true },
  ];
  actions.auth.mockResolvedValue({
    ok: true,
    data: { url: 'https://example.com' },
  });
  actions.disconnect.mockResolvedValue({ ok: true, data: [] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AdsConnections', () => {
  it('lists the accounts with masked id, org, connected by and campaigns', () => {
    render(<AdsConnections />);
    expect(screen.getByText('Gamelo Ads')).toBeTruthy();
    expect(screen.getByText('Meta · act_1042 … 7781 · USD')).toBeTruthy();
    expect(screen.getByText('Gamelo')).toBeTruthy();
    expect(screen.getByText('Lena Park')).toBeTruthy();
    expect(screen.getByText('Nov 12')).toBeTruthy();
    expect(screen.getByText('1 running')).toBeTruthy();
    expect(screen.getByText('1 paused')).toBeTruthy();
    expect(screen.getByText('Connected')).toBeTruthy();
  });

  it('an account whose connector is gone shows a dash', () => {
    state.accounts = [
      account('a1', {
        connectedBy: null,
        campaigns: { running: 1, paused: 0 },
      }),
    ];
    render(<AdsConnections />);
    expect(screen.getByText('Gamelo Ads')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.queryByText('Lena Park')).toBeNull();
  });

  it('an expired account shows the banner and Reconnect', async () => {
    state.accounts = [account('a1'), expired()];
    render(<AdsConnections />);
    expect(
      screen.getByText('Google Ads of ALYA needs to be reconnected')
    ).toBeTruthy();
    expect(screen.getByText(/^Access expired on Nov 27\./)).toBeTruthy();
    expect(screen.getByText('Access expired, Nov 27')).toBeTruthy();
    const reconnect = screen.getAllByText('Reconnect');
    expect(reconnect).toHaveLength(2);
    fireEvent.click(reconnect[0]);
    await waitFor(() =>
      expect(actions.auth).toHaveBeenCalledWith('GOOGLE_ADS', 'a2')
    );
  });

  it('an expired account can be disconnected too', async () => {
    state.accounts = [expired()];
    confirm.mockResolvedValueOnce(true);
    render(<AdsConnections />);
    fireEvent.click(screen.getByText('Disconnect'));
    await waitFor(() => expect(actions.disconnect).toHaveBeenCalledWith('a2'));
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('a load error shows an error line, not the empty text', () => {
    state.error = new Error('500');
    state.platformsError = new Error('500');
    render(<AdsConnections />);
    expect(screen.getByText('Could not load the ad accounts.')).toBeTruthy();
    expect(screen.queryByText('No ad account is connected yet.')).toBeNull();
    fireEvent.click(screen.getByText('Connect an account'));
    expect(screen.getByText('Could not load the platforms.')).toBeTruthy();
  });

  it('a load error shows an error line on mobile too', () => {
    state.mobile = true;
    state.error = new Error('500');
    render(<AdsConnections />);
    expect(screen.getByText('Could not load the ad accounts.')).toBeTruthy();
    expect(screen.queryByText('No ad account is connected yet.')).toBeNull();
  });

  it('Disconnect asks before calling the API', async () => {
    confirm.mockResolvedValueOnce(false);
    render(<AdsConnections />);
    fireEvent.click(screen.getByText('Disconnect'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(actions.disconnect).not.toHaveBeenCalled();

    confirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByText('Disconnect'));
    await waitFor(() => expect(actions.disconnect).toHaveBeenCalledWith('a1'));
    expect(mutate).toHaveBeenCalled();
  });

  it('Connect is disabled when the platform is not set up', async () => {
    state.platforms = [
      { platform: 'META', available: true },
      { platform: 'GOOGLE_ADS', available: false },
    ];
    render(<AdsConnections />);
    fireEvent.click(screen.getByText('Connect an account'));
    const meta = screen.getByRole('menuitem', { name: /Meta/ });
    const google = screen.getByRole('menuitem', { name: /Google Ads/ });
    expect((meta as HTMLButtonElement).disabled).toBe(false);
    expect((google as HTMLButtonElement).disabled).toBe(true);
    expect(google.textContent).toContain('Not set up on this server');
    fireEvent.click(meta);
    await waitFor(() =>
      expect(actions.auth).toHaveBeenCalledWith('META', undefined)
    );
    await waitFor(() => expect(location.href).toBe('https://example.com'));
  });

  it('mobile rows read name, platform · org · campaigns and status', () => {
    state.mobile = true;
    state.accounts = [account('a1'), expired()];
    render(<AdsConnections />);
    expect(
      screen.getByText('Meta · Gamelo · 1 running, 1 paused')
    ).toBeTruthy();
    expect(screen.getByText('Google Ads · ALYA · 1 running')).toBeTruthy();
    expect(screen.getByText('Expired')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Connect an account'));
    expect(screen.getByRole('menuitem', { name: /Google Ads/ })).toBeTruthy();
  });
});
