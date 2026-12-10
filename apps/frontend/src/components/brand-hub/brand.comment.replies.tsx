'use client';

import React, { FC, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  useBrandDna,
  useBrandExport,
  useBrandPermissions,
} from '@gitroom/frontend/components/brand-hub/brand-hub.hooks';
import { Switch } from '@gitroom/frontend/components/ui/switch.component';
import { BrandChipsInput } from '@gitroom/frontend/components/brand-hub/brand.chips.input';
import { useCommentMonitors } from '@gitroom/frontend/components/comments/comments.hooks';
import {
  CommentScope,
  CommentTone,
  MAX_BLOCKED_ENTRIES,
  MAX_EMAIL_LENGTH,
  MAX_HANDLE_LENGTH,
  MAX_INSTRUCTIONS_LENGTH,
  normalizeHandle,
  SKIPPABLE_TONES,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';

interface RulesForm {
  autoReply: boolean;
  scope: CommentScope;
  instructionsMd: string;
  blockedHandles: string[];
  blockedEmails: string[];
  skipTones: CommentTone[];
}

const sameList = (a: string[], b: string[]) => a.join('\n') === b.join('\n');
const normalizeEmail = (email: string) => email.trim().toLowerCase();

const textareaClass =
  'w-full rounded-[8px] border border-newBorder bg-newBgColorInner px-[12px] py-[8px] text-[14px] text-newTextColor outline-none resize-y';

const useToneLabels = (): Record<string, string> => {
  const t = useT();
  return {
    complaint: t('brand_comment_tone_complaint', 'Complaint'),
    offensive: t('brand_comment_tone_offensive', 'Offensive'),
    spam: t('brand_comment_tone_spam', 'Spam'),
    sarcasm: t('brand_comment_tone_sarcasm', 'Sarcasm'),
    sensitive: t('brand_comment_tone_sensitive', 'Sensitive subject'),
  };
};

export const BrandCommentReplies: FC<{
  onDirtyChange: (dirty: boolean) => void;
}> = ({ onDirtyChange }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const toneLabels = useToneLabels();
  const { data, mutate } = useBrandDna();
  const { data: permissions } = useBrandPermissions();
  const { mutate: mutateExport } = useBrandExport();
  const { data: monitors } = useCommentMonitors();
  const [edited, setEdited] = useState<RulesForm | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [saving, setSaving] = useState(false);

  const rules = data?.commentReplies;
  const saved: RulesForm = {
    autoReply: rules?.autoReply ?? false,
    scope: rules?.scope ?? 'all',
    instructionsMd: rules?.instructionsMd ?? '',
    blockedHandles: rules?.blockedHandles ?? [],
    blockedEmails: rules?.blockedEmails ?? [],
    skipTones: rules?.skipTones ?? [],
  };
  const form = edited ?? saved;
  const dirty =
    edited !== null &&
    (edited.autoReply !== saved.autoReply ||
      edited.scope !== saved.scope ||
      edited.instructionsMd !== saved.instructionsMd ||
      !sameList(edited.blockedHandles, saved.blockedHandles) ||
      !sameList(edited.blockedEmails, saved.blockedEmails) ||
      !sameList([...edited.skipTones].sort(), [...saved.skipTones].sort()));
  const canEdit = !!permissions?.canEdit;

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty]);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const response = await fetch('/brand-hub/comment-replies', {
        method: 'PUT',
        body: JSON.stringify({
          autoReply: form.autoReply,
          scope: form.scope,
          instructionsMd: form.instructionsMd,
          blockedHandles: form.blockedHandles,
          blockedEmails: form.blockedEmails,
          skipTones: form.skipTones,
        }),
      });

      if (!response.ok) {
        const { message } = await response.json().catch(() => ({}));
        toaster.show(
          (Array.isArray(message) ? message.join(' ') : message) ||
            t('brand_save_failed', 'The changes could not be saved.'),
          'warning'
        );
        return;
      }

      await mutate(await response.json(), { revalidate: false });
      setEdited(null);
      mutateExport();
    } catch (err) {
      toaster.show(
        t('brand_save_failed', 'The changes could not be saved.'),
        'warning'
      );
    } finally {
      setSaving(false);
    }
  }, [form, mutate, mutateExport]);

  const discard = useCallback(() => {
    setEdited(null);
    setResetKey((key) => key + 1);
  }, []);

  // an error body is cached as data too, editing it would overwrite the
  // stored rules on Save
  if (!data || !rules || !permissions) {
    return null;
  }

  const editable = canEdit && !saving;
  const scopeOptions: { value: CommentScope; label: string }[] = [
    { value: 'all', label: t('brand_comment_scope_all', 'Every comment') },
    {
      value: 'questions',
      label: t('brand_comment_scope_questions', 'Only questions'),
    },
  ];

  return (
    <div className="flex flex-col gap-[16px] flex-1 min-h-0 overflow-y-auto">
      <div className="flex items-center gap-[12px]">
        <div className="flex-1">
          <h3 className="text-[20px]">
            {t('brand_comment_replies', 'Comment replies')}
          </h3>
          <div className="text-textItemBlur mt-[4px]">
            {t(
              'brand_comment_replies_subtitle',
              'How the AI answers the comments on your Instagram and YouTube channels.'
            )}
          </div>
        </div>
        {canEdit && (
          <>
            {dirty && (
              <Button
                secondary={true}
                className="rounded-[8px]"
                onClick={discard}
                disabled={saving}
              >
                {t('brand_discard', 'Discard')}
              </Button>
            )}
            <Button
              className="rounded-[8px]"
              onClick={save}
              disabled={!dirty}
              loading={saving}
            >
              {t('brand_save_changes', 'Save changes')}
            </Button>
          </>
        )}
      </div>
      <div className="flex flex-col gap-[20px] max-w-[560px] border border-newBorder rounded-[8px] p-[20px]">
        <div className="flex flex-col gap-[8px]">
          <div className="flex items-center gap-[12px]">
            <div className="flex-1 text-[14px]">
              {t(
                'brand_comment_auto_reply',
                'The AI answers comments on its own'
              )}
            </div>
            <Switch
              checked={form.autoReply}
              label={t(
                'brand_comment_auto_reply',
                'The AI answers comments on its own'
              )}
              disabled={!editable}
              onChange={(autoReply) => setEdited({ ...form, autoReply })}
            />
          </div>
          {monitors?.ownAiKey === false && (
            <Link
              href="/settings?tab=agents"
              className="text-[13px] text-[#f97066] underline"
            >
              {t(
                'brand_comment_own_key',
                'Automatic replies need your own AI key'
              )}
            </Link>
          )}
        </div>

        <div className="flex flex-col gap-[8px]">
          <div className="text-[14px]">
            {t('brand_comment_scope', 'Which comments to answer')}
          </div>
          {scopeOptions.map(({ value, label }) => (
            <label
              key={value}
              className="flex items-center gap-[8px] text-[14px]"
            >
              <input
                type="radio"
                name="brand-comment-scope"
                checked={form.scope === value}
                disabled={!editable}
                onChange={() => setEdited({ ...form, scope: value })}
              />
              {label}
            </label>
          ))}
        </div>

        <div className="flex flex-col gap-[6px]">
          <label htmlFor="brand-comment-instructions" className="text-[14px]">
            {t('brand_comment_instructions', 'Reply instructions')}
          </label>
          <textarea
            id="brand-comment-instructions"
            rows={5}
            className={textareaClass}
            value={form.instructionsMd}
            readOnly={!editable}
            maxLength={MAX_INSTRUCTIONS_LENGTH}
            onChange={(e) =>
              setEdited({ ...form, instructionsMd: e.target.value })
            }
          />
          <div className="text-[12px] text-textItemBlur self-end">
            {t('brand_comment_instructions_left', '{{count}} left', {
              count: MAX_INSTRUCTIONS_LENGTH - form.instructionsMd.length,
            })}
          </div>
        </div>

        <div className="flex flex-col gap-[8px]">
          <label htmlFor="brand-comment-handles" className="text-[14px]">
            {t('brand_comment_blocked_handles', 'Blocked @ handles')}
          </label>
          <BrandChipsInput
            key={`handles-${resetKey}`}
            id="brand-comment-handles"
            values={form.blockedHandles}
            onChange={(blockedHandles) =>
              setEdited({ ...form, blockedHandles })
            }
            editable={editable}
            max={MAX_BLOCKED_ENTRIES}
            maxLength={MAX_HANDLE_LENGTH}
            commaAdds={true}
            normalize={normalizeHandle}
            hint={t(
              'brand_comment_blocked_handles_hint',
              'The AI never answers these accounts. Press Enter or comma to add one.'
            )}
          />
        </div>

        <div className="flex flex-col gap-[8px]">
          <label htmlFor="brand-comment-emails" className="text-[14px]">
            {t('brand_comment_blocked_emails', 'Blocked e-mails')}
          </label>
          <BrandChipsInput
            key={`emails-${resetKey}`}
            id="brand-comment-emails"
            values={form.blockedEmails}
            onChange={(blockedEmails) => setEdited({ ...form, blockedEmails })}
            editable={editable}
            max={MAX_BLOCKED_ENTRIES}
            maxLength={MAX_EMAIL_LENGTH}
            commaAdds={true}
            normalize={normalizeEmail}
            hint={t(
              'brand_comment_blocked_emails_hint',
              'Not used on Instagram and YouTube yet'
            )}
          />
        </div>

        <div className="flex flex-col gap-[8px]">
          <div className="text-[14px]">
            {t('brand_comment_skip_tones', 'Do not answer these comments')}
          </div>
          {SKIPPABLE_TONES.map((tone) => (
            <label
              key={tone}
              className="flex items-center gap-[8px] text-[14px]"
            >
              <input
                type="checkbox"
                checked={form.skipTones.includes(tone)}
                disabled={!editable}
                onChange={(e) =>
                  setEdited({
                    ...form,
                    skipTones: e.target.checked
                      ? [...form.skipTones, tone]
                      : form.skipTones.filter((item) => item !== tone),
                  })
                }
              />
              {toneLabels[tone]}
            </label>
          ))}
        </div>
      </div>
    </div>
  );
};
