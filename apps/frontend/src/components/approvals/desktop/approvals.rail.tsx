'use client';

import { FC } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  ApprovalOrganization,
  CampaignCounts,
  CampaignStatus,
} from '@gitroom/frontend/components/approvals/approvals.hooks';

export const approvalTabs: CampaignStatus[] = [
  'AWAITING',
  'REWORKING',
  'APPROVED',
  'BOOSTED',
  'PASSED',
  'FAILED',
];

export const useTabLabels = (): Record<CampaignStatus, string> => {
  const t = useT();
  return {
    AWAITING: t('campaign_awaiting', 'Awaiting approval'),
    REWORKING: t('campaign_status_reworking', 'Reworking'),
    APPROVED: t('campaign_status_approved', 'Approved'),
    BOOSTED: t('campaign_status_boosted', 'Boosted'),
    PASSED: t('campaign_status_passed', 'Passed'),
    FAILED: t('campaign_status_failed', 'Failed'),
  };
};

export const ApprovalsRail: FC<{
  tab: CampaignStatus;
  onTab: (tab: CampaignStatus) => void;
  counts?: CampaignCounts;
  organizations: ApprovalOrganization[];
  unchecked: string[];
  onToggle: (id: string) => void;
}> = ({ tab, onTab, counts, organizations, unchecked, onToggle }) => {
  const t = useT();
  const labels = useTabLabels();

  return (
    <aside className="w-[260px] shrink-0 bg-newBgColorInner p-[8px] flex flex-col gap-[4px] text-newTextColor overflow-y-auto">
      {approvalTabs.map((status) => (
        <button
          key={status}
          type="button"
          onClick={() => onTab(status)}
          className={clsx(
            'relative h-[40px] ps-[16px] pe-[10px] rounded-[8px] flex items-center justify-between text-[14px] text-start',
            tab === status ? 'bg-newColColor' : 'hover:bg-newColColor/50'
          )}
        >
          {tab === status && (
            <span className="absolute start-0 top-0 bottom-0 w-[4px] rounded-s-[8px] bg-btnPrimary" />
          )}
          {labels[status]}
          <span
            className={clsx(
              'text-[12px]',
              status === 'FAILED' && !!counts?.FAILED
                ? 'text-[#f97066]'
                : 'text-textItemBlur'
            )}
          >
            {counts?.[status] ?? 0}
          </span>
        </button>
      ))}
      <div className="border-t border-newTableBorder mt-[12px] pt-[16px] px-[12px] flex flex-col gap-[14px]">
        <span className="text-[13px] text-textItemBlur">
          {t('campaign_organizations', 'Organizations')}
        </span>
        {organizations.map((org) => (
          <label
            key={org.id}
            className="flex items-center gap-[10px] text-[14px] cursor-pointer"
          >
            <input
              type="checkbox"
              checked={!unchecked.includes(org.id)}
              onChange={() => onToggle(org.id)}
              className="w-[16px] h-[16px] accent-[#612bd3]"
            />
            {org.name}
          </label>
        ))}
      </div>
    </aside>
  );
};
