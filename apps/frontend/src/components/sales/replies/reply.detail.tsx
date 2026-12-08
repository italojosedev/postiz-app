'use client';

import { FC, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import {
  OPT_OUT_UNDO_DAYS,
  REPLY_CLASSIFIABLE,
  SalesReplyDetailView,
  SalesReplyKind,
  SalesReplyView,
  useReply,
  useSalesActions,
  useSalesDeals,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';
import { ConsentBadge } from '@gitroom/frontend/components/sales/consent.badge';
import {
  activityLine,
  useActivityLabels,
} from '@gitroom/frontend/components/sales/deal/deal.panel';

// The periods a person can look back over; 30 days is the server's default
export const PERIODS = [7, 30, 90];

export const PeriodSelect: FC<{
  days: number;
  onChange: (days: number) => void;
}> = ({ days, onChange }) => {
  const t = useT();

  return (
    <select
      aria-label={t('sales_replies_period', 'Period')}
      className={`${inputClass} !w-auto`}
      value={days}
      onChange={(event) => onChange(Number(event.target.value))}
    >
      {PERIODS.map((one) => (
        <option key={one} value={one}>
          {t('sales_replies_last_days', 'Last {{n}} days', { n: one })}
        </option>
      ))}
    </select>
  );
};

// A reply no deal owns yet is "Not matched"; it is a filter of its own
export type ReplyFilter = SalesReplyKind | 'UNMATCHED';

export const isUnmatched = (reply: SalesReplyView) =>
  !reply.deal && REPLY_CLASSIFIABLE.includes(reply.kind);

export const matchesFilter = (reply: SalesReplyView, filter: ReplyFilter) =>
  filter === 'UNMATCHED' ? isUnmatched(reply) : reply.kind === filter;

export const useKindLabels = (): Record<SalesReplyKind, string> => {
  const t = useT();
  return {
    NEW: t('sales_reply_new', 'New'),
    INTERESTED: t('sales_reply_interested', 'Interested'),
    NOT_NOW: t('sales_reply_not_now', 'Not now'),
    OPT_OUT: t('sales_reply_opt_out', 'Opt-out'),
    OUT_OF_OFFICE: t('sales_reply_out_of_office', 'Out of office'),
    BOUNCE: t('sales_reply_bounce', 'Bounced'),
  };
};

const chipTone: Record<SalesReplyKind | 'UNMATCHED', string> = {
  NEW: 'bg-[#1d9bf0]/15 text-[#1d9bf0]',
  INTERESTED: 'bg-[#32d583]/15 text-[#32d583]',
  NOT_NOW: 'bg-[#ffac30]/15 text-[#ffac30]',
  OPT_OUT: 'bg-[#f97066]/15 text-[#f97066]',
  OUT_OF_OFFICE: 'bg-btnSimple text-textItemBlur',
  BOUNCE: 'bg-[#f97066]/15 text-[#f97066]',
  UNMATCHED: 'bg-[#1d9bf0]/15 text-[#1d9bf0]',
};

const Chip: FC<{ tone: keyof typeof chipTone; label: string }> = ({
  tone,
  label,
}) => (
  <span
    data-kind={tone}
    className={clsx(
      'inline-flex h-[20px] items-center self-start rounded-full px-[8px] text-[10px] font-[700]',
      chipTone[tone]
    )}
  >
    {label}
  </span>
);

const useReceived = () => {
  const t = useT();
  return (at: string) => {
    const date = dayjs(at);
    if (date.isSame(dayjs(), 'day')) {
      return date.format('HH:mm');
    }
    return date.isSame(dayjs().subtract(1, 'day'), 'day')
      ? t('sales_reply_yesterday', 'Yesterday')
      : date.format('MMM D');
  };
};

const senderOf = (reply: SalesReplyView) =>
  reply.contact?.name || reply.fromEmail;

export const ReplyRow: FC<{
  reply: SalesReplyView;
  selected?: boolean;
  onSelect: () => void;
}> = ({ reply, selected, onSelect }) => {
  const t = useT();
  const labels = useKindLabels();
  const received = useReceived();
  const unmatched = isUnmatched(reply);

  return (
    <button
      type="button"
      data-testid={`reply-row-${reply.id}`}
      onClick={onSelect}
      className={clsx(
        'flex w-full flex-col gap-[4px] rounded-[12px] border bg-newBgColor px-[14px] py-[12px] text-start text-[14px]',
        selected ? 'border-btnPrimary' : 'border-newTableBorder'
      )}
    >
      <span className="flex items-baseline gap-[8px]">
        <b className="min-w-0 flex-1 truncate font-[600]">{senderOf(reply)}</b>
        <small className="text-[12px] text-textItemBlur">
          {received(reply.receivedAt)}
        </small>
      </span>
      <span className="text-[12px] text-textItemBlur">
        {reply.company?.name ||
          t('sales_reply_no_deal', 'No deal found for this address')}
      </span>
      <span className="truncate text-[13px] text-textItemBlur">
        {reply.snippet}
      </span>
      {unmatched ? (
        <Chip
          tone="UNMATCHED"
          label={t(
            'sales_reply_unmatched_link',
            'Not matched · Link to a deal'
          )}
        />
      ) : (
        <Chip
          tone={reply.kind}
          label={
            reply.kind === 'OPT_OUT' && reply.detected
              ? t('sales_reply_opt_out_detected', 'Opt-out · detected')
              : labels[reply.kind]
          }
        />
      )}
    </button>
  );
};

// The snippet is untrusted e-mail text: it is rendered as text, and the
// words Postiz detected are the only parts wrapped in <mark>
export const Highlighted: FC<{ text: string; words: string | null }> = ({
  text,
  words,
}) => {
  const list = (words || '')
    .split(',')
    .map((word) => word.trim())
    .filter(Boolean);
  if (!list.length) {
    return <>{text}</>;
  }
  const pattern = new RegExp(
    `(${list
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|')})`,
    'gi'
  );
  return (
    <>
      {text.split(pattern).map((part, index) =>
        index % 2 ? (
          <mark
            key={index}
            className="rounded-[3px] bg-[#f97066]/25 px-[2px] text-inherit"
          >
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  );
};

// Links a reply nobody matched to one of the organization's deals, found among
// the deals of both pipelines
const DealPicker: FC<{ onPick: (dealId: string) => void }> = ({ onPick }) => {
  const t = useT();
  const [query, setQuery] = useState('');
  const { data: business } = useSalesDeals({ pipeline: 'NEW_BUSINESS' });
  const { data: winBack } = useSalesDeals({ pipeline: 'WIN_BACK' });
  const needle = query.trim().toLowerCase();
  const found = [...(business || []), ...(winBack || [])]
    .filter(
      (deal) =>
        needle &&
        [deal.company.name, deal.contact?.name, deal.contact?.email]
          .join(' ')
          .toLowerCase()
          .includes(needle)
    )
    .slice(0, 8);

  return (
    <div className="flex flex-col gap-[6px]">
      <label htmlFor="reply-deal-search" className="text-[13px] font-[500]">
        {t('sales_reply_find_deal', 'Find a deal')}
      </label>
      <input
        id="reply-deal-search"
        className={inputClass}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t('sales_reply_find_deal_hint', 'Company or contact')}
      />
      {found.map((deal) => (
        <button
          key={deal.id}
          type="button"
          onClick={() => onPick(deal.id)}
          className="flex flex-col rounded-[8px] bg-btnSimple px-[12px] py-[8px] text-start text-[13px]"
        >
          <b className="font-[600]">{deal.company.name}</b>
          <small className="text-[12px] text-textItemBlur">
            {deal.contact?.name || deal.contact?.email}
          </small>
        </button>
      ))}
      {!!needle && !found.length && (
        <span className="text-[12px] text-textItemBlur">
          {t('sales_reply_no_deals', 'No deal matches that.')}
        </span>
      )}
    </div>
  );
};

const smallButton = 'h-[36px] rounded-[8px] px-[12px] text-[13px]';

const DetailBody: FC<{ reply: SalesReplyDetailView }> = ({ reply }) => {
  const t = useT();
  const toaster = useToaster();
  const user = useUser();
  const actions = useSalesActions();
  const labels = useKindLabels();
  const activityLabels = useActivityLabels();
  const [linking, setLinking] = useState(false);
  const [busy, setBusy] = useState(false);
  const admin = user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';
  const canUndo =
    admin &&
    reply.kind === 'OPT_OUT' &&
    !!reply.detected &&
    dayjs().diff(reply.receivedAt, 'day', true) <= OPT_OUT_UNDO_DAYS;

  const run = async (
    call: () => Promise<{ ok: boolean }>,
    fallback: string
  ) => {
    setBusy(true);
    const result = (await call()) as Awaited<
      ReturnType<typeof actions.classifyReply>
    >;
    setBusy(false);
    if (!result.ok) {
      toaster.show(failureReason(result) || fallback, 'warning');
    }
    return result.ok;
  };
  const classify = (kind: 'INTERESTED' | 'NOT_NOW') =>
    run(
      () => actions.classifyReply(reply.id, kind),
      t('sales_reply_classify_failed', 'Could not classify the reply.')
    );

  const dealPath =
    reply.deal?.pipeline === 'WIN_BACK' ? '/sales/win-back' : '/sales';
  const consent =
    reply.kind === 'OPT_OUT' ? 'optedout' : reply.contact ? 'email' : 'none';

  return (
    <>
      <div className="flex items-baseline gap-[8px]">
        <b className="flex-1 text-[15px] font-[600]">
          {[senderOf(reply), reply.company?.name].filter(Boolean).join(' · ')}
        </b>
        <small className="text-[12px] text-textItemBlur">
          {dayjs(reply.receivedAt).format('MMM D, HH:mm')}
        </small>
      </div>
      <span className="text-[12px] text-textItemBlur">
        {[
          reply.fromEmail,
          reply.repliedSubject &&
            t('sales_reply_to_subject', 'reply to “{{subject}}”', {
              subject: reply.repliedSubject,
            }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
      <div className="flex flex-wrap items-center gap-[6px]">
        <ConsentBadge
          state={consent}
          label={
            consent === 'optedout'
              ? t('sales_consent_optedout', 'Opted out')
              : consent === 'email'
              ? t('sales_consent_email', 'E-mail OK')
              : t('sales_consent_none', 'No channel')
          }
        />
        <Chip tone={reply.kind} label={labels[reply.kind]} />
      </div>
      <div className="rounded-[8px] border border-newTableBorder bg-newTableHeader px-[12px] py-[10px] text-[13px] leading-[19px]">
        <small className="mb-[4px] block text-[12px] text-textItemBlur">
          {t('sales_reply_subject_line', 'Subject: {{subject}}', {
            subject: reply.subject,
          })}
        </small>
        <Highlighted text={reply.snippet} words={reply.detected} />
      </div>
      {!!reply.activities.length && (
        <>
          <b className="text-[13px] font-[600]">
            {t('sales_reply_what_did', 'What Postiz did')}
          </b>
          <div className="flex flex-col rounded-[8px] border border-[#f97066]/45 bg-[#f97066]/5 px-[12px]">
            {reply.activities.map((activity) => (
              <span
                key={activity.id}
                className="border-t border-newTableBorder py-[8px] text-[12px] leading-[17px] first:border-t-0"
              >
                {activityLine(activity, activityLabels)}
              </span>
            ))}
          </div>
        </>
      )}
      {linking && (
        <DealPicker
          onPick={async (dealId) => {
            const linked = await run(
              () => actions.linkReply(reply.id, dealId),
              t('sales_reply_link_failed', 'Could not link the reply.')
            );
            if (linked) {
              setLinking(false);
            }
          }}
        />
      )}
      <div className="flex flex-wrap gap-[8px]">
        {reply.deal && (
          <Link
            href={`${dealPath}?deal=${reply.deal.id}`}
            className={clsx(smallButton, 'flex items-center bg-btnSimple')}
          >
            {t('sales_reply_open_deal', 'Open the deal')}
          </Link>
        )}
        {reply.kind === 'NEW' && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => classify('INTERESTED')}
              className={clsx(
                smallButton,
                'bg-btnPrimary text-white disabled:opacity-40'
              )}
            >
              {t('sales_reply_interested', 'Interested')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => classify('NOT_NOW')}
              className={clsx(smallButton, 'bg-btnSimple disabled:opacity-40')}
            >
              {t('sales_reply_not_now', 'Not now')}
            </button>
          </>
        )}
        {isUnmatched(reply) && !linking && (
          <button
            type="button"
            onClick={() => setLinking(true)}
            className={clsx(smallButton, 'bg-btnSimple')}
          >
            {t('sales_reply_link', 'Link to a deal')}
          </button>
        )}
        {canUndo && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(
                () => actions.undoOptOut(reply.id),
                t('sales_reply_undo_failed', 'Could not undo the opt-out.')
              )
            }
            className={clsx(
              smallButton,
              'border border-newTableBorder disabled:opacity-40'
            )}
          >
            {t('sales_reply_undo', 'Not an opt-out, undo')}
          </button>
        )}
      </div>
      {canUndo && (
        <span className="text-[12px] leading-[17px] text-textItemBlur">
          {t(
            'sales_reply_undo_note',
            "Undo is only for a wrong guess. It needs an admin and is kept in the deal's history."
          )}
        </span>
      )}
    </>
  );
};

// The open reply, in the place its row had in the list
export const ReplyDetail: FC<{ id: string }> = ({ id }) => {
  const { data: reply } = useReply(id);

  return (
    <article
      data-testid="reply-detail"
      className="flex flex-col gap-[10px] rounded-[12px] border border-btnPrimary bg-newBgColor p-[14px]"
    >
      {reply && <DetailBody reply={reply} />}
    </article>
  );
};

// The list of both screens: the open reply expands where its row was
export const RepliesList: FC<{
  replies: SalesReplyView[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}> = ({ replies, selectedId, onSelect }) => {
  const t = useT();

  if (!replies.length) {
    return (
      <span className="py-[24px] text-center text-[14px] text-textItemBlur">
        {t('sales_replies_empty', 'No replies in this period.')}
      </span>
    );
  }
  return (
    <>
      {replies.map((reply) =>
        reply.id === selectedId ? (
          <ReplyDetail key={reply.id} id={reply.id} />
        ) : (
          <ReplyRow
            key={reply.id}
            reply={reply}
            onSelect={() => onSelect(reply.id)}
          />
        )
      )}
    </>
  );
};
