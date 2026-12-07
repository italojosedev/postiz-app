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
  view: undefined as any,
  query: '',
}));
const toast = vi.hoisted(() => vi.fn());
const approve = vi.hoisted(() => vi.fn());
const skip = vi.hoisted(() => vi.fn());
const editMessage = vi.hoisted(() => vi.fn());
const useOutbox = vi.hoisted(() => vi.fn());

vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(state.query),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
}));
vi.mock('@gitroom/frontend/components/sales/sales.layout', () => ({
  SalesLayout: ({ children, filters }: any) => (
    <div>
      {filters}
      {children}
    </div>
  ),
}));
vi.mock('@gitroom/frontend/components/sales/sales.hooks', async (original) => ({
  ...(await original<
    typeof import('@gitroom/frontend/components/sales/sales.hooks')
  >()),
  useOutbox,
  useMailboxSummary: () => ({
    data: { sentToday: 21, totalCap: 90, repliesToday: 3 },
  }),
  useMailboxes: () => ({
    data: [
      { id: 'm1', address: 'lena@postizstudio.com.br' },
      { id: 'm2', address: 'tomas@postizstudio.com.br' },
    ],
  }),
  useSequences: () => ({ data: [{ id: 's1', name: 'Clinics' }] }),
  useSalesActions: () => ({ approve, skip, editMessage }),
}));

import { Outbox } from '@gitroom/frontend/components/sales/outbox/outbox';

const item = (over: any = {}) => ({
  id: 'i1',
  status: 'WAITING_APPROVAL',
  state: 'ready',
  reason: null,
  missing: [],
  sequence: { id: 's1', name: 'Clinics' },
  position: 0,
  dayOffset: 1,
  asReply: false,
  toEmail: 'renata@clinicasorriso.com.br',
  subject: 'Uma ideia',
  body: 'Oi Renata',
  edited: false,
  dueAt: '2026-12-07T10:00:00.000Z',
  approvedAt: null,
  contact: { name: 'Renata Lopes' },
  company: { name: 'Clinica Sorriso' },
  source: 'google',
  legalBasis: 'LEGITIMATE_INTEREST',
  mailbox: { id: 'm1', address: 'lena@postizstudio.com.br' },
  ...over,
});

const viewOf = (items: any[]) => ({
  groups: items.length
    ? [{ sequence: { id: 's1', name: 'Clinics' }, items }]
    : [],
  counts: {
    ready: items.filter((one) => one.state === 'ready').length,
    held: items.filter((one) => one.state === 'held').length,
    blocked: items.filter((one) => one.state === 'blocked').length,
  },
  kpis: { waiting: items.length, sentToday: 0, totalCap: 0, repliesToday: 0 },
});

beforeEach(() => {
  state.mobile = false;
  state.query = '';
  approve.mockResolvedValue({ ok: true, data: {} });
  skip.mockResolvedValue({ ok: true, data: {} });
  editMessage.mockResolvedValue({ ok: true, data: {} });
  useOutbox.mockImplementation(() => ({ data: state.view }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Outbox', () => {
  it('a blocked item has only Skip', () => {
    state.view = viewOf([
      item({
        id: 'b1',
        state: 'blocked',
        reason: 'On the opt-out list since Nov 28, 2026',
      }),
    ]);
    render(<Outbox />);

    const card = screen.getByTestId('outbox-item-b1');
    expect(within(card).getByText('Skip')).toBeTruthy();
    expect(within(card).queryByText('Edit')).toBeNull();
    expect(within(card).queryByText('Approve')).toBeNull();
    expect(within(card).getByText(/opt-out list/)).toBeTruthy();
  });

  it('a held item shows goes out tomorrow at 08:00', () => {
    state.view = viewOf([
      item({
        id: 'h1',
        status: 'APPROVED',
        state: 'held',
        reason:
          'The mailbox reached its daily cap (30 of 30). Approved, it goes out tomorrow at 08:00.',
      }),
    ]);
    render(<Outbox />);

    expect(screen.getByText(/goes out tomorrow at 08:00/)).toBeTruthy();
  });

  it('Approve 8 sends the selected ids', async () => {
    const ids = Array.from({ length: 8 }, (_v, index) => `r${index}`);
    state.view = viewOf([
      ...ids.map((id) => item({ id })),
      item({ id: 'h1', status: 'APPROVED', state: 'held', reason: 'cap' }),
    ]);
    render(<Outbox />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve 8' }));

    await waitFor(() => expect(approve).toHaveBeenCalledWith(ids));
  });

  it('after an approval the next ready messages are selected again', async () => {
    state.view = viewOf([item({ id: 'r0' }), item({ id: 'r1' })]);
    const { rerender } = render(<Outbox />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve 2' }));
    await waitFor(() => expect(approve).toHaveBeenCalledWith(['r0', 'r1']));

    state.view = viewOf([item({ id: 'n0' }), item({ id: 'n1' })]);
    rerender(<Outbox />);

    expect(screen.getByRole('button', { name: 'Approve 2' })).toBeTruthy();
  });

  it('an item with a missing variable cannot be approved until edited', async () => {
    state.view = viewOf([
      item({
        id: 'm1',
        state: 'held',
        missing: ['website'],
        reason: 'Missing variable: website',
        body: 'Veja {{website}}',
      }),
    ]);
    render(<Outbox />);

    const card = screen.getByTestId('outbox-item-m1');
    expect(
      (within(card).getByText('Approve') as HTMLButtonElement).disabled
    ).toBe(true);
    // nothing is approvable, so the bar counts none
    expect(
      (screen.getByRole('button', { name: 'Approve 0' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);

    fireEvent.click(within(card).getByText('Edit'));
    fireEvent.change(screen.getByLabelText('Message'), {
      target: { value: 'Veja o site' },
    });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() =>
      expect(editMessage).toHaveBeenCalledWith('m1', {
        subject: 'Uma ideia',
        body: 'Veja o site',
      })
    );
  });

  it('mobile shows the sticky Approve bar with the ready count', () => {
    state.mobile = true;
    state.view = viewOf([
      item({ id: 'a' }),
      item({ id: 'b' }),
      item({ id: 'h1', status: 'APPROVED', state: 'held', reason: 'cap' }),
    ]);
    render(<Outbox />);

    expect(
      screen.getByRole('button', { name: 'Approve 2 ready' })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Skip 2' })).toBeTruthy();
  });

  it('shows the empty state', () => {
    state.view = viewOf([]);
    render(<Outbox />);

    expect(
      screen.getByText(
        'Nothing waiting. Enroll deals in a sequence to fill the outbox.'
      )
    ).toBeTruthy();
  });
});
