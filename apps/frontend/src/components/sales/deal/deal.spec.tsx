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

const state = vi.hoisted(() => ({ deal: {} as any }));
const updateDeal = vi.hoisted(() => vi.fn());
const moveStage = vi.hoisted(() => vi.fn());
const reopen = vi.hoisted(() => vi.fn());

vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: vi.fn() }),
}));
vi.mock('swr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('swr')>()),
  useSWRConfig: () => ({ mutate: vi.fn().mockResolvedValue(undefined) }),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeCurrent: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/sales/sales.hooks', async (original) => ({
  ...(await original<
    typeof import('@gitroom/frontend/components/sales/sales.hooks')
  >()),
  useSalesDeal: () => ({ data: state.deal }),
  useSalesMembers: () => ({
    data: [{ id: 'u1', name: 'Lena Park', picture: null as any }],
  }),
  useSalesPlans: () => ({
    data: [
      { id: 'p1', name: 'Clinics' },
      { id: 'p2', name: 'Agencies' },
    ],
  }),
  useSalesSettings: () => ({
    data: { currency: 'BRL', staleDays: { MEETING: 7 }, winBackDays: {} },
  }),
  useSalesActions: () => ({ updateDeal, moveStage, reopen }),
}));

import { DealPanel } from '@gitroom/frontend/components/sales/deal/deal.panel';

const detail = (over: any = {}) => ({
  id: 'd1',
  pipeline: 'NEW_BUSINESS',
  stage: 'MEETING',
  winBackStage: null,
  valueCents: 80000,
  currency: 'BRL',
  owner: { id: 'u1', name: 'Lena Park', picture: null as any },
  company: { id: 'c1', name: 'Pet Shop', city: 'Guarulhos', signals: {} },
  contact: null,
  plan: { id: 'p1', name: 'Clinics' },
  fitScore: 73,
  fitParts: { parts: [], disqualified: null },
  engagement: 55,
  nextAction: null,
  nextActionAt: null,
  stageChangedAt: new Date().toISOString(),
  stale: false,
  ready: false,
  lostReason: null,
  lostNote: null,
  winBackOf: null,
  reopenedFrom: null,
  activities: [],
  ...over,
});

describe('DealPanel', () => {
  beforeEach(() => {
    state.deal = detail();
    updateDeal.mockResolvedValue({ ok: true, data: { id: 'd1' } });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('changing the plan in the panel calls updateDeal with planId', async () => {
    render(<DealPanel id="d1" onClose={vi.fn()} onOpen={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Sales plan'), {
      target: { value: 'p2' },
    });
    await waitFor(() =>
      expect(updateDeal).toHaveBeenCalledWith('d1', { planId: 'p2' })
    );
  });

  it('a LOST deal panel shows no stage select', () => {
    state.deal = detail({
      stage: 'LOST',
      lostReason: 'PRICE',
      lostNote: 'too expensive',
    });
    render(<DealPanel id="d1" onClose={vi.fn()} onOpen={vi.fn()} />);
    expect(screen.queryByLabelText('Stage')).toBeNull();
    expect(screen.getByText(/Price/)).toBeTruthy();
  });

  it('a WON deal panel shows no stage select either', () => {
    state.deal = detail({ stage: 'WON' });
    render(<DealPanel id="d1" onClose={vi.fn()} onOpen={vi.fn()} />);
    expect(screen.queryByLabelText('Stage')).toBeNull();
  });

  it('saves the value parsed as money', async () => {
    render(<DealPanel id="d1" onClose={vi.fn()} onOpen={vi.fn()} />);
    const value = screen.getByLabelText('Value');
    fireEvent.change(value, { target: { value: '1.250,00' } });
    fireEvent.blur(value);
    await waitFor(() =>
      expect(updateDeal).toHaveBeenCalledWith('d1', { valueCents: 125000 })
    );
  });

  it('picking Reopened in the stage select reopens the deal and opens the new one', async () => {
    reopen.mockResolvedValue({ ok: true, data: { id: 'd9' } });
    state.deal = detail({
      pipeline: 'WIN_BACK',
      stage: null,
      winBackStage: 'NEW_OFFER',
    });
    const onOpen = vi.fn();
    render(<DealPanel id="d1" onClose={vi.fn()} onOpen={onOpen} />);
    fireEvent.change(screen.getByLabelText('Stage'), {
      target: { value: 'REOPENED' },
    });

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('d9'));
    expect(reopen).toHaveBeenCalledWith('d1');
    expect(moveStage).not.toHaveBeenCalled();
  });

  it('a won deal offers Add to win-back and a reopened one links back', () => {
    state.deal = detail({ stage: 'WON', reopenedFrom: { id: 'd0' } });
    const onOpen = vi.fn();
    render(<DealPanel id="d1" onClose={vi.fn()} onOpen={onOpen} />);
    expect(screen.getByText('Add to win-back')).toBeTruthy();
    expect(screen.getByText(/Reopened from/)).toBeTruthy();
    fireEvent.click(screen.getByText('the original deal'));
    expect(onOpen).toHaveBeenCalledWith('d0');
  });
});
