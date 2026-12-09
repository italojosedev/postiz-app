'use client';

import { FC, ReactNode } from 'react';
import Link from 'next/link';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdCheck,
  AdCurrency,
  AdLimitView,
  AdObjective,
  AdPlatform,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdMoney } from '@gitroom/frontend/components/ads/ads.format';
import { SpendLimit } from '@gitroom/frontend/components/ads/spend.limit';
import { MadeBy } from '@gitroom/frontend/components/ads/made.by';

// Client mirror of the checks of ads.service.ts, which stays the source of truth
// for both values and for what blocks "Send for approval"
export const MIN_DAILY_PER_PLATFORM_CENTS = 500;
export const GOOGLE_DESCRIPTION_MAX = 90;

type Translate = ReturnType<typeof useT>;

export const draftChecks = (draft: {
  name: string;
  objective: AdObjective | null;
  platforms: AdPlatform[];
  currency: AdCurrency;
  dailyBudgetCents: number;
  landing: { ok: boolean; status: number | null };
  copies: { text: string }[];
  assets: unknown[];
  connectedPlatforms: AdPlatform[];
  // C3-13: whether the campaign's organization has an active source
  sources: { org: string; sales: boolean; lead: boolean };
}): AdCheck[] => {
  const minimum =
    MIN_DAILY_PER_PLATFORM_CENTS * Math.max(draft.platforms.length, 1);
  const long = draft.copies.filter(
    ({ text }) => text.length > GOOGLE_DESCRIPTION_MAX
  ).length;

  const checks: AdCheck[] = [
    { key: 'name', ok: draft.name.trim() !== '', blocking: true },
    { key: 'objective', ok: draft.objective !== null, blocking: true },
    { key: 'platforms', ok: draft.platforms.length > 0, blocking: true },
    {
      key: 'budget',
      ok: draft.dailyBudgetCents >= minimum,
      blocking: true,
      params: {
        min: minimum,
        platforms: draft.platforms.length,
        currency: draft.currency,
      },
    },
    {
      key: 'landing',
      ok: draft.landing.ok,
      blocking: true,
      ...(draft.landing.status === null
        ? {}
        : { params: { status: draft.landing.status } }),
    },
    {
      key: 'variants',
      ok: draft.copies.length > 0 && draft.assets.length > 0,
      blocking: true,
    },
  ];

  // C3-13: what confirms the results must be connected before it goes out
  if (draft.objective === 'SALES') {
    checks.push({
      key: 'sales_source',
      ok: draft.sources.sales,
      blocking: true,
      params: { org: draft.sources.org },
    });
  }
  if (draft.objective === 'LEAD_GENERATION') {
    checks.push({
      key: 'lead_source',
      ok: draft.sources.lead,
      blocking: true,
      params: { org: draft.sources.org },
    });
  }

  if (draft.platforms.includes('GOOGLE_ADS')) {
    checks.push({
      key: 'google_length',
      ok: long === 0,
      blocking: false,
      params: { count: long, max: GOOGLE_DESCRIPTION_MAX },
    });
  }

  for (const platform of draft.platforms) {
    checks.push({
      key: 'platform_connected',
      ok: draft.connectedPlatforms.includes(platform),
      blocking: false,
      params: { platform },
    });
  }

  return checks;
};

export const platformName = (platform: string) =>
  platform === 'GOOGLE_ADS' ? 'Google Ads' : 'Meta';

const noSalesSource = (t: Translate, { params }: AdCheck) =>
  t(
    'ads_line_no_sales_source',
    '{{org}} has no sales source. Connect the gateway your store uses.',
    { org: params?.org }
  );

const noLeadSource = (t: Translate, { params }: AdCheck) =>
  t(
    'ads_line_no_lead_source',
    '{{org}} has no lead source. Connect your form or CRM.',
    { org: params?.org }
  );

// The checks a missing connection fails; their line links to Connections
const CONNECT_CHECKS: AdCheck['key'][] = ['sales_source', 'lead_source'];

