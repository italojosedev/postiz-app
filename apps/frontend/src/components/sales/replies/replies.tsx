'use client';

import { FC } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { useReplies } from '@gitroom/frontend/components/sales/sales.hooks';
import {
  matchesFilter,
  PERIODS,
  PeriodSelect,
  RepliesList,
  ReplyFilter,
  useKindLabels,
} from '@gitroom/frontend/components/sales/replies/reply.detail';
import { MobileReplies } from '@gitroom/frontend/components/sales/replies/mobile.replies';

// The default period is the server's (30 days): it stays out of the key, so
// the nav count and this screen read the same cache entry
const DEFAULT_DAYS = 30;

const FILTERS: ReplyFilter[] = [
  'INTERESTED',
  'NOT_NOW',
  'OPT_OUT',
  'OUT_OF_OFFICE',
  'UNMATCHED',
  'NEW',
  'BOUNCE',
];

// What both screens read from the URL and the lists it asks for
export const useRepliesView = () => {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const kinds = useKindLabels();
  const filter = FILTERS.find((one) => one === params.get('kind')) ?? null;
  const days = PERIODS.find((one) => String(one) === params.get('days'));
  const period = days && days !== DEFAULT_DAYS ? { days } : {};
  const { data: all } = useReplies(period);
  const { data: kind } = useReplies({
    ...period,
    ...(filter && filter !== 'UNMATCHED' ? { kind: filter } : {}),
  });

  const replies =
    filter === 'UNMATCHED'
      ? (all || []).filter((reply) => matchesFilter(reply, filter))
      : kind;
  const labels: Record<ReplyFilter, string> = {
    ...kinds,
    UNMATCHED: t('sales_reply_not_matched', 'Not matched to a deal'),
  };

  const change = (key: string, value: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (value === null || next.get(key) === value) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    router.replace(`?${next.toString()}`);
  };

  return {
    all: all || [],
    replies,
    filter,
    labels,
    filters: FILTERS,
    days: days ?? DEFAULT_DAYS,
    selectedId: params.get('reply'),
    countOf: (one: ReplyFilter) =>
      (all || []).filter((reply) => matchesFilter(reply, one)).length,
    setFilter: (one: ReplyFilter | null) => {
      const next = new URLSearchParams(params.toString());
      next.delete('reply');
      if (one && one !== filter) {
        next.set('kind', one);
      } else {
        next.delete('kind');
      }
      router.replace(`?${next.toString()}`);
    },
    setDays: (value: number) => change('days', String(value)),
    select: (id: string | null) => change('reply', id),
  };
};

// The filters ride the URL like the outbox's; the counts come from the list of
// the period without a filter
const Filters: FC = () => {
  const t = useT();
  const view = useRepliesView();

  return (
    <>
      <div className="mt-[6px] text-[12px] text-textItemBlur">
        {t('sales_replies_classification', 'Classification')}
      </div>
      {view.filters.map((one) => (
        <label
          key={one}
          className="flex h-[26px] cursor-pointer items-center gap-[10px] text-[13px]"
        >
          <input
            type="checkbox"
            checked={view.filter === one}
            onChange={() => view.setFilter(one)}
          />
          <span className="min-w-0 flex-1 truncate">{view.labels[one]}</span>
          <small className="text-[12px] text-textItemBlur">
            {view.countOf(one)}
          </small>
        </label>
      ))}
      <p className="mt-auto text-[12px] leading-[18px] text-textItemBlur">
        {t(
          'sales_replies_filters_note',
          'Replies are read from your mailboxes every 5 minutes and matched to deals by thread and address.'
        )}
      </p>
    </>
  );
};

// The replies (S#14), and below 1025 px the mobile ones (frame 29)
export const Replies: FC = () => {
  const t = useT();
  const mobile = useIsMobile();
  const view = useRepliesView();
  const count = view.replies?.length ?? 0;

  return (
    <SalesLayout active="replies" filters={<Filters />}>
      {!view.replies ? null : mobile ? (
        <MobileReplies view={view} />
      ) : (
        <>
          <div className="flex items-center gap-[12px]">
            <div className="flex flex-1 flex-col">
              <h3 className="text-[20px] font-[600]">
                {t('sales_replies', 'Replies')}
              </h3>
              <span className="text-[13px] text-textItemBlur">
                {t(
                  'sales_replies_sub',
                  "Answers to your sequences. A reply stops that deal's sequence right away."
                )}
              </span>
            </div>
            <span className="text-[13px] text-textItemBlur">
              {count === 1
                ? t('sales_replies_count_one', '1 reply')
                : t('sales_replies_count', '{{n}} replies', { n: count })}
            </span>
            <PeriodSelect days={view.days} onChange={view.setDays} />
          </div>
          <RepliesList
            replies={view.replies}
            selectedId={view.selectedId}
            onSelect={view.select}
          />
        </>
      )}
    </SalesLayout>
  );
};
