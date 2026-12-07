'use client';

import { FC, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import {
  SalesActionResult,
  useSalesActions,
  useSalesCandidates,
  useSalesPlans,
  useSalesSearch,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { serverMessage } from '@gitroom/frontend/components/ads/ads.format';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { SourceBadge } from '@gitroom/frontend/components/sales/source.badge';
import { SearchProgress } from '@gitroom/frontend/components/sales/search/search.progress';
import {
  CandidateRow,
  isReviewable,
} from '@gitroom/frontend/components/sales/search/candidate.row';
import { MobileReview } from '@gitroom/frontend/components/sales/search/mobile.review';

// S#3 (desktop) and #19 (mobile): the candidates of one search, to accept or
// discard one by one or in bulk
export const ReviewList: FC<{ id: string }> = ({ id }) => {
  const t = useT();
  const toaster = useToaster();
  const mobile = useIsMobile();
  const actions = useSalesActions();
  const { mutate } = useSWRConfig();
  const { data: search, error } = useSalesSearch(id);
  const { data: plans } = useSalesPlans();
  const [showDiscarded, setShowDiscarded] = useState(false);
  const { data: candidates, mutate: reload } = useSalesCandidates(
    id,
    showDiscarded ? 'all' : 'pending'
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [planChoice, setPlanChoice] = useState<string>();
  const [skipped, setSkipped] = useState(0);
  const [notFitOpen, setNotFitOpen] = useState(false);
  const planId = planChoice ?? search?.planId ?? '';

  // the candidates keep arriving while the search is checking them
  useEffect(() => {
    if (search) {
      reload();
    }
  }, [search?.enriched, search?.status]);

  // Runs one review call: whatever it answers the lists are asked again, so
  // a candidate someone else reviewed first drops out of this screen
  const review = async <T,>(
    call: Promise<SalesActionResult<T>>
  ): Promise<SalesActionResult<T>> => {
    const result = await call;
    if (!result.ok) {
      toaster.show(
        ('body' in result && serverMessage(result.body)) ||
          t('sales_review_failed', 'Could not save the review.'),
        'warning'
      );
    }
    setSelected([]);
    await mutate(
      (key) =>
        typeof key === 'string' &&
        (key.startsWith('/sales/searches') || key.startsWith('/sales/deals'))
    );
    return result;
  };

  const accept = async (ids: string[]) => {
    const result = await review(actions.accept(ids, planId || undefined));
    setSkipped(result.ok ? result.data.skipped.length : 0);
  };
  const discard = async (ids: string[]) => {
    await review(actions.discard(ids));
  };

  const all = candidates || [];
  const rows = all.filter((candidate) => !candidate.disqualified);
  const notFit = all.filter((candidate) => candidate.disqualified);
  const selectable = rows.filter(isReviewable);
  const pending = selectable.length;
  const csv = search?.query.origin !== undefined;
  const running = search?.status === 'RUNNING';
  const handlers = {
    onAccept: (candidateId: string) => accept([candidateId]),
    onDiscard: (candidateId: string) => discard([candidateId]),
  };

  if (!search) {
    return (
      <SalesLayout active="review">
        {error ? (
          <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[10px] border border-[#f97066]/50 p-[12px] text-[#f97066]">
            <span>
              {t(
                'sales_search_load_failed',
                'This search could not be loaded.'
              )}
            </span>
            <Link
              href="/sales/search"
              className="h-[36px] px-[14px] flex items-center rounded-[8px] bg-btnSimple text-newTextColor"
            >
              {t('sales_search_again', 'Search again')}
            </Link>
          </div>
        ) : (
          <span className="text-textItemBlur">
            {t('sales_loading', 'Loading')}
          </span>
        )}
      </SalesLayout>
    );
  }

  return (
    <SalesLayout active="review">
      <div className="flex flex-col gap-[6px]">
        <Link href="/sales/search" className="text-[12px] text-textItemBlur">
          {t('sales_back_to_search', '‹ Find businesses')}
        </Link>
        <div className="flex flex-wrap items-center gap-[10px]">
          <h3 className="text-[18px]">
            {csv
              ? t('sales_imported_from', 'Imported from {{origin}}', {
                  origin: search.query.origin,
                })
              : [search.query.text, search.query.city]
                  .filter(Boolean)
                  .join(' · ')}
          </h3>
          <SourceBadge
            source={csv ? 'csv' : 'google'}
            label={
              csv
                ? t('sales_source_csv', 'CSV')
                : t('sales_source_google_maps', 'Google Maps')
            }
          />
        </div>
        <span className="text-[13px] text-textItemBlur">
          {t('sales_found_pending', '{{found}} found · {{pending}} to review', {
            found: search.found,
            pending,
          })}
        </span>
      </div>

      {running && !csv && <SearchProgress search={search} />}
      {search.status === 'FAILED' && (
        <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[10px] border border-[#f97066]/50 p-[12px] text-[#f97066]">
          <span>
            {search.failure ||
              t('sales_search_not_finished', 'The search did not finish')}
          </span>
          <Link
            href="/sales/search"
            className="h-[36px] px-[14px] flex items-center rounded-[8px] bg-btnSimple text-newTextColor"
          >
            {t('sales_search_again', 'Search again')}
          </Link>
        </div>
      )}
      {skipped > 0 && (
        <span className="rounded-[8px] border border-newTableBorder px-[12px] py-[8px] text-[13px]">
          {t(
            'sales_skipped_note',
            '{{count}} were already reviewed by someone else.',
            { count: skipped }
          )}
        </span>
      )}

      {!mobile && (
        <div className="flex flex-wrap items-center gap-[12px] text-[13px]">
          <label className="flex items-center gap-[6px]">
            <input
              type="checkbox"
              checked={pending > 0 && selected.length === pending}
              disabled={pending === 0}
              onChange={(event) =>
                setSelected(
                  event.target.checked
                    ? selectable.map((candidate) => candidate.id)
                    : []
                )
              }
            />
            {t('sales_select_all', 'Select all')}
          </label>
          <label className="flex items-center gap-[6px]">
            {t('sales_accept_to_plan', 'Accept to plan')}
            <select
              className={`${inputClass} !w-[180px]`}
              value={planId}
              onChange={(event) => setPlanChoice(event.target.value)}
            >
              <option value="">{t('sales_no_plan', 'No plan')}</option>
              {(plans || []).map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </select>
          </label>
          {selected.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => discard(selected)}
                className="h-[36px] px-[14px] rounded-[8px] bg-btnSimple"
              >
                {t('sales_discard_n', 'Discard {{count}}', {
                  count: selected.length,
                })}
              </button>
              <button
                type="button"
                onClick={() => accept(selected)}
                className="h-[36px] px-[14px] rounded-[8px] bg-btnPrimary text-white font-[600]"
              >
                {t('sales_accept_n', 'Accept {{count}}', {
                  count: selected.length,
                })}
              </button>
            </>
          )}
          <label className="flex items-center gap-[6px] ms-auto">
            <input
              type="checkbox"
              checked={showDiscarded}
              onChange={(event) => setShowDiscarded(event.target.checked)}
            />
            {t('sales_show_discarded', 'Show discarded')}
          </label>
        </div>
      )}

      {search.status === 'DONE' && search.found === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[10px] border border-newTableBorder p-[14px]">
          <b>
            {t('sales_no_businesses', 'No businesses found for this search.')}
          </b>
          <Link href="/sales/search" className="underline">
            {t('sales_search_again', 'Search again')}
          </Link>
        </div>
      )}
      {candidates &&
        search.status === 'DONE' &&
        search.found > 0 &&
        pending === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[10px] border border-newTableBorder p-[14px]">
            <b>{t('sales_all_reviewed', 'All reviewed')}</b>
            <Link href="/sales" className="underline">
              {t('sales_go_to_pipeline', 'Go to the pipeline')}
            </Link>
          </div>
        )}

      {mobile ? (
        <MobileReview
          candidates={rows.filter((row) => !row.duplicateOfDealId)}
          duplicates={rows.filter((row) => row.duplicateOfDealId)}
          notFit={notFit}
          {...handlers}
        />
      ) : (
        <div className="flex flex-col gap-[10px]">
          {rows.map((candidate) => (
            <CandidateRow
              key={candidate.id}
              candidate={candidate}
              selected={selected.includes(candidate.id)}
              onSelect={(on) =>
                setSelected(
                  on
                    ? [...selected, candidate.id]
                    : selected.filter((value) => value !== candidate.id)
                )
              }
              {...handlers}
            />
          ))}
          {notFit.length > 0 && (
            <>
              <button
                type="button"
                aria-expanded={notFitOpen}
                onClick={() => setNotFitOpen(!notFitOpen)}
                className="flex items-center gap-[8px] rounded-[10px] border border-dashed border-newTableBorder px-[14px] py-[12px] text-[14px] font-[600]"
              >
                <span>{notFitOpen ? '▾' : '▸'}</span>
                <span>
                  {t('sales_not_a_fit', '{{count}} not a fit', {
                    count: notFit.length,
                  })}
                </span>
              </button>
              {notFitOpen &&
                notFit.map((candidate) => (
                  <CandidateRow
                    key={candidate.id}
                    candidate={candidate}
                    {...handlers}
                  />
                ))}
            </>
          )}
        </div>
      )}
    </SalesLayout>
  );
};
