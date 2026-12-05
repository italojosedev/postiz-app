// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const fetch = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetch,
}));

import { useAdActions } from '@gitroom/frontend/components/ads/ads.hooks';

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
});
