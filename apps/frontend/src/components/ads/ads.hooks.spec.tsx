// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';

const fetch = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetch,
}));

import {
  adAccountActions,
  useAdAccounts,
  useAdActions,
  useAdCampaign,
  useAdCampaigns,
  useAdMetrics,
  useAdSummary,
  useAdPlatforms,
  useAdProposal,
} from '@gitroom/frontend/components/ads/ads.hooks';

const answer = (data: any) => ({
  ok: true,
  status: 200,
  json: async () => data,
});

afterEach(() => {
  vi.useRealTimers();
  fetch.mockReset();
});

describe('useAdActions', () => {
  it('a rejected fetch resolves { ok: false, status: 0 }', async () => {
    fetch.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useAdActions());
    expect(await result.current.pause('c1')).toEqual({ ok: false, status: 0 });
  });

  it('an HTTP failure keeps its status and body', async () => {
    fetch.mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ message: 'changed' }),
    });
    const { result } = renderHook(() => useAdActions());
    expect(await result.current.pause('c1')).toEqual({
      ok: false,
      status: 409,
      body: { message: 'changed' },
    });
  });

  it('start posts to the start route', async () => {
    fetch.mockResolvedValue(answer({ ok: false, reason: 'NO_ACCOUNT' }));
    const { result } = renderHook(() => useAdActions());

    expect(await result.current.start('c1')).toEqual({
      ok: true,
      data: { ok: false, reason: 'NO_ACCOUNT' },
    });
    expect(fetch).toHaveBeenCalledWith('/ads/c1/start', { method: 'POST' });
  });

  it('losingMoney posts the choice', async () => {
    fetch.mockResolvedValue(answer({ ok: true }));
    const { result } = renderHook(() => useAdActions());

    expect(await result.current.losingMoney('c1', 'TURN_OFF')).toEqual({
      ok: true,
      data: { ok: true },
    });
    expect(fetch).toHaveBeenCalledWith('/ads/c1/losing-money', {
      method: 'POST',
      body: JSON.stringify({ choice: 'TURN_OFF' }),
    });
  });

  it('the draft actions call their routes', async () => {
    fetch.mockResolvedValue(answer({ id: 'c1' }));
    const { result } = renderHook(() => useAdActions());

    await result.current.draft({ organizationId: 'o1', brief: 'Promote it' });
    await result.current.stopDraft('c1');
    await result.current.retryDraft('c1');
    await result.current.draftAgain('c1', 'Again');

    expect(fetch.mock.calls).toEqual([
      [
        '/ads/draft',
        {
          method: 'POST',
          body: JSON.stringify({ organizationId: 'o1', brief: 'Promote it' }),
        },
      ],
      ['/ads/c1/draft/stop', { method: 'POST' }],
      ['/ads/c1/draft/retry', { method: 'POST' }],
      [
        '/ads/c1/draft/again',
        { method: 'POST', body: JSON.stringify({ brief: 'Again' }) },
      ],
    ]);
  });

  it('the proposal actions call their routes', async () => {
    fetch.mockResolvedValue(answer({ id: 'p1' }));
    const { result } = renderHook(() => useAdActions());
    const body = {
      expectedUpdatedAt: '2026-12-08T19:00:00.000Z',
      dailyBudgetCents: 3000,
      copies: [{ id: 'k1', name: 'Short', text: 'Hi' }],
      assets: [{ mediaId: 'm1' }],
    };

    await result.current.cancelProposal('c1');
    await result.current.discardProposal('c1');
    await result.current.retryProposal('c1');
    await result.current.skipCut('c1');
    await result.current.finishProposal('c1');
    await result.current.editProposal('c1', body);
    await result.current.rewriteProposal('c1', 'Shorter');
    await result.current.approveProposal('c1', '2026-12-08T19:00:00.000Z');

    expect(fetch.mock.calls).toEqual([
      ['/ads/c1/proposal/cancel', { method: 'POST' }],
      ['/ads/c1/proposal/discard', { method: 'POST' }],
      ['/ads/c1/proposal/retry', { method: 'POST' }],
      ['/ads/c1/proposal/skip-cut', { method: 'POST' }],
      ['/ads/c1/proposal/finish', { method: 'POST' }],
      ['/ads/c1/proposal', { method: 'PUT', body: JSON.stringify(body) }],
      [
        '/ads/c1/proposal/rewrite',
        { method: 'POST', body: JSON.stringify({ note: 'Shorter' }) },
      ],
      [
        '/ads/c1/proposal/approve',
        {
          method: 'POST',
          body: JSON.stringify({
            expectedUpdatedAt: '2026-12-08T19:00:00.000Z',
          }),
        },
      ],
    ]);
  });

  it('writeCopy posts the form context and keeps the reason of a failure', async () => {
    const body = {
      organizationId: 'o1',
      name: 'Short',
      rewrite: 'Old text',
      context: { name: 'Plan', otherCopies: ['Other'] },
    };
    fetch.mockResolvedValueOnce(
      answer({
        name: 'Short',
        text: 'New',
        author: 'AI',
        originalAiText: 'New',
      })
    );
    const { result } = renderHook(() => useAdActions());
    expect(await result.current.writeCopy(body)).toEqual({
      ok: true,
      data: { name: 'Short', text: 'New', author: 'AI', originalAiText: 'New' },
    });
    expect(fetch).toHaveBeenCalledWith('/ads/copies/write', {
      method: 'POST',
      body: JSON.stringify(body),
    });

    fetch.mockResolvedValueOnce({
      ok: false,
      status: 504,
      json: async () => ({ reason: 'TIMEOUT' }),
    });
    expect(await result.current.writeCopy(body)).toEqual({
      ok: false,
      status: 504,
      body: { reason: 'TIMEOUT' },
    });
  });
});

