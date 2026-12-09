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

const state = vi.hoisted(() => ({
  mobile: false,
  deals: [] as any[],
  query: '',
}));
const toast = vi.hoisted(() => vi.fn());
const revalidate = vi.hoisted(() => vi.fn());
const moveStage = vi.hoisted(() => vi.fn());
const reopen = vi.hoisted(() => vi.fn());
const useSalesDeals = vi.hoisted(() => vi.fn());
const modal = vi.hoisted(() => ({ open: vi.fn() }));

vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('swr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('swr')>()),
  useSWRConfig: () => ({ mutate: revalidate }),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: modal.open, closeCurrent: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ salesEnabled: true }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
}));
vi.mock('next/link', () => ({
  default: ({ children, href }: any) => <a href={href}>{children}</a>,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(state.query),
}));
vi.mock('@gitroom/frontend/components/sales/sales.hooks', async (original) => ({
  ...(await original<
    typeof import('@gitroom/frontend/components/sales/sales.hooks')
  >()),
  useSalesDeals,
  useSalesDeal: () => ({ data: undefined as any }),
  useSalesMembers: () => ({
    data: [{ id: 'u2', name: 'Tomás Reyes', picture: null as any }],
  }),
  useSalesPlans: () => ({ data: [] as any[] }),
  useSalesSettings: () => ({
    data: {
      currency: 'BRL',
      readyFit: 70,
      readyEngagement: 60,
      staleDays: { NEW: 7, MEETING: 7 },
      winBackDays: { PRICE: 60, TIMING: 90, NOT_ICP: null as any },
    },
  }),
  useSalesActions: () => ({ moveStage, reopen }),
}));

import { PipelineBoard } from '@gitroom/frontend/components/sales/pipeline/pipeline.board';

const deal = (over: any = {}) => ({
  id: 'd1',
  pipeline: 'NEW_BUSINESS',
  stage: 'NEW',
  winBackStage: null,
  valueCents: 90000,
  currency: 'BRL',
  owner: { id: 'u1', name: 'Lena Park', picture: null as any },
  company: { id: 'c1', name: 'Studio Pilates', city: 'São Paulo', signals: {} },
  contact: { id: 'k1', name: 'Marcos', email: null, phone: null },
  plan: null,
  fitScore: 76,
  fitParts: { parts: [], disqualified: null },
  engagement: 40,
  nextAction: 'Enroll in a sequence',
  nextActionAt: null,
  stageChangedAt: new Date().toISOString(),
  stale: false,
  ready: false,
  lostReason: null,
  lostNote: null,
  winBackOf: null,
  reopenedFrom: null,
  ...over,
});

const dataTransfer = { setData: vi.fn(), effectAllowed: '' };

const renderBoard = (pipeline: any = 'NEW_BUSINESS') =>
  render(<PipelineBoard pipeline={pipeline} />);

