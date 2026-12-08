'use client';

import { FC, ReactNode, useState } from 'react';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  CampaignChange,
  CampaignView,
  useProviderNames,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import type { AdCurrency } from '@gitroom/frontend/components/ads/ads.hooks';
import {
  channelLabels,
  formatMoney,
  formatRender,
  limitNote,
  whatGetsMade,
} from '@gitroom/frontend/components/approvals/campaign.format';

// A number tile of the desktop panels, with the line under it
export const Stat: FC<{
  label: string;
  children: ReactNode;
  note?: string;
}> = ({ label, children, note }) => (
  <div className="bg-newTableHeader border border-newTableBorder rounded-[12px] px-3 py-[10px]">
    <small className="block text-[12px] text-textItemBlur">{label}</small>
    <b className="block text-[26px] leading-[32px] font-semibold">{children}</b>
    {!!note && (
      <i className="block not-italic text-[11px] text-textItemBlur">{note}</i>
    )}
  </div>
);

// The limit line under a budget, red once it is over; nothing without a limit
export const LimitLine: FC<{
  remaining: number | null;
  currency: AdCurrency;
}> = ({ remaining, currency }) => {
  const t = useT();
  if (remaining === null) {
    return null;
  }
  return (
    <i
      className={`block not-italic text-[11px] ${
        remaining < 0 ? 'text-[#f97066]' : 'text-textItemBlur'
      }`}
    >
      {limitNote(t, remaining, currency)}
    </i>
  );
};

// The amber box over the image: what changed, from what to what. Ad items
// show their change rows in it too
export const ChangesBox: FC<{
  title: string;
  side?: ReactNode;
  rows: CampaignChange[];
  children?: ReactNode;
}> = ({ title, side, rows, children }) => (
  <div className="absolute left-3 right-3 bottom-3 rounded-[8px] border border-[#ffac30] bg-black/70 px-3 py-2 text-[12px] text-white flex flex-col gap-[2px]">
    <div className="flex justify-between gap-2 font-semibold text-[#ffac30]">
      <span>{title}</span>
      {side}
    </div>
    {children}
    {rows.map((change) => (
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

export const CampaignChanges: FC<{ campaign: CampaignView }> = ({
  campaign,
}) => {
  const t = useT();
  const [note, setNote] = useState(false);

  return (
    <ChangesBox
      title={t(
        'campaign_changed_from',
        'Changed from version {{n}}, after your note',
        { n: campaign.version - 1 }
      )}
      side={
        !!campaign.reworkNote && (
          <button
            type="button"
            className="underline text-white"
            onClick={() => setNote(!note)}
          >
            {t('campaign_see_note', 'See note')}
          </button>
        )
      }
      rows={campaign.changes}
    >
      {note && <div className="italic">{campaign.reworkNote}</div>}
    </ChangesBox>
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
            <LimitLine
              remaining={campaign.remainingCents}
              currency={campaign.currency}
            />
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
          <span>
            {dayjs(campaign.publishDate).format('ddd, MMM D · h:mm A')}
          </span>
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
