'use client';

import { FC, useState } from 'react';
import clsx from 'clsx';
import { useRouter, useSearchParams } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import {
  SalesOutboxFilter,
  useMailboxes,
  useMailboxSummary,
  useOutbox,
  useSalesActions,
  useSequences,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';
import { Kpi } from '@gitroom/frontend/components/sales/kpi';
import {
  groupCounts,
  isApprovable,
  OutboxItem,
} from '@gitroom/frontend/components/sales/outbox/outbox.item';
import { MobileOutbox } from '@gitroom/frontend/components/sales/outbox/mobile.outbox';

const SHOWS: ('ready' | 'held')[] = ['ready', 'held'];

// A row of the side filters: a box and the count it would show
const FilterRow: FC<{
  label: string;
  count: number;
  checked: boolean;
  onToggle: () => void;
}> = ({ label, count, checked, onToggle }) => (
  <label className="flex h-[26px] cursor-pointer items-center gap-[10px] text-[13px]">
    <input type="checkbox" checked={checked} onChange={onToggle} />
    <span className="min-w-0 flex-1 truncate">{label}</span>
    <small className="text-[12px] text-textItemBlur">{count}</small>
  </label>
);

const FilterTitle: FC<{ title: string }> = ({ title }) => (
  <div className="mt-[6px] text-[12px] text-textItemBlur">{title}</div>
);

// The filters ride the URL like the pipeline's. The counts come from the
// outbox without a filter, the one the nav reads too
const Filters: FC = () => {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const { data: all } = useOutbox({});
  const { data: sequences } = useSequences();
  const { data: mailboxes } = useMailboxes();
  const items = (all?.groups || []).flatMap((group) => group.items);

  const toggle = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (next.get(key) === value) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    router.replace(`?${next.toString()}`);
  };

  const shows: Record<(typeof SHOWS)[number], [string, number]> = {
    ready: [
      t('sales_outbox_show_ready', 'Ready to approve'),
      all?.counts.ready ?? 0,
    ],
    held: [
      t('sales_outbox_show_held', 'Held or blocked'),
      (all?.counts.held ?? 0) + (all?.counts.blocked ?? 0),
    ],
  };

  return (
    <>
      <FilterTitle title={t('sales_outbox_by_sequence', 'Sequence')} />
      {(sequences || []).map((sequence) => (
        <FilterRow
          key={sequence.id}
          label={sequence.name}
          count={
            items.filter((item) => item.sequence.id === sequence.id).length
          }
          checked={params.get('sequence') === sequence.id}
          onToggle={() => toggle('sequence', sequence.id)}
        />
      ))}
      <FilterTitle title={t('sales_outbox_by_mailbox', 'Mailbox')} />
      {(mailboxes || []).map((mailbox) => (
        <FilterRow
          key={mailbox.id}
          label={mailbox.address}
          count={items.filter((item) => item.mailbox?.id === mailbox.id).length}
          checked={params.get('mailbox') === mailbox.id}
          onToggle={() => toggle('mailbox', mailbox.id)}
        />
      ))}
      <FilterTitle title={t('sales_outbox_by_show', 'Show')} />
      {SHOWS.map((show) => (
        <FilterRow
          key={show}
          label={shows[show][0]}
          count={shows[show][1]}
          checked={params.get('show') === show}
          onToggle={() => toggle('show', show)}
        />
      ))}
      <p className="mt-auto text-[12px] leading-[18px] text-textItemBlur">
        {t(
          'sales_outbox_filters_note',
          "Approved messages go out within the mailbox's daily cap. Opt-outs and caps are checked again at the moment of sending."
        )}
      </p>
    </>
  );
};