describe('PipelineBoard', () => {
  beforeEach(() => {
    state.mobile = false;
    state.query = '';
    state.deals = [deal()];
    useSalesDeals.mockImplementation(() => ({
      data: state.deals,
      mutate: vi.fn(),
    }));
    revalidate.mockResolvedValue(undefined);
    moveStage.mockResolvedValue({ ok: true, data: { id: 'd1' } });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('dropping on Meeting calls moveStage NEW → MEETING', async () => {
    renderBoard();
    fireEvent.dragStart(screen.getByText('Studio Pilates'), { dataTransfer });
    fireEvent.drop(screen.getByTestId('stage-MEETING'), { dataTransfer });
    await waitFor(() =>
      expect(moveStage).toHaveBeenCalledWith('d1', {
        from: 'NEW',
        to: 'MEETING',
      })
    );
  });

  it('dropping on Lost opens the reason modal and sends the reason', async () => {
    renderBoard();
    fireEvent.dragStart(screen.getByText('Studio Pilates'), { dataTransfer });
    fireEvent.drop(screen.getByTestId('stage-LOST'), { dataTransfer });
    expect(moveStage).not.toHaveBeenCalled();

    const close = vi.fn();
    render(<>{modal.open.mock.calls[0][0].children(close)}</>);
    expect(screen.getByText('win back after 60 days')).toBeTruthy();
    expect(screen.getAllByText('never').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText(/Price/));
    fireEvent.change(screen.getByLabelText('Note (optional)'), {
      target: { value: 'too expensive' },
    });
    fireEvent.click(screen.getByText('Mark as lost'));
    await waitFor(() =>
      expect(moveStage).toHaveBeenCalledWith('d1', {
        from: 'NEW',
        to: 'LOST',
        lostReason: 'PRICE',
        lostNote: 'too expensive',
      })
    );
  });

  it('a 409 shows the toast and revalidates', async () => {
    moveStage.mockResolvedValue({
      ok: false,
      status: 409,
      body: { message: 'This deal was moved by someone else' },
    });
    renderBoard();
    fireEvent.dragStart(screen.getByText('Studio Pilates'), { dataTransfer });
    fireEvent.drop(screen.getByTestId('stage-MEETING'), { dataTransfer });
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Someone moved this deal first.',
        'warning'
      )
    );
    expect(revalidate).toHaveBeenCalled();
  });

  it('a 409 that is not the race shows the reason of the server', async () => {
    moveStage.mockResolvedValue({
      ok: false,
      status: 409,
      body: { message: 'This deal is closed' },
    });
    renderBoard();
    fireEvent.dragStart(screen.getByText('Studio Pilates'), { dataTransfer });
    fireEvent.drop(screen.getByTestId('stage-MEETING'), { dataTransfer });
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('This deal is closed', 'warning')
    );
    expect(toast).not.toHaveBeenCalledWith(
      'Someone moved this deal first.',
      'warning'
    );
  });

  it('a WON card is not draggable and has no Move to on mobile', () => {
    state.deals = [deal({ stage: 'WON' })];
    renderBoard();
    expect(screen.getByTestId('deal-card').getAttribute('draggable')).toBe(
      'false'
    );
    cleanup();
    state.mobile = true;
    renderBoard();
    fireEvent.click(screen.getByRole('tab', { name: /Won/ }));
    expect(screen.getByText('Studio Pilates')).toBeTruthy();
    expect(screen.queryByText('Move to')).toBeNull();
  });

  it('stale cards render the amber edge', () => {
    state.deals = [deal({ stale: true })];
    renderBoard();
    const card = screen.getByTestId('deal-card');
    expect(card.getAttribute('data-stale')).toBe('true');
    expect(card.className).toContain('border-[#ffac30]');
    expect(screen.getAllByText('max 7 days').length).toBe(2);
  });

  it('a ready deal shows Ready for a call and the engagement of the API', () => {
    state.deals = [deal({ ready: true, engagement: 72 })];
    renderBoard();
    const card = within(screen.getByTestId('deal-card'));
    expect(card.getByText('Ready for a call')).toBeTruthy();
    expect(screen.getByTestId('deal-card').getAttribute('data-ready')).toBe(
      'true'
    );
    expect(card.getByText('72')).toBeTruthy();
  });

  it('a deal that is not ready does not show Ready for a call', () => {
    state.deals = [deal({ ready: false, engagement: 80 })];
    renderBoard();
    expect(
      within(screen.getByTestId('deal-card')).queryByText('Ready for a call')
    ).toBeNull();
  });

  it('the empty pipeline shows Find businesses', () => {
    state.deals = [];
    renderBoard();
    const cta = screen.getAllByText('Find businesses').pop()!;
    expect(cta.closest('a')!.getAttribute('href')).toBe('/sales/search');
  });

  it('owner filter is passed to useSalesDeals', () => {
    state.query = 'owner=u2&minFit=70';
    renderBoard();
    expect(useSalesDeals).toHaveBeenCalledWith({
      pipeline: 'NEW_BUSINESS',
      owner: 'u2',
      minFit: 70,
    });
  });

  it('the win-back board has no Min Fit filter and Reopen on REENGAGED cards', () => {
    state.deals = [
      deal({ pipeline: 'WIN_BACK', stage: null, winBackStage: 'REENGAGED' }),
    ];
    renderBoard('WIN_BACK');
    expect(screen.queryByText('Min Fit')).toBeNull();
    expect(screen.getByText('Reopen')).toBeTruthy();
  });

  it('dropping a win-back card on Reopened reopens it instead of moving it', async () => {
    reopen.mockResolvedValue({ ok: true, data: { id: 'd2' } });
    state.deals = [
      deal({ pipeline: 'WIN_BACK', stage: null, winBackStage: 'REENGAGED' }),
    ];
    renderBoard('WIN_BACK');
    fireEvent.dragStart(screen.getByText('Studio Pilates'), { dataTransfer });
    fireEvent.drop(screen.getByTestId('stage-REOPENED'), { dataTransfer });

    await waitFor(() => expect(reopen).toHaveBeenCalledWith('d1'));
    expect(moveStage).not.toHaveBeenCalled();
  });

  it('swiping a REENGAGED card on mobile to Reopened reopens it', async () => {
    reopen.mockResolvedValue({ ok: true, data: { id: 'd2' } });
    state.mobile = true;
    state.deals = [
      deal({ pipeline: 'WIN_BACK', stage: null, winBackStage: 'REENGAGED' }),
    ];
    renderBoard('WIN_BACK');
    fireEvent.click(screen.getByRole('tab', { name: /Reengaged/ }));
    fireEvent.click(screen.getByText('Move to'));

    await waitFor(() => expect(reopen).toHaveBeenCalledWith('d1'));
    expect(moveStage).not.toHaveBeenCalled();
  });

  it('?deal=x opens the panel of that deal', () => {
    state.query = 'deal=x';
    renderBoard();
    expect(screen.getByLabelText('Close')).toBeTruthy();
  });

  it('mobile renders tabs and Move to', () => {
    state.mobile = true;
    renderBoard();
    expect(screen.getByRole('tab', { name: /In sequence/ })).toBeTruthy();
    expect(screen.getByText('Move to')).toBeTruthy();
  });
});