// The message under a field, only for what a check says is wrong
export const checkFieldMessage = (
  t: Translate,
  check: AdCheck,
  hasAssets: boolean
) => {
  const { params } = check;
  switch (check.key) {
    case 'name':
      return t('ads_field_name', 'Give the campaign a name.');
    case 'objective':
      return t('ads_field_objective', 'Choose an objective.');
    case 'platforms':
      return t('ads_field_platforms', 'Choose at least one platform.');
    case 'budget': {
      const min = formatAdMoney(
        Number(params?.min),
        (params?.currency as AdCurrency) || 'USD'
      );
      return Number(params?.platforms) > 1
        ? t(
            'ads_field_budget_many',
            '{{n}} platforms need at least {{min}} a day.',
            {
              n: params?.platforms,
              min,
            }
          )
        : t('ads_field_budget_one', 'The minimum is {{min}} a day.', { min });
    }
    case 'landing':
      return params?.status
        ? Number(params.status) === 404
          ? t(
              'ads_field_landing_404',
              'This page was not found (404). Check the address.'
            )
          : t(
              'ads_check_landing_status',
              'This page did not answer correctly ({{status}}). Check the address.',
              { status: params.status }
            )
        : t(
            'ads_field_landing',
            'Use an https address, like https://example.com.'
          );
    case 'variants':
      return hasAssets
        ? t('ads_field_copies', 'Add at least one copy.')
        : t('ads_field_assets', 'Add at least one image or video.');
    case 'sales_source':
      return noSalesSource(t, check);
    case 'lead_source':
      return noLeadSource(t, check);
    default:
      return '';
  }
};

const checkLine = (t: Translate, check: AdCheck, variants: number) => {
  const { params } = check;
  switch (check.key) {
    case 'name':
      return check.ok
        ? t('ads_line_name_ok', 'Campaign name is set.')
        : t('ads_line_name', 'Campaign name is missing.');
    case 'objective':
      return check.ok
        ? t('ads_line_objective_ok', 'Objective is chosen.')
        : t('ads_line_objective', 'No objective is chosen.');
    case 'platforms':
      return check.ok
        ? t('ads_line_platforms_ok', 'At least one platform is chosen.')
        : t('ads_line_platforms', 'No platform is chosen.');
    case 'budget': {
      const min = formatAdMoney(
        Number(params?.min),
        (params?.currency as AdCurrency) || 'USD'
      );
      return check.ok
        ? t('ads_line_budget_ok', 'Daily budget covers the {{min}} minimum.', {
            min,
          })
        : t('ads_line_budget', 'Daily budget is under the {{min}} minimum.', {
            min,
          });
    }
    case 'landing':
      return check.ok
        ? t('ads_line_landing_ok', 'Landing page answers.')
        : t('ads_line_landing', 'Landing page was not found.');
    case 'variants':
      return check.ok
        ? t('ads_line_variants_ok', '{{n}} variants to run.', { n: variants })
        : t(
            'ads_line_variants',
            'No copies or assets, so there are no variants to run.'
          );
    case 'google_length':
      return check.ok
        ? t('ads_line_google_ok', 'Google Ads: all copies fit.')
        : Number(params?.count) === 1
        ? t(
            'ads_line_google_one',
            'Google Ads: 1 copy is over {{max}} characters and will be left out for Google.',
            { max: params?.max }
          )
        : t(
            'ads_line_google_many',
            'Google Ads: {{n}} copies are over {{max}} characters and will be left out for Google.',
            { n: params?.count, max: params?.max }
          );
    case 'platform_connected':
      return check.ok
        ? t('ads_line_connected', '{{platform}} is connected.', {
            platform: platformName(String(params?.platform)),
          })
        : t('ads_line_not_connected', '{{platform}} is not connected yet.', {
            platform: platformName(String(params?.platform)),
          });
    case 'sales_source':
      return check.ok
        ? t('ads_line_sales_source_ok', '{{org}} has a sales source.', {
            org: params?.org,
          })
        : noSalesSource(t, check);
    case 'lead_source':
      return check.ok
        ? t('ads_line_lead_source_ok', '{{org}} has a lead source.', {
            org: params?.org,
          })
        : noLeadSource(t, check);
  }
};

