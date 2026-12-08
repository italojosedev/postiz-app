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

const state = vi.hoisted(() => ({
  role: 'ADMIN',
  sources: {} as any,
  settings: {} as any,
  suppression: [] as any[],
  error: undefined as any,
}));
const saveGoogleKey = vi.hoisted(() => vi.fn());
const testGoogleKey = vi.hoisted(() => vi.fn());
const removeGoogleKey = vi.hoisted(() => vi.fn());
const saveSettings = vi.hoisted(() => vi.fn());
const setScraper = vi.hoisted(() => vi.fn());
const saveSourceKey = vi.hoisted(() => vi.fn());
const testSourceKey = vi.hoisted(() => vi.fn());
const removeSourceKey = vi.hoisted(() => vi.fn());
const setCnpjProvider = vi.hoisted(() => vi.fn());
const addSuppression = vi.hoisted(() => vi.fn());
const mutate = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: vi.fn() }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: vi.fn().mockResolvedValue(true),
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ role: state.role, salesEnabled: true }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => false,
}));
vi.mock('@gitroom/frontend/components/sales/sales.layout', () => ({
  SalesLayout: ({ children }: any) => <div>{children}</div>,
}));
vi.mock('@gitroom/frontend/components/sales/sales.hooks', async (original) => ({
  ...(await original<
    typeof import('@gitroom/frontend/components/sales/sales.hooks')
  >()),
  useSalesSources: () => ({
    data: state.error ? undefined : state.sources,
    error: state.error,
    mutate,
  }),
  useSalesSettings: () => ({
    data: state.error ? undefined : state.settings,
    error: state.error,
    mutate,
  }),
  useSalesSuppression: () => ({
    data: state.error ? undefined : state.suppression,
    error: state.error,
    mutate,
  }),
  useSalesActions: () => ({
    saveGoogleKey,
    testGoogleKey,
    removeGoogleKey,
    saveSettings,
    addSuppression,
    setScraper,
    saveSourceKey,
    testSourceKey,
    removeSourceKey,
    setCnpjProvider,
  }),
}));

import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { SourcesSettings } from '@gitroom/frontend/components/sales/settings/sources.settings';
import { OptOutList } from '@gitroom/frontend/components/sales/settings/opt.out.list';

const sources = (over: any = {}) => ({
  google: { connected: false, status: null, updatedAt: null },
  usage: [
    {
      sku: 'TEXT_SEARCH_PRO',
      label: 'Pro · address, category, map pin',
      used: 640,
      freeCap: 5000,
      hardLimit: 5000,
      state: 'ok',
    },
    {
      sku: 'PLACE_DETAILS_ENTERPRISE',
      label: 'Enterprise · phone, website, rating',
      used: 874,
      freeCap: 1000,
      hardLimit: 1000,
      state: 'near',
    },
  ],
  ...over,
});

const cnpjSource = (over: any = {}) => ({
  provider: 'cnpja',
  title: 'CNPJá',
  plans: ['free', 'paid'],
  signupUrl: 'https://cnpja.com',
  connected: false,
  status: null as any,
  updatedAt: null as any,
  isDefault: false,
  ...over,
});

const settings = () => ({
  currency: 'BRL',
  readyFit: 70,
  readyEngagement: 60,
  staleDays: {
    NEW: 7,
    IN_SEQUENCE: 21,
    REPLIED: 3,
    MEETING: 7,
    QUALIFIED: 7,
    PROPOSAL: 10,
    NEGOTIATION: 14,
  },
  winBackDays: {
    PRICE: 60,
    TIMING: 90,
    NO_ANSWER: 120,
    COMPETITOR: 180,
    NOT_ICP: null as number | null,
    OTHER: null as number | null,
  },
  skuLimits: { TEXT_SEARCH_PRO: 5000, PLACE_DETAILS_ENTERPRISE: 1000 },
});

