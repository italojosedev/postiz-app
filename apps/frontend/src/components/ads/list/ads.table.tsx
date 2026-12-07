'use client';

import { FC } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdCampaignView,
  AdObjective,
  AdPlatform,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  formatAdMoney,
  formatAdRoas,
} from '@gitroom/frontend/components/ads/ads.format';
import { MadeBy } from '@gitroom/frontend/components/ads/made.by';
import { AdStatus } from '@gitroom/frontend/components/ads/ads.status';

const columns =
  'grid grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,0.6fr)_minmax(0,0.6fr)_minmax(0,1.3fr)] items-center gap-[12px]';

// Same provider icons the rest of the app uses; there is no Google Ads asset,
// so that platform is a small text badge
export const PlatformIcons: FC<{ platforms: AdPlatform[] }> = ({
  platforms,
}) => {
  return (
    <span className="flex items-center gap-[6px]">
      {platforms.map((platform) => (
        <span
          key={platform}
          className="w-[24px] h-[24px] rounded-[6px] bg-newColColor flex items-center justify-center text-[11px] font-bold text-newTextColor"
        >
          {platform === 'META' ? (
            <img
              src="/icons/platforms/facebook.png"
              alt="Meta"
              className="w-[14px] h-[14px]"
            />
          ) : (
            <span title="Google Ads">G</span>
          )}
        </span>
      ))}
    </span>
  );
};

export const useObjectiveLabels = (): Record<AdObjective, string> => {
  const t = useT();
  return {
    SALES: t('ads_objective_sales', 'Sales'),
    LEAD_GENERATION: t('ads_objective_leads', 'Lead generation'),
    AWARENESS: t('ads_objective_awareness', 'Awareness'),
  };
};

export const VersionChip: FC<{ version: number }> = ({ version }) => (
  <span className="shrink-0 px-[6px] rounded-[4px] bg-btnSimple text-textItemBlur text-[11px]">
    V{version}
  </span>
);

// Where a campaign opens: the form while the agent writes it, so the lines
// can be followed and stopped; otherwise its page
export const campaignHref = ({ id, status }: AdCampaignView) =>
  status === 'DRAFTING' ? `/ads/${id}/edit` : `/ads/${id}`;

// The authorship pill, with who edited an AI campaign; `pills` writes both as
// pills in a row, as the header of the form does
export const CampaignMadeBy: FC<{
  campaign: AdCampaignView;
  pills?: boolean;
}> = ({ campaign, pills }) => {
  const t = useT();
  const editor = campaign.editedBy[0];
  if (pills) {
    return (
      <span className="flex items-center gap-[8px]">
        <MadeBy
          by={campaign.createdByAi ? 'ai' : 'human'}
          name={
            campaign.createdByAi
              ? t('ads_made_by_ai_pill', 'Made by AI agent')
              : campaign.createdBy?.name || t('ads_made_by_people', 'People')
          }
        />
        {campaign.createdByAi && !!editor && (
          <MadeBy
            by="human"
            name={t('ads_edited_by_pill', 'Edited by {{name}}', {
              name: editor.name,
            })}
          />
        )}
      </span>
    );
  }
  return (
    <span className="flex flex-col items-start gap-[2px]">
      <MadeBy
        by={campaign.createdByAi ? 'ai' : 'human'}
        name={
          campaign.createdByAi
            ? t('ads_made_by_ai', 'AI agent')
            : campaign.createdBy?.name || t('ads_made_by_people', 'People')
        }
      />
      {campaign.createdByAi && !!editor && (
        <small className="text-[11px] text-textItemBlur">
          {t('ads_edited_by', 'edited by {{name}}', { name: editor.name })}
        </small>
      )}
    </span>
  );
};

// A row is outlined in red while its campaign is off for the limit or
// losing money (#1 / #17)
export const alarmed = (campaign: AdCampaignView) =>
  campaign.status === 'OFF_LIMIT' || !!campaign.losingMoney;

// C3-20: the ROAS of the range, n/a outside Sales, a dash until a sales
// source confirms one, red below 1.0
export const CampaignRoas: FC<{
  campaign: AdCampaignView;
  className: string;
}> = ({ campaign, className }) => {
  const t = useT();
  if (campaign.objective !== 'SALES') {
    return (
      <span className={clsx(className, 'text-textItemBlur')}>
        {t('ads_na', 'n/a')}
      </span>
    );
  }
  const roas = campaign.metrics?.roas;
  if (roas === null || roas === undefined) {
    return (
      <span className={clsx(className, 'text-textItemBlur')}>
        {t('ads_none', '—')}
      </span>
    );
  }
  const { text, below } = formatAdRoas(roas);
  return (
    <b
      className={clsx(
        className,
        'font-semibold',
        below ? 'text-[#f97066]' : 'text-newTextColor'
      )}
    >
      {text}
    </b>
  );
};

export const AdsTable: FC<{
  rows: AdCampaignView[];
  onSelect: (campaign: AdCampaignView) => void;
}> = ({ rows, onSelect }) => {
  const t = useT();
  const objectives = useObjectiveLabels();
  const none = t('ads_none', '—');

  return (
    <div className="flex flex-col gap-[12px]">
      <div className={`${columns} px-[16px] text-[12px] text-textItemBlur`}>
        <span>{t('ads_column_campaign', 'Campaign')}</span>
        <span>{t('ads_made_by', 'Made by')}</span>
        <span>{t('ads_column_objective', 'Objective')}</span>
        <span>{t('ads_column_budget', 'Daily budget')}</span>
        <span>{t('ads_column_platforms', 'Platforms')}</span>
        <span className="text-end">{t('ads_column_spend', 'Spend')}</span>
        <span className="text-end">{t('ads_column_roas', 'ROAS')}</span>
        <span>{t('ads_column_status', 'Status')}</span>
      </div>
      {rows.map((campaign) => (
        <button
          key={campaign.id}
          type="button"
          onClick={() => onSelect(campaign)}
          className={`${columns} p-[16px] rounded-[12px] border bg-newBgColorInner text-newTextColor text-start ${
            alarmed(campaign) ? 'border-[#f97066]' : 'border-newTableBorder'
          }`}
        >
          <span className="min-w-0 flex flex-col">
            <span className="flex items-center gap-[8px]">
              <b className="text-[15px] font-semibold truncate">
                {campaign.name}
              </b>
              <VersionChip version={campaign.version} />
            </span>
            <small className="text-[12px] text-textItemBlur truncate">
              {campaign.organization.name} ·{' '}
              {campaign.startedAt
                ? t('ads_started', 'started {{date}}', {
                    date: dayjs(campaign.startedAt).format('MMM D'),
                  })
                : t('ads_not_started', 'not started')}
            </small>
          </span>
          <CampaignMadeBy campaign={campaign} />
          <span className="text-[12px]">
            {campaign.objective ? objectives[campaign.objective] : none}
          </span>
          <b className="text-[15px] font-semibold">
            {formatAdMoney(campaign.dailyBudgetCents, campaign.currency, {
              whole: true,
            })}
          </b>
          <PlatformIcons platforms={campaign.platforms} />
          {campaign.metrics ? (
            <b className="text-[15px] font-semibold text-end">
              {formatAdMoney(campaign.metrics.spendCents, campaign.currency)}
            </b>
          ) : (
            <span className="text-textItemBlur text-end">{none}</span>
          )}
          <CampaignRoas campaign={campaign} className="text-[15px] text-end" />
          <AdStatus
            status={campaign.status}
            hasPendingChanges={campaign.hasPendingChanges}
            losingMoney={!!campaign.losingMoney}
          />
        </button>
      ))}
    </div>
  );
};
