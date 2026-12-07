// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { SWRConfig } from 'swr';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

const fetch = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetch,
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ isSuperAdmin: true, salesEnabled: true }),
}));
const mobile = vi.hoisted(() => ({ value: false }));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => mobile.value,
}));
vi.mock('next/link', () => ({
  default: ({ children, href }: any) => <a href={href}>{children}</a>,
}));

import {
  useOutbox,
  useSalesActions,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { SalesNav } from '@gitroom/frontend/components/sales/sales.nav';
import { SequencesList } from '@gitroom/frontend/components/sales/sequences/sequences.list';

const json = (body: unknown) => ({
  ok: true,
  status: 200,
  json: async () => body,
});

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig
    value={{
      provider: () => new Map(),
      dedupingInterval: 0,
      shouldRetryOnError: false,
    }}
  >
    {children}
  </SWRConfig>
);

describe('outreach', () => {
  afterEach(() => {
    cleanup();
    fetch.mockReset();
    mobile.value = false;
  });

  it('the nav shows Outbox with the waiting count', async () => {
    fetch.mockImplementation(async (path: string) => {
      if (path.startsWith('/sales/outbox')) {
        return json({
          groups: [],
          counts: { ready: 9, held: 2, blocked: 1 },
          kpis: { waiting: 12, sentToday: 0, totalCap: 0, repliesToday: 0 },
        });
      }
      if (path.startsWith('/sales/replies')) {
        return json([{ id: 'r1', kind: 'NEW' }]);
      }
      return json([]);
    });

    render(<SalesNav active="outbox" />, { wrapper });

    const outbox = (await screen.findByText('Outbox')).closest('a')!;
    await waitFor(() => expect(outbox.textContent).toContain('12'));
    expect(outbox.getAttribute('href')).toBe('/sales/outbox');
    const replies = screen.getByText('Replies').closest('a')!;
    await waitFor(() => expect(replies.textContent).toContain('1'));
  });

  it('mobile sequences shows the set up on a computer note', () => {
    mobile.value = true;
    fetch.mockImplementation(async (path: string) =>
      json(
        path.startsWith('/sales/outbox')
          ? {
              groups: [],
              counts: { ready: 0, held: 0, blocked: 0 },
              kpis: { waiting: 0, sentToday: 0, totalCap: 0, repliesToday: 0 },
            }
          : []
      )
    );

    render(<SequencesList />, { wrapper });

    expect(
      screen.getByText('Mailboxes and sequences are set up on a computer.')
    ).toBeTruthy();
  });

  it('useOutbox revalidates after approve', async () => {
    let waiting = 3;
    fetch.mockImplementation(async (_path: string, init?: any) => {
      if (init?.method === 'POST') {
        waiting = 2;
        return json({ approved: ['m1'], blocked: [], skipped: [] });
      }
      return json({
        groups: [],
        counts: { ready: waiting, held: 0, blocked: 0 },
        kpis: { waiting, sentToday: 0, totalCap: 0, repliesToday: 0 },
      });
    });

    const { result } = renderHook(
      () => ({ outbox: useOutbox({}), actions: useSalesActions() }),
      { wrapper }
    );
    await waitFor(() =>
      expect(result.current.outbox.data?.kpis.waiting).toBe(3)
    );

    await act(async () => {
      await result.current.actions.approve(['m1']);
    });

    await waitFor(() =>
      expect(result.current.outbox.data?.kpis.waiting).toBe(2)
    );
    expect(fetch).toHaveBeenCalledWith('/sales/outbox/approve', {
      method: 'POST',
      body: JSON.stringify({ ids: ['m1'] }),
    });
  });
});
