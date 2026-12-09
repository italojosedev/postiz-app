'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  SalesDealView,
  SalesStage,
  SalesWinBackStage,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { DealCard } from '@gitroom/frontend/components/sales/pipeline/deal.card';

export type StageKey = SalesStage | SalesWinBackStage;

// The stages of each board, in the order the backend enums list them
export const SALES_STAGES: SalesStage[] = [
  'NEW',
  'IN_SEQUENCE',
  'REPLIED',
  'MEETING',
  'QUALIFIED',
  'PROPOSAL',
  'NEGOTIATION',
  'WON',
  'LOST',
];
export const SALES_WIN_BACK_STAGES: SalesWinBackStage[] = [
  'ELIGIBLE',
  'REQUALIFY',
  'NEW_OFFER',
  'IN_SEQUENCE',
  'REENGAGED',
  'REOPENED',
  'CLOSED',
];

export const stageOf = (deal: SalesDealView): StageKey | null =>
  deal.pipeline === 'WIN_BACK' ? deal.winBackStage : deal.stage;

export const useStageLabels = (): Record<StageKey, string> => {
  const t = useT();
  return {
    NEW: t('sales_stage_new', 'New'),
    IN_SEQUENCE: t('sales_stage_in_sequence', 'In sequence'),
    REPLIED: t('sales_stage_replied', 'Replied'),
    MEETING: t('sales_stage_meeting', 'Meeting'),
    QUALIFIED: t('sales_stage_qualified', 'Qualified'),
    PROPOSAL: t('sales_stage_proposal', 'Proposal'),
    NEGOTIATION: t('sales_stage_negotiation', 'Negotiation'),
    WON: t('sales_stage_won', 'Won'),
    LOST: t('sales_stage_lost', 'Lost'),
    ELIGIBLE: t('sales_wb_eligible', 'Eligible'),
    REQUALIFY: t('sales_wb_requalify', 'Requalify'),
    NEW_OFFER: t('sales_wb_new_offer', 'New offer'),
    REENGAGED: t('sales_wb_reengaged', 'Reengaged'),
    REOPENED: t('sales_wb_reopened', 'Reopened'),
    CLOSED: t('sales_wb_closed', 'Closed'),
  };
};

export const StageHeader: FC<{
  label: string;
  count: number;
  maxDays?: number;
}> = ({ label, count, maxDays }) => {
  const t = useT();
  return (
    <div className="flex items-baseline justify-between gap-[8px] border-b border-newTableBorder pb-[8px] text-[13px]">
      <span>
        <b className="font-[600]">{label}</b>{' '}
        <span className="text-textItemBlur">{count}</span>
      </span>
      {!!maxDays && (
        <span className="text-[12px] text-textItemBlur">
          {t('sales_max_days', 'max {{days}} days', { days: maxDays })}
        </span>
      )}
    </div>
  );
};

// One column of the board; dropping a card on it moves the deal here
export const StageColumn: FC<{
  stage: StageKey;
  label: string;
  deals: SalesDealView[];
  maxDays?: number;
  onDrop: (stage: StageKey) => void;
  onDragStart: (deal: SalesDealView, event: React.DragEvent) => void;
  onOpen: (id: string) => void;
  onReopen: (deal: SalesDealView) => void;
}> = ({
  stage,
  label,
  deals,
  maxDays,
  onDrop,
  onDragStart,
  onOpen,
  onReopen,
}) => {
  const t = useT();
  const [over, setOver] = useState(false);

  return (
    <div
      data-testid={`stage-${stage}`}
      className="w-[250px] flex-none flex flex-col gap-[10px]"
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        onDrop(stage);
      }}
    >
      <StageHeader label={label} count={deals.length} maxDays={maxDays} />
      {deals.map((deal) => (
        <DealCard
          key={deal.id}
          deal={deal}
          onOpen={onOpen}
          onReopen={onReopen}
          onDragStart={onDragStart}
        />
      ))}
      {over && (
        <div className="rounded-[10px] border border-dashed border-btnPrimary p-[16px] text-center text-[12px] text-textItemBlur">
          {t('sales_drop_to_move', 'Drop to move to {{stage}}', {
            stage: label,
          })}
        </div>
      )}
    </div>
  );
};
