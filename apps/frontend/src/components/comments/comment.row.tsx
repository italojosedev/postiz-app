'use client';

import React, { FC, useState } from 'react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { PlatformIcon } from '@gitroom/frontend/components/ui/platform.icon.component';
import {
  CommentView,
  SuggestError,
  useCommentActions,
} from '@gitroom/frontend/components/comments/comments.hooks';

dayjs.extend(relativeTime);

const MAX_REPLY_LENGTH = 2200;
// Before this a reply may still be on its way, and the server refuses to
// settle it
const REPLYING_STUCK_MINUTES = 10;

const useReasonLabels = (): Record<string, string> => {
  const t = useT();
  return {
    own_comment: t('comments_reason_own_comment', 'it is your own comment'),
    blocked_handle: t('comments_reason_blocked_handle', 'blocked handle'),
    auto_reply_off: t(
      'comments_reason_auto_reply_off',
      'automatic replies are off'
    ),
    no_text: t('comments_reason_no_text', 'the comment has no text'),
    no_ai_key: t('comments_reason_no_ai_key', 'no AI key'),
    limit_reached: t('comments_reason_limit_reached', 'reply limit reached'),
    out_of_scope: t('comments_reason_out_of_scope', 'outside the reply scope'),
    no_reply: t('comments_reason_no_reply', 'the AI did not reply'),
    invalid_reply: t(
      'comments_reason_invalid_reply',
      'the AI reply was not valid'
    ),
    ignored: t('comments_reason_ignored', 'ignored'),
    refresh_needed: t(
      'comments_reason_refresh_needed',
      'the channel needs to be reconnected'
    ),
    comment_not_found: t(
      'comments_reason_comment_not_found',
      'the comment was deleted or can not be answered'
    ),
    network_error: t('comments_reason_network_error', 'network error'),
    ai_error: t('comments_reason_ai_error', 'AI error'),
    too_old: t('comments_reason_too_old', 'too old for an automatic reply'),
  };
};

// The reason of a comment skipped for one of the tones a brand can skip
const useToneReasons = (): Record<string, string> => {
  const t = useT();
  return {
    complaint: t('comments_reason_tone_complaint', 'complaint'),
    offensive: t('comments_reason_tone_offensive', 'offensive tone'),
    spam: t('comments_reason_tone_spam', 'spam'),
    sarcasm: t('comments_reason_tone_sarcasm', 'sarcasm'),
    sensitive: t('comments_reason_tone_sensitive', 'sensitive subject'),
  };
};

const useSuggestErrors = (): Record<SuggestError, string> => {
  const t = useT();
  return {
    no_ai_key: t(
      'comments_suggest_no_ai_key',
      'Add your own OpenAI key in the settings to use suggestions.'
    ),
    blocked_handle: t(
      'comments_suggest_blocked_handle',
      'This handle is blocked in the Brand Hub, so the AI will not reply to it.'
    ),
    no_reply: t(
      'comments_suggest_no_reply',
      'The AI chose not to reply to this comment.'
    ),
    invalid_reply: t(
      'comments_suggest_invalid_reply',
      'The AI wrote a reply that cannot be used. Try again.'
    ),
    ai_error: t(
      'comments_suggest_ai_error',
      'The AI could not write a reply now. Try again.'
    ),
  };
};

