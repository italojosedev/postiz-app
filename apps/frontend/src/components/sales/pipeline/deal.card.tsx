'use client';

import { FC } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  SalesDealView,
  SalesWinBackStage,
} from '@gitroom/frontend/components/sales/sales.hooks';
import {
  daysIn,
  fitTone,
  isClosedStage,
  formatSalesMoney,
} from '@gitroom/frontend/components/sales/sales.format';
import { ScoreChip } from '@gitroom/frontend/components/sales/score.chip';

export const initialsOf = (name: string | null) =>
  (name || '?')
    .split(' ')
    .map((word) => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

// Doop DealCard: stale gets an amber edge, ready a green one
export const DealCard: FC<{
  deal: SalesDealView;
  onOpen: (id: string) => void;
  onReopen?: (deal: SalesDealView) => void;
  onDragStart?: (deal: SalesDealView, event: React.DragEvent) => void;
}> = ({ deal, onOpen, onReopen, onDragStart }) => {
  const t = useT();
  const winBack = deal.pipeline === 'WIN_BACK';
  const closed = isClosedStage(deal.stage ?? deal.winBackStage);
  const reengaged = (deal.winBackStage as SalesWinBackStage) === 'REENGAGED';

  return (
    <div
      data-testid="deal-card"
      data-stale={deal.stale}
      data-ready={deal.ready}
      draggable={!!onDragStart && !closed}
      onDragStart={(event) => onDragStart?.(deal, event)}
      onClick={() => onOpen(deal.id)}
      className={clsx(
        'rounded-[10px] border bg-newBgColor p-[12px] flex flex-col gap-[8px] cursor-pointer text-[12px]',
        deal.stale
          ? 'border-[#ffac30]'
          : deal.ready
          ? 'border-[#32d583]'
          : 'border-newTableBorder'
      )}
    >
      <div className="flex justify-between gap-[8px] text-[13px]">
        <b className="font-[600]">{deal.company.name}</b>
        {deal.valueCents !== null && (
          <span className="text-textItemBlur whitespace-nowrap">
            {`${formatSalesMoney(deal.valueCents, deal.currency)}/mo`}
          </span>
        )}
      </div>
      <span className="text-textItemBlur">
        {[
          deal.contact?.name || t('sales_no_contact', 'No contact name yet'),
          deal.company.city,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
      <div className="flex gap-[6px]">
        {!winBack && (
          <ScoreChip
            kind="fit"
            value={deal.fitScore}
            tone={fitTone(deal.fitScore, !!deal.fitParts?.disqualified)}
          />
        )}
        <ScoreChip
          kind="eng"
          value={deal.engagement}
          tone={fitTone(deal.engagement, false)}
        />
      </div>
      {deal.ready && (
        <span className="text-[#32d583] font-[500]">
          {t('sales_ready_call', 'Ready for a call')}
        </span>
      )}
      <div className="flex items-center justify-between gap-[8px] border-t border-newTableBorder pt-[8px]">
        <span className="flex-1 min-w-0 truncate text-textItemBlur">
          {deal.nextAction}
        </span>
        <span className={clsx(deal.stale && 'text-[#ffac30] font-[600]')}>
          {`${daysIn(deal.stageChangedAt)}d`}
        </span>
        <span
          title={deal.owner.name || ''}
          className="w-[22px] h-[22px] rounded-full bg-btnPrimary text-white text-[9px] font-[600] flex items-center justify-center"
        >
          {initialsOf(deal.owner.name)}
        </span>
      </div>
      {reengaged && onReopen && (
        <button
          type="button"
          className="h-[30px] rounded-[8px] bg-btnPrimary text-white font-[600]"
          onClick={(event) => {
            event.stopPropagation();
            onReopen(deal);
          }}
        >
          {t('sales_reopen', 'Reopen')}
        </button>
      )}
    </div>
  );
};
