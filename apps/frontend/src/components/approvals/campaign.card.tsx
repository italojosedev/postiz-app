'use client';

import { FC, useState } from 'react';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  CampaignView,
  useProviderNames,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import {
  channelLabels,
  formatMoney,
  formatRender,
  whatGetsMade,
} from '@gitroom/frontend/components/approvals/campaign.format';

export const CampaignChanges: FC<{ campaign: CampaignView }> = ({ campaign }) => {
  const t = useT();
  const [note, setNote] = useState(false);

  return (
    <div className="absolute left-3 right-3 bottom-3 rounded-[8px] border border-[#ffac30] bg-black/70 px-3 py-2 text-[12px] text-white flex flex-col gap-[2px]">
      <div className="flex justify-between gap-2 font-semibold text-[#ffac30]">
        <span>
          {t(
            'campaign_changed_from',
            'Changed from version {{n}}, after your note',
            { n: campaign.version - 1 }
          )}
        </span>
        {!!campaign.reworkNote && (
          <button
            type="button"
            className="underline text-white"
            onClick={() => setNote(!note)}
          >
            {t('campaign_see_note', 'See note')}
          </button>
        )}
      </div>
      {note && <div className="italic">{campaign.reworkNote}</div>}
      {campaign.changes.map((change) => (
        <div key={change.label} className="flex justify-between gap-2">
          <span>{change.label}</span>
          <span className="font-semibold">
            <s className="font-normal opacity-70 mr-1">{change.from}</s>
            {change.to}
          </span>
        </div>
      ))}
    </div>
  );
};

export const CampaignCard: FC<{
  campaign: CampaignView;
  statusLabel?: string;
  onDetails?: () => void;
}> = ({ campaign, statusLabel, onDetails }) => {
  const t = useT();
  const status =
    campaign.version > 1
      ? t('campaign_version', 'Version {{n}}', { n: campaign.version })
      : statusLabel;
  const { data: providerNames } = useProviderNames();
  const remaining = campaign.remainingCents;

  return (
    <article className="w-full h-full flex flex-col bg-newBgColorInner border border-newTableBorder rounded-[20px] overflow-hidden text-newTextColor">
      <div className="relative flex-1 min-h-[200px] bg-newColColor">
        {!!campaign.imageUrl && (
          <img
            src={campaign.imageUrl}
            alt={campaign.name}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
        <span className="absolute top-3 left-3 h-[26px] px-[10px] rounded-full bg-black/60 text-white text-[12px] font-semibold flex items-center">
          {campaign.organization.name}
        </span>
        {!!status && (
          <span className="absolute top-3 right-3 h-[26px] px-[10px] rounded-full bg-black/60 text-white text-[12px] flex items-center">
            {status}
          </span>
        )}
        {campaign.version > 1 && <CampaignChanges campaign={campaign} />}
      </div>
      <div className="p-4 flex flex-col gap-[14px]">
        <div className="grid grid-cols-2 gap-[10px]">
          <div className="bg-newTableHeader border border-newTableBorder rounded-[12px] px-3 py-[10px]">
            <small className="block text-[12px] text-textItemBlur">
              {t('campaign_budget', 'Meta Ads budget')}
            </small>
            <b className="block text-[26px] leading-[32px] font-semibold">
              {formatMoney(campaign.budgetCents)}
            </b>
            {remaining !== null &&
              (remaining < 0 ? (
                <i className="block not-italic text-[11px] text-[#f97066]">
                  {t('campaign_over_limit', "{{amount}} over this month's limit", {
                    amount: formatMoney(-remaining),
                  })}
                </i>
              ) : (
                <i className="block not-italic text-[11px] text-textItemBlur">
                  {t('campaign_left_this_month', 'of {{amount}} left this month', {
                    amount: formatMoney(remaining),
                  })}
                </i>
              ))}
          </div>
          <div className="bg-newTableHeader border border-newTableBorder rounded-[12px] px-3 py-[10px]">
            <small className="block text-[12px] text-textItemBlur">
              {t('campaign_render_time', 'Local render time')}
            </small>
            <b className="block text-[26px] leading-[32px] font-semibold">
              {formatRender(t, campaign.renderMinutes)}
            </b>
          </div>
        </div>
        <div className="flex items-center gap-[6px]">
          {campaign.channels.map((channel) => (
            <span
              key={channel.integrationId}
              className="w-[28px] h-[28px] rounded-[8px] bg-newColColor flex items-center justify-center"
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
          <span className="ms-1 text-[13px] text-textItemBlur">
            {channelLabels(t, campaign, providerNames || {})}
          </span>
        </div>
        <p className="text-[15px] leading-[1.5] overflow-hidden [display:-webkit-box] [-webkit-line-clamp:4] [-webkit-box-orient:vertical]">
          {campaign.copy}
        </p>
        <div className="flex items-center justify-between gap-[10px] px-3 py-[10px] rounded-[12px] bg-newTableHeader text-[13px]">
          <small className="text-[12px] text-textItemBlur">
            {t('campaign_what_gets_made', 'What gets made')}
          </small>
          <span>{whatGetsMade(t, campaign)}</span>
        </div>
        <div className="flex items-center justify-between text-[13px] text-textItemBlur">
          <span>{dayjs(campaign.publishDate).format('ddd, MMM D · h:mm A')}</span>
          <button
            type="button"
            className="text-newTextColor font-semibold underline"
            onClick={onDetails}
          >
            {t('campaign_details', 'Details')}
          </button>
        </div>
      </div>
    </article>
  );
};