describe('useAdMetrics', () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      {children}
    </SWRConfig>
  );

  it('changing the range refetches', async () => {
    fetch.mockResolvedValue(answer({ currency: 'USD', pulledAt: null }));
    const { result, rerender } = renderHook(
      ({ range }: { range: any }) => useAdMetrics('c1', range).data,
      { wrapper, initialProps: { range: '7d' } }
    );
    await waitFor(() => expect(result.current?.currency).toBe('USD'));
    expect(fetch).toHaveBeenCalledWith('/ads/c1/metrics?range=7d');

    rerender({ range: '30d' });
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/ads/c1/metrics?range=30d')
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('a campaign that never ran is not asked', async () => {
    renderHook(() => useAdMetrics(null, '7d'), { wrapper });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('a failed answer is an error, not results', async () => {
    fetch.mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
    const { result } = renderHook(() => useAdMetrics('c1', '7d'), {
      wrapper,
    });
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.data).toBeUndefined();
  });
});

describe('useAdSummary', () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      {children}
    </SWRConfig>
  );

  it('asks the summary of the range and the organizations', async () => {
    fetch.mockResolvedValue(
      answer({ spend: [{ currency: 'USD', cents: 4000 }] })
    );
    const { result } = renderHook(() => useAdSummary(['o1', 'o2'], '30d'), {
      wrapper,
    });
    await waitFor(() =>
      expect(result.current.data?.spend).toEqual([
        { currency: 'USD', cents: 4000 },
      ])
    );
    expect(fetch).toHaveBeenCalledWith('/ads/summary?orgs=o1%2Co2&range=30d');
  });

  it('every organization unchecked is not asked', async () => {
    renderHook(() => useAdSummary([], '7d'), { wrapper });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('the campaign list carries its range', async () => {
    fetch.mockResolvedValue(answer([]));
    const { result } = renderHook(
      () =>
        useAdCampaigns({
          status: 'ALL',
          orgIds: null,
          madeBy: null,
          range: 'month',
        }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.data).toEqual([]));
    expect(fetch).toHaveBeenCalledWith('/ads?range=month');
  });
});

describe('useAdProposal', () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      {children}
    </SWRConfig>
  );

  it('polls every 2 s while WORKING, every 10 s on hold and stops when ready', async () => {
    vi.useFakeTimers();
    fetch
      .mockResolvedValueOnce(answer({ id: 'p1', status: 'WORKING' }))
      .mockResolvedValueOnce(answer({ id: 'p1', status: 'ON_HOLD' }))
      .mockResolvedValueOnce(answer({ id: 'p1', status: 'ON_HOLD' }))
      .mockResolvedValue(answer({ id: 'p1', status: 'READY' }));
    const { result } = renderHook(() => useAdProposal('c1').data, {
      wrapper,
    });

    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(fetch).toHaveBeenCalledWith('/ads/c1/proposal');
    expect(result.current?.status).toBe('WORKING');

    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.current?.status).toBe('ON_HOLD');

    // on hold: not before 10 s
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(fetch).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(fetch).toHaveBeenCalledTimes(3);

    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(result.current?.status).toBe('READY');

    await act(() => vi.advanceTimersByTimeAsync(30000));
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('no open proposal (an empty answer) reads as null', async () => {
    fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected end of JSON input');
      },
    });
    const { result } = renderHook(() => useAdProposal('c1'), { wrapper });
    await waitFor(() => expect(result.current.data).toBeNull());
    expect(result.current.error).toBeUndefined();
  });
});

