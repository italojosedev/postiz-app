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
const mutate = vi.hoisted(() => vi.fn());
const actions = vi.hoisted(() => ({ saveRunning: vi.fn() }));
const state = vi.hoisted(() => ({ mobile: false, limit: undefined as any }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('swr', () => ({ useSWRConfig: () => ({ mutate }) }));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeCurrent: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
  useAdLimits: () => ({ data: state.limit ? [state.limit] : undefined }),
  useAdMedia: () => ({ data: undefined as any }),
  useAdActions: () => actions,
}));

import { RunningEdit } from '@gitroom/frontend/components/ads/running/running.edit';

const copy = (id: string, over: any = {}) => ({
  id,
  name: id.toUpperCase(),
  text: `Text ${id}`,
  author: 'HUMAN',
  authorName: 'Lena Park',
  originalAiText: null as any,
  enabled: true,
  pending: false,
  locked: false,
  ...over,
});

const asset = (id: string, over: any = {}) => ({
  id,
  label: id,
  mediaId: `m-${id}`,
  name: `${id}.png`,
  path: `/${id}.png`,
  thumbnail: null as any,
  kind: 'IMAGE',
  enabled: true,
  pending: false,
  ...over,
});

const campaign = (over: any = {}): any => ({
  id: 'c1',
  organization: { id: 'o1', name: 'ALYA' },
  currency: 'USD',
  name: 'Holiday Drop',
  objective: 'SALES',
  status: 'APPROVED',
  trackingKey: 'holiday-drop',
  landingUrl: 'https://alya.dev/shop',
  platforms: ['META'],
  audience: { ageMin: 25, ageMax: 44, interests: [{ label: 'gifts' }] },
  dailyBudgetCents: 5000,
  pendingDailyBudgetCents: null,
  version: 1,
  createdByAi: false,
  createdBy: { id: 'u1', name: 'Lena Park' },
  editedBy: [],
  copies: [
    copy('Short', { locked: true }),
    copy('Urgent'),
    copy('Gift', { pending: true }),
  ],
  assets: [asset('i1'), asset('i2')],
  variants: [{ id: 'v1', code: 'v-01', copyId: 'Short', assetId: 'i1' }],
  hasPendingChanges: false,
  ...over,
});

const limit = {
  organization: { id: 'o1', name: 'ALYA' },
  currency: 'USD',
  limitCents: 100000,
  warnPercent: 80,
  spentCents: 0,
  committedDailyCents: 5000,
  runningCount: 1,
  daysLeft: 10,
  resetsOn: '2026-12-01',
  currencyLocked: true,
};

const budget = () => screen.getByLabelText('Daily budget, all platforms');
const section = (name: string) =>
  within(screen.getByText(name).parentElement as HTMLElement);
const saveButton = (label: string) =>
  screen.getByText(label) as HTMLButtonElement;

