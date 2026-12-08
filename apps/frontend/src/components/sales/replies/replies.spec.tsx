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
  role: 'ADMIN',
  query: '',
  list: [] as any[],
  detail: undefined as any,
}));
const toast = vi.hoisted(() => vi.fn());
const classifyReply = vi.hoisted(() => vi.fn());
const linkReply = vi.hoisted(() => vi.fn());
const undoOptOut = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());

vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(state.query),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ role: state.role }),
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
  useReplies: () => ({ data: state.list }),
  useReply: (id?: string) => ({ data: id ? state.detail : undefined }),
  useSalesDeals: ({ pipeline }: any) => ({
    data:
      pipeline === 'NEW_BUSINESS'
        ? [
            {
              id: 'd9',
              pipeline,
              company: { name: 'Clinica Luz' },
              contact: { name: 'Dra. Luiza', email: 'luiza@clinicaluz.com.br' },
            },
          ]
        : [],
  }),
  useSalesActions: () => ({ classifyReply, linkReply, undoOptOut }),
}));

import { Replies } from '@gitroom/frontend/components/sales/replies/replies';

const reply = (over: any = {}) => ({
  id: 'r1',
  kind: 'NEW',
  detected: null,
  fromEmail: 'carla@odontoprime.com.br',
  subject: 'Re: Uma ideia',
  snippet: 'Oi Lena, pode mandar sim!',
  receivedAt: new Date().toISOString(),
  mailboxId: 'm1',
  enrollmentId: 'e1',
  outboxMessageId: 'o1',
  classifiedById: null,
  deal: {
    id: 'd1',
    pipeline: 'NEW_BUSINESS',
    stage: 'REPLIED',
    winBackStage: null,
  },
  company: { id: 'c1', name: 'Odonto Prime' },
  contact: {
    id: 'p1',
    name: 'Carla Mendes',
    legalBasis: 'LEGITIMATE_INTEREST',
  },
  ...over,
});

const detailOf = (over: any = {}) => ({
  ...reply(over),
  repliedSubject: 'Uma ideia para o Instagram',
  activities: [],
  ...over,
});

const optOut = () =>
  detailOf({
    id: 'r2',
    kind: 'OPT_OUT',
    detected: 'me remova',
    snippet: 'Por favor, me remova da lista. Obrigada.',
    contact: {
      id: 'p2',
      name: 'Marina Duarte',
      legalBasis: 'LEGITIMATE_INTEREST',
    },
    activities: [
      {
        id: 'a1',
        kind: 'OPT_OUT',
        body: 'Added to the opt-out list',
        meta: {},
        byId: null,
        at: new Date().toISOString(),
      },
      {
        id: 'a2',
        kind: 'SOMETHING_NEW',
        body: null,
        meta: {},
        byId: null,
        at: new Date().toISOString(),
      },
    ],
  });

beforeEach(() => {
  state.mobile = false;
  state.role = 'ADMIN';
  state.query = '';
  state.list = [reply()];
  state.detail = undefined;
  classifyReply.mockResolvedValue({ ok: true, data: {} });
  linkReply.mockResolvedValue({ ok: true, data: {} });
  undoOptOut.mockResolvedValue({ ok: true, data: {} });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Replies', () => {
  it('an opt-out reply shows what Postiz did', () => {
    state.query = 'reply=r2';
    state.list = [reply({ id: 'r2', kind: 'OPT_OUT', detected: 'me remova' })];
    state.detail = optOut();
    render(<Replies />);

    const detail = screen.getByTestId('reply-detail');
    expect(within(detail).getByText('What Postiz did')).toBeTruthy();
    expect(
      within(detail).getByText('Opted out · Added to the opt-out list')
    ).toBeTruthy();
    // a kind nobody named never shows as a raw key
    expect(within(detail).queryByText(/SOMETHING_NEW/)).toBeNull();
    expect(within(detail).getByText('me remova').tagName).toBe('MARK');
  });

  it('Interested classifies the reply', async () => {
    state.query = 'reply=r1';
    state.detail = detailOf();
    render(<Replies />);

    fireEvent.click(
      within(screen.getByTestId('reply-detail')).getByRole('button', {
        name: 'Interested',
      })
    );

    await waitFor(() =>
      expect(classifyReply).toHaveBeenCalledWith('r1', 'INTERESTED')
    );
  });

  it('an unmatched reply can be linked to a deal', async () => {
    state.query = 'reply=r3';
    state.list = [
      reply({ id: 'r3', deal: null, company: null, contact: null }),
    ];
    state.detail = detailOf({
      id: 'r3',
      deal: null,
      company: null,
      contact: null,
    });
    render(<Replies />);

    const detail = screen.getByTestId('reply-detail');
    expect(within(detail).queryByText('Open the deal')).toBeNull();
    fireEvent.click(
      within(detail).getByRole('button', { name: 'Link to a deal' })
    );
    fireEvent.change(screen.getByLabelText('Find a deal'), {
      target: { value: 'luz' },
    });
    fireEvent.click(screen.getByText('Clinica Luz'));

    await waitFor(() => expect(linkReply).toHaveBeenCalledWith('r3', 'd9'));
  });

  it('undo is hidden for a USER', () => {
    state.query = 'reply=r2';
    state.role = 'USER';
    state.list = [reply({ id: 'r2', kind: 'OPT_OUT', detected: 'me remova' })];
    state.detail = optOut();
    render(<Replies />);
    expect(
      screen.queryByRole('button', { name: 'Not an opt-out, undo' })
    ).toBeNull();
    cleanup();

    state.role = 'ADMIN';
    render(<Replies />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Not an opt-out, undo' })
    );
    expect(undoOptOut).toHaveBeenCalledWith('r2');
  });

  it('mobile expands the selected reply in place', () => {
    state.mobile = true;
    state.query = 'reply=r1';
    state.list = [reply(), reply({ id: 'r4', snippet: 'Outra resposta' })];
    state.detail = detailOf();
    render(<Replies />);

    const detail = screen.getByTestId('reply-detail');
    // the selected row is the detail itself; the other row stays a row
    expect(screen.queryByTestId('reply-row-r1')).toBeNull();
    expect(detail.nextElementSibling).toBe(screen.getByTestId('reply-row-r4'));
  });
});