describe('useAdCampaign', () => {
  it('polls while DRAFTING and stops after', async () => {
    vi.useFakeTimers();
    fetch
      .mockResolvedValueOnce(answer({ id: 'c1', status: 'DRAFTING' }))
      .mockResolvedValueOnce(answer({ id: 'c1', status: 'DRAFTING' }))
      .mockResolvedValue(answer({ id: 'c1', status: 'DRAFT' }));

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        {children}
      </SWRConfig>
    );
    // SWR re-renders only for the fields read while rendering
    const { result } = renderHook(() => useAdCampaign('c1').data, {
      wrapper,
    });

    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(result.current?.status).toBe('DRAFTING');
    expect(fetch).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(fetch).toHaveBeenCalledTimes(2);

    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(result.current?.status).toBe('DRAFT');

    // DRAFT: no more polling
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('polls while a deployment is PENDING on a connected account', async () => {
    vi.useFakeTimers();
    const deployment = (syncStatus: string, status = 'CONNECTED') => ({
      platform: 'META',
      account: { id: 'a1', name: 'Gamelo Ads', status },
      syncStatus,
    });
    fetch
      .mockResolvedValueOnce(
        answer({
          id: 'c1',
          status: 'APPROVED',
          deployments: [deployment('PENDING')],
        })
      )
      .mockResolvedValue(
        answer({
          id: 'c1',
          status: 'ACTIVE',
          deployments: [deployment('SYNCED'), deployment('PENDING', 'EXPIRED')],
        })
      );

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        {children}
      </SWRConfig>
    );
    const { result } = renderHook(() => useAdCampaign('c1').data, {
      wrapper,
    });

    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(result.current?.status).toBe('APPROVED');
    expect(fetch).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(2900));
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.current?.status).toBe('ACTIVE');

    // only a pending deployment on an expired account: no more polling
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('useAdCampaign while turning off', () => {
  it('polls while a paused campaign has a platform still turning off', async () => {
    vi.useFakeTimers();
    const deployment = (syncStatus: string) => ({
      platform: 'META',
      account: { id: 'a1', name: 'Gamelo Ads', status: 'CONNECTED' },
      syncStatus,
    });
    fetch
      .mockResolvedValueOnce(
        answer({
          id: 'c1',
          status: 'PAUSED',
          deployments: [deployment('PENDING')],
        })
      )
      .mockResolvedValue(
        answer({
          id: 'c1',
          status: 'PAUSED',
          deployments: [deployment('FAILED')],
        })
      );

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        {children}
      </SWRConfig>
    );
    const { result } = renderHook(() => useAdCampaign('c1').data, {
      wrapper,
    });

    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.current?.deployments[0].syncStatus).toBe('FAILED');

    // it could not turn off: nothing left to wait for
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('adAccountActions', () => {
  it('calls the ad account routes with the platform slug', async () => {
    fetch.mockResolvedValue(answer({ url: 'https://example.com' }));
    const actions = adAccountActions(fetch);

    await actions.auth('GOOGLE_ADS', 'a1');
    await actions.callback('META', { code: 'c1', state: 's1' });
    await actions.connect({
      state: 's1',
      externalId: 'act_1',
      organizationId: 'o1',
    });
    await actions.disconnect('a1');

    expect(fetch.mock.calls).toEqual([
      [
        '/ads/accounts/google-ads/auth',
        { method: 'POST', body: JSON.stringify({ reconnectId: 'a1' }) },
      ],
      [
        '/ads/accounts/meta/callback',
        { method: 'POST', body: JSON.stringify({ code: 'c1', state: 's1' }) },
      ],
      [
        '/ads/accounts',
        {
          method: 'POST',
          body: JSON.stringify({
            state: 's1',
            externalId: 'act_1',
            organizationId: 'o1',
          }),
        },
      ],
      ['/ads/accounts/a1', { method: 'DELETE' }],
    ]);
  });
});

describe('useAdAccounts and useAdPlatforms', () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      {children}
    </SWRConfig>
  );
  // SWR re-renders only for the fields read while rendering
  const read = ({ data, error }: { data?: unknown; error?: unknown }) => ({
    data,
    error,
  });

  it('a 404 (no organization to admin) reads as no accounts', async () => {
    fetch.mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
    const accounts = renderHook(() => read(useAdAccounts()), { wrapper });
    const platforms = renderHook(() => read(useAdPlatforms()), { wrapper });
    await waitFor(() => expect(accounts.result.current.data).toEqual([]));
    await waitFor(() => expect(platforms.result.current.data).toEqual([]));
    expect(accounts.result.current.error).toBeUndefined();
  });

  it('any other failure is an SWR error', async () => {
    fetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    const accounts = renderHook(() => read(useAdAccounts()), { wrapper });
    const platforms = renderHook(() => read(useAdPlatforms()), { wrapper });
    await waitFor(() => expect(accounts.result.current.error).toBeTruthy());
    await waitFor(() => expect(platforms.result.current.error).toBeTruthy());
    expect(accounts.result.current.data).toBeUndefined();
  });
});