beforeEach(() => {
  state.mobile = false;
  state.limit = limit;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('RunningEdit', () => {
  it('turning Urgent off lists it under Right away', () => {
    render(<RunningEdit campaign={campaign()} />);
    fireEvent.click(screen.getByRole('switch', { name: 'URGENT' }));
    expect(section('Right away').getByText('URGENT is paused')).toBeTruthy();
    expect(screen.getByText('Save')).toBeTruthy();
  });

  it('raising the budget lists it under After approval and shows the over-limit error with the max', () => {
    render(<RunningEdit campaign={campaign()} />);
    fireEvent.change(budget(), { target: { value: '150.00' } });
    expect(
      section('After approval').getByText('Daily budget, $50.00 to $150.00')
    ).toBeTruthy();
    expect(
      screen.getAllByText(
        'Was $50.00. Over the spending limit: the most that fits this month is $100.00 a day.'
      ).length
    ).toBeGreaterThan(0);
    expect(saveButton('Save and send for approval').disabled).toBe(true);
  });

  it('an ACTIVE campaign is in the committed amount like an APPROVED one', () => {
    render(<RunningEdit campaign={campaign({ status: 'ACTIVE' })} />);
    fireEvent.change(budget(), { target: { value: '150.00' } });
    expect(
      screen.getAllByText(
        'Was $50.00. Over the spending limit: the most that fits this month is $100.00 a day.'
      ).length
    ).toBeGreaterThan(0);
  });

  it('a raise that fits keeps the save button enabled', () => {
    render(<RunningEdit campaign={campaign()} />);
    fireEvent.change(budget(), { target: { value: '65.00' } });
    expect(saveButton('Save and send for approval').disabled).toBe(false);
  });

  it('an unchanged over-limit pending budget does not block switching a copy off', () => {
    render(
      <RunningEdit campaign={campaign({ pendingDailyBudgetCents: 15000 })} />
    );
    fireEvent.click(screen.getByRole('switch', { name: 'URGENT' }));
    expect(screen.queryByText(/Over the spending limit/)).toBeNull();
    expect(saveButton('Save').disabled).toBe(false);
  });

  it('a paused campaign banner does not promise that pausing happens on save', () => {
    render(<RunningEdit campaign={campaign({ status: 'PAUSED' })} />);
    expect(screen.getByText('This campaign is paused')).toBeTruthy();
    expect(screen.queryByText(/Pausing takes effect/)).toBeNull();
    expect(
      screen.getByText(
        'It stays paused while you edit. Anything that adds spend or new text waits for approval first.'
      )
    ).toBeTruthy();
  });

  it('an OFF_LIMIT campaign banner says it stays off while edited', () => {
    render(<RunningEdit campaign={campaign({ status: 'OFF_LIMIT' })} />);
    expect(
      screen.getByText('This campaign was turned off by the spending limit')
    ).toBeTruthy();
    expect(screen.queryByText('This campaign is approved')).toBeNull();
    expect(screen.queryByText(/Pausing takes effect/)).toBeNull();
    expect(
      screen.getByText(
        'It stays off while you edit. It comes back when its daily budget fits the monthly limit.'
      )
    ).toBeTruthy();
  });

  it('adding a copy lists it under After approval', () => {
    render(<RunningEdit campaign={campaign()} />);
    fireEvent.click(screen.getByText('Add a copy'));
    expect(section('After approval').getByText('Copy 4 is added')).toBeTruthy();
  });

  it('Undo restores the toggle', () => {
    render(<RunningEdit campaign={campaign()} />);
    fireEvent.click(screen.getByRole('switch', { name: 'URGENT' }));
    expect(
      screen
        .getByRole('switch', { name: 'URGENT' })
        .getAttribute('aria-checked')
    ).toBe('false');
    fireEvent.click(screen.getByText('Undo'));
    expect(
      screen
        .getByRole('switch', { name: 'URGENT' })
        .getAttribute('aria-checked')
    ).toBe('true');
    expect(screen.queryByText('URGENT is paused')).toBeNull();
  });

  it('a locked copy text is not editable', () => {
    render(<RunningEdit campaign={campaign()} />);
    const texts = screen.getAllByLabelText(
      'Copy text'
    ) as HTMLTextAreaElement[];
    expect(texts[0].readOnly).toBe(true);
    expect(texts[1].readOnly).toBe(false);
  });

  it('only a pending copy offers Remove', () => {
    render(<RunningEdit campaign={campaign()} />);
    expect(screen.getAllByText('Remove')).toHaveLength(1);
    fireEvent.click(screen.getByText('Remove'));
    expect(section('After approval').getByText('GIFT is removed')).toBeTruthy();
    expect(screen.queryByText('Remove')).toBeNull();
  });

  it('saves the diff, toasts what applied and what waits, then opens the detail', async () => {
    actions.saveRunning.mockResolvedValue({
      ok: true,
      data: {
        campaign: campaign(),
        applied: ['copy_off:Urgent'],
        pending: ['budget_up'],
      },
    });
    render(<RunningEdit campaign={campaign()} />);
    fireEvent.click(screen.getByRole('switch', { name: 'URGENT' }));
    fireEvent.change(budget(), { target: { value: '65.00' } });
    fireEvent.click(screen.getByText('Save and send for approval'));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/ads/c1'));
    expect(actions.saveRunning).toHaveBeenCalledWith('c1', {
      dailyBudgetCents: 6500,
      copies: [
        { id: 'Short', name: 'SHORT', text: 'Text Short', enabled: true },
        { id: 'Urgent', name: 'URGENT', text: 'Text Urgent', enabled: false },
        { id: 'Gift', name: 'GIFT', text: 'Text Gift', enabled: true },
      ],
      assets: [
        { id: 'i1', mediaId: 'm-i1', enabled: true },
        { id: 'i2', mediaId: 'm-i2', enabled: true },
      ],
      audience: campaign().audience,
    });
    expect(toast).toHaveBeenCalledWith('Applied: URGENT is paused', 'success');
    expect(toast).toHaveBeenCalledWith(
      'Waiting for approval: the higher daily budget',
      'success'
    );
    expect(mutate).toHaveBeenCalled();
  });

  it('a 400 shows the message of the server and unlocks the form', async () => {
    actions.saveRunning.mockResolvedValue({
      ok: false,
      status: 400,
      body: { message: 'Switch it off instead.' },
    });
    render(<RunningEdit campaign={campaign()} />);
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('Switch it off instead.', 'warning')
    );
    expect(push).not.toHaveBeenCalled();
    expect(saveButton('Save').disabled).toBe(false);
  });

  it('a 409 revalidates', async () => {
    actions.saveRunning.mockResolvedValue({ ok: false, status: 409 });
    render(<RunningEdit campaign={campaign()} />);
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'The campaign changed, open it again.',
        'warning'
      )
    );
    expect(mutate).toHaveBeenCalled();
  });

  it('a network failure shows a toast', async () => {
    actions.saveRunning.mockResolvedValue({ ok: false, status: 0 });
    render(<RunningEdit campaign={campaign()} />);
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Could not save the changes.',
        'warning'
      )
    );
  });

  it('mobile keeps the actions in the footer', () => {
    state.mobile = true;
    render(<RunningEdit campaign={campaign()} />);
    expect(screen.getByTestId('ads-running-footer').textContent).toContain(
      'Save'
    );
  });
});