describe('sources and settings', () => {
  beforeEach(() => {
    state.role = 'ADMIN';
    state.sources = sources();
    state.settings = settings();
    state.suppression = [];
    state.error = undefined;
    saveGoogleKey.mockResolvedValue({ ok: true, data: { ok: true } });
    removeGoogleKey.mockResolvedValue({ ok: true, data: undefined });
    saveSettings.mockResolvedValue({ ok: true, data: settings() });
    addSuppression.mockResolvedValue({ ok: true, data: undefined });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('settings links to the privacy page', () => {
    render(<SourcesSettings />);
    const link = screen
      .getByText('Privacy and data erasure (LGPD)')
      .closest('a')!;
    expect(link.getAttribute('href')).toBe('/sales/privacy');
  });

  it('Connect with a bad key shows the reason', async () => {
    saveGoogleKey.mockResolvedValue({
      ok: true,
      data: { ok: false, reason: 'Places API (New) is not enabled' },
    });
    render(<SourcesSettings />);
    fireEvent.change(screen.getByLabelText('Google API key'), {
      target: { value: 'bad-key' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(
      await screen.findByText('Places API (New) is not enabled')
    ).toBeTruthy();
    expect(saveGoogleKey).toHaveBeenCalledWith('bad-key');
  });

  it('the key is never rendered after connecting', async () => {
    const view = render(<SourcesSettings />);
    fireEvent.change(screen.getByLabelText('Google API key'), {
      target: { value: 'AIzaSECRET' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(mutate).toHaveBeenCalled());
    expect(view.container.innerHTML).not.toContain('AIzaSECRET');
    expect(screen.queryByDisplayValue('AIzaSECRET')).toBeNull();

    cleanup();
    state.sources = sources({
      google: {
        connected: true,
        status: 'CONNECTED',
        updatedAt: new Date().toISOString(),
      },
    });
    render(<SourcesSettings />);
    expect(screen.queryByLabelText('Google API key')).toBeNull();
    expect(screen.getByRole('button', { name: 'Test again' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
  });

  it('Test again calls the test action and shows the reason on failure', async () => {
    state.sources = sources({
      google: {
        connected: true,
        status: 'CONNECTED',
        updatedAt: new Date().toISOString(),
      },
    });
    testGoogleKey.mockResolvedValue({
      ok: true,
      data: { ...state.sources, reason: 'API key expired' },
    });
    render(<SourcesSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Test again' }));
    expect(await screen.findByText('API key expired')).toBeTruthy();
    expect(testGoogleKey).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalled();
  });

  it('the meter label says counted by Postiz', () => {
    render(<SourcesSettings />);
    expect(screen.getAllByText(/counted by Postiz/i).length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('usage-meter')).toHaveLength(2);
  });

  it('an empty win-back field saves null', async () => {
    render(<SourcesSettings />);
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(saveSettings).toHaveBeenCalled());
    const body = saveSettings.mock.calls[0][0];
    expect(body.winBackDays.PRICE).toBeNull();
    expect(body.winBackDays.TIMING).toBe(90);
    expect(body.staleDays.NEGOTIATION).toBe(14);
    expect(body.skuLimits.TEXT_SEARCH_PRO).toBe(5000);
  });

  it('the scraper card is hidden when not available', () => {
    state.sources = sources({
      scraper: { available: false, on: false, optInAt: null, optInBy: null },
    });
    render(<SourcesSettings />);
    expect(screen.queryByText('Free scraper')).toBeNull();
  });

  it('turning the scraper on asks to confirm the notice', async () => {
    setScraper.mockResolvedValue({ ok: true, data: undefined });
    state.sources = sources({
      scraper: { available: true, on: false, optInAt: null, optInBy: null },
    });
    render(<SourcesSettings />);
    fireEvent.click(screen.getByRole('switch', { name: 'Free scraper' }));
    await waitFor(() => expect(setScraper).toHaveBeenCalledWith(true));
    expect(vi.mocked(deleteDialog).mock.calls[0][0]).toBe(
      'This collects data from Google Maps without Google’s permission, which goes against Google’s terms. Your organization chooses to use it.'
    );
  });

  it('a declined notice leaves the scraper off', async () => {
    vi.mocked(deleteDialog).mockResolvedValueOnce(false);
    state.sources = sources({
      scraper: { available: true, on: false, optInAt: null, optInBy: null },
    });
    render(<SourcesSettings />);
    fireEvent.click(screen.getByRole('switch', { name: 'Free scraper' }));
    await waitFor(() => expect(deleteDialog).toHaveBeenCalled());
    expect(setScraper).not.toHaveBeenCalled();
  });

  it('a scraper that is on shows who turned it on', () => {
    state.sources = sources({
      scraper: {
        available: true,
        on: true,
        optInAt: '2026-12-02T12:00:00.000Z',
        optInBy: 'Lena Park',
      },
    });
    render(<SourcesSettings />);
    expect(
      screen.getByText(
        'Turned on by Lena Park on Dec 2 · results are marked “Source: scraper”'
      )
    ).toBeTruthy();
  });

  it('only an admin can turn the scraper on', () => {
    state.role = 'USER';
    state.sources = sources({
      scraper: { available: true, on: false, optInAt: null, optInBy: null },
    });
    render(<SourcesSettings />);
    expect(
      (screen.getByRole('switch', { name: 'Free scraper' }) as HTMLInputElement)
        .disabled
    ).toBe(true);
  });

  it('a paid source without a limit shows no limit and no bar, with its title', () => {
    state.sources = sources({
      usage: [
        {
          sku: 'casadosdados-search',
          label: 'Casadosdados-search',
          used: 12,
          freeCap: 0,
          hardLimit: null,
          state: 'ok',
        },
      ],
      cnpjSearch: [
        cnpjSource({ provider: 'casadosdados', title: 'Casa dos Dados' }),
      ],
    });
    render(<SourcesSettings />);
    expect(screen.getAllByText('Casa dos Dados').length).toBeGreaterThan(0);
    expect(screen.queryByText('Casadosdados-search')).toBeNull();
    expect(screen.getByText('12 · no limit')).toBeTruthy();
    expect(screen.queryByTestId('usage-meter-bar')).toBeNull();
  });

  it('a USER sees settings read-only', () => {
    state.role = 'USER';
    render(<SourcesSettings />);
    expect(
      screen.getByText('Only an admin can change sources and settings.')
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save settings' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
    (screen.getAllByRole('spinbutton') as HTMLInputElement[]).forEach((input) =>
      expect(input.disabled).toBe(true)
    );
  });

  it('shows the load error instead of hanging', () => {
    state.error = new Error('boom');
    render(<SourcesSettings />);
    expect(screen.getByText('The settings could not be loaded.')).toBeTruthy();
  });
});

describe('CNPJ sources', () => {
  beforeEach(() => {
    state.role = 'ADMIN';
    state.settings = settings();
    state.error = undefined;
    state.sources = sources({
      google: { connected: true, status: 'CONNECTED', updatedAt: null },
      cnpjSearch: [
        cnpjSource({ connected: true, status: 'CONNECTED', isDefault: true }),
        cnpjSource({
          provider: 'casadosdados',
          title: 'Casa dos Dados',
          plans: ['paid'],
          signupUrl: 'https://casadosdados.com.br',
        }),
      ],
    });
    saveSourceKey.mockResolvedValue({ ok: true, data: undefined });
    setCnpjProvider.mockResolvedValue({ ok: true, data: undefined });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('a provider card shows Free plan and Paid badges', () => {
    render(<SourcesSettings />);
    expect(screen.getByText('CNPJ search (CNAE + city)')).toBeTruthy();
    expect(screen.getAllByText('Free plan')).toHaveLength(1);
    expect(screen.getAllByText('Paid')).toHaveLength(2);
    expect(
      screen
        .getAllByRole('link', { name: 'Create an account' })[0]
        .getAttribute('href')
    ).toBe('https://cnpja.com');
  });

  it('a CNPJ source key is never rendered after connecting', async () => {
    const view = render(<SourcesSettings />);
    fireEvent.change(screen.getByLabelText('Casa dos Dados key'), {
      target: { value: 'cdd-SECRET' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() =>
      expect(saveSourceKey).toHaveBeenCalledWith('casadosdados', 'cdd-SECRET')
    );
    await waitFor(() => expect(mutate).toHaveBeenCalled());
    expect(view.container.innerHTML).not.toContain('cdd-SECRET');
    expect(screen.queryByDisplayValue('cdd-SECRET')).toBeNull();
  });

  it('Use for CNPJ searches calls setCnpjProvider', async () => {
    state.sources = sources({
      cnpjSearch: [
        cnpjSource({ connected: true, status: 'CONNECTED', isDefault: true }),
        cnpjSource({
          provider: 'casadosdados',
          title: 'Casa dos Dados',
          plans: ['paid'],
          connected: true,
          status: 'CONNECTED',
        }),
      ],
    });
    render(<SourcesSettings />);
    const radios = screen.getAllByRole('radio', {
      name: 'Use for CNPJ searches',
    }) as HTMLInputElement[];
    expect(radios[0].checked).toBe(true);
    fireEvent.click(radios[1]);
    await waitFor(() =>
      expect(setCnpjProvider).toHaveBeenCalledWith('casadosdados')
    );
  });

  it('a USER sees the CNPJ cards read-only', () => {
    state.role = 'USER';
    render(<SourcesSettings />);
    expect(screen.queryByLabelText('Casa dos Dados key')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('shows the server message when a key is refused', async () => {
    saveSourceKey.mockResolvedValue({
      ok: false,
      status: 400,
      body: { message: 'This plan has no company search.' },
    });
    render(<SourcesSettings />);
    fireEvent.change(screen.getByLabelText('Casa dos Dados key'), {
      target: { value: 'k' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(
      await screen.findByText('This plan has no company search.')
    ).toBeTruthy();
  });
});

describe('opt-out list', () => {
  beforeEach(() => {
    state.role = 'ADMIN';
    state.error = undefined;
    state.suppression = [
      {
        id: 's1',
        kind: 'EMAIL',
        valueHint: 'j***@acme.com.br',
        reason: 'Asked on a call',
        by: { name: 'Lena Park' },
        at: '2026-12-04T10:00:00.000Z',
      },
    ];
    addSuppression.mockResolvedValue({ ok: true, data: undefined });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('the opt-out list has no delete action', () => {
    render(<OptOutList />);
    expect(screen.getByText('j***@acme.com.br')).toBeTruthy();
    expect(screen.getByText(/Lena Park/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /delete|remove/i })).toBeNull();
  });

  it('shows the empty state and keeps non-admins out', () => {
    state.suppression = [];
    render(<OptOutList />);
    expect(screen.getByText('No one has opted out yet.')).toBeTruthy();
    cleanup();
    state.role = 'USER';
    render(<OptOutList />);
    expect(
      screen.getByText('Only an admin can see the opt-out list.')
    ).toBeTruthy();
  });

  it('adding an opt-out with an invalid phone shows the error', async () => {
    addSuppression.mockResolvedValue({
      ok: false,
      status: 400,
      body: { message: 'This value is not valid.' },
    });
    render(<OptOutList />);
    fireEvent.change(screen.getByLabelText('Kind'), {
      target: { value: 'PHONE' },
    });
    fireEvent.change(screen.getByLabelText('Value'), {
      target: { value: '123' },
    });
    fireEvent.change(screen.getByLabelText('Reason'), {
      target: { value: 'Asked by letter' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add to the list' }));
    expect(await screen.findByText('This value is not valid.')).toBeTruthy();
    expect(addSuppression).toHaveBeenCalledWith({
      kind: 'PHONE',
      value: '123',
      reason: 'Asked by letter',
    });
  });
});
