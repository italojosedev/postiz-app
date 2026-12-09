'use client';

import { FC } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  SalesPeriod,
  SalesPlanRates,
  SalesPlanView,
} from '@gitroom/frontend/components/sales/sales.hooks';
import type { reverseFunnel } from '@gitroom/frontend/components/sales/sales.format';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';

export type FunnelStatus = 'behind' | 'ahead' | 'even';
export type FunnelKey =
  | 'contacts'
  | 'replies'
  | 'meetings'
  | 'proposals'
  | 'won';

// The share of the current period gone by, counted from the start of the
// calendar month or quarter in UTC, as the API counts the actuals
export const elapsedShare = (period: SalesPeriod, now = new Date()) => {
  const year = now.getUTCFullYear();
  const first =
    now.getUTCMonth() - (period === 'QUARTER' ? now.getUTCMonth() % 3 : 0);
  const start = Date.UTC(year, first, 1);
  const end = Date.UTC(year, first + (period === 'QUARTER' ? 3 : 1), 1);
  return (now.getTime() - start) / (end - start);
};

// A rate is a whole percent from 1 to 100, as the DTO asks
export const validRate = (value: string) =>
  /^\d+$/.test(value) && +value >= 1 && +value <= 100;

// behind: below what the elapsed part of the period asks for; ahead: past the
// whole plan
export const stepStatus = (
  actual: number,
  planned: number,
  elapsed: number
): FunnelStatus =>
  actual > planned ? 'ahead' : actual < planned * elapsed ? 'behind' : 'even';

const TONE: Record<FunnelStatus, string> = {
  behind: 'text-[#ffac30]',
  ahead: 'text-[#32d583]',
  even: 'text-newTextColor',
};

// Which rate leads out of each step; the last step has none
const RATE_OF: Partial<Record<FunnelKey, keyof SalesPlanRates>> = {
  contacts: 'reply',
  replies: 'meeting',
  meetings: 'proposal',
  proposals: 'won',
};

export const FunnelStep: FC<{
  id: FunnelKey;
  label: string;
  planned: number;
  actual: number;
  status: FunnelStatus;
  rate?: { value: string; label: string; onChange: (value: string) => void };
}> = ({ id, label, planned, actual, status, rate }) => {
  const invalid = !!rate && !validRate(rate.value);

  return (
    <div
      data-testid={`funnel-${id}`}
      data-status={status}
      className="grid grid-cols-[1fr_96px_56px_56px] items-center gap-[8px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px]"
    >
      <span className="text-[14px]">{label}</span>
      {rate ? (
        <label className="flex items-center gap-[4px] text-[12px] text-textItemBlur">
          <input
            id={`plan-rate-${RATE_OF[id]}`}
            type="number"
            min={1}
            max={100}
            aria-label={rate.label}
            aria-invalid={invalid}
            className={clsx(
              inputClass,
              'w-[52px] !px-[6px] !py-[2px] !text-[12px]',
              invalid && '!border-[#f97066]'
            )}
            value={rate.value}
            onChange={(event) => rate.onChange(event.target.value)}
          />
          %
        </label>
      ) : (
        <span />
      )}
      <b className="text-right text-[15px]">{planned}</b>
      <span className={clsx('text-right text-[15px]', TONE[status])}>
        {actual}
      </span>
    </div>
  );
};

// The reverse funnel of S#8: what the goal needs at each step, next to what the
// deals linked to the plan did this period
export const Funnel: FC<{
  funnel: ReturnType<typeof reverseFunnel> | null;
  actual: SalesPlanView['actual'];
  elapsed: number;
  rates: Record<keyof SalesPlanRates, string>;
  onRate: (key: keyof SalesPlanRates, value: string) => void;
}> = ({ funnel, actual, elapsed, rates, onRate }) => {
  const t = useT();
  const steps: {
    id: FunnelKey;
    label: string;
    planned: number;
    actual: number;
  }[] = [
    {
      id: 'contacts',
      label: t('sales_step_contacted', 'Contacted'),
      planned: funnel?.contacts ?? 0,
      actual: actual.contacts,
    },
    {
      id: 'replies',
      label: t('sales_step_replied', 'Replied'),
      planned: funnel?.replies ?? 0,
      actual: actual.replies,
    },
    {
      id: 'meetings',
      label: t('sales_step_meetings', 'Meetings'),
      planned: funnel?.meetings ?? 0,
      actual: actual.meetings,
    },
    {
      id: 'proposals',
      label: t('sales_step_proposals', 'Proposals'),
      planned: funnel?.proposals ?? 0,
      actual: actual.proposals,
    },
    {
      id: 'won',
      label: t('sales_step_won', 'Won'),
      planned: funnel?.won ?? 0,
      actual: actual.won,
    },
  ];
  const rateLabels: Record<keyof SalesPlanRates, string> = {
    reply: t('sales_rate_reply', 'Reply rate'),
    meeting: t('sales_rate_meeting', 'Meeting rate'),
    proposal: t('sales_rate_proposal', 'Proposal rate'),
    won: t('sales_rate_won', 'Win rate'),
  };

  return (
    <div className="flex flex-col gap-[8px]">
      <div className="grid grid-cols-[1fr_96px_56px_56px] gap-[8px] px-[12px] text-[12px] text-textItemBlur">
        <span>{t('sales_funnel_stage', 'Stage')}</span>
        <span>{t('sales_funnel_rate', 'Rate to next')}</span>
        <span className="text-right">{t('sales_funnel_plan', 'Plan')}</span>
        <span className="text-right">{t('sales_funnel_actual', 'Actual')}</span>
      </div>
      {steps.map((step) => {
        const key = RATE_OF[step.id];
        return (
          <FunnelStep
            key={step.id}
            {...step}
            status={
              funnel ? stepStatus(step.actual, step.planned, elapsed) : 'even'
            }
            rate={
              key
                ? {
                    value: rates[key],
                    label: rateLabels[key],
                    onChange: (value) => onRate(key, value),
                  }
                : undefined
            }
          />
        );
      })}
    </div>
  );
};
