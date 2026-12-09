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
const mutate = vi.hoisted(() => vi.fn());
const actions = vi.hoisted(() => ({
  auth: vi.fn(),
  callback: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('@gitroom/frontend/components/layout/loading', () => ({
  LoadingComponent: () => <div>loading</div>,
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => vi.fn(),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useAdAccounts: () => ({ data: [] as any[], mutate }),
  adAccountActions: () => actions,
  adPlatformFromSlug: (slug: string) =>
    (({ meta: 'META', 'google-ads': 'GOOGLE_ADS' } as any)[slug] ?? null),
}));

import { ChooseAdAccount } from '@gitroom/frontend/components/ads/connections/choose.account';
import { AdsConnectCallback } from '@gitroom/frontend/components/ads/connections/connect.callback';

const remote = (externalId: string, name: string, over: any = {}) => ({
  externalId,
  name,
  currency: 'USD',
  country: 'US',
  fundingOk: true,
  selectable: true,
  reason: null,
  ...over,
});

const choices = (over: any = {}) => ({
  userName: 'Lena Park',
  reconnectId: null,
  accounts: [
    remote('act_10427781', 'Gamelo Ads'),
    remote('act_22100394', 'Gamelo Sandbox'),
    remote('act_88301127', 'Lena Park', {
      currency: 'BRL',
      fundingOk: false,
      selectable: false,
      reason: 'NO_PAYMENT',
    }),
    remote('act_55190000', 'No Country', {
      country: null,
      selectable: false,
      reason: 'NO_COUNTRY',
    }),
  ],
  pages: [
    { id: 'p1', name: 'Gamelo' },
    { id: 'p2', name: 'Gamelo Studio' },
  ],
  needsPage: true,
  organizations: [
    { id: 'o1', name: 'Gamelo', currency: 'USD' },
    { id: 'o2', name: 'Brasa', currency: 'BRL' },
  ],
  ...over,
});

const radio = (name: string) =>
  screen.getByRole('radio', { name }) as HTMLInputElement;

beforeEach(() => {
  actions.connect.mockResolvedValue({ ok: true, data: {} });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ChooseAdAccount', () => {
  it('choose: disabled rows show their reason and cannot be picked', () => {
    render(<ChooseAdAccount platform="META" state="s1" choices={choices()} />);
    expect(screen.getByText('Choose a Meta ad account')).toBeTruthy();
    expect(
      screen.getByText(/You signed in to Meta as Lena Park\./)
    ).toBeTruthy();
    expect(
      screen.getByText(/no payment method, so it cannot run ads/)
    ).toBeTruthy();
    expect(screen.getByText(/no business country set in Meta/)).toBeTruthy();
    expect(radio('Lena Park').disabled).toBe(true);
    expect(radio('No Country').disabled).toBe(true);
    fireEvent.click(radio('Lena Park'));
    expect(radio('Gamelo Ads').checked).toBe(true);
    expect(screen.getByText('Connect Gamelo Ads')).toBeTruthy();
  });

  it('choose: the button names the chosen account and sends org, account and page', async () => {
    render(<ChooseAdAccount platform="META" state="s1" choices={choices()} />);
    fireEvent.click(radio('Gamelo Sandbox'));
    fireEvent.change(screen.getByLabelText('Page'), {
      target: { value: 'p2' },
    });
    fireEvent.click(screen.getByText('Connect Gamelo Sandbox'));
    await waitFor(() =>
      expect(actions.connect).toHaveBeenCalledWith({
        state: 's1',
        externalId: 'act_22100394',
        organizationId: 'o1',
        pageId: 'p2',
      })
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith('/ads/connections'));
  });

  it('choose: changing the org to one in another currency disables that account', () => {
    render(
      <ChooseAdAccount
        platform="GOOGLE_ADS"
        state="s1"
        choices={choices({
          accounts: [
            remote('1234567890', 'Gamelo Ads'),
            remote('9876543210', 'Brasa Ads', {
              currency: 'BRL',
              country: 'BR',
              fundingOk: null,
            }),
          ],
          pages: [],
          needsPage: false,
        })}
      />
    );
    expect(screen.getByText('Choose a Google Ads account')).toBeTruthy();
    expect(screen.queryByLabelText('Page')).toBeNull();
    expect(radio('Brasa Ads').disabled).toBe(true);
    expect(
      screen.getByText(/Uses BRL, this organization uses USD/)
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Connect it to'), {
      target: { value: 'o2' },
    });
    expect(radio('Gamelo Ads').disabled).toBe(true);
    expect(radio('Brasa Ads').disabled).toBe(false);
    expect(
      screen.getByText(/Uses USD, this organization uses BRL/)
    ).toBeTruthy();
    expect(screen.getByText(/payment not verified/)).toBeTruthy();
    expect(screen.getByText('Connect Brasa Ads')).toBeTruthy();
    expect(screen.getByText('Ads run in Brazil')).toBeTruthy();
  });

  it('choose: the Page select follows needsPage, and one Page is picked alone', async () => {
    const { unmount } = render(
      <ChooseAdAccount
        platform="GOOGLE_ADS"
        state="s1"
        choices={choices({ needsPage: false })}
      />
    );
    expect(screen.queryByLabelText('Page')).toBeNull();
    fireEvent.click(screen.getByText('Connect Gamelo Ads'));
    await waitFor(() =>
      expect(actions.connect).toHaveBeenCalledWith({
        state: 's1',
        externalId: 'act_10427781',
        organizationId: 'o1',
      })
    );
    unmount();

    render(
      <ChooseAdAccount
        platform="META"
        state="s1"
        choices={choices({ pages: [{ id: 'p7', name: 'Only page' }] })}
      />
    );
    expect(screen.queryByLabelText('Page')).toBeNull();
    fireEvent.click(screen.getByText('Connect Gamelo Ads'));
    await waitFor(() =>
      expect(actions.connect).toHaveBeenLastCalledWith({
        state: 's1',
        externalId: 'act_10427781',
        organizationId: 'o1',
        pageId: 'p7',
      })
    );
  });

  it('choose: an error of the server is shown', async () => {
    actions.connect.mockResolvedValue({
      ok: false,
      status: 409,
      body: {
        message:
          'This organization already has an ad account on this platform.',
      },
    });
    render(<ChooseAdAccount platform="META" state="s1" choices={choices()} />);
    fireEvent.click(screen.getByText('Connect Gamelo Ads'));
    expect(
      await screen.findByText(
        'This organization already has an ad account on this platform.'
      )
    ).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });
});

describe('AdsConnectCallback', () => {
  it('a sign in without a code shows a message and the way back', () => {
    render(<AdsConnectCallback slug="meta" />);
    expect(actions.callback).not.toHaveBeenCalled();
    expect(screen.getByText('Back to Connections').getAttribute('href')).toBe(
      '/ads/connections'
    );
  });

  it('sends the code once and shows the accounts', async () => {
    actions.callback.mockResolvedValue({ ok: true, data: choices() });
    render(<AdsConnectCallback slug="meta" code="c1" state="s1" />);
    expect(await screen.findByText('Choose a Meta ad account')).toBeTruthy();
    expect(actions.callback).toHaveBeenCalledTimes(1);
    expect(actions.callback).toHaveBeenCalledWith('META', {
      code: 'c1',
      state: 's1',
    });
  });

  it('an expired sign in shows a message and the way back', async () => {
    actions.callback.mockResolvedValue({ ok: false, status: 404 });
    render(<AdsConnectCallback slug="google-ads" code="c1" state="s1" />);
    expect(await screen.findByText('Back to Connections')).toBeTruthy();
  });
});
