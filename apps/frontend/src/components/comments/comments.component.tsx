'use client';

import React, { FC, useState } from 'react';
import Link from 'next/link';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { Switch } from '@gitroom/frontend/components/ui/switch.component';
import { PlatformIcon } from '@gitroom/frontend/components/ui/platform.icon.component';
import { CommentRow } from '@gitroom/frontend/components/comments/comment.row';
import {
  CommentFilters,
  CommentMonitorChannel,
  useCommentActions,
  useCommentMonitors,
  useComments,
} from '@gitroom/frontend/components/comments/comments.hooks';

const selectClass =
  'rounded-[8px] border border-newBorder bg-newBgColorInner px-[12px] h-[36px] text-[14px] text-newTextColor outline-none';

// The platforms that collect comments, to tell apart two channels with the
// same name where no icon can be shown (a filter option, a switch's label)
const platformNames: Record<string, string> = {
  instagram: 'Instagram',
  'instagram-standalone': 'Instagram',
  youtube: 'YouTube',
};

const channelLabel = (channel: CommentMonitorChannel) =>
  platformNames[channel.providerIdentifier]
    ? `${channel.name} · ${platformNames[channel.providerIdentifier]}`
    : channel.name;

const STATUSES = [
  'NEW',
  'PENDING',
  'REPLYING',
  'REPLIED',
  'SKIPPED',
  'FAILED',
] as const;

const CommentsPageRows: FC<{
  filters: CommentFilters;
  page: number;
  last: boolean;
  ownAiKey: boolean;
  onMore: () => void;
}> = ({ filters, page, last, ownAiKey, onMore }) => {
  const t = useT();
  const { data } = useComments(filters, page);
  if (!data) {
    return null;
  }
  return (
    <>
      {data.comments.map((comment) => (
        <CommentRow key={comment.id} comment={comment} ownAiKey={ownAiKey} />
      ))}
      {last && data.comments.length === 0 && page === 0 && (
        <div className="p-[24px] text-center text-[14px] text-newTextColor/60">
          {t('comments_empty', 'No comments yet.')}
        </div>
      )}
      {last && data.hasMore && (
        <div className="flex justify-center p-[16px]">
          <Button secondary={true} className="rounded-[8px]" onClick={onMore}>
            {t('comments_load_more', 'Load more')}
          </Button>
        </div>
      )}
    </>
  );
};

export const CommentsComponent: FC = () => {
  const t = useT();
  const toaster = useToaster();
  const user = useUser();
  const { data: monitors } = useCommentMonitors();
  const actions = useCommentActions();
  const [filters, setFilters] = useState<CommentFilters>({});
  const [pages, setPages] = useState(1);
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';

  const statusLabels: Record<string, string> = {
    NEW: t('comments_filter_new', 'New'),
    PENDING: t('comments_filter_pending', 'Waiting'),
    REPLYING: t('comments_filter_replying', 'Sending the reply'),
    REPLIED: t('comments_filter_replied', 'Replied'),
    SKIPPED: t('comments_filter_skipped', 'Skipped'),
    FAILED: t('comments_filter_failed', 'Failed'),
  };

  const pauseLabels: Record<string, string> = {
    disabled: t('comments_pause_disabled', 'Channel disabled'),
    refresh_needed: t(
      'comments_pause_refresh_needed',
      'Reconnect the channel to continue'
    ),
    in_between_steps: t(
      'comments_pause_in_between_steps',
      'Channel setup is not finished'
    ),
    daily_limit: t('comments_pause_daily_limit', 'Daily limit reached'),
    error: t(
      'comments_pause_error',
      'Could not read the comments, trying again'
    ),
  };

  const changeFilters = (next: CommentFilters) => {
    setFilters(next);
    setPages(1);
  };

  const toggle = async (integrationId: string, enabled: boolean) => {
    try {
      const result = await actions.setMonitor(integrationId, enabled);
      if (result.ok) {
        return;
      }
      const messages: Record<number, string> = {
        400: t(
          'comments_monitor_unsupported',
          'This channel does not support comments.'
        ),
        403: t(
          'comments_monitor_forbidden',
          'Only admins can change the monitoring.'
        ),
        404: t('comments_monitor_not_found', 'Channel not found.'),
        503: t(
          'comments_monitor_unavailable',
          'Comments are not available right now.'
        ),
      };
      toaster.show(
        messages[result.status] ||
          t('comments_action_failed', 'The action could not be completed.'),
        'warning'
      );
    } catch (err) {
      toaster.show(
        t('comments_action_failed', 'The action could not be completed.'),
        'warning'
      );
    }
  };

  return (
    <div className="bg-newBgColorInner flex-1 flex flex-col rounded-[12px] border border-newBorder">
      <div className="flex flex-col gap-[12px] border-b border-newBorder p-[16px]">
        <div className="flex flex-wrap items-center justify-between gap-[12px]">
          <h1 className="text-[20px] font-[600] text-newTextColor">
            {t('comments', 'Comments')}
          </h1>
          <div className="flex flex-wrap items-center gap-[16px]">
            {(monitors?.channels ?? []).map((channel) => (
              <div
                key={channel.integrationId}
                className="flex items-center gap-[8px] text-[14px] text-newTextColor"
              >
                <PlatformIcon
                  identifier={channel.providerIdentifier}
                  size={16}
                  channel=""
                  iconClassName="rounded-[4px]"
                />
                <span>{channel.name}</span>
                <Switch
                  checked={channel.enabled}
                  label={channelLabel(channel)}
                  disabled={!isAdmin}
                  onChange={(value) => toggle(channel.integrationId, value)}
                />
                {channel.enabled && channel.pausedReason && (
                  <span className="text-[12px] text-yellow-500">
                    {pauseLabels[channel.pausedReason] ?? channel.pausedReason}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
        {monitors && !monitors.autoReply && (
          <Link
            href="/brand?tab=comment-replies"
            className="text-[13px] text-yellow-500 underline"
          >
            {t(
              'comments_auto_reply_off',
              'Automatic replies are off in the Brand Hub'
            )}
          </Link>
        )}
        <div className="flex flex-wrap gap-[8px]">
          <select
            aria-label={t('comments_filter_channel', 'Channel')}
            className={selectClass}
            value={filters.integrationId ?? ''}
            onChange={(e) =>
              changeFilters({
                ...filters,
                integrationId: e.target.value || undefined,
              })
            }
          >
            <option value="">
              {t('comments_all_channels', 'All channels')}
            </option>
            {(monitors?.channels ?? []).map((channel) => (
              <option key={channel.integrationId} value={channel.integrationId}>
                {channelLabel(channel)}
              </option>
            ))}
          </select>
          <select
            aria-label={t('comments_filter_status', 'Status')}
            className={selectClass}
            value={filters.status ?? ''}
            onChange={(e) =>
              changeFilters({ ...filters, status: e.target.value || undefined })
            }
          >
            <option value="">
              {t('comments_all_statuses', 'All statuses')}
            </option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusLabels[status]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-col">
        {Array.from({ length: pages }, (_, page) => (
          <CommentsPageRows
            key={page}
            filters={filters}
            page={page}
            last={page === pages - 1}
            ownAiKey={!!monitors?.ownAiKey}
            onMore={() => setPages(pages + 1)}
          />
        ))}
      </div>
    </div>
  );
};
