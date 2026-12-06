// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const fetch = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetch,
}));

import { useSalesActions } from '@gitroom/frontend/components/sales/sales.hooks';

describe('useSalesActions', () => {
  it('a 2xx with an empty body resolves ok', async () => {
    fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected end of JSON input');
      },
    });
    const { result } = renderHook(() => useSalesActions());
    expect(await result.current.deleteCompany('c1')).toEqual({
      ok: true,
      data: undefined,
    });
  });

  it('an HTTP failure keeps its status and body', async () => {
    fetch.mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ message: 'moved' }),
    });
    const { result } = renderHook(() => useSalesActions());
    expect(
      await result.current.moveStage('d1', { from: 'NEW', to: 'REPLIED' })
    ).toEqual({
      ok: false,
      status: 409,
      body: { message: 'moved' },
    });
  });
});
