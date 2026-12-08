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
  AdRange,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  formatAdCount,
  formatAdMoney,
} from '@gitroom/frontend/components/ads/ads.format';
import { PlatformIcons } from '@gitroom/frontend/components/ads/list/ads.table';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { useNativeTypeLabels } from '@gitroom/frontend/components/ads/detail/platforms.tab';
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

// C2-13: where the numbers come from and when they were last read
export const TelemetryNote: FC<{ metrics?: AdMetricsView }> = ({ metrics }) => {
  const t = useT();
  if (!metrics) {
    return null;
  }
  const names = metrics.platforms.map(platformName);
  const platforms =
    names.length > 1
      ? t('ads_metrics_and', '{{list}} and {{last}}', {
          list: names.slice(0, -1).join(', '),
          last: names[names.length - 1],
        })
      : names[0] || '';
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

const Tile: FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex min-w-0 flex-col gap-[2px] rounded-[12px] border border-newTableBorder bg-newTableHeader px-[16px] py-[12px]">
    <span className="text-[12px] text-textItemBlur">{label}</span>
    <b className="text-[22px] font-semibold md:text-[26px]">{value}</b>
  </div>
);

// Columns from the third on are numbers
const MetricsTable: FC<{
  title: string;
  note?: string;
  mobile?: boolean;
  header: string[];
  rows: { key: string; cells: ReactNode[] }[];
}> = ({ title, note, mobile, header, rows }) => {
  const t = useT();
  const columns = clsx(
    'grid items-center',
    mobile
      ? 'grid-cols-[44px_minmax(0,1fr)_72px_44px] gap-[8px] px-[14px] py-[10px]'
      : 'grid-cols-[120px_minmax(0,1.6fr)_repeat(5,minmax(0,1fr))] gap-[12px] px-[20px] py-[11px]'
  );
  const cell = (content: ReactNode, index: number) => (
    <span
      key={index}
      className={clsx(
        'min-w-0',
        index > 1 && 'text-end tabular-nums',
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
    </div>
  );
};

// #4 / #18 without the ROAS alert, the Stripe panel and the ROAS chart
// (C2-13). A number is shown only once Postiz measured it: before the first
// pull nothing is, and Purchases and ROAS wait for a sales source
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
  const money = (cents: number) => formatAdMoney(cents, metrics.currency);
  const count = (n: number) => formatAdCount(n, metrics.currency);
  const cpc = ({ cpcCents }: AdMetricsNumbers) =>
    cpcCents === null ? none : money(cpcCents);
  const { totals } = metrics;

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
        label={t('ads_column_purchases', 'Purchases')}
        value={none}
      />
    ),
    roas: <Tile key="roas" label={t('ads_column_roas', 'ROAS')} value={none} />,
  };

  const header = (first: string, second: string) =>
    mobile
      ? [
          first,
          second,
          t('ads_column_spend', 'Spend'),
          t('ads_column_roas', 'ROAS'),
        ]
      : [
          first,
          second,
          t('ads_column_spend', 'Spend'),
          t('ads_column_impressions', 'Impressions'),
          t('ads_column_cpc', 'CPC'),
          t('ads_column_purchases', 'Purchases'),
          t('ads_column_roas', 'ROAS'),
        ];
  const numbers = (row: AdMetricsNumbers) =>
    mobile
      ? [money(row.spendCents), none]
      : [money(row.spendCents), count(row.impressions), cpc(row), none, none];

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

  return (
    <div data-testid="telemetry-tab" className="flex flex-col gap-[16px]">
      <div className="flex flex-col gap-[8px]">
        <div
          data-testid="telemetry-tiles"
          className={clsx(
            'grid',
            mobile ? 'grid-cols-2 gap-[8px]' : 'gap-[12px] md:grid-cols-5'
          )}
        >
          {mobile
            ? [tiles.spend, tiles.roas, tiles.purchases, tiles.cpc]
            : [
                tiles.spend,
                tiles.impressions,
                tiles.cpc,
                tiles.purchases,
                tiles.roas,
              ]}
        </div>
        <span className="text-[12px] text-textItemBlur">
          {t(
            'ads_metrics_purchases_wait',
            'Purchases appear once a sales source is connected'
          )}
        </span>
      </div>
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
