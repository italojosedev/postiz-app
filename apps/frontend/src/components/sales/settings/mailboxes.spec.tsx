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

const state = vi.hoisted(() => ({
  role: 'ADMIN',
  mailboxes: [] as any[],
  summary: undefined as any,
}));
const connectMailbox = vi.hoisted(() => vi.fn());
const updateMailbox = vi.hoisted(() => vi.fn());
const testMailbox = vi.hoisted(() => vi.fn());
const recheckDns = vi.hoisted(() => vi.fn());
const pauseMailbox = vi.hoisted(() => vi.fn());
const resumeMailbox = vi.hoisted(() => vi.fn());
const removeMailbox = vi.hoisted(() => vi.fn());

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: vi.fn() }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: vi.fn().mockResolvedValue(true),
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ role: state.role, salesEnabled: true }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => false,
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
  useMailboxes: () => ({ data: state.mailboxes, mutate: vi.fn() }),
  useMailboxSummary: () => ({ data: state.summary }),
  useSalesActions: () => ({
    connectMailbox,
    updateMailbox,
    testMailbox,
    recheckDns,
    pauseMailbox,
    resumeMailbox,
    removeMailbox,
  }),
}));

import { Mailboxes } from '@gitroom/frontend/components/sales/settings/mailboxes';

const mailbox = (over: any = {}) => ({
  id: 'm1',
  address: 'lena@postizstudio.com.br',
  fromName: 'Lena',
  hosts: {
    smtpHost: 'smtp.gmail.com',
    smtpPort: 587,
    imapHost: 'imap.gmail.com',
    imapPort: 993,
  },
  dailyCap: 30,
  sentToday: 18,
  status: 'ACTIVE',
  statusReason: null,
  dns: {
    spf: 'pass',
    dkim: 'pass',
    dmarc: 'pass',
    checkedAt: '2026-12-06T10:00:00.000Z',
  },
  dkimSelector: null,
  bounceRate7d: 0.009,
  timezone: 'America/Sao_Paulo',
  lastPolledAt: '2026-12-06T10:00:00.000Z',
  ...over,
});

describe('mailboxes', () => {
  beforeEach(() => {
    state.role = 'ADMIN';
    state.mailboxes = [];
    state.summary = {
      mailboxes: 1,
      sentToday: 18,
      totalCap: 30,
      bounceRate7d: 0.009,
      repliesToday: 5,
      lastPolledAt: '2026-12-06T10:00:00.000Z',
    };
    connectMailbox.mockResolvedValue({ ok: true, data: mailbox() });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('typing a gmail address fills the Gmail hosts', () => {
    render(<Mailboxes />);
    expect(
      screen.getByText('Connect a mailbox to start sending sequences.')
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'lena@gmail.com' },
    });

    expect((screen.getByLabelText('SMTP host') as HTMLInputElement).value).toBe(
      'smtp.gmail.com'
    );
    expect((screen.getByLabelText('SMTP port') as HTMLInputElement).value).toBe(
      '587'
    );
    expect((screen.getByLabelText('IMAP host') as HTMLInputElement).value).toBe(
      'imap.gmail.com'
    );
    expect((screen.getByLabelText('IMAP port') as HTMLInputElement).value).toBe(
      '993'
    );
  });

  it('a failed connect shows the server reason', async () => {
    connectMailbox.mockResolvedValue({
      ok: false,
      status: 400,
      body: { message: 'The password was refused by smtp.gmail.com' },
    });
    render(<Mailboxes />);
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'lena@gmail.com' },
    });
    fireEvent.change(screen.getByLabelText('From name'), {
      target: { value: 'Lena' },
    });
    fireEvent.change(screen.getByLabelText('App password'), {
      target: { value: 'wrong' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'The password was refused by smtp.gmail.com'
    );
  });

  it('the password is never shown after connecting', async () => {
    render(<Mailboxes />);
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'lena@gmail.com' },
    });
    fireEvent.change(screen.getByLabelText('From name'), {
      target: { value: 'Lena' },
    });
    fireEvent.change(screen.getByLabelText('App password'), {
      target: { value: 'abcd efgh ijkl mnop' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    await waitFor(() => expect(connectMailbox).toHaveBeenCalledTimes(1));
    expect(connectMailbox.mock.calls[0][0]).toMatchObject({
      address: 'lena@gmail.com',
      smtpPort: 587,
      imapPort: 993,
      password: 'abcd efgh ijkl mnop',
    });
    await waitFor(() =>
      expect(
        (screen.getByLabelText('App password') as HTMLInputElement).value
      ).toBe('')
    );
    expect(document.body.innerHTML).not.toContain('abcd efgh ijkl mnop');
  });

  it('a paused mailbox shows its reason', () => {
    state.mailboxes = [
      mailbox({
        status: 'PAUSED',
        statusReason: 'Paused: 4 of 97 e-mails bounced today',
      }),
    ];
    render(<Mailboxes />);

    expect(
      screen.getByText('Paused: 4 of 97 e-mails bounced today')
    ).toBeTruthy();
    expect(
      screen.getByText('Its approved messages wait until you resume it.')
    ).toBeTruthy();
  });

  it('DKIM missing is red', () => {
    state.mailboxes = [
      mailbox({
        dns: {
          spf: 'pass',
          dkim: 'missing',
          dmarc: 'unknown',
          checkedAt: '2026-12-06T10:00:00.000Z',
        },
      }),
    ];
    render(<Mailboxes />);

    expect(screen.getByText('DKIM').getAttribute('data-dns')).toBe('missing');
    expect(screen.getByText('DKIM').className).toContain('text-[#f97066]');
    expect(screen.getByText('SPF').getAttribute('data-dns')).toBe('pass');
    expect(screen.getByText('DMARC').getAttribute('data-dns')).toBe('unknown');
  });

  it('shows the near-cap note', () => {
    state.mailboxes = [mailbox({ sentToday: 26 })];
    render(<Mailboxes />);

    expect(screen.getByText('4 left, the rest go tomorrow')).toBeTruthy();
  });

  it('the bounce KPI uses the weighted rate from the summary', () => {
    // 1 of 1 bounced on one mailbox and 0 of 500 on the other: the rows alone
    // would average 50%, the server's weighted rate is 0.2%
    state.mailboxes = [
      mailbox({ bounceRate7d: 1 }),
      mailbox({ id: 'm2', address: 'b@x.com', bounceRate7d: 0 }),
    ];
    state.summary = {
      mailboxes: 2,
      sentToday: 44,
      totalCap: 60,
      bounceRate7d: 1 / 501,
      repliesToday: 7,
      lastPolledAt: null,
    };
    render(<Mailboxes />);

    expect(screen.getByText('0.2%').className).toContain('text-[#32d583]');
    expect(screen.queryByText('50.0%')).toBeNull();
    expect(screen.getByText('44 / 60')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.getByText('Not checked yet')).toBeTruthy();
  });

  it('a USER sees no Connect form', () => {
    state.role = 'USER';
    state.mailboxes = [mailbox()];
    render(<Mailboxes />);

    expect(screen.getByText('lena@postizstudio.com.br')).toBeTruthy();
    expect(
      screen.getByText('Only an admin can connect mailboxes.')
    ).toBeTruthy();
    expect(screen.queryByLabelText('E-mail address')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mailbox menu' })).toBeNull();
  });
});
