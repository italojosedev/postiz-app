'use client';

import { FC, ReactNode } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdCampaignView,
  AdMetricsNumbers,
  AdMetricsView,
  AdPlatform,
  AdRange,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  formatAdCount,
  formatAdMoney,
  formatAdRoas,
} from '@gitroom/frontend/components/ads/ads.format';
import { PlatformIcons } from '@gitroom/frontend/components/ads/list/ads.table';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { useNativeTypeLabels } from '@gitroom/frontend/components/ads/detail/platforms.tab';
import { RoasChart } from '@gitroom/frontend/components/ads/detail/roas.chart';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';

dayjs.extend(relativeTime);

export const AD_RANGES: AdRange[] = ['today', '7d', '30d', 'month'];

const useRangeLabels = (): Record<AdRange, string> => {
  const t = useT();
  return {
    today: t('ads_range_today', 'Today'),
    '7d': t('ads_range_7d', 'Last 7 days'),
    '30d': t('ads_range_30d', 'Last 30 days'),
    month: t('ads_range_month', 'This month'),
  };
};

// What a platform that writes its own texts runs, by its native type: its
// total row is named after it
const useWrittenNames = (): Record<string, string> => {
  const t = useT();
  return {
    SEARCH: t('ads_metrics_search_name', 'Google Search'),
  };
};

export const AdRangeSelect: FC<{
  value: AdRange;
  onChange: (range: AdRange) => void;
}> = ({ value, onChange }) => {
  const t = useT();
  const labels = useRangeLabels();
  return (
    <div className="ms-auto w-[150px]">
      <select
        aria-label={t('ads_range', 'Range')}
        className={inputClass}
        value={value}
        onChange={(e) => onChange(e.target.value as AdRange)}
      >
        {AD_RANGES.map((range) => (
          <option key={range} value={range}>
            {labels[range]}
          </option>
        ))}
      </select>
    </div>
  );
};

// "Meta", "Meta and Google Ads": the names of the platforms in a sentence
export const usePlatformList = () => {
  const t = useT();
  return (platforms: AdPlatform[]) => {
    const names = platforms.map(platformName);
    return names.length > 1
      ? t('ads_metrics_and', '{{list}} and {{last}}', {
          list: names.slice(0, -1).join(', '),
          last: names[names.length - 1],
        })
      : names[0] || '';
  };
};

// C2-13: where the numbers come from and when they were last read
export const TelemetryNote: FC<{ metrics?: AdMetricsView }> = ({ metrics }) => {
  const t = useT();
  const platformList = usePlatformList();
  if (!metrics) {
    return null;
  }
  const platforms = platformList(metrics.platforms);
  return (
    <span className="text-[13px] text-textItemBlur">
      {metrics.pulledAt
        ? t(
            'ads_metrics_pulled',
            'Pulled from {{platforms}} every hour. Last pull {{ago}}.',
            { platforms, ago: dayjs(metrics.pulledAt).fromNow() }
          )
        : t(
            'ads_metrics_not_pulled',
            'Pulled from {{platforms}} every hour. Not pulled yet.',
            { platforms }
          )}
    </span>
  );
};

const Tile: FC<{ label: string; value: string; danger?: boolean }> = ({
  label,
  value,
  danger,
}) => (
  <div
    className={clsx(
      'flex min-w-0 flex-col gap-[2px] rounded-[12px] border bg-newTableHeader px-[16px] py-[12px]',
      danger ? 'border-[#f97066]' : 'border-newTableBorder'
    )}
  >
    <span className="text-[12px] text-textItemBlur">{label}</span>
    <b className="text-[22px] font-semibold md:text-[26px]">{value}</b>
  </div>
);

// "Above 1.0" in green or "Below 1.0" in red; label replaces the words (the
// matrix's "Best, above 1.0" and "Worst")
export const RoasFlag: FC<{ below: boolean; label?: string }> = ({
  below,
  label,
}) => {
  const t = useT();
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-[5px] whitespace-nowrap text-[12px] font-semibold',
        below ? 'text-[#f97066]' : 'text-[#32d583]'
      )}
    >
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
        {below ? (
          <path
            d="M8 3v9M4 8.5l4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <>
            <circle
              cx="8"
              cy="8"
              r="6.7"
              stroke="currentColor"
              strokeWidth="1.6"
            />
            <path
              d="M5.2 8.2l1.9 1.9 3.7-3.9"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
      </svg>
      {label ??
        (below
          ? t('ads_roas_below', 'Below 1.0')
          : t('ads_roas_above', 'Above 1.0'))}
    </span>
  );
};

