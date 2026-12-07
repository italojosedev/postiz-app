'use client';

import { FC, useState } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import {
  SalesOutboxItem,
  useSalesActions,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';
import {
  SalesSourceKind,
  SourceBadge,
} from '@gitroom/frontend/components/sales/source.badge';
import { ConsentBadge } from '@gitroom/frontend/components/sales/consent.badge';

// Only a message still waiting for approval, with every variable filled, can be
// approved. A held one with a missing variable has to be edited first
export const isApprovable = (item: SalesOutboxItem) =>
  item.state === 'ready' &&
  item.status === 'WAITING_APPROVAL' &&
  !item.missing.length;

// The server edits only what is waiting for approval, and a blocked message
// never goes out
export const canEdit = (item: SalesOutboxItem) =>
  item.state !== 'blocked' && item.status === 'WAITING_APPROVAL';

export const ItemBadges: FC<{ item: SalesOutboxItem }> = ({ item }) => {
  const t = useT();
  const labels: Record<string, string> = {
    google: t('sales_source_google_maps', 'Google Maps'),
    scraper: t('sales_source_google_maps', 'Google Maps'),
    cnpj: t('sales_source_cnpj', 'CNPJ'),
    csv: t('sales_source_csv_import', 'CSV import'),
    manual: t('sales_source_manual', 'Manual'),
  };
  const kind = (item.source === 'scraper' ? 'google' : item.source) as
    | SalesSourceKind
    | string;

  return (
    <div className="flex flex-wrap items-center gap-[6px]">
      <SourceBadge
        source={kind as SalesSourceKind}
        label={labels[item.source] || item.source}
      />
      {item.state === 'blocked' ? (
        <ConsentBadge
          state="optedout"
          label={t('sales_consent_optedout', 'Opted out')}
        />
      ) : (
        <ConsentBadge
          state="email"
          label={t('sales_consent_email', 'E-mail OK')}
        />
      )}
    </div>
  );
};

// Subject and body of one message. The server renders the variables again
// when it saves, so one still missing keeps the message from being approved
export const ItemEditor: FC<{
  item: SalesOutboxItem;
  onClose: () => void;
}> = ({ item, onClose }) => {
  const t = useT();
  const toaster = useToaster();
  const actions = useSalesActions();
  const [subject, setSubject] = useState(item.subject);
  const [body, setBody] = useState(item.body);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const result = await actions.editMessage(item.id, { subject, body });
    setSaving(false);
    if (!result.ok) {
      return toaster.show(
        failureReason(result) ||
          t('sales_outbox_edit_failed', 'Could not save the message.'),
        'warning'
      );
    }
    onClose();
  };

  return (
    <div className="flex flex-col gap-[8px]">
      <input
        aria-label={t('sales_step_subject', 'Subject')}
        className={inputClass}
        value={subject}
        onChange={(event) => setSubject(event.target.value)}
      />
      <textarea
        aria-label={t('sales_step_message', 'Message')}
        className={clsx(inputClass, 'min-h-[120px]')}
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      <div className="flex justify-end gap-[8px]">
        <button
          type="button"
          onClick={onClose}
          className="h-[32px] rounded-[8px] bg-btnSimple px-[12px] text-[13px]"
        >
          {t('sales_cancel', 'Cancel')}
        </button>
        <button
          type="button"
          disabled={saving || !subject.trim() || !body.trim()}
          onClick={save}
          className="h-[32px] rounded-[8px] bg-btnPrimary px-[12px] text-[13px] text-white disabled:opacity-60"
        >
          {t('sales_save', 'Save')}
        </button>
      </div>
    </div>
  );
};

// The line under the subject: why it waits, or why it never goes out
export const ItemReason: FC<{ item: SalesOutboxItem }> = ({ item }) =>
  item.reason ? (
    <p
      className={clsx(
        'text-[12px] leading-[18px]',
        item.state === 'held' && 'text-[#ffac30]',
        item.state === 'blocked' && 'text-[#f97066]'
      )}
    >
      {item.reason}
    </p>
  ) : null;

export const groupCounts = (
  t: ReturnType<typeof useT>,
  items: SalesOutboxItem[]
) =>
  (
    [
      ['ready', t('sales_outbox_n_ready', '{{n}} ready')],
      ['held', t('sales_outbox_n_held', '{{n}} held')],
      ['blocked', t('sales_outbox_n_blocked', '{{n}} blocked')],
    ] as const
  )
    .map(([state, text]) => ({
      n: items.filter((item) => item.state === state).length,
      text,
    }))
    .filter(({ n }) => n > 0)
    .map(({ n, text }) => text.replace('{{n}}', String(n)))
    .join(' · ');

export const itemStep = (item: SalesOutboxItem) =>
  [
    item.dayOffset != null ? `D${item.dayOffset}` : '',
    item.mailbox?.address.split('@')[0]
      ? `${item.mailbox.address.split('@')[0]}@`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

const smallButton = 'h-[30px] rounded-[8px] px-[12px] text-[13px]';

// One message of a sequence (S#13)
export const OutboxItem: FC<{
  item: SalesOutboxItem;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  onApprove: () => void;
  onSkip: () => void;
}> = ({ item, selected, onSelect, onApprove, onSkip }) => {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const blocked = item.state === 'blocked';

  return (
    <article
      data-testid={`outbox-item-${item.id}`}
      data-state={item.state}
      className={clsx(
        'flex gap-[12px] rounded-[12px] border bg-newBgColor p-[14px]',
        item.state === 'ready' && 'border-newTableBorder',
        item.state === 'held' && 'border-[#ffac30]/45',
        blocked && 'border-[#f97066]/45 bg-[#f97066]/5'
      )}
    >
      {!blocked && (
        <input
          type="checkbox"
          aria-label={t('sales_outbox_select', 'Select')}
          className="mt-[4px]"
          checked={selected}
          onChange={(event) => onSelect(event.target.checked)}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-[6px]">
        <div className="flex items-baseline gap-[8px]">
          <b className="min-w-0 flex-1 truncate text-[14px] font-[600]">
            {item.contact.name || item.toEmail}
          </b>
          <small className="text-[12px] text-textItemBlur">
            {itemStep(item)}
          </small>
        </div>
        <span className="text-[12px] text-textItemBlur">
          {`${item.company.name} · ${item.toEmail}`}
        </span>
        <ItemBadges item={item} />
        {editing ? (
          <ItemEditor item={item} onClose={() => setEditing(false)} />
        ) : (
          <>
            <b
              className={clsx(
                'text-[13px] font-[600]',
                blocked && 'line-through'
              )}
            >
              {item.subject}
            </b>
            <p
              className={clsx(
                'line-clamp-2 text-[13px] leading-[19px] text-textItemBlur',
                blocked && 'line-through'
              )}
            >
              {item.body}
            </p>
          </>
        )}
        <ItemReason item={item} />
        {!editing && (
          <div className="flex justify-end gap-[8px]">
            <button
              type="button"
              onClick={onSkip}
              className={clsx(smallButton, 'bg-btnSimple')}
            >
              {t('sales_outbox_skip', 'Skip')}
            </button>
            {canEdit(item) && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className={clsx(smallButton, 'bg-btnSimple')}
              >
                {t('sales_outbox_edit', 'Edit')}
              </button>
            )}
            {!blocked && item.status === 'WAITING_APPROVAL' && (
              <button
                type="button"
                disabled={!isApprovable(item)}
                onClick={onApprove}
                className={clsx(
                  smallButton,
                  'bg-btnPrimary text-white disabled:opacity-40'
                )}
              >
                {t('sales_outbox_approve_one', 'Approve')}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
};
