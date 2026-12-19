'use client';

import { FC, KeyboardEvent, ReactNode, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import {
  SalesPlanBody,
  SalesPlanRates,
  SalesPlanView,
  useSalesActions,
  useSalesPlan,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import {
  parseAdMoney,
  toBudgetText,
} from '@gitroom/frontend/components/ads/ads.format';
import type { AdCurrency } from '@gitroom/frontend/components/ads/ads.hooks';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { AddField } from '@gitroom/frontend/components/sales/add/add.manual';
import {
  elapsedShare,
  Funnel,
  validRate,
} from '@gitroom/frontend/components/sales/plans/funnel';
import {
  MindMap,
  PlanFieldKey,
  planFunnel,
  PlanValues,
  useMapFields,
} from '@gitroom/frontend/components/sales/plans/mind.map';
import { MobilePlanOutline } from '@gitroom/frontend/components/sales/plans/mobile.plan.outline';
import { useSalesPresets } from '@gitroom/frontend/components/sales/plans/sales.presets';
import {
  BrandImportMenu,
  productMarkdown,
} from '@gitroom/frontend/components/sales/brand.import';
import type { BrandProduct } from '@gitroom/frontend/components/brand-hub/brand-hub.hooks';

const MAX_CHIPS = 30;
const MAX_CHIP_LENGTH = 60;

// The input that each read-only branch of the map sends you to
const FIELD_INPUT: Record<PlanFieldKey, string> = {
  goal: 'plan-goal',
  icp: 'plan-categories',
  funnel: 'plan-rate-reply',
  cadence: 'plan-cycle',
};

const ChipsInput: FC<{
  id: string;
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
}> = ({ id, label, values, onChange }) => {
  const t = useT();
  const [text, setText] = useState('');

  const add = () => {
    const chip = text.trim();
    setText('');
    if (
      chip &&
      chip.length <= MAX_CHIP_LENGTH &&
      values.length < MAX_CHIPS &&
      !values.includes(chip)
    ) {
      onChange([...values, chip]);
    }
  };

  return (
    <AddField label={label} htmlFor={id}>
      <div className="flex flex-wrap gap-[6px]">
        {values.map((value) => (
          <span
            key={value}
            className="inline-flex items-center gap-[6px] rounded-full bg-btnSimple px-[10px] py-[2px] text-[12px] font-[600]"
          >
            {value}
            <button
              type="button"
              aria-label={t('sales_remove_chip', 'Remove {{value}}', { value })}
              onClick={() => onChange(values.filter((item) => item !== value))}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <input
        id={id}
        className={inputClass}
        value={text}
        placeholder={t('sales_chip_add', 'Type and press Enter')}
        onChange={(event) => setText(event.target.value)}
        onBlur={add}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === 'Enter' || event.key === ',') {
            event.preventDefault();
            add();
          }
        }}
      />
    </AddField>
  );
};

const Card: FC<{
  title: string;
  note?: string;
  actions?: ReactNode;
  children: ReactNode;
}> = ({ title, note, actions, children }) => (
  <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner">
    <div className="flex items-start justify-between gap-[12px] border-b border-newTableBorder px-[16px] py-[12px]">
      <div className="flex flex-col">
        <h4 className="text-[15px] font-[600]">{title}</h4>
        {!!note && (
          <span className="text-[12px] text-textItemBlur">{note}</span>
        )}
      </div>
      {actions}
    </div>
    <div className="flex flex-col gap-[14px] p-[16px]">{children}</div>
  </section>
);

const Tab: FC<{
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}> = ({ active, onClick, children }) => (
  <button
    type="button"
    role="tab"
    aria-selected={active}
    onClick={onClick}
    className={clsx(
      'h-[32px] flex-1 rounded-[8px] px-[14px] text-[13px]',
      active ? 'bg-btnPrimary text-white' : 'bg-btnSimple'
    )}
  >
    {children}
  </button>
);

const optionalInt = (text: string, min: number, max: number) => {
  if (!text.trim()) {
    return { value: undefined, valid: true };
  }
  const value = Number(text);
  return {
    value,
    valid: Number.isInteger(value) && value >= min && value <= max,
  };
};

const Editor: FC<{ plan: SalesPlanView }> = ({ plan }) => {
  const t = useT();
  const router = useRouter();
  const toaster = useToaster();
  const mobile = useIsMobile();
  const actions = useSalesActions();
  const { mutate } = useSWRConfig();
  const presets = useSalesPresets();
  const currency = plan.currency as AdCurrency;
  const money = (cents: number | null) =>
    cents === null ? '' : toBudgetText(cents, currency);

  const [name, setName] = useState(plan.name);
  const [goal, setGoal] = useState(money(plan.goalCents));
  const [ticket, setTicket] = useState(money(plan.ticketCents));
  const [period, setPeriod] = useState(plan.period);
  const [cycle, setCycle] = useState(
    plan.cycleDays ? String(plan.cycleDays) : ''
  );
  const [rates, setRates] = useState(
    Object.fromEntries(
      Object.entries(plan.rates).map(([key, rate]) => [key, String(rate)])
    ) as Record<keyof SalesPlanRates, string>
  );
  const [categories, setCategories] = useState(plan.icp.categories);
  const [city, setCity] = useState(plan.icp.city || '');
  const [radius, setRadius] = useState(
    plan.icp.radiusKm ? String(plan.icp.radiusKm) : ''
  );
  const [exclude, setExclude] = useState(plan.icp.exclude);
  const [markdown, setMarkdown] = useState(plan.markdown);
  const [tab, setTab] = useState<'map' | 'markdown'>('map');
  const [side, setSide] = useState<'numbers' | 'map'>('numbers');
  const [saving, setSaving] = useState(false);

  const goalCents = goal.trim() ? parseAdMoney(goal, currency) : undefined;
  const ticketCents = ticket.trim()
    ? parseAdMoney(ticket, currency)
    : undefined;
  const cycleDays = optionalInt(cycle, 1, 365);
  const radiusKm = optionalInt(radius, 1, 50);
  const ratesOk = Object.values(rates).every(validRate);
  const valid =
    !!name.trim() &&
    name.trim().length <= 120 &&
    goalCents !== null &&
    ticketCents !== null &&
    cycleDays.valid &&
    radiusKm.valid &&
    ratesOk;

  const values: PlanValues = {
    goalCents: goalCents ?? undefined,
    ticketCents: ticketCents ?? undefined,
    currency: plan.currency,
    period,
    cycleDays: cycleDays.valid ? cycleDays.value : undefined,
    rates: {
      reply: Number(rates.reply),
      meeting: Number(rates.meeting),
      proposal: Number(rates.proposal),
      won: Number(rates.won),
    },
    icp: {
      categories,
      city: city.trim() || undefined,
      radiusKm: radiusKm.valid ? radiusKm.value : undefined,
      exclude,
    },
  };
  const fields = useMapFields(values);
  const funnel = planFunnel(values);
  const preset = presets.find((item) => item.id === plan.preset);

  const focusField = (key: PlanFieldKey) => {
    setSide('numbers');
    const focus = () => document.getElementById(FIELD_INPUT[key])?.focus();
    focus();
    // the numbers of a phone mount after the switch
    setTimeout(focus, 0);
  };

  const save = async () => {
    const body: SalesPlanBody = {
      name: name.trim(),
      ...(plan.preset ? { preset: plan.preset } : {}),
      ...(goalCents ? { goalCents } : {}),
      ...(ticketCents ? { ticketCents } : {}),
      currency: plan.currency,
      period,
      ...(cycleDays.value ? { cycleDays: cycleDays.value } : {}),
      rates: values.rates,
      // the coordinates a search saved stay as they were
      icp: {
        ...values.icp,
        ...(plan.icp.lat !== undefined ? { lat: plan.icp.lat } : {}),
        ...(plan.icp.lng !== undefined ? { lng: plan.icp.lng } : {}),
      },
      markdown,
    };
    setSaving(true);
    const result = await actions.updatePlan(plan.id, body);
    setSaving(false);
    if (!result.ok) {
      toaster.show(
        failureReason(result) ||
          t('sales_plan_save_failed', 'Could not save the plan.'),
        'warning'
      );
      return;
    }
    toaster.show(t('sales_plan_saved', 'Plan saved.'), 'success');
    await mutate(`/sales/plans/${plan.id}`);
    await mutate('/sales/plans');
  };

  const remove = async () => {
    const approved = await deleteDialog(
      t(
        'sales_delete_plan_note',
        'Delete this plan? Its deals stay in the pipeline without a plan.'
      ),
      t('sales_delete_plan_yes', 'Yes, delete it'),
      t('sales_delete_plan_title', 'Delete plan')
    );
    if (!approved) {
      return;
    }
    const result = await actions.deletePlan(plan.id);
    if (!result.ok) {
      toaster.show(
        failureReason(result) ||
          t('sales_plan_delete_failed', 'Could not delete the plan.'),
        'warning'
      );
      return;
    }
    await mutate('/sales/plans');
    router.push('/sales/plans');
  };

  // A product of the Brand names the plan and adds its branch to the map
  const importProduct = (product: BrandProduct) => {
    setName(product.name.slice(0, 120));
    const branch = productMarkdown(t, product);
    setMarkdown(markdown.trim() ? `${markdown.trimEnd()}\n${branch}` : branch);
    toaster.show(
      t('sales_brand_imported', 'Imported from {{name}}.', {
        name: product.name,
        interpolation: { escapeValue: false },
      }),
      'success'
    );
  };

  const periodWord =
    period === 'QUARTER'
      ? t('sales_period_quarter_word', 'quarter')
      : t('sales_period_month_word', 'month');

  const numbers = (
    <>
      <Card
        title={t('sales_goal_funnel', 'Goal and reverse funnel')}
        note={t(
          'sales_goal_funnel_note',
          'From the revenue you want back to the contacts it takes.'
        )}
      >
        <div className="flex flex-wrap gap-[12px]">
          <AddField label={t('sales_plan_name', 'Name')} htmlFor="plan-name">
            <input
              id="plan-name"
              className={inputClass}
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </AddField>
          <AddField
            label={t('sales_goal_per', 'Goal per {{period}}', {
              period: periodWord,
            })}
            htmlFor="plan-goal"
          >
            <input
              id="plan-goal"
              className={clsx(
                inputClass,
                goalCents === null && '!border-[#f97066]'
              )}
              inputMode="decimal"
              value={goal}
              onChange={(event) => setGoal(event.target.value)}
            />
          </AddField>
          <AddField
            label={t('sales_avg_ticket', 'Average ticket')}
            htmlFor="plan-ticket"
          >
            <input
              id="plan-ticket"
              className={clsx(
                inputClass,
                ticketCents === null && '!border-[#f97066]'
              )}
              inputMode="decimal"
              value={ticket}
              onChange={(event) => setTicket(event.target.value)}
            />
          </AddField>
          <AddField label={t('sales_period', 'Period')} htmlFor="plan-period">
            <select
              id="plan-period"
              className={inputClass}
              value={period}
              onChange={(event) =>
                setPeriod(event.target.value as SalesPlanView['period'])
              }
            >
              <option value="MONTH">{t('sales_period_month', 'Month')}</option>
              <option value="QUARTER">
                {t('sales_period_quarter', 'Quarter')}
              </option>
            </select>
          </AddField>
          <AddField
            label={t('sales_cycle_days', 'Cycle (days)')}
            htmlFor="plan-cycle"
          >
            <input
              id="plan-cycle"
              className={clsx(
                inputClass,
                !cycleDays.valid && '!border-[#f97066]'
              )}
              inputMode="numeric"
              value={cycle}
              onChange={(event) => setCycle(event.target.value)}
            />
          </AddField>
        </div>
        <Funnel
          funnel={funnel}
          actual={plan.actual}
          elapsed={elapsedShare(period)}
          rates={rates}
          onRate={(key, value) => setRates({ ...rates, [key]: value })}
        />
        {funnel && (
          <span className="text-[12px] text-textItemBlur">
            {t(
              'sales_funnel_note',
              '{{perWeek}} contacts a week. Actual counts the deals linked to this plan this {{period}}.',
              { perWeek: funnel.perWeek, period: periodWord }
            )}
          </span>
        )}
      </Card>
      <Card
        title={t('sales_icp', 'Ideal customer (ICP)')}
        note={t(
          'sales_icp_card_note',
          'Find businesses and the Fit score read these fields.'
        )}
      >
        <ChipsInput
          id="plan-categories"
          label={t('sales_categories', 'Categories')}
          values={categories}
          onChange={setCategories}
        />
        <div className="flex flex-wrap gap-[12px]">
          <AddField label={t('sales_around', 'Around')} htmlFor="plan-city">
            <input
              id="plan-city"
              className={inputClass}
              maxLength={120}
              value={city}
              onChange={(event) => setCity(event.target.value)}
            />
          </AddField>
          <AddField
            label={t('sales_radius_km', 'Radius (km)')}
            htmlFor="plan-radius"
          >
            <input
              id="plan-radius"
              className={clsx(
                inputClass,
                !radiusKm.valid && '!border-[#f97066]'
              )}
              inputMode="numeric"
              value={radius}
              onChange={(event) => setRadius(event.target.value)}
            />
          </AddField>
        </div>
        <ChipsInput
          id="plan-exclude"
          label={t('sales_exclude', 'Disqualifiers')}
          values={exclude}
          onChange={setExclude}
        />
      </Card>
    </>
  );

  const map = (
    <MindMap
      root={name || plan.name}
      fields={fields}
      markdown={markdown}
      onMarkdown={setMarkdown}
      onFocusField={focusField}
      pan={!mobile}
    />
  );

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-[12px]">
      <div className="flex flex-col gap-[4px]">
        <Link href="/sales/plans" className="text-[12px] text-textItemBlur">
          ‹ {t('sales_plans_back', 'Sales plans')}
        </Link>
        <div className="flex flex-wrap items-center gap-[10px]">
          <h3 className="text-[18px]">{name || plan.name}</h3>
          {preset && (
            <span className="rounded-full bg-btnSimple px-[10px] py-[2px] text-[12px] font-[600]">
              {t('sales_preset_badge', 'Preset: {{name}}', {
                name: preset.name,
              })}
            </span>
          )}
        </div>
      </div>
      <div className="flex gap-[8px]">
        <BrandImportMenu
          onPick={importProduct}
          align="start"
          className="h-[40px] rounded-[8px] bg-btnSimple px-[16px]"
        />
        {!mobile && (
          <>
            <button
              type="button"
              onClick={remove}
              className="h-[40px] rounded-[8px] bg-btnSimple px-[16px]"
            >
              {t('sales_delete_plan', 'Delete plan')}
            </button>
            <Link
              href="/sales/search"
              className="flex h-[40px] items-center rounded-[8px] bg-btnSimple px-[16px]"
            >
              {t('sales_find', 'Find businesses')}
            </Link>
          </>
        )}
        <button
          type="button"
          disabled={!valid || saving}
          onClick={save}
          className="h-[40px] rounded-[8px] bg-btnPrimary px-[16px] font-[600] text-white disabled:opacity-60"
        >
          {t('sales_save_plan', 'Save plan')}
        </button>
      </div>
    </div>
  );

  const banner = !!plan.preset && (
    <div className="rounded-[8px] border border-[#ffac30]/40 bg-[#ffac30]/10 px-[14px] py-[8px] text-[13px]">
      {t(
        'sales_preset_banner',
        'Starting values from public benchmarks and our estimates — replace with your own after 30 days.'
      )}
    </div>
  );

  if (mobile) {
    return (
      <div className="flex flex-col gap-[14px]">
        {header}
        {banner}
        <div role="tablist" className="flex gap-[8px]">
          <Tab active={side === 'numbers'} onClick={() => setSide('numbers')}>
            {t('sales_tab_numbers', 'Numbers')}
          </Tab>
          <Tab active={side === 'map'} onClick={() => setSide('map')}>
            {t('sales_tab_map', 'Map')}
          </Tab>
        </div>
        {side === 'numbers' ? (
          numbers
        ) : (
          <MobilePlanOutline
            values={values}
            markdown={markdown}
            onMarkdown={setMarkdown}
            onFocusField={focusField}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[14px]">
      {header}
      {banner}
      <div className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start gap-[16px]">
        <div className="flex flex-col gap-[16px]">{numbers}</div>
        <Card
          title={t('sales_mind_map', 'Mind map')}
          note={t(
            'sales_mind_map_note',
            'Dashed branches come from the fields on the left. The rest is your plan’s text: click a node to edit it.'
          )}
          actions={
            <div role="tablist" className="flex w-[200px] gap-[6px]">
              <Tab active={tab === 'map'} onClick={() => setTab('map')}>
                {t('sales_tab_map', 'Map')}
              </Tab>
              <Tab
                active={tab === 'markdown'}
                onClick={() => setTab('markdown')}
              >
                {t('sales_tab_markdown', 'Markdown')}
              </Tab>
            </div>
          }
        >
          {tab === 'map' ? (
            <>
              {map}
              <span className="text-[12px] text-textItemBlur">
                {t('sales_map_hint', 'Drag to pan, scroll to zoom.')}
              </span>
            </>
          ) : (
            <textarea
              aria-label={t('sales_tab_markdown', 'Markdown')}
              className={clsx(
                inputClass,
                'min-h-[420px] font-mono text-[13px]'
              )}
              maxLength={50000}
              value={markdown}
              onChange={(event) => setMarkdown(event.target.value)}
            />
          )}
        </Card>
      </div>
    </div>
  );
};

// S#8, and the phone's numbers and outline (frame 20)
export const PlanEditor: FC<{ id: string }> = ({ id }) => {
  const t = useT();
  const { data: plan, error } = useSalesPlan(id);

  return (
    <SalesLayout active="plans">
      {plan ? (
        <Editor key={plan.id} plan={plan} />
      ) : error ? (
        <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[10px] border border-[#f97066]/50 p-[12px] text-[#f97066]">
          <span>
            {t('sales_plan_load_failed', 'This plan could not be loaded.')}
          </span>
          <Link
            href="/sales/plans"
            className="h-[36px] px-[14px] flex items-center rounded-[8px] bg-btnSimple text-newTextColor"
          >
            {t('sales_plans_back', 'Sales plans')}
          </Link>
        </div>
      ) : (
        <span className="text-[13px] text-textItemBlur">
          {t('sales_loading', 'Loading')}
        </span>
      )}
    </SalesLayout>
  );
};
