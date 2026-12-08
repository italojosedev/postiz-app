'use client';

import { FC, useState } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  SalesMailboxSummary,
  SalesOutboxItem,
  SalesOutboxView,
} from '@gitroom/frontend/components/sales/sales.hooks';
import {
  canEdit,
  groupCounts,
  isApprovable,
  ItemBadges,
  ItemEditor,
  ItemReason,
  itemStep,
} from '@gitroom/frontend/components/sales/outbox/outbox.item';

const smallButton = 'h-[32px] rounded-[8px] px-[12px] text-[13px]';

const Card: FC<{
  item: SalesOutboxItem;
  onApprove: () => void;
  onSkip: () => void;
}> = ({ item, onApprove, onSkip }) => {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const blocked = item.state === 'blocked';

  return (
    <article
      data-testid={`outbox-item-${item.id}`}
      className={clsx(
        'flex flex-col gap-[8px] rounded-[12px] border bg-newBgColor p-[14px]',
        item.state === 'ready' && 'border-newTableBorder',
        item.state === 'held' && 'border-[#ffac30]/45',
        blocked && 'border-[#f97066]/45 bg-[#f97066]/5'
      )}
    >
      <div className="flex items-baseline gap-[8px]">
        <b className="min-w-0 flex-1 text-[15px] font-[600]">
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
          {item.state === 'ready' && (
            <p className="text-[13px] leading-[19px] text-textItemBlur">
              {item.body}
            </p>
          )}
        </>
      )}
      <ItemReason item={item} />
      {!editing && (
        <div
          className={clsx(
            'grid gap-[8px] border-t border-newTableBorder pt-[10px]',
            blocked ? 'grid-cols-1' : 'grid-cols-3'
          )}
        >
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
          {canEdit(item) && (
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
    </article>
  );
};

// Mobile (frame 28): one card per message and a sticky bar that acts on every
// message ready to go
export const MobileOutbox: FC<{
  view: SalesOutboxView;
  summary?: SalesMailboxSummary;
  approvable: SalesOutboxItem[];
  onApprove: (ids: string[]) => void;
  onSkip: (ids: string[]) => void;
}> = ({ view, summary, approvable, onApprove, onSkip }) => {
  const t = useT();
  const ids = approvable.map((item) => item.id);

  return (
    <>
      <div className="flex items-baseline gap-[8px]">
        <h3 className="flex-1 text-[18px] font-[600]">
          {t('sales_outbox', 'Outbox')}
        </h3>
        <span className="text-[12px] text-textItemBlur">
          {t('sales_outbox_n_waiting', '{{n}} waiting', {
            n: view.kpis.waiting,
          })}
        </span>
      </div>
      <span className="text-[13px] leading-[19px] text-textItemBlur">
        {t(
          'sales_outbox_sub',
          'Every message your sequences prepared. Nothing goes out until you approve it.'
        )}
      </span>
      <div className="grid grid-cols-2 gap-[8px]">
        <div className="rounded-[12px] border border-newTableBorder bg-newBgColor px-[12px] py-[10px]">
          <small className="text-[12px] text-textItemBlur">
            {t('sales_outbox_sent_today', 'Sent today')}
          </small>
          <b className="block text-[22px] font-[600]">
            {`${summary?.sentToday ?? 0} / ${summary?.totalCap ?? 0}`}
          </b>
        </div>
        <div className="rounded-[12px] border border-newTableBorder bg-newBgColor px-[12px] py-[10px]">
          <small className="text-[12px] text-textItemBlur">
            {t('sales_outbox_replies_today', 'Replies today')}
          </small>
          <b className="block text-[22px] font-[600] text-[#32d583]">
            {summary?.repliesToday ?? 0}
          </b>
        </div>
      </div>
      {!view.groups.length && (
        <span className="py-[24px] text-center text-[14px] text-textItemBlur">
          {t(
            'sales_outbox_empty',
            'Nothing waiting. Enroll deals in a sequence to fill the outbox.'
          )}
        </span>
      )}
      {view.groups.map((group) => (
        <section key={group.sequence.id} className="flex flex-col gap-[10px]">
          <div className="flex items-baseline justify-between gap-[8px]">
            <b className="text-[14px] font-[600]">{group.sequence.name}</b>
            <span className="text-[12px] text-textItemBlur">
              {groupCounts(t, group.items)}
            </span>
          </div>
          {group.items.map((item) => (
            <Card
              key={item.id}
              item={item}
              onApprove={() => onApprove([item.id])}
              onSkip={() => onSkip([item.id])}
            />
          ))}
        </section>
      ))}
      <span className="text-[12px] leading-[18px] text-textItemBlur">
        {t(
          'sales_outbox_mobile_note',
          'Mailboxes and sequences are set up on a computer. Opt-outs and caps are checked again at the moment of sending.'
        )}
      </span>
      {!!ids.length && (
        <div className="sticky bottom-0 -mx-[16px] -mb-[16px] grid grid-cols-[1fr_2fr] gap-[8px] border-t border-newTableBorder bg-newBgColorInner px-[16px] pb-[20px] pt-[12px]">
          <button
            type="button"
            onClick={() => onSkip(ids)}
            className="h-[44px] rounded-[8px] bg-btnSimple"
          >
            {t('sales_outbox_skip_n', 'Skip {{n}}', { n: ids.length })}
          </button>
          <button
            type="button"
            onClick={() => onApprove(ids)}
            className="h-[44px] rounded-[8px] bg-btnPrimary text-white"
          >
            {t('sales_outbox_approve_ready', 'Approve {{n}} ready', {
              n: ids.length,
            })}
          </button>
        </div>
      )}
    </>
  );
};