// Columns from the third on are numbers; with flag, the last one is the
// "Above 1.0" / "Below 1.0" flag
const MetricsTable: FC<{
  title: string;
  note?: string;
  footer?: string;
  grid: string;
  flag?: boolean;
  mobile?: boolean;
  header: string[];
  rows: { key: string; cells: ReactNode[] }[];
}> = ({ title, note, footer, grid, flag, mobile, header, rows }) => {
  const t = useT();
  const columns = clsx('grid items-center', grid);
  const cell = (content: ReactNode, index: number) => (
    <span
      key={index}
      className={clsx(
        'min-w-0',
        index > 1 &&
          !(flag && index === header.length - 1) &&
          'text-end tabular-nums',
        index > 1 && mobile && index === header.length - 1 && 'font-semibold'
      )}
    >
      {content}
    </span>
  );
  return (
    <div className="flex flex-col overflow-hidden rounded-[12px] border border-newTableBorder bg-newBgColorInner">
      <div className="flex flex-col border-b border-newTableBorder px-[14px] py-[12px] md:px-[20px] md:py-[14px]">
        <b className="text-[15px] font-semibold">{title}</b>
        {note && (
          <small className="text-[12px] text-textItemBlur md:text-[13px]">
            {note}
          </small>
        )}
      </div>
      <div
        className={clsx(
          columns,
          'bg-newTableHeader text-[12px] text-textItemBlur'
        )}
      >
        {header.map(cell)}
      </div>
      {rows.length ? (
        rows.map((row) => (
          <div
            key={row.key}
            data-testid={row.key}
            className={clsx(
              columns,
              'border-t border-newTableBorder text-[13px]'
            )}
          >
            {row.cells.map(cell)}
          </div>
        ))
      ) : (
        <span className="border-t border-newTableBorder px-[14px] py-[12px] text-[13px] text-textItemBlur md:px-[20px]">
          {t('ads_no_results', 'No results yet')}
        </span>
      )}
      {footer && (
        <small className="border-t border-newTableBorder px-[14px] py-[10px] text-[11px] text-textItemBlur md:px-[20px]">
          {footer}
        </small>
      )}
    </div>
  );
};

