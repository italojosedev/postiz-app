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
  updatedAt: new Date().toISOString(),
  ...over,
});

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60 * 1000).toISOString();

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
      comment({
        id: 'c',
        authorHandle: 'ana',
        status: 'SKIPPED',
        reason: 'tone',
        tone: 'positive',
      }),
      comment({ id: 'd', authorHandle: 'bia', reason: 'too_old' }),
    ]);
    render(<CommentsComponent />);
    expect(screen.getByText('@maria')).toBeTruthy();
    expect(screen.getByText('Replied by the AI')).toBeTruthy();
    expect(screen.getByText('Skipped: offensive tone')).toBeTruthy();
    // a tone that cannot be skipped has no label: the generic text, never the code
    expect(screen.getByText('Skipped by tone')).toBeTruthy();
    expect(
      screen.getByText('Waiting: too old for an automatic reply')
    ).toBeTruthy();
  });

  it('a channel paused by an error says so', () => {
    state.monitors.channels[0].pausedReason = 'error';
    render(<CommentsComponent />);
    expect(
      screen.getByText('Could not read the comments, trying again')
    ).toBeTruthy();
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

  it('a reply the platform refused shows a translated toast, not the server message', async () => {
    setPage([comment({ status: 'FAILED', reason: 'network_error' })]);
    state.fetch = vi.fn(async () =>
      jsonResponse(502, { message: 'The account is missing some permissions' })
    );
    render(<CommentsComponent />);
    await act(async () => {
      fireEvent.click(button('Retry'));
    });
    expect(state.toast).toHaveBeenCalledWith(
      'The reply could not be sent',
      'warning'
    );
  });

  it('any other failure shows the generic toast', async () => {
    state.fetch = vi.fn(async () =>
      jsonResponse(400, { message: ['text must be shorter'] })
    );
    render(<CommentsComponent />);
    await act(async () => {
      fireEvent.click(button('Ignore'));
    });
    expect(state.toast).toHaveBeenCalledWith(
      'The action could not be completed.',
      'warning'
    );
  });

  it('a failed reply says why', () => {
    setPage([
      comment({ id: 'a', status: 'FAILED', reason: 'refresh_needed' }),
      comment({
        id: 'b',
        authorHandle: 'joao',
        status: 'FAILED',
        reason: 'comment_not_found',
      }),
    ]);
    render(<CommentsComponent />);
    expect(
      screen.getByText('Failed: the channel needs to be reconnected')
    ).toBeTruthy();
    expect(
      screen.getByText('Failed: the comment was deleted or can not be answered')
    ).toBeTruthy();
  });

  it('every channel shows its platform', () => {
    state.monitors.channels.push({
      integrationId: 'i2',
      name: 'Marca',
      picture: null,
      providerIdentifier: 'youtube',
      enabled: false,
      pausedReason: null,
    });
    render(<CommentsComponent />);
    // the switches and the filter tell apart two channels with the same name
    expect(screen.getByRole('switch', { name: 'Marca · Instagram' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Marca · YouTube' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Marca · YouTube' })).toBeTruthy();
    // the monitor of each channel and the row of the comment
    expect(screen.getAllByAltText('instagram')).toHaveLength(2);
    expect(screen.getAllByAltText('youtube')).toHaveLength(1);
  });

  it('a REPLYING row being sent shows no buttons', () => {
    setPage([comment({ status: 'REPLYING', updatedAt: minutesAgo(9) })]);
    render(<CommentsComponent />);
    expect(screen.getByText('Sending…')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('a stuck REPLYING row offers mark replied/failed', async () => {
    setPage([comment({ status: 'REPLYING', updatedAt: minutesAgo(11) })]);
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

  it('a failed row offers retry, reply and ignore', async () => {
    setPage([comment({ status: 'FAILED', reason: 'network_error' })]);
    render(<CommentsComponent />);
    expect(button('Retry')).toBeTruthy();
    expect(button('Reply')).toBeTruthy();
    await act(async () => {
      fireEvent.click(button('Ignore'));
    });
    expect(state.fetch).toHaveBeenCalledWith('/comments/c1/ignore', {
      method: 'POST',
    });
  });

  it('the reply box closes when the comment gets answered meanwhile', () => {
    const { rerender } = render(<CommentsComponent />);
    fireEvent.click(button('Reply'));
    expect(screen.getByLabelText('Reply')).toBeTruthy();

    setPage([
      comment({ status: 'REPLIED', repliedVia: 'AUTO', replyText: 'Oi!' }),
    ]);
    rerender(<CommentsComponent />);

    expect(screen.queryByLabelText('Reply')).toBeNull();
    expect(screen.getByText('↳ Oi!')).toBeTruthy();
  });

  it('a failed refresh does not turn a sent reply into a failure', async () => {
    state.mutate = vi.fn(async () => {
      throw new Error('offline');
    });
    render(<CommentsComponent />);
    fireEvent.click(button('Reply'));
    fireEvent.change(screen.getByLabelText('Reply'), {
      target: { value: 'Oi Maria!' },
    });
    await act(async () => {
      fireEvent.click(button('Send reply'));
    });
    expect(state.mutate).toHaveBeenCalled();
    expect(state.toast).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Reply')).toBeNull();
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
