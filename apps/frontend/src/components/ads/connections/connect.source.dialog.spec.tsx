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

const toast = vi.hoisted(() => vi.fn());
const copy = vi.hoisted(() => vi.fn());
const openModal = vi.hoisted(() => vi.fn());
const swrMutate = vi.hoisted(() => vi.fn());
const useAdSalesSources = vi.hoisted(() => vi.fn());
const useAdLeadSources = vi.hoisted(() => vi.fn());
const actions = vi.hoisted(() => ({
  connect: vi.fn(),
  disconnect: vi.fn(),
  connectLead: vi.fn(),
  disconnectLead: vi.fn(),
}));
const state = vi.hoisted(() => ({
  sales: [] as any[],
  leads: [] as any[],
}));

vi.mock('copy-to-clipboard', () => ({ default: copy }));
vi.mock('swr', () => ({ useSWRConfig: () => ({ mutate: swrMutate }) }));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => vi.fn(),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal, closeCurrent: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useAdOrganizations: () => ({
    data: [
      { id: 'o1', name: 'Gamelo', adsCurrency: 'USD' },
      { id: 'o2', name: 'ALYA', adsCurrency: 'BRL' },
    ],
  }),
  useAdSalesSources,
  useAdLeadSources,
  adSourceActions: () => actions,
  AD_SALES_SOURCES_KEY: 'ads-sales-sources',
  AD_LEAD_SOURCES_KEY: 'ads-lead-sources',
}));

import type { AdSalesGatewayView } from '@gitroom/frontend/components/ads/ads.hooks';
import {
  ConnectLeadDialog,
  ConnectSourceDialog,
} from '@gitroom/frontend/components/ads/connections/connect.source.dialog';

const stripe: AdSalesGatewayView = {
  gateway: 'STRIPE',
  name: 'Stripe',
  fields: ['apiKey'],
  pastesUrl: false,
};
const pagarme: AdSalesGatewayView = {
  gateway: 'PAGARME',
  name: 'Pagar.me',
  fields: [],
  pastesUrl: true,
};

const source = (over: any = {}) => ({
  id: 's1',
  organization: { id: 'o1', name: 'Gamelo' },
  gateway: 'STRIPE',
  name: 'Gamelo Inc.',
  externalLabel: 'acct_1N … 4Xq2',
  currency: 'USD',
  connectedBy: 'Lena Park',
  connectedAt: '2026-12-07T10:00:00.000Z',
  lastOrderAt: null,
  orders30: 0,
  matched30: 0,
  recent: { total: 0, tracked: 0 },
  hookUrl: null,
  ...over,
});

const leadSource = (over: any = {}) => ({
  id: 'l1',
  organization: { id: 'o2', name: 'ALYA' },
  name: 'Student sign-up form',
  connectedBy: 'Lena Park',
  connectedAt: '2026-12-07T10:00:00.000Z',
  lastLeadAt: null,
  leads30: 0,
  matched30: 0,
  hookUrl: 'https://api.example.com/ads-hooks/leads/abc',
  ...over,
});

const close = vi.fn();

