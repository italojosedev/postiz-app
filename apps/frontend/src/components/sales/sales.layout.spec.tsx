// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => false,
}));
vi.mock('next/link', () => ({
  default: ({ children, href }: any) => <a href={href}>{children}</a>,
}));

import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';

describe('SalesLayout', () => {
  afterEach(cleanup);

  it('leaves SalesDisabled as soon as Sales is turned on', async () => {
    let on = false;
    fetch.mockImplementation(async (path: string, init?: any) => {
      if (init?.method === 'PUT') {
        on = true;
        return { ok: true, status: 200, json: async () => ({ id: 'o1' }) };
      }
      return path === '/sales/settings' && !on
        ? { ok: false, status: 403, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({}) };
    });

    render(
      <SWRConfig
        value={{
          provider: () => new Map(),
          dedupingInterval: 0,
          shouldRetryOnError: false,
        }}
      >
        <SalesLayout active="pipeline">
          <span>the screen</span>
        </SalesLayout>
      </SWRConfig>
    );

    fireEvent.click(await screen.findByText('Turn on Sales'));
    expect(await screen.findByText('the screen')).toBeTruthy();
    expect(screen.queryByText('Turn on Sales')).toBeNull();
  });
});
