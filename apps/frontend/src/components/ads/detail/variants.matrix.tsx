'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { AdCampaignView } from '@gitroom/frontend/components/ads/ads.hooks';

type Copy = AdCampaignView['copies'][number];
type Asset = AdCampaignView['assets'][number];

// Codes are only shown once the campaign is approved; before that the pairing is
// display-only, like in the form
const useVariantCell = (campaign: AdCampaignView) => {
  const t = useT();
  const none = t('ads_none', '—');
  const approved = !['DRAFT', 'AWAITING_APPROVAL'].includes(campaign.status);
  return (copy: Copy, asset: Asset) => {
    const code = campaign.variants.find(
      (variant) => variant.copyId === copy.id && variant.assetId === asset.id
    )?.code;
    return {
      code: approved && code ? code : none,
      off: !copy.enabled || !asset.enabled,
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
    {asset.thumbnail || asset.kind === 'IMAGE' ? (
      <img
        src={asset.thumbnail || asset.path}
        alt=""
        className="h-full w-full object-cover"
      />
    ) : (
      'VID'
    )}
  </span>
);

export const VariantsMatrix: FC<{ campaign: AdCampaignView }> = ({
  campaign,
}) => {
  const t = useT();
  const cell = useVariantCell(campaign);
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
            const { code, off } = cell(copy, asset);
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
                <span className="text-[13px] text-textItemBlur">
                  {t('ads_no_results', 'No results yet')}
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};

// #28: one card per copy with its assets underneath
export const VariantsByCopy: FC<{ campaign: AdCampaignView }> = ({
  campaign,
}) => {
  const t = useT();
  const cell = useVariantCell(campaign);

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
            const { code, off } = cell(copy, asset);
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
                      : t('ads_no_results', 'No results yet')}
                  </small>
                  {asset.pending && <PendingMarker />}
                </span>
                <code className="font-mono text-[12px] text-textItemBlur">
                  {code}
                </code>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};
