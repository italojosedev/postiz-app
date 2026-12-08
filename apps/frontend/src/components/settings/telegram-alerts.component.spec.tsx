// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { SWRConfig } from 'swr';

const fetch = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetch,
}));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

import TelegramAlertsComponent from '@gitroom/frontend/components/settings/telegram-alerts.component';

const answer = (data: any, ok = true, status = 200) => ({
  ok,
  status,
  json: async () => data,
});

const status = (over: any = {}) => ({
  enabled: true,
  linked: false,
  name: null,
  ...over,
});

const renderIt = () =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <TelegramAlertsComponent />
    </SWRConfig>
  );

afterEach(() => {
  cleanup();
  fetch.mockReset();
  toast.mockReset();
  vi.restoreAllMocks();
});

describe('TelegramAlertsComponent', () => {
  it('hidden when the bot is not configured', async () => {
    fetch.mockResolvedValue(answer(status({ enabled: false })));
    const { container } = renderIt();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/ads/telegram'));
    expect(container.textContent).toBe('');
  });

  it('connect opens the bot link and waits', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    fetch.mockImplementation(async (_url: string, init?: any) =>
      init?.method === 'POST'
        ? answer({ url: 'https://t.me/bot?start=abc' })
        : answer(status())
    );
    renderIt();
    fireEvent.click(await screen.findByText('Connect Telegram'));

    await waitFor(() =>
      expect(open).toHaveBeenCalledWith('https://t.me/bot?start=abc', '_blank')
    );
    expect(fetch).toHaveBeenCalledWith('/ads/telegram/link', {
      method: 'POST',
    });
    expect(
      await screen.findByText(
        'Open Telegram and press Start. The link works for 15 minutes.'
      )
    ).toBeTruthy();
  });

  it('shows the linked name', async () => {
    fetch.mockResolvedValue(answer(status({ linked: true, name: 'Ana' })));
    renderIt();
    expect(await screen.findByText('Connected as Ana')).toBeTruthy();
    expect(screen.getByText('Disconnect')).toBeTruthy();
  });

  it('disconnect unlinks', async () => {
    let linked = true;
    fetch.mockImplementation(async (_url: string, init?: any) => {
      if (init?.method === 'DELETE') {
        linked = false;
        return answer({ ok: true });
      }
      return answer(status({ linked, name: linked ? 'Ana' : null }));
    });
    renderIt();
    fireEvent.click(await screen.findByText('Disconnect'));

    expect(await screen.findByText('Connect Telegram')).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith('/ads/telegram', { method: 'DELETE' });
  });

  it('a failed link shows an error and does not wait', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    fetch.mockImplementation(async (_url: string, init?: any) =>
      init?.method === 'POST'
        ? answer({ reason: 'DISABLED' }, false, 400)
        : answer(status())
    );
    renderIt();
    fireEvent.click(await screen.findByText('Connect Telegram'));

    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByText(/press Start/)).toBeNull();
  });
});