const Mark: FC<{ check: AdCheck }> = ({ check }) => {
  const failed = !check.ok && check.blocking;
  const warned = !check.ok && !check.blocking;
  return (
    <span
      data-mark={failed ? 'fail' : warned ? 'warn' : 'ok'}
      aria-hidden="true"
      className={`mt-[1px] w-[14px] shrink-0 text-center text-[13px] leading-[18px] ${
        failed ? 'text-[#f97066]' : warned ? 'text-[#ffac30]' : 'text-[#32d583]'
      }`}
    >
      {failed ? '✗' : warned ? '⚠' : '✓'}
    </span>
  );
};

const Card: FC<{ title: string; note?: string; children: ReactNode }> = ({
  title,
  note,
  children,
}) => (
  <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner">
    <div className="px-[20px] py-[14px] border-b border-newTableBorder">
      <b className="text-[15px] font-semibold text-newTextColor">{title}</b>
      {note && (
        <div className="text-[12px] text-textItemBlur mt-[2px]">{note}</div>
      )}
    </div>
    <div className="px-[20px] py-[12px]">{children}</div>
  </div>
);

const Row: FC<{ label: string; value: ReactNode; bad?: boolean }> = ({
  label,
  value,
  bad,
}) => (
  <div className="flex items-center justify-between py-[8px] text-[13px] border-b border-newTableBorder last:border-b-0">
    <span className="text-textItemBlur">{label}</span>
    <b className={bad ? 'text-[#f97066]' : 'text-newTextColor'}>{value}</b>
  </div>
);

// A value the agent has not written yet
const Pending: FC = () => (
  <i className="block h-[12px] w-[100px] rounded-[6px] bg-btnSimple" />
);

// An agent draft: who edited how many of its lines
export interface AdAsideDraft {
  drafting: boolean;
  lines: number;
  editors: { id: string; name: string; lines: number }[];
}

// The variant code is shown as a placeholder until there is one to show
export const trackingLink = (
  landingUrl: string,
  trackingKey: string | null,
  platform: AdPlatform | undefined,
  campaignId: string | null,
  code = '{variant id}'
) => {
  const source = platform === 'GOOGLE_ADS' ? 'google' : 'meta';
  const base = landingUrl || 'https://your-page.example';
  const join = base.includes('?') ? '&' : '?';
  return `${base}${join}utm_source=${source}&utm_campaign=${
    trackingKey || campaignId || '{campaign id}'
  }&utm_content=${code}`;
};

