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
const replace = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());
const actions = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  send: vi.fn(),
  checkLanding: vi.fn(),
}));
const state = vi.hoisted(() => ({
  mobile: false,
  campaign: { data: undefined as any, error: undefined as any },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  useParams: () => ({ id: 'c1' }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@gitroom/frontend/components/layout/loading', () => ({
  LoadingComponent: () => <div>loading</div>,
}));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: confirm,
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeCurrent: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ id: 'u1', name: 'Lena Park' }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
  useAdOrganizations: () => ({
    data: [
      { id: 'o1', name: 'ALYA', adsCurrency: 'USD' },
      { id: 'o2', name: 'Gamelo', adsCurrency: 'BRL' },
    ],
  }),
  useAdSalesSources: () => ({ data: [] as any[] }),
  useAdLeadSources: () => ({ data: [] as any[] }),
  useAdLimits: () => ({ data: undefined as any }),
  useAdMedia: () => ({ data: undefined as any }),
  useAdActions: () => actions,
  useAdCampaign: () => state.campaign,
}));

import {
  AdsEditRoute,
  AdsForm,
} from '@gitroom/frontend/components/ads/form/ads.form';

const copy = (id: string, text = 'Short text', author = 'HUMAN') => ({
  id,
  name: `Copy ${id}`,
  text,
  author,
  authorName: author === 'AI' ? null : 'Lena Park',
  originalAiText: null as any,
  enabled: true,
  pending: false,
  locked: false,
});

const asset = (id: string) => ({
  id,
  label: id,
  mediaId: `m-${id}`,
  name: `${id}.png`,
  path: `/${id}.png`,
  thumbnail: null as any,
  kind: 'IMAGE',
  enabled: true,
  pending: false,
});

const campaign = (over: any = {}): any => ({
  id: 'c1',
  organization: { id: 'o1', name: 'ALYA' },
  currency: 'USD',
  name: 'Holiday Drop',
  objective: 'SALES',
  status: 'DRAFT',
  trackingKey: 'holiday-drop',
  landingUrl: 'https://alya.dev/shop',
  platforms: ['META'],
  audience: { ageMin: null, ageMax: null, interests: [] },
  dailyBudgetCents: 2500,
  version: 1,
  createdByAi: false,
  createdBy: { id: 'u1', name: 'Lena Park' },
  copies: [copy('a'), copy('b'), copy('c', 'x', 'AI')],
  assets: [asset('i1'), asset('i2')],
  variants: [],
  deployments: [],
  connectedPlatforms: [],
  ...over,
});

