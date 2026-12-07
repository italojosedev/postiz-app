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
const actions = vi.hoisted(() => ({ saveLimits: vi.fn() }));
const state = vi.hoisted(() => ({ mobile: false, limits: [] as any[] }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('swr', () => ({ useSWRConfig: () => ({ mutate }) }));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
  useAdLimits: () => ({ data: state.limits }),
  useAdActions: () => actions,
}));

import { AdsLimits } from '@gitroom/frontend/components/ads/limits/ads.limits';

const limit = (id: string, name: string, over: any = {}) => ({
  organization: { id, name },
  currency: 'USD',
  limitCents: 120000,
  warnPercent: 80,
  spentCents: 0,
  committedDailyCents: 5000,
  runningCount: 1,
  daysLeft: 10,
  resetsOn: '2026-12-01',
  currencyLocked: false,
  ...over,
});

const input = (name: string) =>
  screen.getByLabelText(`Monthly limit, ${name}`) as HTMLInputElement;
const save = () => screen.getByText('Save limits') as HTMLButtonElement;

beforeEach(() => {
  state.mobile = false;
  state.limits = [limit('o1', 'ALYA'), limit('o2', 'Gamelo')];
  actions.saveLimits.mockResolvedValue({ ok: true, data: [] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AdsLimits', () => {
  it('an empty limit saves as null and shows No monthly limit', async () => {
    render(<AdsLimits />);
    fireEvent.change(input('ALYA'), { target: { value: '' } });
    expect(screen.getByText('No monthly limit')).toBeTruthy();
    fireEvent.click(save());
    await waitFor(() => expect(actions.saveLimits).toHaveBeenCalled());
    const { rows } = actions.saveLimits.mock.calls[0][0];
    expect(rows[0]).toEqual({
      organizationId: 'o1',
      limitCents: null,
      warnPercent: 80,
      currency: 'USD',
    });
  });

  it('90% spent with an 80% warning shows the amber warning', () => {
    state.limits = [limit('o1', 'ALYA', { spentCents: 108000 })];
    render(<AdsLimits />);
    expect(screen.getByText('Past the 80% warning')).toBeTruthy();
    expect(screen.queryByText('Fits until Dec 1')).toBeNull();
  });

  it('committed spend past the limit shows the overrun message instead of Fits until', () => {
    state.limits = [limit('o1', 'ALYA', { committedDailyCents: 20000 })];
    render(<AdsLimits />);
    expect(
      screen.getByText('Running campaigns pass the limit before Dec 1.')
    ).toBeTruthy();
    expect(screen.queryByText('Fits until Dec 1')).toBeNull();
  });

  it('a limit of 0 reads as fully used and nothing can run', () => {
    render(<AdsLimits />);
    fireEvent.change(input('ALYA'), { target: { value: '0' } });
    expect(screen.getByText('Nothing can run with a limit of 0.')).toBeTruthy();
    expect(screen.getByText('$0.00 spent, 100%')).toBeTruthy();
    expect(screen.getAllByText('Fits until Dec 1')).toHaveLength(1);
  });

  it('the limits page says when the limit was reached', () => {
    const at = new Date(2026, 10, 30, 14, 10).toISOString();
    state.limits = [
      limit('o1', 'ALYA', {
        spentCents: 120320,
        reached: { at, limitCents: 120000, offCount: 2 },
      }),
      limit('o2', 'Gamelo', { reached: null }),
    ];
    render(<AdsLimits />);
    expect(screen.getByText('Reached on Nov 30 at 2:10 PM')).toBeTruthy();
    expect(screen.getAllByText(/^Reached on/)).toHaveLength(1);
  });

  it('the mobile card says when the limit was reached', () => {
    state.mobile = true;
    const at = new Date(2026, 10, 30, 14, 10).toISOString();
    state.limits = [
      limit('o1', 'ALYA', {
        spentCents: 100000,
        reached: { at, limitCents: 120000, offCount: 2 },
      }),
    ];
    render(<AdsLimits />);
    expect(screen.getByText('Reached on Nov 30 at 2:10 PM.')).toBeTruthy();
    expect(screen.queryByText(/went over/)).toBeNull();
  });

  it('below the warning it says it fits until the reset', () => {
    render(<AdsLimits />);
    expect(screen.getAllByText('Fits until Dec 1')).toHaveLength(2);
  });

  it('the currency select is disabled when locked and free otherwise', () => {
    state.limits = [
      limit('o1', 'ALYA', { currencyLocked: true }),
      limit('o2', 'Gamelo'),
    ];
    render(<AdsLimits />);
    expect(
      (screen.getByLabelText('Currency, ALYA') as HTMLSelectElement).disabled
    ).toBe(true);
    expect(
      (screen.getByLabelText('Currency, Gamelo') as HTMLSelectElement).disabled
    ).toBe(false);
  });

  it('Save sends every row in one call, with the warning applied to all', async () => {
    render(<AdsLimits />);
    fireEvent.change(input('Gamelo'), { target: { value: '600.00' } });
    fireEvent.change(screen.getByLabelText('Warn before the limit'), {
      target: { value: '90' },
    });
    fireEvent.click(save());
    await waitFor(() => expect(actions.saveLimits).toHaveBeenCalledTimes(1));
    expect(actions.saveLimits).toHaveBeenCalledWith({
      rows: [
        {
          organizationId: 'o1',
          limitCents: 120000,
          warnPercent: 90,
          currency: 'USD',
        },
        {
          organizationId: 'o2',
          limitCents: 60000,
          warnPercent: 90,
          currency: 'USD',
        },
      ],
    });
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('Limits saved', 'success')
    );
    expect(mutate).toHaveBeenCalled();
  });

  it('an unparsable limit blocks Save with a field error', () => {
    render(<AdsLimits />);
    fireEvent.change(input('ALYA'), { target: { value: 'lots' } });
    expect(screen.getByText(/Enter an amount/)).toBeTruthy();
    expect(save().disabled).toBe(true);
    fireEvent.click(save());
    expect(actions.saveLimits).not.toHaveBeenCalled();
  });

  it('changing the currency keeps the text and re-parses it', () => {
    render(<AdsLimits />);
    fireEvent.change(input('ALYA'), { target: { value: '1200.50' } });
    fireEvent.change(screen.getByLabelText('Currency, ALYA'), {
      target: { value: 'BRL' },
    });
    expect(input('ALYA').value).toBe('1200.50');
    expect(screen.getByText(/Enter an amount/)).toBeTruthy();
    expect(save().disabled).toBe(true);
  });

  it('shows a note when the organizations disagree on the warning', () => {
    state.limits = [
      limit('o1', 'ALYA'),
      limit('o2', 'Gamelo', { warnPercent: 70 }),
    ];
    render(<AdsLimits />);
    expect(
      (screen.getByLabelText('Warn before the limit') as HTMLSelectElement)
        .value
    ).toBe('80');
    expect(
      screen.getByText(
        'Organizations have different warnings; saving applies this one to all.'
      )
    ).toBeTruthy();
  });

  it('a 400 from saveLimits shows its message and unlocks the form', async () => {
    const message =
      'The currency can change only while no campaign is approved or running.';
    actions.saveLimits.mockResolvedValue({
      ok: false,
      status: 400,
      body: { message },
    });
    render(<AdsLimits />);
    fireEvent.click(save());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(message, 'warning'));
    expect(mutate).not.toHaveBeenCalled();
    await waitFor(() => expect(save().disabled).toBe(false));
  });

  it('a network failure shows the generic message', async () => {
    actions.saveLimits.mockResolvedValue({ ok: false, status: 0 });
    render(<AdsLimits />);
    fireEvent.click(save());
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Could not save the limits.',
        'warning'
      )
    );
  });

  it('mobile tap opens the sheet and saving updates that org only', async () => {
    state.mobile = true;
    render(<AdsLimits />);
    fireEvent.click(screen.getByText('Gamelo'));
    const sheet = within(screen.getByTestId('ads-limit-sheet'));
    fireEvent.change(sheet.getByLabelText('Monthly limit'), {
      target: { value: '' },
    });
    fireEvent.change(sheet.getByLabelText('Warn before the limit'), {
      target: { value: '70' },
    });
    fireEvent.click(sheet.getByText('Save'));
    await waitFor(() => expect(actions.saveLimits).toHaveBeenCalledTimes(1));
    expect(actions.saveLimits).toHaveBeenCalledWith({
      rows: [
        {
          organizationId: 'o2',
          limitCents: null,
          warnPercent: 70,
          currency: 'USD',
        },
      ],
    });
    await waitFor(() =>
      expect(screen.queryByTestId('ads-limit-sheet')).toBeNull()
    );
  });
});