beforeEach(() => {
  state.sales = [];
  state.leads = [];
  useAdSalesSources.mockImplementation(() => ({ data: state.sales }));
  useAdLeadSources.mockImplementation(() => ({ data: state.leads }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const paste = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('ConnectSourceDialog', () => {
  it('the Stripe dialog sends the key and shows the checklist', async () => {
    actions.connect.mockResolvedValue({
      ok: true,
      data: { ok: true, source: source() },
    });
    render(<ConnectSourceDialog gateway={stripe} close={close} />);
    expect(
      screen.getByText(
        'Create it in Stripe → Developers → API keys → Create restricted key, with Write on Webhook Endpoints.'
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Postiz reads the amount, the time and the tracking fields of each order.'
      )
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Connect it to'), {
      target: { value: 'o1' },
    });
    paste('Restricted key', 'rk_test_123');
    fireEvent.click(screen.getByText('Connect'));

    await waitFor(() =>
      expect(actions.connect).toHaveBeenCalledWith({
        organizationId: 'o1',
        gateway: 'STRIPE',
        apiKey: 'rk_test_123',
      })
    );
    await screen.findByText('Key accepted');
    // Connections, #10 and the form checks read the new source at once
    expect(swrMutate).toHaveBeenCalledWith('ads-sales-sources');
    expect(screen.getByText('Gamelo Inc. · acct_1N … 4Xq2 · USD')).toBeTruthy();
    expect(screen.getByText('Webhook created')).toBeTruthy();
    expect(
      screen.getByText(
        'Postiz listens for paid and refunded orders. Nothing to copy or paste.'
      )
    ).toBeTruthy();
    expect(screen.getByText('Waiting for the first order')).toBeTruthy();
    // The key never stays on screen once it is sent
    expect(screen.queryByLabelText('Restricted key')).toBeNull();
    expect(document.body.innerHTML).not.toContain('rk_test_123');
    // The source is read again every 5 seconds while the dialog is open
    expect(useAdSalesSources).toHaveBeenLastCalledWith(5000);

    fireEvent.click(screen.getByText('Finish'));
    expect(close).toHaveBeenCalled();
  });

  it('a secret key error is shown under the field', async () => {
    actions.connect.mockResolvedValue({
      ok: true,
      data: {
        ok: false,
        reason: 'NOT_RESTRICTED',
        message: 'Paste a restricted key (rk_…), not a secret key.',
      },
    });
    render(<ConnectSourceDialog gateway={stripe} close={close} />);
    paste('Restricted key', 'sk_live_123');
    fireEvent.click(screen.getByText('Connect'));
    const error = await screen.findByRole('alert');
    expect(error.textContent).toBe(
      'This is a secret key. Paste a restricted key instead.'
    );
    // The field is emptied: the key is not kept after it is sent
    expect(
      (screen.getByLabelText('Restricted key') as HTMLInputElement).value
    ).toBe('');
    expect(screen.queryByText('Key accepted')).toBeNull();
    // Nothing changed, so the lists are not read again
    expect(swrMutate).not.toHaveBeenCalled();
  });

  it('a refused key shows the server message, or the gateway line without one', async () => {
    actions.connect.mockResolvedValueOnce({
      ok: true,
      data: {
        ok: false,
        reason: 'KEY_REFUSED',
        message: 'This key cannot create webhooks.',
      },
    });
    render(<ConnectSourceDialog gateway={stripe} close={close} />);
    paste('Restricted key', 'rk_test_1');
    fireEvent.click(screen.getByText('Connect'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This key cannot create webhooks.'
    );

    actions.connect.mockResolvedValueOnce({
      ok: true,
      data: { ok: false, reason: 'KEY_REFUSED' },
    });
    paste('Restricted key', 'rk_test_2');
    fireEvent.click(screen.getByText('Connect'));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'Stripe did not accept this key.'
      )
    );

    actions.connect.mockResolvedValueOnce({
      ok: true,
      data: { ok: false, reason: 'ALREADY_CONNECTED' },
    });
    paste('Restricted key', 'rk_test_3');
    fireEvent.click(screen.getByText('Connect'));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'Gamelo already has a sales source. Disconnect it first.'
      )
    );
  });

  it('Pagar.me shows the address to paste with Copy', async () => {
    const url = 'https://api.example.com/ads-hooks/sales/xyz';
    actions.connect.mockResolvedValue({
      ok: true,
      data: {
        ok: true,
        source: source({
          gateway: 'PAGARME',
          name: 'Pagar.me',
          externalLabel: '',
          hookUrl: url,
        }),
      },
    });
    render(<ConnectSourceDialog gateway={pagarme} close={close} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(
      screen.getByText(
        'Postiz only receives the orders Pagar.me sends to this address.'
      )
    ).toBeTruthy();
    expect(
      screen.getByText('It cannot charge, refund or read anything else.')
    ).toBeTruthy();
    fireEvent.click(screen.getByText('Connect'));
    await waitFor(() =>
      expect(actions.connect).toHaveBeenCalledWith({
        organizationId: 'o1',
        gateway: 'PAGARME',
      })
    );
    expect(await screen.findByText(url)).toBeTruthy();
    expect(screen.getByText('Address created for Gamelo')).toBeTruthy();
    expect(screen.queryByText('Key accepted')).toBeNull();
    fireEvent.click(screen.getByText('Copy'));
    expect(copy).toHaveBeenCalledWith(url);
  });

  it('Mercado Pago reads the steps in order and asks to replace the address', async () => {
    const mercadopago: AdSalesGatewayView = {
      gateway: 'MERCADOPAGO',
      name: 'Mercado Pago',
      fields: ['apiKey', 'hookSecret'],
      pastesUrl: true,
    };
    const url = 'https://api.example.com/ads-hooks/sales/mp';
    actions.connect.mockResolvedValue({
      ok: true,
      data: {
        ok: true,
        source: source({
          gateway: 'MERCADOPAGO',
          name: 'Gamelo MP',
          externalLabel: '123456',
          hookUrl: url,
        }),
      },
    });
    render(<ConnectSourceDialog gateway={mercadopago} close={close} />);
    expect(
      screen.getAllByRole('listitem').map(({ textContent }) => textContent)
    ).toEqual([
      'In Mercado Pago → Your integrations → your application → Webhooks, save the notification with your own site address for now. This reveals the secret signature.',
      'Paste the production access token and the secret signature here, then connect.',
      'Copy the Postiz address shown after connecting, and replace your site address with it in Mercado Pago → Webhooks. The signature stays the same.',
    ]);
    paste('Production access token', 'APP_USR-1');
    paste('Webhook secret signature', 'sig');
    fireEvent.click(screen.getByText('Connect'));
    await waitFor(() =>
      expect(actions.connect).toHaveBeenCalledWith({
        organizationId: 'o1',
        gateway: 'MERCADOPAGO',
        apiKey: 'APP_USR-1',
        hookSecret: 'sig',
      })
    );
    expect(await screen.findByText(url)).toBeTruthy();
    expect(
      screen.getByText(
        'Replace your site address with this one in Mercado Pago → Webhooks, with the topic Payments. The signature stays the same.'
      )
    ).toBeTruthy();
    expect(document.body.innerHTML).not.toContain('APP_USR-1');
  });

  it('the first order turns the step green', async () => {
    actions.connect.mockResolvedValue({
      ok: true,
      data: { ok: true, source: source() },
    });
    const { rerender } = render(
      <ConnectSourceDialog gateway={stripe} close={close} />
    );
    paste('Restricted key', 'rk_test_123');
    fireEvent.click(screen.getByText('Connect'));
    const waiting = await screen.findByText('Waiting for the first order');
    expect(waiting.closest('li')?.getAttribute('data-state')).toBe('waiting');

    state.sales = [
      source({
        lastOrderAt: '2026-12-07T18:41:00.000Z',
        recent: { total: 20, tracked: 17 },
      }),
    ];
    rerender(<ConnectSourceDialog gateway={stripe} close={close} />);
    const received = screen.getByText('Test order received');
    expect(received.closest('li')?.getAttribute('data-state')).toBe('done');
    expect(screen.queryByText('Waiting for the first order')).toBeNull();
    expect(
      screen.getByText('17 of your last 20 orders carry the tracking link')
    ).toBeTruthy();
    fireEvent.click(screen.getByText('How to pass them at checkout'));
    expect(openModal.mock.calls[0][0].title).toBe(
      'How to pass them at checkout'
    );
  });
});

describe('ConnectLeadDialog', () => {
  it('the lead dialog shows the address and the fields', async () => {
    actions.connectLead.mockResolvedValue({
      ok: true,
      data: { ok: true, source: leadSource() },
    });
    render(<ConnectLeadDialog organizationId="o2" close={close} />);
    expect(
      (screen.getByLabelText('Connect it to') as HTMLSelectElement).value
    ).toBe('o2');
    paste('Name', 'Student sign-up form');
    fireEvent.click(screen.getByText('Create the address'));
    await waitFor(() =>
      expect(actions.connectLead).toHaveBeenCalledWith({
        organizationId: 'o2',
        name: 'Student sign-up form',
      })
    );
    expect(
      await screen.findByText('https://api.example.com/ads-hooks/leads/abc')
    ).toBeTruthy();
    expect(screen.getByText('Send each new lead to this address')).toBeTruthy();
    for (const field of [
      'lead_id',
      'created_at',
      'utm_source',
      'utm_campaign',
      'utm_content',
    ]) {
      expect(screen.getByText(field)).toBeTruthy();
    }
    expect(screen.getByText('Address created for ALYA')).toBeTruthy();
    expect(screen.getByText('Waiting for the first lead')).toBeTruthy();
    expect(swrMutate).toHaveBeenCalledWith('ads-lead-sources');
    fireEvent.click(screen.getByText('Copy'));
    expect(copy).toHaveBeenCalledWith(
      'https://api.example.com/ads-hooks/leads/abc'
    );
    // Finish is always enabled (C3-16)
    expect((screen.getByText('Finish') as HTMLButtonElement).disabled).toBe(
      false
    );
  });

  it('a second lead source is refused with the reason', async () => {
    actions.connectLead.mockResolvedValue({
      ok: true,
      data: { ok: false, reason: 'ALREADY_CONNECTED' },
    });
    render(<ConnectLeadDialog organizationId="o2" close={close} />);
    paste('Name', 'Form');
    fireEvent.click(screen.getByText('Create the address'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'ALYA already has a lead source. Disconnect it first.'
    );
    // Nothing changed, so the lists are not read again
    expect(swrMutate).not.toHaveBeenCalled();
  });
});
