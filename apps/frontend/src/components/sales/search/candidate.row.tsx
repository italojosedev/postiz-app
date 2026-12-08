'use client';

import { FC } from 'react';
import Link from 'next/link';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  FitDisqualified,
  SalesCandidateView,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { fitTone } from '@gitroom/frontend/components/sales/sales.format';
import { ScoreChip } from '@gitroom/frontend/components/sales/score.chip';
import { SignalChip } from '@gitroom/frontend/components/sales/signal.chip';
import { SourceBadge } from '@gitroom/frontend/components/sales/source.badge';

export type CandidateActions = {
  onAccept: (id: string) => void;
  onDiscard: (id: string) => void;
};

// A candidate that can be accepted: pending, not in the pipeline, not
// disqualified
export const isReviewable = (candidate: SalesCandidateView) =>
  candidate.review === 'PENDING' &&
  !candidate.duplicateOfDealId &&
  !candidate.disqualified;

export const useDisqualifiedLabels = (): Record<FitDisqualified, string> => {
  const t = useT();
  return {
    closed: t('sales_dq_closed', 'Closed permanently'),
    out_of_icp: t('sales_dq_out_of_icp', 'Outside the ideal profile'),
    customer: t('sales_dq_customer', 'Already a customer'),
    suppressed: t('sales_dq_suppressed', 'On your opt-out list'),
  };
};

// The needs and facts of a candidate, as chips: needs are reasons to call
export const useSignalChips = (candidate: SalesCandidateView) => {
  const t = useT();
  const { signals } = candidate;
  const chips: { tone: 'need' | 'info'; label: string }[] = [];

  if (signals?.noWebsite) {
    chips.push({
      tone: 'need',
      label: t('sales_sig_no_website', 'No website'),
    });
  }
  if (signals?.siteDown) {
    chips.push({
      tone: 'need',
      label: t('sales_sig_site_down', 'Website is down'),
    });
  }
  if (signals?.notHttps) {
    chips.push({
      tone: 'need',
      label: t('sales_sig_not_https', 'Site not https'),
    });
  }
  if (signals?.rating != null) {
    chips.push({
      tone: signals.rating < 4 ? 'need' : 'info',
      label: t('sales_sig_rating', 'Rating {{rating}} · {{count}} reviews', {
        rating: signals.rating,
        count: signals.reviewsCount ?? 0,
      }),
    });
  }
  if (signals?.openedMonthsAgo != null && signals.openedMonthsAgo <= 12) {
    chips.push({
      tone: 'need',
      label: t('sales_sig_opened', 'Opened {{count}} months ago', {
        count: signals.openedMonthsAgo,
      }),
    });
  }
  if (candidate.categories[0]) {
    chips.push({ tone: 'info', label: candidate.categories[0] });
  }
  return chips;
};

export const CandidateSource: FC<{ source: SalesCandidateView['source'] }> = ({
  source,
}) => {
  const t = useT();
  return (
    <SourceBadge
      source={source}
      label={
        source === 'csv'
          ? t('sales_source_csv', 'CSV')
          : source === 'scraper'
          ? t('sales_source_scraper', 'Scraper')
          : source === 'cnpj'
          ? t('sales_source_cnpj', 'CNPJ')
          : t('sales_source_google_maps', 'Google Maps')
      }
    />
  );
};

// One business of the review list (S#3)
export const CandidateRow: FC<
  CandidateActions & {
    candidate: SalesCandidateView;
    // undefined = the row cannot be selected
    selected?: boolean;
    onSelect?: (selected: boolean) => void;
  }
> = ({ candidate, selected, onSelect, onAccept, onDiscard }) => {
  const t = useT();
  const chips = useSignalChips(candidate);
  const disqualified = useDisqualifiedLabels();
  const reviewable = isReviewable(candidate);

  return (
    <div
      data-testid={`candidate-${candidate.id}`}
      className="flex flex-wrap items-center gap-[12px] rounded-[10px] border border-newTableBorder p-[12px]"
    >
      {onSelect && reviewable && (
        <input
          type="checkbox"
          aria-label={candidate.name}
          checked={!!selected}
          onChange={(event) => onSelect(event.target.checked)}
        />
      )}
      <div className="flex-1 min-w-[200px] flex flex-col gap-[4px]">
        <b className="text-[14px]">{candidate.name}</b>
        <span className="text-[12px] text-textItemBlur">
          {candidate.address}
        </span>
        <CandidateSource source={candidate.source} />
      </div>
      <div className="flex flex-wrap gap-[6px] flex-1 min-w-[200px]">
        {chips.map((chip) => (
          <SignalChip key={chip.label} tone={chip.tone} label={chip.label} />
        ))}
      </div>
      <ScoreChip
        kind="fit"
        value={candidate.fitScore}
        tone={fitTone(candidate.fitScore, !!candidate.disqualified)}
        parts={candidate.fitParts}
      />
      <div className="flex items-center gap-[8px] min-w-[170px] justify-end">
        {candidate.disqualified ? (
          <span className="text-[12px] text-textItemBlur">
            {disqualified[candidate.disqualified]}
          </span>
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
        ) : candidate.review === 'PENDING' ? (
          <>
            <button
              type="button"
              onClick={() => onDiscard(candidate.id)}
              className="h-[32px] px-[12px] rounded-[8px] bg-btnSimple text-[13px]"
            >
              {t('sales_discard', 'Discard')}
            </button>
            <button
              type="button"
              onClick={() => onAccept(candidate.id)}
              className="h-[32px] px-[12px] rounded-[8px] bg-btnPrimary text-white text-[13px] font-[600]"
            >
              {t('sales_accept', 'Accept')}
            </button>
          </>
        ) : (
          <span className="text-[12px] text-textItemBlur">
            {candidate.review === 'ACCEPTED'
              ? t('sales_accepted', 'Accepted')
              : t('sales_discarded', 'Discarded')}
          </span>
        )}
      </div>
    </div>
  );
};