beforeEach(() => {
  state.mobile = false;
  state.campaign = { data: undefined, error: undefined };
  actions.checkLanding.mockResolvedValue({
    ok: true,
    data: { ok: true, status: 200 },
  });
  actions.create.mockResolvedValue({ ok: true, data: campaign() });
  actions.update.mockResolvedValue({ ok: true, data: campaign() });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AdsForm', () => {
  it('variants counter shows 3 × 2 = 6', () => {
    render(<AdsForm campaign={campaign()} />);
    expect(screen.getByText('3 copies × 2 assets = 6 variants')).toBeTruthy();
  });

  it('per variant shows $4.17 for $25.00 over 6', () => {
    render(<AdsForm campaign={campaign()} />);
    expect(screen.getByText('$4.17 a day')).toBeTruthy();
  });

  it('Send with errors shows the banner with 4 things and keeps the page', async () => {
    actions.create.mockResolvedValue({
      ok: true,
      data: campaign({ id: 'new1' }),
    });
    actions.send.mockResolvedValue({
      ok: true,
      data: {
        ok: false,
        campaign: campaign({ id: 'new1' }),
        checks: [
          { key: 'name', ok: false, blocking: true },
          {
            key: 'budget',
            ok: false,
            blocking: true,
            params: { min: 1000, platforms: 2, currency: 'USD' },
          },
          {
            key: 'landing',
            ok: false,
            blocking: true,
            params: { status: 404 },
          },
          { key: 'variants', ok: false, blocking: true },
        ],
      },
    });
    render(<AdsForm />);
    fireEvent.click(screen.getByText('Send for approval'));
    expect(
      await screen.findByText(
        '4 things to fix before this can be sent for approval'
      )
    ).toBeTruthy();
    expect(screen.getAllByText('Give the campaign a name.').length).toBe(1);
    expect(push).not.toHaveBeenCalled();
    expect(actions.send).toHaveBeenCalledWith('new1');
  });

  it('Save draft with an empty name saves', async () => {
    render(<AdsForm />);
    fireEvent.click(screen.getByText('Save draft'));
    await waitFor(() => expect(actions.create).toHaveBeenCalledTimes(1));
    expect(actions.create.mock.calls[0][0]).toMatchObject({
      organizationId: 'o1',
      name: '',
      dailyBudgetCents: 0,
    });
    expect(actions.send).not.toHaveBeenCalled();
  });

  it('changing the organization clears picked assets after confirm', async () => {
    confirm.mockResolvedValue(true);
    render(<AdsForm campaign={campaign()} />);
    fireEvent.change(screen.getByLabelText('Organization'), {
      target: { value: 'o2' },
    });
    await waitFor(() =>
      expect(screen.getByText('3 copies × 0 assets = 0 variants')).toBeTruthy()
    );
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('keeps the organization and assets when the confirm is declined', async () => {
    confirm.mockResolvedValue(false);
    render(<AdsForm campaign={campaign()} />);
    fireEvent.change(screen.getByLabelText('Organization'), {
      target: { value: 'o2' },
    });
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(screen.getByText('3 copies × 2 assets = 6 variants')).toBeTruthy();
  });

  it('budget input accepts "25,00" for a BRL org', async () => {
    render(
      <AdsForm
        campaign={campaign({
          organization: { id: 'o2', name: 'Gamelo' },
          currency: 'BRL',
          dailyBudgetCents: 0,
        })}
      />
    );
    fireEvent.change(screen.getByLabelText('Daily budget, all platforms'), {
      target: { value: '25,00' },
    });
    fireEvent.click(screen.getByText('Save draft'));
    await waitFor(() => expect(actions.update).toHaveBeenCalledTimes(1));
    expect(actions.update.mock.calls[0][1]).toMatchObject({
      organizationId: 'o2',
      dailyBudgetCents: 2500,
    });
  });

  it('a budget that is not an amount shows a field error and does not save', () => {
    render(<AdsForm campaign={campaign()} />);
    fireEvent.change(screen.getByLabelText('Daily budget, all platforms'), {
      target: { value: 'abc' },
    });
    fireEvent.click(screen.getByText('Save draft'));
    expect(screen.getByText('Enter an amount, like 25.00.')).toBeTruthy();
    expect(actions.update).not.toHaveBeenCalled();
  });

  it('the Google warning appears for a 95-character copy with Google checked', () => {
    render(
      <AdsForm
        campaign={campaign({
          platforms: ['GOOGLE_ADS'],
          copies: [copy('a', 'x'.repeat(95))],
        })}
      />
    );
    expect(
      screen.getByText(
        'Google Ads: 1 copy is over 90 characters and will be left out for Google.'
      )
    ).toBeTruthy();
  });

  it('a 409 on save shows a toast and does not send', async () => {
    actions.update.mockResolvedValue({ ok: false, status: 409 });
    render(<AdsForm campaign={campaign({ status: 'AWAITING_APPROVAL' })} />);
    fireEvent.click(screen.getByText('Send for approval'));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls[0][0]).toBe('The campaign changed, open it again.');
    expect(actions.send).not.toHaveBeenCalled();
  });

  it('a blank copy is dropped and the draft saves', async () => {
    render(<AdsForm />);
    fireEvent.click(screen.getByText('Add a copy'));
    fireEvent.click(screen.getByText('Save draft'));
    await waitFor(() => expect(actions.create).toHaveBeenCalledTimes(1));
    expect(actions.create.mock.calls[0][0].copies).toEqual([]);
  });

  it('a copy with text but no name gets a default name', async () => {
    render(<AdsForm />);
    fireEvent.click(screen.getByText('Add a copy'));
    fireEvent.change(screen.getByLabelText('Copy text'), {
      target: { value: 'Buy now' },
    });
    fireEvent.click(screen.getByText('Save draft'));
    await waitFor(() => expect(actions.create).toHaveBeenCalledTimes(1));
    expect(actions.create.mock.calls[0][0].copies).toEqual([
      { id: undefined, name: 'Copy 1', text: 'Buy now' },
    ]);
  });

  it('a copy with a name but no text blocks the save with a field error', () => {
    render(<AdsForm />);
    fireEvent.click(screen.getByText('Add a copy'));
    fireEvent.change(screen.getByLabelText('Copy name'), {
      target: { value: 'Short' },
    });
    fireEvent.click(screen.getByText('Save draft'));
    expect(
      screen.getByText('Write the text or remove this copy.')
    ).toBeTruthy();
    expect(toast).toHaveBeenCalledWith(
      'Write the text or remove this copy.',
      'warning'
    );
    expect(actions.create).not.toHaveBeenCalled();
  });

  it('a second save after a failed send keeps the copy ids', async () => {
    actions.create.mockResolvedValue({
      ok: true,
      data: campaign({
        id: 'new1',
        copies: [copy('cp1', 'Buy now')],
        assets: [],
      }),
    });
    actions.send.mockResolvedValue({
      ok: true,
      data: {
        ok: false,
        campaign: campaign({ id: 'new1' }),
        checks: [{ key: 'name', ok: false, blocking: true }],
      },
    });
    render(<AdsForm />);
    fireEvent.click(screen.getByText('Add a copy'));
    fireEvent.change(screen.getByLabelText('Copy name'), {
      target: { value: 'Short' },
    });
    fireEvent.change(screen.getByLabelText('Copy text'), {
      target: { value: 'Buy now' },
    });
    fireEvent.click(screen.getByText('Send for approval'));
    await screen.findByText(/1 thing to fix/);
    fireEvent.click(screen.getByText('Send for approval'));
    await waitFor(() => expect(actions.update).toHaveBeenCalledTimes(1));
    expect(actions.update.mock.calls[0][0]).toBe('new1');
    expect(actions.update.mock.calls[0][1].copies[0].id).toBe('cp1');
  });

  it('the form is locked while a save is in flight', async () => {
    let finish: (value: any) => void = () => {};
    actions.create.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    render(<AdsForm />);
    fireEvent.click(screen.getByText('Add a copy'));
    fireEvent.click(screen.getByText('Save draft'));
    expect(
      (screen.getByLabelText('Copy text') as HTMLTextAreaElement).closest(
        'fieldset'
      )?.disabled
    ).toBe(true);
    expect(
      (screen.getByText('Add a copy') as HTMLButtonElement).matches(
        'fieldset:disabled button'
      )
    ).toBe(true);
    expect(
      (screen.getByLabelText('Organization') as HTMLSelectElement).matches(
        'fieldset:disabled select'
      )
    ).toBe(true);
    finish({ ok: true, data: campaign({ copies: [], assets: [] }) });
    await waitFor(() =>
      expect(
        screen.getByLabelText('Organization').closest('fieldset')?.disabled
      ).toBe(false)
    );
  });

  it('the form unlocks and shows an error when the save request fails', async () => {
    actions.create.mockResolvedValueOnce({ ok: false, status: 0 });
    render(<AdsForm />);
    fireEvent.click(screen.getByText('Save draft'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Could not save the campaign.',
        'warning'
      )
    );
    await waitFor(() =>
      expect(
        screen.getByLabelText('Organization').closest('fieldset')?.disabled
      ).toBe(false)
    );
    actions.create.mockRejectedValueOnce(new Error('offline'));
    toast.mockClear();
    fireEvent.click(screen.getByText('Send for approval'));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    await waitFor(() =>
      expect(
        (screen.getByText('Save draft') as HTMLButtonElement).disabled
      ).toBe(false)
    );
  });

  it('mobile renders the same form with a sticky footer', () => {
    state.mobile = true;
    render(<AdsForm campaign={campaign()} />);
    expect(screen.getByText('3 copies × 2 assets = 6 variants')).toBeTruthy();
    expect(screen.getByTestId('ads-form-footer')).toBeTruthy();
  });

  it('the landing check is sent with the organization, and not before one is chosen', async () => {
    render(<AdsForm campaign={campaign()} />);
    await waitFor(() =>
      expect(actions.checkLanding).toHaveBeenCalledWith(
        'o1',
        'https://alya.dev/shop'
      )
    );
  });

  it('the tracking link uses the tracking key from the first save, not the campaign id', async () => {
    actions.create.mockResolvedValue({
      ok: true,
      data: campaign({ id: 'new1', trackingKey: 'uc_a1b2c3' }),
    });
    render(<AdsForm />);
    expect(screen.getAllByText(/utm_campaign=\{campaign id\}/).length).toBe(1);

    fireEvent.click(screen.getByText('Save draft'));

    expect(await screen.findByText(/utm_campaign=uc_a1b2c3&/)).toBeTruthy();
    expect(screen.queryByText(/utm_campaign=new1/)).toBeNull();
  });
});

describe('AdsEditRoute', () => {
  it('shows not found with a link back instead of a blank page', () => {
    state.campaign = { data: undefined, error: new Error('404') };
    render(<AdsEditRoute />);
    expect(screen.getByText('This campaign was not found.')).toBeTruthy();
    expect(screen.getByText('‹ Campaigns').getAttribute('href')).toBe('/ads');
  });

  it('shows the form for a draft', () => {
    state.campaign = { data: campaign(), error: undefined };
    render(<AdsEditRoute />);
    expect(screen.getByText('Save draft')).toBeTruthy();
  });

  it('an ACTIVE campaign opens the running edit', () => {
    state.campaign = {
      data: campaign({ status: 'ACTIVE', editedBy: [] }),
      error: undefined,
    };
    render(<AdsEditRoute />);
    expect(screen.getByLabelText('Daily budget, all platforms')).toBeTruthy();
    expect(screen.queryByText('Save draft')).toBeNull();
  });

  // C2-7: a cut that lands while the edit page is open keeps the edit
  it('an OFF_LIMIT campaign opens the running edit, off while it is edited', () => {
    state.campaign = {
      data: campaign({ status: 'OFF_LIMIT', editedBy: [] }),
      error: undefined,
    };
    render(<AdsEditRoute />);
    expect(screen.getByLabelText('Daily budget, all platforms')).toBeTruthy();
    expect(
      screen.getByText(
        'It stays off while you edit. It comes back when its daily budget fits the monthly limit.'
      )
    ).toBeTruthy();
  });
});
