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

const ID = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b';
const MISSING =
  'This link is not valid or could not be processed. Try again later.';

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

    render(<UnsubscribePage id={ID} />);

    expect(
      await screen.findByText('Stop receiving e-mails from Acme Co?')
    ).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(`/public/sales/u/${ID}`);
    expect(
      fetch.mock.calls.some(([, options]) => options?.method === 'POST')
    ).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }));

    expect(
      await screen.findByText(
        'Done. You will not receive e-mails from Acme Co again.'
      )
    ).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith(`/public/sales/u/${ID}`, {
      method: 'POST',
    });
    expect(screen.queryByRole('button', { name: 'Unsubscribe' })).toBeNull();
  });

  it('a link that is not found shows the not valid text and no button', async () => {
    fetch.mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });

    render(<UnsubscribePage id="4a3b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b" />);

    expect(await screen.findByText(MISSING)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Unsubscribe' })).toBeNull();
  });

  it('an id that is not a UUID asks nothing', () => {
    render(<UnsubscribePage id="../x" />);

    expect(screen.getByText(MISSING)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
});