// C3-19 (#4): where purchases come from, and what each platform claims it
// sold; the claims are never counted
const ClaimsPanel: FC<{ metrics: AdMetricsView; gateway: string }> = ({
  metrics,
  gateway,
}) => {
  const t = useT();
  const platformList = usePlatformList();
  const count = (n: number) => formatAdCount(n, metrics.currency);
  const confirmed = metrics.totals.purchases ?? 0;
  const claimed = metrics.claims.reduce(
    (sum, { claimedPurchases }) => sum + claimedPurchases,
    0
  );
  const values = {
    platforms: platformList(metrics.claims.map(({ platform }) => platform)),
    claimed: count(claimed),
    missing: count(claimed - confirmed),
    gateway,
  };
  const several = metrics.claims.length > 1;
  // what the platforms claimed, then what was not found, each one or many
  const claimedText = several
    ? claimed === 1
      ? t(
          'ads_claims_claimed_between_one',
          '{{platforms}} claimed 1 purchase between them',
          values
        )
      : t(
          'ads_claims_claimed_between',
          '{{platforms}} claimed {{claimed}} purchases between them',
          values
        )
    : claimed === 1
    ? t('ads_claims_claimed_one', '{{platforms}} claimed 1 purchase', values)
    : t(
        'ads_claims_claimed',
        '{{platforms}} claimed {{claimed}} purchases',
        values
      );
  const missingText =
    claimed - confirmed === 1
      ? t('ads_claims_missing_one', '1 was not found in {{gateway}}.', values)
      : t(
          'ads_claims_missing',
          '{{missing}} were not found in {{gateway}}.',
          values
        );
  const notFound = claimed <= confirmed ? '' : `${claimedText}; ${missingText}`;

  return (
    <div
      data-testid="claims-panel"
      className="flex items-center gap-[24px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[20px] py-[16px]"
    >
      <span
        aria-hidden="true"
        className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-[8px] bg-newColColor text-[16px] font-bold"
      >
        {gateway.charAt(0)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <b className="text-[15px] font-semibold">
          {t(
            'ads_claims_title',
            'Purchases come from {{gateway}}, not from the ad platforms',
            { gateway }
          )}
        </b>
        <span className="text-[13px] leading-[1.5] text-textItemBlur">
          {[
            t(
              'ads_claims_matched',
              'Each paid order is matched to a variant by its tracking link.'
            ),
            notFound,
            t(
              'ads_claims_only',
              'ROAS, the 48 hour alert and what the agent learns from use only the {{n}} confirmed.',
              { n: count(confirmed) }
            ),
          ]
            .filter(Boolean)
            .join(' ')}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end">
        <span className="text-[12px] text-textItemBlur">
          {t('ads_claims_confirmed', '{{gateway}} confirmed', { gateway })}
        </span>
        <b className="text-[22px] font-semibold">{count(confirmed)}</b>
      </span>
      {metrics.claims.map(({ platform, claimedPurchases }) => (
        <span key={platform} className="flex shrink-0 flex-col items-end">
          <span className="text-[12px] text-textItemBlur">
            {t('ads_claims_platform', '{{platform}} claims', {
              platform: platformName(platform),
            })}
          </span>
          <span className="text-[22px] text-textItemBlur">
            {count(claimedPurchases)}
          </span>
        </span>
      ))}
    </div>
  );
};

// #4 / #18 (C2-13, C3-19). A number is shown only once Postiz measured or
// confirmed it: spend before the first pull is not, and purchases and leads
// wait for a source. The tiles and the columns follow the objective: Sales
// shows purchases and ROAS, Lead generation leads and their cost
export const TelemetryTab: FC<{
  campaign: AdCampaignView;
  metrics?: AdMetricsView;
  failed?: boolean;
  range: AdRange;
  mobile?: boolean;
}> = ({ campaign, metrics, failed, range, mobile }) => {
  const t = useT();
  const nativeTypes = useNativeTypeLabels();
  const writtenNames = useWrittenNames();
  const none = t('ads_none', '—');

  if (failed) {
    return (
      <span className="text-[13px] text-[#f97066]">
        {t('ads_metrics_failed', 'Could not load the results.')}
      </span>
    );
  }
  if (!metrics) {
    return <LoadingComponent />;
  }

  const measured = !!metrics.pulledAt;
  const sells = metrics.objective === 'SALES';
  const collects = metrics.objective === 'LEAD_GENERATION';
  const money = (cents: number) => formatAdMoney(cents, metrics.currency);
  const count = (n: number) => formatAdCount(n, metrics.currency);
  const cpc = ({ cpcCents }: AdMetricsNumbers) =>
    cpcCents === null ? none : money(cpcCents);
  const confirmed = (n: number | null) => (n === null ? none : count(n));
  const cpl = ({ cplCents }: AdMetricsNumbers) =>
    cplCents === null ? none : money(cplCents);
  const { totals } = metrics;
  const totalRoas = totals.roas === null ? null : formatAdRoas(totals.roas);

  const spendLabel = mobile
    ? t('ads_metrics_spend_range', 'Spend, {{range}}', {
        range: {
          today: t('ads_range_short_today', 'today'),
          '7d': t('ads_range_short_7d', '7 days'),
          '30d': t('ads_range_short_30d', '30 days'),
          month: t('ads_range_short_month', 'this month'),
        }[range],
      })
    : t('ads_column_spend', 'Spend');
  const tiles = {
    spend: (
      <Tile
        key="spend"
        label={spendLabel}
        value={measured ? money(totals.spendCents) : none}
      />
    ),
    impressions: (
      <Tile
        key="impressions"
        label={t('ads_column_impressions', 'Impressions')}
        value={measured ? count(totals.impressions) : none}
      />
    ),
    cpc: (
      <Tile
        key="cpc"
        label={t('ads_column_cpc', 'CPC')}
        value={measured ? cpc(totals) : none}
      />
    ),
    purchases: (
      <Tile
        key="purchases"
        label={
          metrics.gateway && !mobile
            ? t(
                'ads_metrics_purchases_by',
                'Purchases, confirmed by {{gateway}}',
                {
                  gateway: metrics.gateway,
                }
              )
            : t('ads_column_purchases', 'Purchases')
        }
        value={confirmed(totals.purchases)}
      />
    ),
    roas: (
      <Tile
        key="roas"
        label={t('ads_column_roas', 'ROAS')}
        value={totalRoas?.text ?? none}
        danger={totalRoas?.below}
      />
    ),
    leads: (
      <Tile
        key="leads"
        label={t('ads_metrics_leads', 'Leads')}
        value={confirmed(totals.leads)}
      />
    ),
    cpl: (
      <Tile
        key="cpl"
        label={t('ads_metrics_cpl', 'Cost per lead')}
        value={cpl(totals)}
      />
    ),
  };
  const shownTiles = sells
    ? mobile
      ? [tiles.spend, tiles.roas, tiles.purchases, tiles.cpc]
      : [tiles.spend, tiles.impressions, tiles.cpc, tiles.purchases, tiles.roas]
    : collects
    ? mobile
      ? [tiles.spend, tiles.cpl, tiles.leads, tiles.cpc]
      : [tiles.spend, tiles.impressions, tiles.cpc, tiles.leads, tiles.cpl]
    : mobile
    ? [tiles.spend, tiles.cpc, tiles.impressions]
    : [tiles.spend, tiles.impressions, tiles.cpc];

  // #18 keeps Spend and the objective's ratio
  const header = (first: string, second: string) =>
    mobile
      ? [
          first,
          second,
          t('ads_column_spend', 'Spend'),
          sells
            ? t('ads_column_roas', 'ROAS')
            : collects
            ? t('ads_column_cpl', 'CPL')
            : t('ads_column_cpc', 'CPC'),
        ]
      : [
          first,
          second,
          t('ads_column_spend', 'Spend'),
          t('ads_column_impressions', 'Impressions'),
          t('ads_column_cpc', 'CPC'),
          ...(sells
            ? [
                t('ads_column_purchases', 'Purchases'),
                t('ads_column_roas', 'ROAS'),
                '',
              ]
            : collects
            ? [t('ads_metrics_leads', 'Leads'), t('ads_column_cpl', 'CPL')]
            : []),
        ];
  const grid = mobile
    ? 'grid-cols-[44px_minmax(0,1fr)_72px_64px] gap-[8px] px-[14px] py-[10px]'
    : clsx(
        'gap-[12px] px-[20px] py-[11px]',
        sells
          ? 'grid-cols-[120px_minmax(0,1.6fr)_repeat(5,minmax(0,1fr))_100px]'
          : collects
          ? 'grid-cols-[120px_minmax(0,1.6fr)_repeat(5,minmax(0,1fr))]'
          : 'grid-cols-[120px_minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]'
      );
  // null (what no variant is credited with) is a dash, never 0
  const roasCells = ({ roas }: AdMetricsNumbers) => {
    const value = roas === null ? null : formatAdRoas(roas);
    if (mobile) {
      return [
        value ? (
          <span
            key="roas"
            data-below={value.below}
            className={value.below ? 'text-[#f97066]' : 'text-[#32d583]'}
          >
            {value.text}
          </span>
        ) : (
          none
        ),
      ];
    }
    return [
      value ? (
        <b key="roas" className="font-semibold">
          {value.text}
        </b>
      ) : (
        none
      ),
      value ? <RoasFlag key="flag" below={value.below} /> : '',
    ];
  };
  const numbers = (row: AdMetricsNumbers) =>
    mobile
      ? [
          money(row.spendCents),
          ...(sells ? roasCells(row) : [collects ? cpl(row) : cpc(row)]),
        ]
      : [
          money(row.spendCents),
          count(row.impressions),
          cpc(row),
          ...(sells
            ? [confirmed(row.purchases), ...roasCells(row)]
            : collects
            ? [confirmed(row.leads), cpl(row)]
            : []),
        ];

  const platformRows = measured
    ? metrics.byPlatform.map((row) => {
        const icon = <PlatformIcons platforms={[row.platform]} />;
        const name = <span>{platformName(row.platform)}</span>;
        return {
          key: `platform-row-${row.platform}`,
          cells: mobile
            ? [icon, name, ...numbers(row)]
            : [
                <span key="name" className="flex items-center gap-[8px]">
                  {icon}
                  {name}
                </span>,
                row.nativeType
                  ? nativeTypes[row.nativeType] || row.nativeType
                  : none,
                ...numbers(row),
              ],
        };
      })
    : [];

  // A row without a code is a platform total (C2-2): a platform that writes
  // its own texts from every copy, or ads the campaign does not know
  const variantLabel = (row: AdMetricsView['byVariant'][number]) => {
    if (row.code) {
      return row.copyName && row.assetLabel
        ? `${row.copyName} · ${row.assetLabel}`
        : none;
    }
    const deployment = (campaign.deployments || []).find(
      ({ platform }) => platform === row.platform
    );
    return deployment?.texts.length
      ? t('ads_metrics_every_copy', '{{name}} · written from every copy', {
          name:
            writtenNames[deployment.nativeType] || platformName(row.platform),
        })
      : t('ads_metrics_no_variant', '{{name}} · not tied to a variant', {
          name: platformName(row.platform),
        });
  };
  const variantRows = measured
    ? metrics.byVariant.map((row) => ({
        key: `variant-row-${row.platform}-${row.code}`,
        cells: [
          <code
            key="code"
            className="font-mono text-[11px] text-textItemBlur md:text-[12px]"
          >
            {row.code || none}
          </code>,
          variantLabel(row),
          ...numbers(row),
        ],
      }))
    : [];

  const wait =
    sells && totals.purchases === null
      ? t(
          'ads_metrics_purchases_wait',
          'Purchases appear once a sales source is connected'
        )
      : collects && totals.leads === null
      ? t(
          'ads_metrics_leads_wait',
          'Leads appear once a lead source is connected'
        )
      : '';

  return (
    <div data-testid="telemetry-tab" className="flex flex-col gap-[16px]">
      <div className="flex flex-col gap-[8px]">
        <div
          data-testid="telemetry-tiles"
          className={clsx(
            'grid',
            mobile
              ? 'grid-cols-2 gap-[8px]'
              : shownTiles.length > 3
              ? 'gap-[12px] md:grid-cols-5'
              : 'gap-[12px] md:grid-cols-3'
          )}
        >
          {shownTiles}
        </div>
        {wait && <span className="text-[12px] text-textItemBlur">{wait}</span>}
      </div>
      {sells && metrics.gateway && totals.purchases !== null && !mobile && (
        <ClaimsPanel metrics={metrics} gateway={metrics.gateway} />
      )}
      {!!metrics.roasHours.length && (
        <RoasChart hours={metrics.roasHours} mobile={mobile} />
      )}
      <MetricsTable
        title={t('ads_metrics_by_platform', 'By platform')}
        note={
          mobile
            ? undefined
            : t(
                'ads_metrics_by_platform_note',
                'The same {{n}} variants, split by where they ran.',
                { n: campaign.variants.length }
              )
        }
        grid={grid}
        flag={sells && !mobile}
        mobile={mobile}
        header={
          mobile
            ? header('', t('ads_column_platform', 'Platform'))
            : header(
                t('ads_column_platform', 'Platform'),
                t('ads_column_format', 'Format')
              )
        }
        rows={platformRows}
      />
      <MetricsTable
        title={t('ads_metrics_by_variant', 'By variant')}
        note={
          mobile
            ? t(
                'ads_metrics_by_variant_note_short',
                'One copy and asset pair per row.'
              )
            : t(
                'ads_metrics_by_variant_note',
                'Each row is one copy and asset pair, tracked by its own link.'
              )
        }
        footer={
          mobile && sells
            ? t(
                'ads_metrics_roas_colours',
                'Green is above the 1.0 break-even, red is below it.'
              )
            : undefined
        }
        grid={grid}
        flag={sells && !mobile}
        mobile={mobile}
        header={header(
          t('ads_column_variant', 'Variant'),
          t('ads_column_copy_asset', 'Copy and asset')
        )}
        rows={variantRows}
      />
    </div>
  );
};
