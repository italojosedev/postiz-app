'use client';

import { FC, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import {
  SalesPlanView,
  useSalesActions,
  useSalesPlans,
  useSalesSettings,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import {
  failureReason,
  formatSalesMoney,
  reverseFunnel,
} from '@gitroom/frontend/components/sales/sales.format';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import {
  elapsedShare,
  stepStatus,
} from '@gitroom/frontend/components/sales/plans/funnel';
import {
  SalesPreset,
  useSalesPresets,
} from '@gitroom/frontend/components/sales/plans/sales.presets';
import { MobilePlans } from '@gitroom/frontend/components/sales/plans/mobile.plans';

const PlanCard: FC<{ plan: SalesPlanView; presetName?: string }> = ({
  plan,
  presetName,
}) => {
  const t = useT();
  const planned =
    plan.goalCents && plan.ticketCents
      ? reverseFunnel(plan.goalCents, plan.ticketCents, plan.rates, plan.period)
          .won
      : 0;
  const status = planned
    ? stepStatus(plan.actual.won, planned, elapsedShare(plan.period))
    : null;
  const per =
    plan.period === 'QUARTER'
      ? t('sales_period_quarter_word', 'quarter')
      : t('sales_period_month_word', 'month');
  const goal = [
    plan.goalCents
      ? t('sales_plan_goal_per', '{{goal}} / {{period}}', {
          goal: formatSalesMoney(plan.goalCents, plan.currency),
          period: per,
        })
      : t('sales_plan_no_goal', 'No goal yet'),
    plan.ticketCents
      ? t('sales_plan_ticket', 'ticket {{ticket}}', {
          ticket: formatSalesMoney(plan.ticketCents, plan.currency),
        })
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Link
      href={`/sales/plans/${plan.id}`}
      data-testid={`plan-${plan.id}`}
      className="flex flex-col gap-[8px] rounded-[12px] border border-newTableBorder bg-newBgColor p-[14px]"
    >
      <div className="flex items-start justify-between gap-[8px]">
        <b className="text-[15px]">{plan.name}</b>
        {!!presetName && (
          <span className="text-[12px] text-textItemBlur">{presetName}</span>
        )}
      </div>
      <span className="text-[13px] text-textItemBlur">{goal}</span>
      <div className="flex items-center justify-between text-[13px]">
        <span>
          {planned
            ? t('sales_won_of', '{{won}} of {{planned}} deals', {
                won: plan.actual.won,
                planned,
              })
            : t('sales_no_data_yet', 'No data yet')}
        </span>
        {status && (
          <span
            className={clsx(
              status === 'behind' && 'text-[#ffac30]',
              status === 'ahead' && 'text-[#32d583]'
            )}
          >
            {status === 'behind'
              ? t('sales_status_behind', 'behind')
              : status === 'ahead'
              ? t('sales_status_ahead', 'ahead')
              : t('sales_status_even', 'on track')}
          </span>
        )}
      </div>
      {!!planned && (
        <div className="h-[6px] overflow-hidden rounded-full bg-btnSimple">
          <div
            className={clsx(
              'h-full',
              status === 'behind' ? 'bg-[#ffac30]' : 'bg-[#32d583]'
            )}
            style={{
              width: `${Math.min(100, (plan.actual.won / planned) * 100)}%`,
            }}
          />
        </div>
      )}
    </Link>
  );
};

const PresetCard: FC<{
  preset: SalesPreset;
  busy: boolean;
  onUse: (preset: SalesPreset) => void;
}> = ({ preset, busy, onUse }) => {
  const t = useT();

  return (
    <div
      data-testid={`preset-${preset.id}`}
      className="flex flex-col gap-[8px] rounded-[12px] border border-newTableBorder bg-newBgColor p-[14px]"
    >
      <b className="text-[15px]">{preset.name}</b>
      <span className="text-[13px] text-textItemBlur">
        {preset.description}
      </span>
      <div className="flex flex-wrap gap-[6px]">
        {preset.tags.map((tag) => (
          <span
            key={tag}
            className="rounded-full bg-btnSimple px-[8px] py-[2px] text-[11px] font-[600]"
          >
            {tag}
          </span>
        ))}
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => onUse(preset)}
        className="mt-[4px] h-[36px] self-start rounded-[8px] bg-btnSimple px-[14px] text-[13px] disabled:opacity-60"
      >
        {t('sales_use_preset', 'Use this preset')}
      </button>
    </div>
  );
};

// S#7 and mobile 25: the plans, and the presets to start one from
export const PlansList: FC = () => {
  const t = useT();
  const router = useRouter();
  const toaster = useToaster();
  const mobile = useIsMobile();
  const actions = useSalesActions();
  const { data: plans, error } = useSalesPlans();
  const { data: settings } = useSalesSettings();
  const presets = useSalesPresets();
  const [busy, setBusy] = useState(false);

  const use = async (preset: SalesPreset) => {
    setBusy(true);
    const result = await actions.createPlan({
      name: preset.name,
      preset: preset.id,
      currency: settings?.currency || 'BRL',
      period: 'MONTH',
      rates: preset.rates,
      icp: preset.icp,
      markdown: preset.markdown,
    });
    setBusy(false);
    if (!result.ok) {
      toaster.show(
        failureReason(result) ||
          t('sales_plan_create_failed', 'Could not create the plan.'),
        'warning'
      );
      return;
    }
    router.push(`/sales/plans/${result.data.id}`);
  };

  const body = error ? (
    <div className="rounded-[10px] border border-[#f97066]/50 p-[12px] text-[#f97066]">
      {t('sales_plans_load_failed', 'The plans could not be loaded.')}
    </div>
  ) : (
    <>
      {!!plans?.length && (
        <div
          className={clsx(
            'grid gap-[12px]',
            mobile ? 'grid-cols-1' : 'grid-cols-2'
          )}
        >
          {plans.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              presetName={presets.find((item) => item.id === plan.preset)?.name}
            />
          ))}
        </div>
      )}
      <div className="flex flex-col gap-[4px]">
        <h4 className="text-[15px] font-[600]">
          {t('sales_start_preset', 'Start from a preset')}
        </h4>
        <span className="text-[13px] text-textItemBlur">
          {t(
            'sales_start_preset_note',
            'Each preset fills the ICP, offers, cadence, objections and starting conversion rates. Replace the numbers with your own after 30 days.'
          )}
        </span>
      </div>
      <div
        className={clsx(
          'grid gap-[12px]',
          mobile ? 'grid-cols-1' : 'grid-cols-3'
        )}
      >
        {presets.map((preset) => (
          <PresetCard key={preset.id} preset={preset} busy={busy} onUse={use} />
        ))}
      </div>
    </>
  );

  return (
    <SalesLayout active="plans">
      {mobile ? (
        <MobilePlans>{body}</MobilePlans>
      ) : (
        <div className="flex flex-col gap-[16px]">
          <div className="flex items-start justify-between gap-[12px]">
            <div className="flex flex-col">
              <h3 className="text-[18px]">
                {t('sales_plans_title', 'Sales plans')}
              </h3>
              <span className="text-[13px] text-textItemBlur">
                {t(
                  'sales_plans_note',
                  'Goal, ideal customer, offers and cadence, drawn as a mind map. A plan’s ICP feeds Find businesses and the Fit score.'
                )}
              </span>
            </div>
          </div>
          {body}
        </div>
      )}
    </SalesLayout>
  );
};