export const CommentRow: FC<{ comment: CommentView; ownAiKey: boolean }> = ({
  comment,
  ownAiKey,
}) => {
  const t = useT();
  const toaster = useToaster();
  const actions = useCommentActions();
  const reasons = useReasonLabels();
  const toneReasons = useToneReasons();
  const suggestErrors = useSuggestErrors();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(comment.replyText ?? '');
  const [busy, setBusy] = useState(false);

  const reasonLabel = () => {
    if (comment.reason === 'tone') {
      return toneReasons[comment.tone ?? ''] ?? '';
    }
    return comment.reason ? reasons[comment.reason] ?? comment.reason : '';
  };

  const statusLabel = () => {
    switch (comment.status) {
      case 'REPLIED':
        if (comment.repliedVia === 'AUTO') {
          return t('comments_status_replied_auto', 'Replied by the AI');
        }
        if (comment.repliedVia === 'MCP') {
          return t('comments_status_replied_mcp', 'Replied through the MCP');
        }
        return comment.repliedBy
          ? t('comments_status_replied_by', 'Replied by {{name}}', {
              name: comment.repliedBy,
            })
          : t('comments_status_replied', 'Replied');
      case 'SKIPPED':
        // a tone the brand cannot skip has no reason text of its own
        if (comment.reason === 'tone' && !toneReasons[comment.tone ?? '']) {
          return t('comments_status_skipped_tone', 'Skipped by tone');
        }
        return t('comments_status_skipped', 'Skipped: {{reason}}', {
          reason: reasonLabel(),
        });
      case 'FAILED':
        return comment.reason
          ? t('comments_status_failed_reason', 'Failed: {{reason}}', {
              reason: reasonLabel(),
            })
          : t('comments_status_failed', 'Failed');
      case 'REPLYING':
        return t('comments_status_replying', 'Sending the reply');
      default:
        return comment.reason
          ? t('comments_status_waiting_reason', 'Waiting: {{reason}}', {
              reason: reasonLabel(),
            })
          : t('comments_status_waiting', 'Waiting');
    }
  };

  const run = async (
    fn: () => Promise<{ ok: boolean; status: number }>
  ) => {
    setBusy(true);
    try {
      const result = await fn();
      if (result.ok) {
        setOpen(false);
        return;
      }
      // The server's message is in English: the reason of the comment, shown
      // on its row, says why it failed
      toaster.show(
        result.status === 409
          ? t('comments_already_answered', 'This comment was just answered')
          : result.status === 502
          ? t('comments_reply_failed', 'The reply could not be sent')
          : t('comments_action_failed', 'The action could not be completed.'),
        'warning'
      );
    } catch (err) {
      toaster.show(
        t('comments_action_failed', 'The action could not be completed.'),
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const suggest = async () => {
    setBusy(true);
    try {
      const result = await actions.suggest(comment.id);
      if (result.ok && result.data?.text) {
        setText(result.data.text);
        setOpen(true);
        return;
      }
      const error = result.data?.error;
      toaster.show(
        (error && suggestErrors[error]) ||
          t('comments_action_failed', 'The action could not be completed.'),
        'warning'
      );
    } catch (err) {
      toaster.show(
        t('comments_action_failed', 'The action could not be completed.'),
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const status = comment.status;
  const canReply = status !== 'REPLIED' && status !== 'REPLYING';
  const canSuggest = status !== 'FAILED' && canReply;
  const canIgnore =
    status === 'NEW' || status === 'PENDING' || status === 'FAILED';
  // an answer that lands meanwhile closes the reply box
  const editing = open && canReply;
  const stuck =
    status === 'REPLYING' &&
    dayjs(comment.updatedAt).isBefore(
      dayjs().subtract(REPLYING_STUCK_MINUTES, 'minute')
    );

  return (
    <div className="flex flex-col gap-[8px] border-b border-newBorder px-[16px] py-[12px]">
      <div className="flex items-start justify-between gap-[12px]">
        <div className="flex flex-col gap-[2px] min-w-0">
          <div className="text-[13px] text-newTextColor/60 flex flex-wrap gap-x-[6px]">
            <span className="font-[600] text-newTextColor">
              @{comment.authorHandle}
            </span>
            <span className="flex items-center gap-[4px]">
              ·
              <PlatformIcon
                identifier={comment.providerIdentifier}
                size={16}
                channel=""
                iconClassName="rounded-[4px]"
              />
              {comment.channelName}
            </span>
            <span>· {dayjs(comment.commentedAt).fromNow()}</span>
            {comment.postUrl && (
              <a
                href={comment.postUrl}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                {t('comments_open_post', 'Open post')}
              </a>
            )}
          </div>
          <div className="text-[14px] text-newTextColor whitespace-pre-wrap break-words">
            {comment.text}
          </div>
        </div>
        <div className="shrink-0 text-[13px] text-newTextColor/80">
          {statusLabel()}
        </div>
      </div>
      {comment.replyText && !editing && (
        <div className="ps-[12px] text-[13px] text-newTextColor/80 whitespace-pre-wrap break-words">
          ↳ {comment.replyText}
        </div>
      )}
      {editing && (
        <div className="flex flex-col gap-[8px]">
          <textarea
            aria-label={t('comments_reply', 'Reply')}
            className="w-full rounded-[8px] border border-newBorder bg-newBgColorInner px-[12px] py-[8px] text-[14px] text-newTextColor outline-none resize-y"
            rows={3}
            maxLength={MAX_REPLY_LENGTH}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="flex justify-end gap-[8px]">
            <Button
              secondary={true}
              className="rounded-[8px]"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {t('comments_cancel', 'Cancel')}
            </Button>
            <Button
              className="rounded-[8px]"
              disabled={busy || !text.trim()}
              onClick={() => run(() => actions.reply(comment.id, text))}
            >
              {t('comments_send_reply', 'Send reply')}
            </Button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-[8px]">
        {status === 'FAILED' && (
          <Button
            className="rounded-[8px]"
            disabled={busy}
            onClick={() => run(() => actions.retry(comment.id))}
          >
            {t('comments_retry', 'Retry')}
          </Button>
        )}
        {canReply && (
          <Button
            secondary={true}
            className="rounded-[8px]"
            disabled={busy}
            onClick={() => setOpen(true)}
          >
            {t('comments_reply', 'Reply')}
          </Button>
        )}
        {canSuggest && (
          <span
            title={
              ownAiKey
                ? undefined
                : t(
                    'comments_suggest_needs_key',
                    'Suggestions need your own OpenAI key.'
                  )
            }
          >
            <Button
              secondary={true}
              className="rounded-[8px]"
              disabled={busy || !ownAiKey}
              onClick={suggest}
            >
              {t('comments_suggest', 'Suggest with AI')}
            </Button>
          </span>
        )}
        {canIgnore && (
          <Button
            secondary={true}
            className="rounded-[8px]"
            disabled={busy}
            onClick={() => run(() => actions.ignore(comment.id))}
          >
            {t('comments_ignore', 'Ignore')}
          </Button>
        )}
        {status === 'REPLYING' && !stuck && (
          <span className="text-[13px] text-newTextColor/60">
            {t('comments_sending', 'Sending…')}
          </span>
        )}
        {stuck && (
          <>
            <Button
              secondary={true}
              className="rounded-[8px]"
              disabled={busy}
              onClick={() => run(() => actions.resolve(comment.id, 'REPLIED'))}
            >
              {t('comments_mark_replied', 'Mark replied')}
            </Button>
            <Button
              secondary={true}
              className="rounded-[8px]"
              disabled={busy}
              onClick={() => run(() => actions.resolve(comment.id, 'FAILED'))}
            >
              {t('comments_mark_failed', 'Mark failed')}
            </Button>
          </>
        )}
      </div>
    </div>
  );
};
