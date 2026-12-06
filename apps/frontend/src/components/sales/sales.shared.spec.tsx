// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

const state = vi.hoisted(() => ({ user: {} as any }));
const setEnabled = vi.hoisted(() => vi.fn());
const revalidate = vi.hoisted(() => vi.fn());

vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => state.user,
}));
vi.mock('swr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('swr')>()),
  useSWRConfig: () => ({ mutate: revalidate }),
}));
vi.mock('@gitroom/frontend/components/sales/sales.hooks', () => ({
  useSalesActions: () => ({ setEnabled }),
}));

import {
  fitTone,
  reverseFunnel,
} from '@gitroom/frontend/components/sales/sales.format';
import { ScoreChip } from '@gitroom/frontend/components/sales/score.chip';
import { UsageMeter } from '@gitroom/frontend/components/sales/usage.meter';
import { SalesDisabled } from '@gitroom/frontend/components/sales/sales.disabled';

describe('sales format', () => {
  it('reverseFunnel for 15,000.00 goal, 3,000.00 ticket, rates reply 10 meeting 50 proposal 35 won 50, MONTH gives 5 ← 10 ← 29 ← 58 ← 580 and 145 a week', () => {
    expect(
      reverseFunnel(
        1500000,
        300000,
        { reply: 10, meeting: 50, proposal: 35, won: 50 },
        'MONTH'
      )
    ).toEqual({
      won: 5,
      proposals: 10,
      meetings: 29,
      replies: 58,
      contacts: 580,
      perWeek: 145,
    });
  });

  it('uses 13 weeks for a QUARTER', () => {
    const funnel = reverseFunnel(
      1500000,
      300000,
      { reply: 10, meeting: 50, proposal: 35, won: 50 },
      'QUARTER'
    );
    expect(funnel.perWeek).toBe(45);
  });

  it('fitTone 70 is high and 69 is mid', () => {
    expect(fitTone(70, false)).toBe('high');
    expect(fitTone(69, false)).toBe('mid');
    expect(fitTone(40, false)).toBe('mid');
    expect(fitTone(39, false)).toBe('low');
    expect(fitTone(90, true)).toBe('off');
  });
});

describe('ScoreChip', () => {
  afterEach(cleanup);

  it('shows the ICP note without a plan', () => {
    render(<ScoreChip kind="fit" value={35} tone="mid" parts={[]} noPlan />);
    fireEvent.mouseEnter(screen.getByTestId('score-chip'));
    expect(screen.getByText('ICP rows score 0 without a plan.')).toBeTruthy();
  });

  it('lists the parts of the score on hover', () => {
    render(
      <ScoreChip
        kind="fit"
        value={30}
        tone="low"
        parts={[{ key: 'no_website', points: 20 }]}
      />
    );
    expect(screen.queryByText('Why this score')).toBeNull();
    fireEvent.mouseEnter(screen.getByTestId('score-chip'));
    expect(screen.getByText('Why this score')).toBeTruthy();
    expect(screen.getByText('+20')).toBeTruthy();
  });

  it('opens on a tap, where there is no hover', () => {
    render(
      <ScoreChip
        kind="fit"
        value={30}
        tone="low"
        parts={[{ key: 'no_website', points: 20 }]}
      />
    );
    fireEvent.click(screen.getByTestId('score-chip'));
    expect(screen.getByText('Why this score')).toBeTruthy();
    fireEvent.click(screen.getByTestId('score-chip'));
    expect(screen.queryByText('Why this score')).toBeNull();
  });
});

describe('UsageMeter', () => {
  afterEach(cleanup);

  it('renders the full state in danger colour', () => {
    render(
      <UsageMeter
        meter={{
          sku: 'TEXT_SEARCH_PRO',
          label: 'Text search',
          used: 5000,
          freeCap: 5000,
          hardLimit: 5000,
          state: 'full',
        }}
      />
    );
    expect(screen.getByTestId('usage-meter').getAttribute('data-state')).toBe(
      'full'
    );
    const bar = screen.getByTestId('usage-meter-bar');
    expect(bar.className).toContain('bg-[#f97066]');
    expect(bar.style.width).toBe('100%');
    expect(screen.getByText('5,000 / 5,000').className).toContain(
      'text-[#f97066]'
    );
  });
});

describe('SalesDisabled', () => {
  beforeEach(() => {
    setEnabled.mockReset();
    revalidate.mockReset();
  });
  afterEach(cleanup);

  it('shows the button only to a superadmin', async () => {
    state.user = { isSuperAdmin: false };
    const { unmount } = render(<SalesDisabled />);
    expect(
      screen.getByText('Sales is not available for this organization yet.')
    ).toBeTruthy();
    expect(screen.queryByText('Turn on Sales')).toBeNull();
    unmount();

    setEnabled.mockResolvedValue({ ok: true, data: { id: 'o1' } });
    state.user = { isSuperAdmin: true };
    render(<SalesDisabled />);
    expect(screen.getByText('Sales is off for this organization')).toBeTruthy();
    fireEvent.click(screen.getByText('Turn on Sales'));
    await vi.waitFor(() =>
      expect(revalidate).toHaveBeenCalledWith('/user/self')
    );
    expect(setEnabled).toHaveBeenCalledWith(true);
  });
});
