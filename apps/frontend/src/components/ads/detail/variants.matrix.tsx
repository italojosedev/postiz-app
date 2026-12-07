'use client';

import { AdAssetThumb } from '@gitroom/frontend/components/ads/ads.asset.thumb';
import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdCampaignView,
  AdMetricsView,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdMoney } from '@gitroom/frontend/components/ads/ads.format';

type Copy = AdCampaignView['copies'][number];
type Asset = AdCampaignView['assets'][number];

// What a variant spent: the sum of its rows (one per platform that runs it as
// its own ad), CPC over their clicks; null when nothing was measured
const variantResults = (metrics: AdMetricsView | undefined, code: string) => {
  const rows = (metrics?.byVariant || []).filter((row) => row.code === code);
  if (!metrics || !rows.length) {
    return null;
  }
  const spendCents = rows.reduce((sum, row) => sum + row.spendCents, 0);
  const clicks = rows.reduce((sum, row) => sum + row.clicks, 0);
  return {
    spend: formatAdMoney(spendCents, metrics.currency),
    cpc: clicks
      ? formatAdMoney(Math.round(spendCents / clicks), metrics.currency)
      : null,
  };
};

// Codes are only shown once the campaign is approved; before that the pairing is
// display-only, like in the form. Purchases and ROAS wait for a sales source
const useVariantCell = (campaign: AdCampaignView, metrics?: AdMetricsView) => {
  const t = useT();
  const none = t('ads_none', '—');
  const approved = !['DRAFT', 'AWAITING_APPROVAL'].includes(campaign.status);
  return (copy: Copy, asset: Asset) => {
    const code = campaign.variants.find(
      (variant) => variant.copyId === copy.id && variant.assetId === asset.id
    )?.code;
    const results = approved && code ? variantResults(metrics, code) : null;
    return {
      code: approved && code ? code : none,
      off: !copy.enabled || !asset.enabled,
      results: results && { ...results, cpc: results.cpc || none },
    };
  };
};

const PendingMarker: FC = () => {
  const t = useT();
  return (
    <small className="self-start rounded-full bg-[#ffac30]/15 px-[8px] py-[2px] text-[11px] text-[#ffac30]">
      {t('ads_pending_marker', 'Waiting for approval')}
    </small>
  );
};

const AssetThumb: FC<{ asset: Asset }> = ({ asset }) => (
  <span className="flex h-[44px] w-[44px] shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-btnSimple text-[10px] text-textItemBlur">
    <AdAssetThumb asset={asset} />
  </span>
);

