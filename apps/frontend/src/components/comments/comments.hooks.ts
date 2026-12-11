'use client';

import { useCallback } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

export interface CommentMonitorChannel {
  integrationId: string;
  name: string;
  picture: string | null;
  providerIdentifier: string;
  enabled: boolean;
  pausedReason: string | null;
}

export interface CommentMonitors {
  channels: CommentMonitorChannel[];
  autoReply: boolean;
  ownAiKey: boolean;
}

export const useCommentMonitors = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/comments/monitors')).json();
  }, []);
  return useSWR<CommentMonitors>('comments-monitors', load);
};

export type CommentStatus =
  | 'NEW'
  | 'PENDING'
  | 'REPLYING'
  | 'REPLIED'
  | 'SKIPPED'
  | 'FAILED';

export interface CommentView {
  id: string;
  integrationId: string;
  providerIdentifier: string;
  channelName: string;
  postUrl: string | null;
  authorHandle: string;
  authorName: string | null;
  text: string;
  commentedAt: string;
  status: CommentStatus;
  reason: string | null;
  detail: string | null;
  tone: string | null;
  replyText: string | null;
  repliedVia: 'AUTO' | 'APP' | 'MCP' | null;
  repliedBy: string | null;
  repliedAt: string | null;
  updatedAt: string;
}

export interface CommentsPage {
  comments: CommentView[];
  hasMore: boolean;
}

export interface CommentFilters {
  integrationId?: string;
  status?: string;
}

export type SuggestError =
  | 'no_ai_key'
  | 'blocked_handle'
  | 'no_reply'
  | 'invalid_reply'
  | 'ai_error';

export interface ActionResult<T = CommentView> {
  ok: boolean;
  status: number;
  data?: T;
  message?: string;
}

export const useComments = (filters: CommentFilters, page: number) => {
  const fetch = useFetch();
  const params = new URLSearchParams();
  if (filters.integrationId) {
    params.set('integrationId', filters.integrationId);
  }
  if (filters.status) {
    params.set('status', filters.status);
  }
  params.set('page', String(page));
  const query = params.toString();
  const load = useCallback(async () => {
    return (await fetch(`/comments?${query}`)).json();
  }, [query]);
  return useSWR<CommentsPage>(`comments-list-${query}`, load);
};

export const useCommentActions = () => {
  const fetch = useFetch();
  const { mutate } = useSWRConfig();

  const refresh = useCallback(
    () =>
      mutate((key) => typeof key === 'string' && key.startsWith('comments-')),
    [mutate]
  );

  const call = useCallback(
    async <T = CommentView>(
      path: string,
      method: string,
      body?: unknown
    ): Promise<ActionResult<T>> => {
      const response = await fetch(path, {
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const json = await response.json().catch(() => undefined);
      // a failed refresh never turns the action into a failure: the list
      // catches up on its next revalidation
      try {
        await refresh();
      } catch (err) {}
      if (!response.ok) {
        const message = json?.message;
        return {
          ok: false,
          status: response.status,
          message: Array.isArray(message) ? message.join(' ') : message,
        };
      }
      return { ok: true, status: response.status, data: json as T };
    },
    [fetch, refresh]
  );

  return {
    reply: (id: string, text: string) =>
      call(`/comments/${id}/reply`, 'POST', { text }),
    ignore: (id: string) => call(`/comments/${id}/ignore`, 'POST'),
    retry: (id: string) => call(`/comments/${id}/retry`, 'POST'),
    resolve: (id: string, status: 'REPLIED' | 'FAILED') =>
      call(`/comments/${id}/resolve`, 'POST', { status }),
    suggest: (id: string) =>
      call<{ text?: string; error?: SuggestError }>(
        `/comments/${id}/suggest`,
        'POST'
      ),
    setMonitor: (integrationId: string, enabled: boolean) =>
      call<unknown>(`/comments/monitors/${integrationId}`, 'PUT', {
        enabled,
      }),
  };
};
