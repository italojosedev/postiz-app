'use client';

import { FC } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AdApprovalItem,
  CampaignStatus,
  CampaignView,
  DraftApprovalItem,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import {
  formatMoney,
  formatRender,
} from '@gitroom/frontend/components/approvals/campaign.format';
import { LimitLine } from '@gitroom/frontend/components/approvals/campaign.card';
import { AdRowCells } from '@gitroom/frontend/components/approvals/ad.approval';
import { DraftRowCells } from '@gitroom/frontend/components/approvals/draft.approval';

const columns =
  'grid grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.2fr)] items-center gap-[12px]';

// The Problem column of the Failed tab: one pill per kind of problem
const Problem: FC<{ campaign: CampaignView }> = ({ campaign }) => {
  const t = useT();
  if (campaign.renderWaiting) {
    return (
      <span className="inline-flex h-[20px] px-[8px] rounded-full bg-[#ffac30]/15 text-[#ffac30] text-[11px] items-center">
        {t('campaign_render_waiting', 'Render waiting')}
      </span>
    );
  }
  return (
    <span className="inline-flex h-[20px] px-[8px] rounded-full bg-[#f97066]/15 text-[#f97066] text-[11px] items-center">
      {t('campaign_not_scheduled', 'Not scheduled')}
    </span>
  );
};

// adRows: the Ads items, after the campaigns, selected by their key.
// draftRows: the draft posts, after them, selected by their id
export const CampaignTable: FC<{
  rows: CampaignView[];
  adRows?: AdApprovalItem[];
  draftRows?: DraftApprovalItem[];
  status: CampaignStatus;
  selectedId?: string;
  onSelect: (id: string) => void;
}> = ({ rows, adRows = [], draftRows = [], status, selectedId, onSelect }) => {
  const t = useT();
  const failedTab = status === 'FAILED';

  return (
    <div className="flex flex-col gap-[12px]">
      <div
        className={clsx(
          columns,
          'ps-[80px] pe-[12px] text-[12px] text-textItemBlur'
        )}
      >
        <span>{t('campaign_column_campaign', 'Campaign')}</span>
        <span>{t('campaign_column_budget', 'Budget')}</span>
        <span>{t('campaign_column_render', 'Render')}</span>
        <span>
          {failedTab
            ? t('campaign_column_problem', 'Problem')
            : t('campaign_channels', 'Channels')}
        </span>
      </div>
      {rows.map((campaign) => {
        const selected = campaign.id === selectedId;
        return (
          <button
            key={campaign.id}
            type="button"
            onClick={() => onSelect(campaign.id)}
            className={clsx(
              columns,
              'p-[12px] rounded-[12px] border bg-newBgColorInner text-newTextColor text-start',
              selected
                ? failedTab && !campaign.renderWaiting
                  ? 'border-[#f97066]'
                  : 'border-btnPrimary'
                : 'border-newTableBorder'
            )}
          >
            <span className="flex items-center gap-[12px] min-w-0">
              <span className="w-[56px] h-[56px] shrink-0 rounded-[8px] bg-newColColor overflow-hidden">
                {!!campaign.imageUrl && (
                  <img
                    src={campaign.imageUrl}
                    alt={campaign.name}
                    className="w-full h-full object-cover"
                  />
                )}
              </span>
              <span className="min-w-0 flex flex-col">
                <span className="flex items-center gap-[8px]">
                  <b className="text-[15px] font-semibold truncate">
                    {campaign.name}
                  </b>
                  {campaign.version > 1 && (
                    <span className="shrink-0 px-[6px] rounded-[4px] bg-[#ffac30]/15 border border-[#ffac30] text-[#ffac30] text-[11px]">
                      {t('campaign_version', 'Version {{n}}', {
                        n: campaign.version,
                      })}
                    </span>
                  )}
                </span>
                <small className="text-[12px] text-textItemBlur truncate">
                  {campaign.organization.name} ·{' '}
                  {dayjs(campaign.publishDate).format('ddd, MMM D · h:mm A')}
                </small>
              </span>
            </span>
            <span className="flex flex-col">
              <b className="text-[16px] font-semibold">
                {formatMoney(campaign.budgetCents)}
              </b>
              <LimitLine
                remaining={campaign.remainingCents}
                currency={campaign.currency}
              />
            </span>
            <span className="text-[16px] font-semibold">
              {formatRender(t, campaign.renderMinutes)}
            </span>
            {failedTab ? (
              <span className="flex flex-wrap gap-[6px]">
                <Problem campaign={campaign} />
              </span>
            ) : (
              <span className="flex items-center gap-[6px]">
                {campaign.channels.map((channel) => (
                  <span
                    key={channel.integrationId}
                    className="w-[24px] h-[24px] rounded-[6px] bg-newColColor flex items-center justify-center"
                  >
                    {!!channel.providerIdentifier && (
                      <img
                        src={`/icons/platforms/${channel.providerIdentifier}.png`}
                        alt={channel.name}
                        className="w-[14px] h-[14px]"
                      />
                    )}
                  </span>
                ))}
              </span>
            )}
          </button>
        );
      })}
      {adRows.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={() => onSelect(item.key)}
          className={clsx(
            columns,
            'p-[12px] rounded-[12px] border bg-newBgColorInner text-newTextColor text-start',
            item.key === selectedId
              ? 'border-btnPrimary'
              : 'border-newTableBorder'
          )}
        >
          <AdRowCells item={item} />
        </button>
      ))}
      {draftRows.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelect(item.id)}
          className={clsx(
            columns,
            'p-[12px] rounded-[12px] border bg-newBgColorInner text-newTextColor text-start',
            item.id === selectedId
              ? 'border-btnPrimary'
              : 'border-newTableBorder'
          )}
        >
          <DraftRowCells item={item} />
        </button>
      ))}
    </div>
  );
};