// The outbox (S#13), and below 1025 px the mobile one (frame 28)
export const Outbox: FC = () => {
  const t = useT();
  const toaster = useToaster();
  const mobile = useIsMobile();
  const params = useSearchParams();
  const actions = useSalesActions();
  const filters: SalesOutboxFilter = {
    ...(params.get('sequence') ? { sequenceId: params.get('sequence')! } : {}),
    ...(params.get('mailbox') ? { mailboxId: params.get('mailbox')! } : {}),
    ...(params.get('show') === 'ready' || params.get('show') === 'held'
      ? { show: params.get('show') as 'ready' | 'held' }
      : {}),
  };
  const { data: view } = useOutbox(filters);
  const { data: summary } = useMailboxSummary();
  // what the person ticked; until they tick anything, every approvable message
  const [picked, setPicked] = useState<string[] | null>(null);

  const items = (view?.groups || []).flatMap((group) => group.items);
  const approvable = items.filter(isApprovable);
  const selected = items.filter((item) =>
    picked ? picked.includes(item.id) : isApprovable(item)
  );
  const toApprove = selected.filter(isApprovable);
  const senders = [
    ...new Set(toApprove.map((item) => item.mailbox?.address).filter(Boolean)),
  ];

  const run = async (
    action: 'approve' | 'skip',
    ids: string[],
    fallback: string
  ) => {
    if (!ids.length) {
      return;
    }
    const result = await actions[action](ids);
    if (!result.ok) {
      return toaster.show(failureReason(result) || fallback, 'warning');
    }
    setPicked(null);
  };
  const approve = (ids: string[]) =>
    run(
      'approve',
      ids,
      t('sales_outbox_approve_failed', 'Could not approve the messages.')
    );
  const skip = (ids: string[]) =>
    run(
      'skip',
      ids,
      t('sales_outbox_skip_failed', 'Could not skip the messages.')
    );

  const select = (id: string, on: boolean) => {
    const current = selected.map((item) => item.id);
    setPicked(on ? [...current, id] : current.filter((one) => one !== id));
  };

  return (
    <SalesLayout active="outbox" filters={<Filters />}>
      {!view ? null : mobile ? (
        <MobileOutbox
          view={view}
          summary={summary}
          approvable={approvable}
          onApprove={approve}
          onSkip={skip}
        />
      ) : (
        <>
          <div className="flex items-center gap-[12px]">
            <div className="flex flex-1 flex-col">
              <h3 className="text-[20px] font-[600]">
                {t('sales_outbox', 'Outbox')}
              </h3>
              <span className="text-[13px] text-textItemBlur">
                {t(
                  'sales_outbox_sub',
                  'Every message your sequences prepared. Nothing goes out until you approve it.'
                )}
              </span>
            </div>
            <button
              type="button"
              disabled={!selected.length}
              onClick={() => skip(selected.map((item) => item.id))}
              className="h-[40px] rounded-[8px] bg-btnSimple px-[16px] disabled:opacity-40"
            >
              {t('sales_outbox_skip_n', 'Skip {{n}}', { n: selected.length })}
            </button>
            <button
              type="button"
              disabled={!toApprove.length}
              onClick={() => approve(toApprove.map((item) => item.id))}
              className="h-[40px] rounded-[8px] bg-btnPrimary px-[16px] text-white disabled:opacity-40"
            >
              {t('sales_outbox_approve_n', 'Approve {{n}}', {
                n: toApprove.length,
              })}
            </button>
          </div>

          <div className="flex gap-[12px]">
            <Kpi
              label={t('sales_outbox_waiting', 'Waiting for you')}
              value={view.kpis.waiting}
              note={groupCounts(t, items)}
            />
            <Kpi
              label={t('sales_outbox_sent_today', 'Sent today')}
              value={`${summary?.sentToday ?? 0} / ${summary?.totalCap ?? 0}`}
            />
            <Kpi
              label={t('sales_outbox_replies_today', 'Replies today')}
              value={summary?.repliesToday ?? 0}
              tone="good"
            />
          </div>

          {!!selected.length && (
            <div className="flex items-center gap-[12px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[14px] py-[10px] text-[13px]">
              <span className="flex-1">
                <b className="font-[600]">
                  {t('sales_outbox_selected', '{{n}} selected', {
                    n: selected.length,
                  })}
                </b>
              </span>
              {!!senders.length && (
                <span className="text-textItemBlur">
                  {t(
                    'sales_outbox_selected_note',
                    'Approve sends them today, in order, from {{mailboxes}}',
                    { mailboxes: senders.join(', ') }
                  )}
                </span>
              )}
            </div>
          )}

          {!view.groups.length && (
            <span className="py-[24px] text-center text-[14px] text-textItemBlur">
              {t(
                'sales_outbox_empty',
                'Nothing waiting. Enroll deals in a sequence to fill the outbox.'
              )}
            </span>
          )}
          {view.groups.map((group) => (
            <section
              key={group.sequence.id}
              className={clsx('flex flex-col gap-[10px]')}
            >
              <div className="flex items-baseline gap-[10px]">
                <b className="flex-1 text-[15px] font-[600]">
                  {group.sequence.name}
                </b>
                <span className="text-[13px] text-textItemBlur">
                  {groupCounts(t, group.items)}
                </span>
              </div>
              {group.items.map((item) => (
                <OutboxItem
                  key={item.id}
                  item={item}
                  selected={selected.some((one) => one.id === item.id)}
                  onSelect={(on) => select(item.id, on)}
                  onApprove={() => approve([item.id])}
                  onSkip={() => skip([item.id])}
                />
              ))}
            </section>
          ))}
        </>
      )}
    </SalesLayout>
  );
};
