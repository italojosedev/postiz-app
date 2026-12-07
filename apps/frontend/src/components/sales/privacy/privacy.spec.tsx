// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  renderHook,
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
  erasures: [] as any[],
  swrOptions: undefined as any,
}));
const findPerson = vi.hoisted(() => vi.fn());
const erasePerson = vi.hoisted(() => vi.fn());
const startErase = vi.hoisted(() => vi.fn());
const addSuppression = vi.hoisted(() => vi.fn());
const show = vi.hoisted(() => vi.fn());
const fetch = vi.hoisted(() => vi.fn());

vi.mock('swr', async (original) => {
  const actual = await original<typeof import('swr')>();
  return {
    ...actual,
    default: (key: any, load: any, options: any) => {
      state.swrOptions = options;
      return actual.default(key, load, options);
    },
  };
});
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetch,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: vi.fn().mockResolvedValue(true),
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ role: state.role, orgId: 'o1', salesEnabled: true }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => false,
}));
vi.mock('@gitroom/frontend/components/sales/sales.layout', () => ({
  SalesLayout: ({ children }: any) => <div>{children}</div>,
}));
vi.mock('@gitroom/frontend/components/sales/sales.hooks', async (original) => {
  const actual = await original<
    typeof import('@gitroom/frontend/components/sales/sales.hooks')
  >();
  return {
    ...actual,
    realUseErasures: actual.useErasures,
    useErasures: () => ({ data: state.erasures }),
    useOrganizations: () => ({ data: [{ id: 'o1', name: 'Postiz Studio' }] }),
    useSalesSuppression: () => ({ data: [] as any[], mutate: vi.fn() }),
    useSalesSearches: () => ({ data: [] as any[] }),
    useOutbox: () => ({ data: undefined as any }),
    useReplies: () => ({ data: undefined as any }),
    useSalesActions: () => ({
      findPerson,
      erasePerson,
      startErase,
      addSuppression,
    }),
  };
});

import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import * as hooks from '@gitroom/frontend/components/sales/sales.hooks';
import { SalesNav } from '@gitroom/frontend/components/sales/sales.nav';
import { OptOutList } from '@gitroom/frontend/components/sales/settings/opt.out.list';
import { PrivacyPage } from '@gitroom/frontend/components/sales/privacy/privacy.page';

const counts = (over: any = {}) => ({
  companies: 1,
  contacts: 2,
  deals: 3,
  candidates: 4,
  messages: 5,
  replies: 1,
  ...over,
});

describe('sales privacy page', () => {
  beforeEach(() => {
    state.role = 'ADMIN';
    state.erasures = [];
    findPerson.mockResolvedValue({
      ok: true,
      data: {
        counts: counts(),
        hints: ['a***@clinicasorriso.com.br', '+55 11 9****-**21'],
      },
    });
    erasePerson.mockResolvedValue({
      ok: true,
      data: { id: 'e1', counts: counts() },
    });
    startErase.mockResolvedValue({ ok: true, data: { id: 'e2' } });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('the sales nav has no privacy entry', () => {
    const view = render(<SalesNav active="settings" />);
    expect(view.container.querySelector('a[href*="privacy"]')).toBeNull();
  });

  it('the opt-out list links to the privacy page', () => {
    render(<OptOutList />);
    const link = screen
      .getByText('Privacy and data erasure (LGPD)')
      .closest('a')!;
    expect(link.getAttribute('href')).toBe('/sales/privacy');
  });

  it('a USER sees the admin-only note', () => {
    state.role = 'USER';
    render(<PrivacyPage />);
    expect(screen.getByText('Only an admin can erase data.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Find' })).toBeNull();
  });

  it('find shows counts and never the full e-mail', async () => {
    const view = render(<PrivacyPage />);
    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: 'ana.souza@clinicasorriso.com.br' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    expect(await screen.findByText('a***@clinicasorriso.com.br')).toBeTruthy();
    expect(findPerson).toHaveBeenCalledWith({
      email: 'ana.souza@clinicasorriso.com.br',
    });
    expect(screen.getByText('Search results')).toBeTruthy();
    expect(
      screen.getByText('A company match erases its contacts too.')
    ).toBeTruthy();
    // the typed value stays in the input only, never in the text
    expect(view.container.textContent).not.toContain('ana.souza@');

    fireEvent.click(screen.getByRole('button', { name: 'Erase permanently' }));
    await waitFor(() => expect(erasePerson).toHaveBeenCalledTimes(1));
    expect(deleteDialog).toHaveBeenCalled();
    expect(erasePerson).toHaveBeenCalledWith({
      email: 'ana.souza@clinicasorriso.com.br',
    });
  });

  it('a refused find shows the server message', async () => {
    findPerson.mockResolvedValue({
      ok: false,
      status: 400,
      body: { message: 'This is a shared e-mail provider' },
    });
    render(<PrivacyPage />);
    fireEvent.change(screen.getByLabelText('Domain'), {
      target: { value: 'gmail.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    expect(
      await screen.findByText('This is a shared e-mail provider')
    ).toBeTruthy();
  });

  it('erase everything stays disabled until the organization name is typed', async () => {
    render(<PrivacyPage />);
    const button = screen.getByRole('button', {
      name: 'Erase all Sales data',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const input = screen.getByLabelText('Type Postiz Studio to confirm');
    fireEvent.change(input, { target: { value: 'postiz studio' } });
    expect(button.disabled).toBe(true);
    fireEvent.change(input, { target: { value: ' Postiz Studio ' } });
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await waitFor(() =>
      expect(startErase).toHaveBeenCalledWith('EVERYTHING', ' Postiz Studio ')
    );
  });

  it('a second erasure shows the 409 message', async () => {
    startErase.mockResolvedValue({
      ok: false,
      status: 409,
      body: { message: 'An erasure is already running' },
    });
    render(<PrivacyPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(
      await screen.findByText('An erasure is already running')
    ).toBeTruthy();
    expect(startErase).toHaveBeenCalledWith('DELETED_ROWS');
  });

  it('the history polls while an erasure runs', async () => {
    state.erasures = [
      {
        id: 'e1',
        kind: 'DELETED_ROWS',
        hint: null,
        counts: counts({ companies: 88 }),
        status: 'RUNNING',
        failure: null,
        by: { name: 'Lena Park' },
        createdAt: new Date().toISOString(),
        finishedAt: null,
      },
    ];
    render(<PrivacyPage />);
    expect(screen.getByText('Running')).toBeTruthy();
    expect(screen.getByText('Lena Park')).toBeTruthy();

    fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async (): Promise<any[]> => [],
    });
    renderHook(() => (hooks as any).realUseErasures());
    const interval = state.swrOptions.refreshInterval;
    expect(interval([{ status: 'RUNNING' }])).toBe(5000);
    expect(interval([{ status: 'DONE' }])).toBe(0);
    expect(interval(undefined)).toBe(0);
  });
});
