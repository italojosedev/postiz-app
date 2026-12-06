'use client';

import { FC, useState } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  SalesDealView,
  useSalesSettings,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { DealCard } from '@gitroom/frontend/components/sales/pipeline/deal.card';
import {
  StageHeader,
  StageKey,
  stageOf,
  useStageLabels,
} from '@gitroom/frontend/components/sales/pipeline/stage.column';
import { isClosedStage } from '@gitroom/frontend/components/sales/sales.format';
import { useMoveStage } from '@gitroom/frontend/components/sales/deal/deal.panel';

const SWIPE_PX = 60;

// A card that moves to the next stage when swiped left and asks why when
// swiped right; the strip behind it does the same with a tap
const SwipeCard: FC<{
  deal: SalesDealView;
  next?: StageKey;
  nextLabel?: string;
  onOpen: (id: string) => void;
  onReopen: (deal: SalesDealView) => void;
}> = ({ deal, next, nextLabel, onOpen, onReopen }) => {
  const t = useT();
  const move = useMoveStage(onOpen);
  const [start, setStart] = useState<number | null>(null);
  const [dx, setDx] = useState(0);
  const closed = isClosedStage(stageOf(deal));
  const open = deal.pipeline === 'NEW_BUSINESS' && !closed;

  const release = () => {
    if (dx <= -SWIPE_PX && next && !closed) {
      move(deal, next);
    } else if (dx >= SWIPE_PX && open) {
      move(deal, 'LOST');
    }
    setStart(null);
    setDx(0);
  };

  return (
    <div className="relative rounded-[10px] overflow-hidden">
      {next && !closed && (
        <button
          type="button"
          onClick={() => move(deal, next)}
          className="absolute inset-y-0 end-0 w-[110px] bg-[#612bd3] text-white flex flex-col items-center justify-center text-[12px]"
        >
          {t('sales_move_to', 'Move to')}
          <b className="text-[15px]">{nextLabel}</b>
        </button>
      )}
      <div
        className="relative transition-transform"
        style={{ transform: `translateX(${dx}px)` }}
        onTouchStart={(event) => setStart(event.touches[0].clientX)}
        onTouchMove={(event) =>
          start !== null && setDx(event.touches[0].clientX - start)
        }
        onTouchEnd={release}
      >
        <DealCard deal={deal} onOpen={onOpen} onReopen={onReopen} />
      </div>
    </div>
  );
};

// Mobile (#18): the stages as tabs that scroll sideways, the cards of the
// current one below
export const MobilePipeline: FC<{
  stages: StageKey[];
  deals: SalesDealView[];
  onOpen: (id: string) => void;
  onReopen: (deal: SalesDealView) => void;
}> = ({ stages, deals, onOpen, onReopen }) => {
  const t = useT();
  const labels = useStageLabels();
  const { data: settings } = useSalesSettings();
  const [active, setActive] = useState(stages[0]);
  const inStage = (stage: StageKey) =>
    deals.filter((deal) => stageOf(deal) === stage);
  const next = stages[stages.indexOf(active) + 1];

  return (
    <div className="flex flex-col gap-[12px]">
      <div
        role="tablist"
        className="flex gap-[4px] overflow-x-auto rounded-[12px] border border-newTableBorder p-[4px]"
      >
        {stages.map((stage) => (
          <button
            key={stage}
            type="button"
            role="tab"
            aria-selected={stage === active}
            onClick={() => setActive(stage)}
            className={clsx(
              'h-[32px] px-[12px] rounded-[8px] text-[13px] whitespace-nowrap',
              stage === active && 'bg-boxHover font-[600]'
            )}
          >
            {`${labels[stage]} ${inStage(stage).length}`}
          </button>
        ))}
      </div>
      <StageHeader
        label={labels[active]}
        count={inStage(active).length}
        maxDays={
          settings?.staleDays?.[active as keyof typeof settings.staleDays]
        }
      />
      {inStage(active).map((deal) => (
        <SwipeCard
          key={deal.id}
          deal={deal}
          next={next}
          nextLabel={next && labels[next]}
          onOpen={onOpen}
          onReopen={onReopen}
        />
      ))}
      <span className="text-center text-[12px] text-textItemBlur">
        {t(
          'sales_swipe_hint',
          'Swipe left to move to the next stage · swipe right to mark lost (asks for the reason)'
        )}
      </span>
    </div>
  );
};
