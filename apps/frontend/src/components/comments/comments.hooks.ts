'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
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
