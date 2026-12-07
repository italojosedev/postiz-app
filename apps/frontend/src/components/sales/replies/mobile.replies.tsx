'use client';

import { FC } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { SalesReplyView } from '@gitroom/frontend/components/sales/sales.hooks';
import {
  PeriodSelect,
  RepliesList,
  ReplyFilter,
} from '@gitroom/frontend/components/sales/replies/reply.detail';

interface MobileRepliesView {
  all: SalesReplyView[];
  replies?: SalesReplyView[];
  filter: ReplyFilter | null;
  filters: ReplyFilter[];
  labels: Record<ReplyFilter, string>;
  days: number;
  selectedId: string | null;
  countOf: (filter: ReplyFilter) => number;
  setFilter: (filter: ReplyFilter | null) => void;
  setDays: (days: number) => void;
  select: (id: string | null) => void;
}

const pill =
  'inline-flex h-[30px] items-center gap-[6px] whitespace-nowrap rounded-full border px-[12px] text-[12px]';

// Mobile (frame 29): filter pills, and the open reply expands in place
export const MobileReplies: FC<{ view: MobileRepliesView }> = ({ view }) => {
  const t = useT();

  return (
    <>
      <div className="flex items-center gap-[10px]">
        <h3 className="flex-1 text-[18px] font-[600]">
          {t('sales_replies', 'Replies')}
        </h3>
        <PeriodSelect days={view.days} onChange={view.setDays} />
      </div>
      <span className="text-[13px] leading-[19px] text-textItemBlur">
        {t(
          'sales_replies_mobile_sub',
          "A reply stops that deal's sequence right away."
        )}
      </span>
      <div className="flex gap-[6px] overflow-x-auto">
        <button
          type="button"
          onClick={() => view.setFilter(null)}
          className={clsx(
            pill,
            view.filter === null
              ? 'border-transparent bg-btnPrimary font-[600] text-white'
              : 'border-newTableBorder text-textItemBlur'
          )}
        >
          {t('sales_replies_all', 'All {{n}}', { n: view.all.length })}
        </button>
        {view.filters.map((one) => (
          <button
            key={one}
            type="button"
            onClick={() => view.setFilter(one)}
            className={clsx(
              pill,
              view.filter === one
                ? 'border-transparent bg-btnPrimary font-[600] text-white'
                : 'border-newTableBorder text-textItemBlur'
            )}
          >
            {`${view.labels[one]} ${view.countOf(one)}`}
          </button>
        ))}
      </div>
      <RepliesList
        replies={view.replies || []}
        selectedId={view.selectedId}
        onSelect={view.select}
      />
    </>
  );
};