export const VariantsMatrix: FC<{
  campaign: AdCampaignView;
  metrics?: AdMetricsView;
}> = ({ campaign, metrics }) => {
  const t = useT();
  const none = t('ads_none', '—');
  const cell = useVariantCell(campaign, metrics);
  const columns = {
    gridTemplateColumns: `minmax(0,1fr) repeat(${
      campaign.assets.length || 1
    }, minmax(0,1.6fr))`,
  };

  return (
    <div className="flex flex-col gap-[10px]" data-testid="variants-matrix">
      <div className="grid gap-[10px]" style={columns}>
        <span />
        {campaign.assets.map((asset) => (
          <div
            key={asset.id}
            className={`flex items-center gap-[10px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[10px] ${
              asset.enabled ? '' : 'opacity-50'
            }`}
          >
            <AssetThumb asset={asset} />
            <span className="flex min-w-0 flex-col">
              <b className="truncate text-[14px] font-semibold">
                {asset.label}
              </b>
              <small className="truncate text-[12px] text-textItemBlur">
                {asset.name}
              </small>
              {asset.pending && <PendingMarker />}
            </span>
          </div>
        ))}
      </div>
      {campaign.copies.map((copy) => (
        <div
          key={copy.id}
          data-testid={`copy-row-${copy.id}`}
          data-off={!copy.enabled}
          className="grid gap-[10px]"
          style={columns}
        >
          <div
            className={`flex flex-col gap-[4px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px] ${
              copy.enabled ? '' : 'opacity-50'
            }`}
          >
            <b className="text-[14px] font-semibold">{copy.name}</b>
            <span className="text-[13px] text-textItemBlur">{copy.text}</span>
            {copy.pending && <PendingMarker />}
          </div>
          {campaign.assets.map((asset) => {
            const { code, off, results } = cell(copy, asset);
            return (
              <div
                key={asset.id}
                data-testid="variant-cell"
                data-off={off}
                className={`flex flex-col gap-[6px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px] ${
                  off ? 'opacity-50' : ''
                }`}
              >
                <span className="flex items-center justify-between">
                  <code className="font-mono text-[12px] text-textItemBlur">
                    {code}
                  </code>
                  {off && (
                    <span className="text-[12px] text-textItemBlur">
                      {t('ads_paused', 'Paused')}
                    </span>
                  )}
                </span>
                {results ? (
                  <>
                    <span className="flex items-baseline gap-[6px]">
                      <b className="text-[26px] font-semibold">{none}</b>
                      <span className="text-[13px] text-textItemBlur">
                        {t('ads_column_roas', 'ROAS')}
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-x-[14px] text-[13px] text-textItemBlur">
                      <span>
                        {t('ads_column_spend', 'Spend')}{' '}
                        <b className="font-semibold text-newTextColor">
                          {results.spend}
                        </b>
                      </span>
                      <span>
                        {t('ads_column_cpc', 'CPC')}{' '}
                        <b className="font-semibold text-newTextColor">
                          {results.cpc}
                        </b>
                      </span>
                      <span>
                        {t('ads_column_purchases', 'Purchases')}{' '}
                        <b className="font-semibold text-newTextColor">
                          {none}
                        </b>
                      </span>
                    </span>
                  </>
                ) : (
                  <span className="text-[13px] text-textItemBlur">
                    {t('ads_no_results', 'No results yet')}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};

// #28: one card per copy with its assets underneath
export const VariantsByCopy: FC<{
  campaign: AdCampaignView;
  metrics?: AdMetricsView;
}> = ({ campaign, metrics }) => {
  const t = useT();
  const none = t('ads_none', '—');
  const cell = useVariantCell(campaign, metrics);

  return (
    <div className="flex flex-col gap-[12px]" data-testid="variants-by-copy">
      {campaign.copies.map((copy) => (
        <div
          key={copy.id}
          data-testid={`copy-row-${copy.id}`}
          data-off={!copy.enabled}
          className={`overflow-hidden rounded-[12px] border border-newTableBorder bg-newBgColorInner ${
            copy.enabled ? '' : 'opacity-50'
          }`}
        >
          <div className="flex flex-col gap-[4px] p-[14px]">
            <b className="text-[15px] font-semibold">{copy.name}</b>
            <span className="text-[13px] text-textItemBlur">{copy.text}</span>
            {copy.pending && <PendingMarker />}
          </div>
          {campaign.assets.map((asset) => {
            const { code, off, results } = cell(copy, asset);
            return (
              <div
                key={asset.id}
                data-testid="variant-cell"
                data-off={off}
                className={`flex items-center gap-[10px] border-t border-newTableBorder p-[10px] ${
                  off ? 'opacity-50' : ''
                }`}
              >
                <AssetThumb asset={asset} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <b className="truncate text-[14px] font-semibold">
                    {asset.label}
                  </b>
                  <small className="text-[12px] text-textItemBlur">
                    {off
                      ? t('ads_paused', 'Paused')
                      : results
                      ? t('ads_cell_spend_cpc', '{{spend}} · CPC {{cpc}}', {
                          spend: results.spend,
                          cpc: results.cpc,
                        })
                      : t('ads_no_results', 'No results yet')}
                  </small>
                  {asset.pending && <PendingMarker />}
                </span>
                <code className="font-mono text-[12px] text-textItemBlur">
                  {code}
                </code>
                {results && (
                  <b
                    title={t('ads_column_roas', 'ROAS')}
                    className="text-[20px] font-semibold"
                  >
                    {none}
                  </b>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};
