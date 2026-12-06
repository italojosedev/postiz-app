'use client';

import { FC, useRef } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  SalesDealView,
  SalesPipeline,
  useSalesActions,
  useSalesDeals,
  useSalesMembers,
  useSalesPlans,
  useSalesSettings,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { formatSalesMoney } from '@gitroom/frontend/components/sales/sales.format';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { Kpi } from '@gitroom/frontend/components/sales/kpi';
import {
  SALES_STAGES,
  SALES_WIN_BACK_STAGES,
  StageColumn,
  StageKey,
  stageOf,
  useStageLabels,
} from '@gitroom/frontend/components/sales/pipeline/stage.column';
import { MobilePipeline } from '@gitroom/frontend/components/sales/pipeline/mobile.pipeline';
import {
  useDealCommand,
  useMoveStage,
  DealPanel,
} from '@gitroom/frontend/components/sales/deal/deal.panel';
import { MobileDeal } from '@gitroom/frontend/components/sales/deal/mobile.deal';

const MIN_FITS = [40, 70];

// The filters of the screen live in the query, so a link keeps them
const Filters: FC<{ winBack: boolean }> = ({ winBack }) => {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const { data: members } = useSalesMembers();
  const { data: plans } = useSalesPlans();

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    router.replace(`?${next.toString()}`);
  };

  return (
    <>
      <label className="flex flex-col gap-[4px] text-[12px] text-textItemBlur">
        {t('sales_owner', 'Owner')}
        <select
          className={inputClass}
          value={params.get('owner') || ''}
          onChange={(event) => set('owner', event.target.value)}
        >
          <option value="">{t('sales_all_owners', 'All owners')}</option>
          {(members || []).map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-[4px] text-[12px] text-textItemBlur">
        {t('sales_plan', 'Sales plan')}
        <select
          className={inputClass}
          value={params.get('plan') || ''}
          onChange={(event) => set('plan', event.target.value)}
        >
          <option value="">{t('sales_all_plans', 'All plans')}</option>
          {(plans || []).map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name}
            </option>
          ))}
        </select>
      </label>
      {!winBack && (
        <label className="flex flex-col gap-[4px] text-[12px] text-textItemBlur">
          {t('sales_min_fit', 'Min Fit')}
          <select
            className={inputClass}
            value={params.get('minFit') || ''}
            onChange={(event) => set('minFit', event.target.value)}
          >
            <option value="">{t('sales_any_fit', 'Any')}</option>
            {MIN_FITS.map((fit) => (
              <option key={fit} value={fit}>
                {`${fit}+`}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
};

const Kpis: FC<{ deals: SalesDealView[]; winBack: boolean }> = ({
  deals,
  winBack,
}) => {
  const t = useT();
  const open = deals.filter((deal) =>
    winBack
      ? deal.winBackStage !== 'CLOSED'
      : deal.stage !== 'WON' && deal.stage !== 'LOST'
  );
  const value = open.reduce((sum, deal) => sum + (deal.valueCents || 0), 0);

  return (
    <div className="flex gap-[12px] flex-wrap">
      <Kpi label={t('sales_open_deals', 'Open deals')} value={open.length} />
      <Kpi
        label={t('sales_pipeline_value', 'Pipeline value')}
        value={formatSalesMoney(value, open[0]?.currency || 'BRL')}
        note={t('sales_per_month', '/ month')}
      />
      <Kpi
        label={t('sales_ready_call', 'Ready for a call')}
        value={open.filter((deal) => deal.ready).length}
        tone="good"
      />
      <Kpi
        label={t('sales_stale', 'Stale')}
        value={open.filter((deal) => deal.stale).length}
        tone="warn"
      />
    </div>
  );
};

// The pipeline (S#1) and, for WIN_BACK, the win-back board: the same board
// with the other stages
export const PipelineBoard: FC<{ pipeline: SalesPipeline }> = ({
  pipeline,
}) => {
  const t = useT();
  const mobile = useIsMobile();
  const router = useRouter();
  const params = useSearchParams();
  const winBack = pipeline === 'WIN_BACK';
  const owner = params.get('owner') || undefined;
  const plan = params.get('plan') || undefined;
  const minFit = !winBack && params.get('minFit');
  const filtered = !!(owner || plan || minFit);
  const { data: deals } = useSalesDeals({
    pipeline,
    ...(owner ? { owner } : {}),
    ...(plan ? { plan } : {}),
    ...(minFit ? { minFit: Number(minFit) } : {}),
  });
  const { data: settings } = useSalesSettings();
  const labels = useStageLabels();
  const actions = useSalesActions();
  const run = useDealCommand();
  const dragged = useRef<SalesDealView | null>(null);
  // the open deal lives in the query, so a link opens its panel
  const selected = params.get('deal') || undefined;
  const setSelected = (id?: string) => {
    const next = new URLSearchParams(params.toString());
    if (id) {
      next.set('deal', id);
    } else {
      next.delete('deal');
    }
    router.replace(`?${next.toString()}`);
  };
  // a card dropped on Reopened opens the deal it reopened into
  const move = useMoveStage(setSelected);

  const stages: StageKey[] = winBack ? SALES_WIN_BACK_STAGES : SALES_STAGES;
  const reopen = async (deal: SalesDealView) => {
    const result = await run(actions.reopen(deal.id));
    if (result.ok && result.data?.id) {
      setSelected(result.data.id);
    }
  };
  const onDragStart = (deal: SalesDealView, event: React.DragEvent) => {
    dragged.current = deal;
    event.dataTransfer?.setData('text/plain', deal.id);
  };
  const onDrop = (stage: StageKey) => {
    if (dragged.current) {
      move(dragged.current, stage);
    }
    dragged.current = null;
  };

  return (
    <SalesLayout
      active={winBack ? 'winback' : 'pipeline'}
      filters={<Filters winBack={winBack} />}
    >
      <div className="flex items-start justify-between gap-[12px]">
        <div className="flex flex-col">
          <h3 className="text-[20px] font-[600]">
            {winBack
              ? t('sales_win_back', 'Win-back')
              : t('sales_pipeline', 'Pipeline')}
          </h3>
          <span className="text-[13px] text-textItemBlur">
            {winBack
              ? t(
                  'sales_win_back_sub',
                  'Lost deals come back here after the days set for their reason.'
                )
              : t(
                  'sales_pipeline_sub',
                  'Every deal you decided to pursue, from first contact to won or lost.'
                )}
          </span>
        </div>
        {!mobile && !winBack && (
          <div className="flex gap-[8px]">
            <Link
              href="/sales/add"
              className="h-[40px] px-[16px] rounded-[8px] bg-btnSimple flex items-center"
            >
              {t('sales_add_deal', 'Add deal')}
            </Link>
            <Link
              href="/sales/search"
              className="h-[40px] px-[16px] rounded-[8px] bg-btnPrimary text-white font-[600] flex items-center"
            >
              {t('sales_find', 'Find businesses')}
            </Link>
          </div>
        )}
      </div>

      {deals && <Kpis deals={deals} winBack={winBack} />}

      {deals && !deals.length && !filtered ? (
        <div className="flex flex-col items-center gap-[12px] py-[40px] text-center">
          <b className="text-[16px]">
            {winBack
              ? t('sales_win_back_empty', 'Nothing to win back yet')
              : t('sales_pipeline_empty', 'No deals yet')}
          </b>
          {!winBack && (
            <>
              <span className="text-[13px] text-textItemBlur">
                {t(
                  'sales_pipeline_empty_note',
                  'Find businesses and accept the ones worth a call.'
                )}
              </span>
              <Link
                href="/sales/search"
                className="h-[40px] px-[16px] rounded-[8px] bg-btnPrimary text-white font-[600] flex items-center"
              >
                {t('sales_find', 'Find businesses')}
              </Link>
            </>
          )}
        </div>
      ) : (
        deals &&
        (mobile ? (
          <MobilePipeline
            stages={stages}
            deals={deals}
            onOpen={setSelected}
            onReopen={reopen}
          />
        ) : (
          <div className="flex gap-[12px] overflow-x-auto pb-[12px]">
            {stages.map((stage) => (
              <StageColumn
                key={stage}
                stage={stage}
                label={labels[stage]}
                deals={deals.filter((deal) => stageOf(deal) === stage)}
                maxDays={settings?.staleDays?.[stage as 'NEW']}
                onDrop={onDrop}
                onDragStart={onDragStart}
                onOpen={setSelected}
                onReopen={reopen}
              />
            ))}
          </div>
        ))
      )}

      {selected &&
        (mobile ? (
          <MobileDeal
            id={selected}
            onClose={() => setSelected(undefined)}
            onOpen={setSelected}
          />
        ) : (
          <DealPanel
            id={selected}
            onClose={() => setSelected(undefined)}
            onOpen={setSelected}
          />
        ))}
    </SalesLayout>
  );
};
