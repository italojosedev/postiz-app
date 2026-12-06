'use client';

import { FC, ReactNode, useState } from 'react';
import Link from 'next/link';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { SalesCandidateView } from '@gitroom/frontend/components/sales/sales.hooks';
import { fitTone } from '@gitroom/frontend/components/sales/sales.format';
import {
  ScoreChip,
  useFitLabels,
} from '@gitroom/frontend/components/sales/score.chip';
import { SignalChip } from '@gitroom/frontend/components/sales/signal.chip';
import {
  CandidateActions,
  CandidateSource,
  isReviewable,
  useDisqualifiedLabels,
  useSignalChips,
} from '@gitroom/frontend/components/sales/search/candidate.row';

// A card: tapping it opens the Fit breakdown, as a phone has no hover
const CandidateCard: FC<
  CandidateActions & { candidate: SalesCandidateView }
> = ({ candidate, onAccept, onDiscard }) => {
  const t = useT();
  const labels = useFitLabels();
  const disqualified = useDisqualifiedLabels();
  const chips = useSignalChips(candidate);
  const [open, setOpen] = useState(false);

  return (
    <div
      data-testid={`candidate-${candidate.id}`}
      className="flex flex-col gap-[10px] rounded-[12px] border border-newTableBorder p-[14px]"
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => event.key === 'Enter' && setOpen(!open)}
        className="flex flex-col gap-[8px]"
      >
        <div className="flex items-start justify-between gap-[8px]">
          <b className="text-[15px]">{candidate.name}</b>
          <ScoreChip
            kind="fit"
            value={candidate.fitScore}
            tone={fitTone(candidate.fitScore, !!candidate.disqualified)}
          />
        </div>
        <span className="text-[12px] text-textItemBlur">
          {candidate.address}
        </span>
        <div className="flex flex-wrap gap-[6px]">
          <CandidateSource source={candidate.source} />
          {chips.map((chip) => (
            <SignalChip key={chip.label} tone={chip.tone} label={chip.label} />
          ))}
        </div>
        {open && (
          <div className="flex flex-col gap-[6px] rounded-[8px] border border-newTableBorder p-[10px] text-[13px]">
            {candidate.fitParts.map((part) => (
              <div key={part.key} className="flex justify-between">
                <span>{labels[part.key] || part.key}</span>
                <b>{`+${part.points}`}</b>
              </div>
            ))}
            <div className="flex justify-between border-t border-newTableBorder pt-[6px]">
              <span>{t('sales_fit', 'Fit')}</span>
              <b>{`${candidate.fitScore} / 100`}</b>
            </div>
          </div>
        )}
      </div>
      {isReviewable(candidate) ? (
        <div className="flex gap-[10px] border-t border-newTableBorder pt-[10px]">
          <button
            type="button"
            onClick={() => onDiscard(candidate.id)}
            className="flex-1 h-[44px] rounded-[8px] bg-btnSimple font-[600]"
          >
            {t('sales_discard', 'Discard')}
          </button>
          <button
            type="button"
            onClick={() => onAccept(candidate.id)}
            className="flex-[2] h-[44px] rounded-[8px] bg-btnPrimary text-white font-[600]"
          >
            {t('sales_accept', 'Accept')}
          </button>
        </div>
      ) : candidate.duplicateOfDealId ? (
        <span className="text-[12px]">
          {t('sales_already_in_pipeline', 'Already in the pipeline')}{' '}
          <Link
            href={`/sales?deal=${candidate.duplicateOfDealId}`}
            className="underline"
          >
            {t('sales_open_pipeline', 'Open')}
          </Link>
        </span>
      ) : (
        <span className="text-[12px] text-textItemBlur">
          {candidate.disqualified
            ? disqualified[candidate.disqualified]
            : candidate.review === 'ACCEPTED'
            ? t('sales_accepted', 'Accepted')
            : t('sales_discarded', 'Discarded')}
        </span>
      )}
    </div>
  );
};

const Group: FC<{ title: string; children: ReactNode }> = ({
  title,
  children,
}) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-[10px]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex items-center justify-between rounded-[10px] border border-newTableBorder px-[14px] py-[12px] text-[14px] font-[600]"
      >
        {title}
        <span>{open ? '−' : '+'}</span>
      </button>
      {open && children}
    </div>
  );
};

// Mobile (#19): one card per business, with the pipeline duplicates and the
// disqualified in collapsed groups below
export const MobileReview: FC<
  CandidateActions & {
    candidates: SalesCandidateView[];
    duplicates: SalesCandidateView[];
    notFit: SalesCandidateView[];
  }
> = ({ candidates, duplicates, notFit, ...actions }) => {
  const t = useT();

  return (
    <div className="flex flex-col gap-[12px]">
      {candidates.map((candidate) => (
        <CandidateCard key={candidate.id} candidate={candidate} {...actions} />
      ))}
      {duplicates.length > 0 && (
        <Group
          title={t(
            'sales_in_pipeline_group',
            'Already in your pipeline ({{count}})',
            { count: duplicates.length }
          )}
        >
          {duplicates.map((candidate) => (
            <CandidateCard
              key={candidate.id}
              candidate={candidate}
              {...actions}
            />
          ))}
        </Group>
      )}
      {notFit.length > 0 && (
        <Group
          title={t('sales_not_a_fit', '{{count}} not a fit', {
            count: notFit.length,
          })}
        >
          {notFit.map((candidate) => (
            <CandidateCard
              key={candidate.id}
              candidate={candidate}
              {...actions}
            />
          ))}
        </Group>
      )}
    </div>
  );
};