export const FormAside: FC<{
  currency: AdCurrency;
  limit?: AdLimitView;
  dailyBudgetCents: number;
  variants: number;
  platforms: AdPlatform[];
  madeBy: ReactNode;
  copies: { author?: string }[];
  checks: AdCheck[];
  failed: boolean;
  tracking: string;
  draft?: AdAsideDraft;
}> = ({
  currency,
  limit,
  dailyBudgetCents,
  variants,
  platforms,
  madeBy,
  copies,
  checks,
  failed,
  tracking,
  draft,
}) => {
  const t = useT();
  const money = (cents: number) => formatAdMoney(cents, currency);
  const byAi = copies.filter(({ author }) => author === 'AI').length;

  // #14: what is known so far, and that the page can be left
  if (draft?.drafting) {
    return (
      <div className="flex flex-col gap-[16px]">
        <Card title={t('ads_summary', 'Summary')}>
          <Row
            label={t('ads_summary_variants', 'Variants')}
            value={<Pending />}
          />
          <Row
            label={t('ads_summary_daily', 'Daily budget')}
            value={money(dailyBudgetCents)}
          />
          <Row
            label={t('ads_summary_platforms', 'Platforms')}
            value={<Pending />}
          />
          <Row
            label={t('ads_summary_drafted_by', 'Drafted by')}
            value={t('ads_ai_agent', 'AI agent')}
          />
        </Card>
        <div className="flex items-start gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[20px] py-[16px] text-[13px] leading-[1.5] text-textItemBlur">
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            className="mt-[2px] shrink-0"
            aria-hidden="true"
          >
            <circle
              cx="8"
              cy="8"
              r="6.7"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <path
              d="M8 7.2v4M8 4.7v.3"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
          <div>
            <b className="font-semibold text-newTextColor">
              {t('ads_draft_leave', 'You can leave this page.')}
            </b>{' '}
            {t(
              'ads_draft_leave_note',
              'The draft is saved under Draft in Campaigns when it is ready. Stopping keeps the lines already written.'
            )}
          </div>
        </div>
        <p className="text-[12px] text-textItemBlur">
          {t(
            'ads_draft_nothing_spent',
            'Nothing is spent while the agent writes.'
          )}
        </p>
      </div>
    );
  }

  const editor = draft?.editors[0];

  return (
    <div className="flex flex-col gap-[16px]">
      {limit && <SpendLimit limit={limit} addDailyCents={dailyBudgetCents} />}
      <Card title={t('ads_summary', 'Summary')}>
        <Row
          label={t('ads_summary_variants', 'Variants')}
          value={variants}
          bad={failed && variants === 0}
        />
        <Row
          label={t('ads_summary_daily', 'Daily budget')}
          value={money(dailyBudgetCents)}
        />
        {variants > 0 && (
          <Row
            label={t('ads_summary_per_variant', 'Per variant, if split evenly')}
            value={t('ads_a_day', '{{amount}} a day', {
              amount: money(Math.round(dailyBudgetCents / variants)),
            })}
          />
        )}
        <Row
          label={t('ads_summary_platforms', 'Platforms')}
          value={platforms.map(platformName).join(', ') || '—'}
        />
        {draft ? (
          <>
            <Row
              label={t('ads_summary_drafted_by', 'Drafted by')}
              value={t('ads_ai_agent', 'AI agent')}
            />
            {draft.editors.map(({ id, name, lines }) => (
              <Row
                key={id}
                label={t('ads_summary_edited_by', 'Edited by {{name}}', {
                  name,
                })}
                value={t(
                  'ads_summary_edited_lines',
                  '{{n}} of {{total}} lines',
                  {
                    n: lines,
                    total: draft.lines,
                  }
                )}
              />
            ))}
          </>
        ) : (
          <>
            <Row label={t('ads_summary_made_by', 'Made by')} value={madeBy} />
            <Row
              label={t('ads_summary_ai', 'Written by the AI agent')}
              value={t('ads_summary_ai_count', '{{n}} of {{total}} copies', {
                n: byAi,
                total: copies.length,
              })}
            />
          </>
        )}
      </Card>
      {draft && (
        <Card title={t('ads_marked', 'How it will be marked')}>
          <div className="flex flex-col gap-[12px] pb-[4px] pt-[2px]">
            <span className="flex flex-wrap gap-[8px]">
              <MadeBy
                by="ai"
                name={t('ads_made_by_ai_pill', 'Made by AI agent')}
              />
              {editor && (
                <MadeBy
                  by="human"
                  name={t('ads_edited_by_pill', 'Edited by {{name}}', {
                    name: editor.name,
                  })}
                />
              )}
            </span>
            <p className="text-[13px] leading-[1.5] text-textItemBlur">
              {t(
                'ads_marked_note',
                'The campaign keeps the AI mark because the agent created it. Your name is added from the first line you change, and each line shows who wrote it.'
              )}
            </p>
          </div>
        </Card>
      )}
      <Card title={t('ads_before_out', 'Before it goes out')}>
        <ul className="flex flex-col gap-[10px] text-[13px] text-newTextColor">
          {checks.map((check, index) => (
            <li key={`${check.key}-${index}`} className="flex gap-[8px]">
              <Mark check={check} />
              <span>
                {checkLine(t, check, variants)}
                {!check.ok && CONNECT_CHECKS.includes(check.key) && (
                  <>
                    {' '}
                    <Link href="/ads/connections" className="underline">
                      {t('ads_connect', 'Connect')}
                    </Link>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <Card
        title={t('ads_tracking', 'Tracking link')}
        note={t('ads_tracking_note', 'Added to every ad, no setup needed.')}
      >
        <code className="block break-all text-[12px] text-textItemBlur">
          {tracking}
        </code>
      </Card>
      <p className="text-[12px] text-textItemBlur">
        {t(
          'ads_aside_footer',
          'Nothing is spent yet. The campaign waits in Approvals and starts on Meta and Google once they are connected and it is approved.'
        )}
      </p>
    </div>
  );
};
