// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

const fetch = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetch,
}));

import { UnsubscribePage } from '@gitroom/frontend/components/sales/unsubscribe.page';

describe('UnsubscribePage', () => {
  afterEach(() => {
    cleanup();
    fetch.mockReset();
  });

  it('the unsubscribe page posts only after the button', async () => {
    fetch.mockImplementation(async (_url: string, options?: any) => ({
      ok: true,
      json: async () =>
        options?.method === 'POST' ? { ok: true } : { sender: 'Acme Co' },
    }));

    render(<UnsubscribePage id="m-1" />);

    expect(
      await screen.findByText('Stop receiving e-mails from Acme Co?')
    ).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/public/sales/u/m-1');
    expect(
      fetch.mock.calls.some(([, options]) => options?.method === 'POST')
    ).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }));

    expect(
      await screen.findByText(
        'Done. You will not receive e-mails from Acme Co again.'
      )
    ).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith('/public/sales/u/m-1', {
      method: 'POST',
    });
    expect(screen.queryByRole('button', { name: 'Unsubscribe' })).toBeNull();
  });
});
