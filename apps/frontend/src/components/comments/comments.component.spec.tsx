// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

const state = vi.hoisted(() => ({
  monitors: undefined as any,
  pages: {} as Record<string, any>,
  role: 'ADMIN',
  fetch: undefined as any,
  toast: undefined as any,
  mutate: undefined as any,
}));

vi.mock('swr', () => ({
  default: (key: string) => {
    if (key === 'comments-monitors') {
      return { data: state.monitors };
    }
    return { data: state.pages[key] };
  },
  useSWRConfig: () => ({ mutate: state.mutate }),
}));

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => state.fetch,
}));

vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ role: state.role }),
}));

const t = (_key: string, value: string, vars: Record<string, any> = {}) =>
  value.replace(/{{(\w+)}}/g, (_, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: state.toast }),
}));

import { CommentsComponent } from '@gitroom/frontend/components/comments/comments.component';

const jsonResponse = (status: number, body: any) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);

const comment = (over: Record<string, any> = {}) => ({
  id: 'c1',
  integrationId: 'i1',
  providerIdentifier: 'instagram',
  channelName: 'Marca',
  postUrl: null,
  authorHandle: 'maria',
  authorName: null,
  text: 'Qual o preco?',
  commentedAt: new Date().toISOString(),
  status: 'PENDING',
  reason: null,
  detail: null,
  tone: null,
  replyText: null,
  repliedVia: null,
  repliedBy: null,
  repliedAt: null,
  ...over,
});

const setPage = (comments: any[], hasMore = false, page = 0) => {
  state.pages[`comments-list-page=${page}`] = { comments, hasMore };
};

beforeEach(() => {
  state.role = 'ADMIN';
  state.monitors = {
    channels: [
      {
        integrationId: 'i1',
        name: 'Marca',
        picture: null,
        providerIdentifier: 'instagram',
        enabled: true,
        pausedReason: null,
      },
    ],
    autoReply: true,
    ownAiKey: true,
  };
  state.pages = {};
  setPage([comment()]);
  state.fetch = vi.fn(async () => jsonResponse(200, comment()));
  state.toast = vi.fn();
  state.mutate = vi.fn(async () => undefined);
});

afterEach(() => cleanup());

const button = (name: string) =>
  screen.getByText(name).closest('button') as HTMLButtonElement;

describe('CommentsComponent', () => {
  it('lists comments with their status and reason', () => {
    setPage([
      comment({ id: 'a', status: 'REPLIED', repliedVia: 'AUTO' }),
      comment({
        id: 'b',
        authorHandle: 'joao',
        status: 'SKIPPED',
        reason: 'tone',
        tone: 'offensive',
      }),
    ]);
    render(<CommentsComponent />);
    expect(screen.getByText('@maria')).toBeTruthy();
    expect(screen.getByText('Replied by the AI')).toBeTruthy();
    expect(screen.getByText('Skipped: Offensive tone')).toBeTruthy();
  });

  it('only admins can switch a channel', () => {
    state.role = 'USER';
    const { unmount } = render(<CommentsComponent />);
    expect((screen.getByRole('switch') as HTMLButtonElement).disabled).toBe(
      true
    );
    unmount();
    state.role = 'ADMIN';
    render(<CommentsComponent />);
    expect((screen.getByRole('switch') as HTMLButtonElement).disabled).toBe(
      false
    );
  });

  it('switching a channel calls the monitor endpoint', async () => {
    state.fetch = vi.fn(async () => jsonResponse(200, { ok: true }));
    render(<CommentsComponent />);
    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() =>
      expect(state.fetch).toHaveBeenCalledWith('/comments/monitors/i1', {
        method: 'PUT',
        body: JSON.stringify({ enabled: false }),
      })
    );
  });

  it('the warning shows when auto-reply is off', () => {
    state.monitors.autoReply = false;
    render(<CommentsComponent />);
    const link = screen
      .getByText('Automatic replies are off in the Brand Hub')
      .closest('a');
    expect(link?.getAttribute('href')).toBe('/brand?tab=comment-replies');
  });

  it('suggest fills the reply box and sends nothing', async () => {
    state.fetch = vi.fn(async () => jsonResponse(200, { text: 'Oi Maria!' }));
    render(<CommentsComponent />);
    fireEvent.click(button('Suggest with AI'));
    const box = (await screen.findByLabelText('Reply')) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe('Oi Maria!'));
    expect(state.fetch).toHaveBeenCalledTimes(1);
    expect(state.fetch).toHaveBeenCalledWith('/comments/c1/suggest', {
      method: 'POST',
    });
  });

  it('shows a message when the suggestion fails', async () => {
    state.fetch = vi.fn(async () =>
      jsonResponse(200, { error: 'blocked_handle' })
    );
    render(<CommentsComponent />);
    fireEvent.click(button('Suggest with AI'));
    await waitFor(() => expect(state.toast).toHaveBeenCalled());
    expect(state.toast.mock.calls[0][1]).toBe('warning');
  });

  it('sending a reply posts the text and refreshes', async () => {
    render(<CommentsComponent />);
    fireEvent.click(button('Reply'));
    fireEvent.change(screen.getByLabelText('Reply'), {
      target: { value: 'Oi Maria!' },
    });
    await act(async () => {
      fireEvent.click(button('Send reply'));
    });
    expect(state.fetch).toHaveBeenCalledWith('/comments/c1/reply', {
      method: 'POST',
      body: JSON.stringify({ text: 'Oi Maria!' }),
    });
    expect(state.mutate).toHaveBeenCalled();
  });

  it('a 409 shows the already-answered toast', async () => {
    state.fetch = vi.fn(async () =>
      jsonResponse(409, { message: 'already answered' })
    );
    render(<CommentsComponent />);
    fireEvent.click(button('Reply'));
    fireEvent.change(screen.getByLabelText('Reply'), {
      target: { value: 'Oi' },
    });
    await act(async () => {
      fireEvent.click(button('Send reply'));
    });
    expect(state.toast).toHaveBeenCalledWith(
      'This comment was just answered',
      'warning'
    );
    expect(state.mutate).toHaveBeenCalled();
  });

  it('a stuck REPLYING row offers mark replied/failed', async () => {
    setPage([comment({ status: 'REPLYING' })]);
    render(<CommentsComponent />);
    expect(screen.queryByText('Reply')).toBeNull();
    expect(button('Mark failed')).toBeTruthy();
    await act(async () => {
      fireEvent.click(button('Mark replied'));
    });
    expect(state.fetch).toHaveBeenCalledWith('/comments/c1/resolve', {
      method: 'POST',
      body: JSON.stringify({ status: 'REPLIED' }),
    });
  });

  it('a failed row offers retry and reply', () => {
    setPage([comment({ status: 'FAILED', reason: 'network_error' })]);
    render(<CommentsComponent />);
    expect(button('Retry')).toBeTruthy();
    expect(button('Reply')).toBeTruthy();
  });

  it('disables suggest without an own AI key', () => {
    state.monitors.ownAiKey = false;
    render(<CommentsComponent />);
    expect(button('Suggest with AI').disabled).toBe(true);
  });

  it('load more asks for the next page', () => {
    setPage([comment()], true, 0);
    setPage([comment({ id: 'c2', authorHandle: 'ana' })], false, 1);
    render(<CommentsComponent />);
    fireEvent.click(button('Load more'));
    expect(screen.getByText('@ana')).toBeTruthy();
    expect(screen.queryByText('Load more')).toBeNull();
  });
});
