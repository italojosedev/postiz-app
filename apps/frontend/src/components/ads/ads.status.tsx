'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { AdCampaignStatus } from '@gitroom/frontend/components/ads/ads.hooks';

const dots: Record<AdCampaignStatus, string> = {
  DRAFTING: 'bg-ai',
  DRAFT: 'bg-textItemBlur',
  AWAITING_APPROVAL: 'bg-[#ffac30]',
  APPROVED: 'bg-[#32d583]',
  ACTIVE: 'bg-[#32d583]',
  PAUSED: 'bg-textItemBlur',
  OFF_LIMIT: 'bg-[#f97066]',
  ENDED: 'bg-textItemBlur',
};

export const WarningIcon: FC<{ size: number }> = ({ size }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M8 2l6.5 11.5h-13L8 2Z"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
    <path
      d="M8 6.5v3M8 11.5v.3"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

// losingMoney: an ACTIVE campaign whose loss alert waits for a choice (C3-12)
export const AdStatus: FC<{
  status: AdCampaignStatus;
  hasPendingChanges: boolean;
  losingMoney?: boolean;
}> = ({ status, hasPendingChanges, losingMoney }) => {
  const t = useT();
  const labels: Record<AdCampaignStatus, string> = {
    DRAFTING: t('ads_status_drafting', 'Drafting'),
    DRAFT: t('ads_status_draft', 'Draft'),
    AWAITING_APPROVAL: t('ads_status_awaiting', 'Awaiting approval'),
    APPROVED: t('ads_status_approved', 'Approved · not live'),
    ACTIVE: t('ads_status_active', 'Active'),
    PAUSED: t('ads_status_paused', 'Paused'),
    OFF_LIMIT: t('ads_status_off_limit', 'Off, limit reached'),
    ENDED: t('ads_status_ended', 'Ended'),
  };
  const losing = losingMoney && status === 'ACTIVE';
  return (
    <span className="inline-flex flex-col gap-[3px] items-start">
      <span
        className={`inline-flex items-center gap-[6px] text-[13px] ${
          status === 'OFF_LIMIT' || losing
            ? 'text-[#f97066]'
            : 'text-newTextColor'
        }`}
      >
        {losing ? (
          <WarningIcon size={12} />
        ) : (
          <i className={`block w-[8px] h-[8px] rounded-full ${dots[status]}`} />
        )}
        {losing ? t('ads_status_losing_money', 'Losing money') : labels[status]}
      </span>
      {hasPendingChanges && (
        <span className="inline-flex items-center h-[20px] px-[8px] rounded-full bg-[#ffac30]/15 text-[#ffac30] text-[11px]">
          {t('ads_changes_waiting', 'Changes waiting for approval')}
        </span>
      )}
    </span>
  );
};
