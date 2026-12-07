'use client';

import { FC } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdCounts,
  AdFilterStatus,
  AdLimitView,
  AdMadeBy,
  AdOrganization,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { SpendLimit } from '@gitroom/frontend/components/ads/spend.limit';

export const adTabs: AdFilterStatus[] = [
  'ALL',
  'DRAFT',
  'AWAITING_APPROVAL',
  'APPROVED',
  'ACTIVE',
  'OFF_LIMIT',
  'PAUSED',
  'ENDED',
];

export const useAdTabLabels = (): Record<string, string> => {
  const t = useT();
  return {
    ALL: t('ads_tab_all', 'All campaigns'),
    DRAFT: t('ads_status_draft', 'Draft'),
    AWAITING_APPROVAL: t('ads_status_awaiting', 'Awaiting approval'),
    APPROVED: t('ads_tab_approved', 'Approved'),
    ACTIVE: t('ads_status_active', 'Active'),
    OFF_LIMIT: t('ads_status_off_limit', 'Off, limit reached'),
    PAUSED: t('ads_status_paused', 'Paused'),
    ENDED: t('ads_status_ended', 'Ended'),
  };
};

export const adTabCount = (counts: AdCounts | undefined, tab: AdFilterStatus) =>
  !counts
    ? 0
    : tab === 'ALL'
    ? Object.values(counts.status).reduce((sum, n) => sum + n, 0)
    : counts.status[tab];

export const AdsRail: FC<{
  tab: AdFilterStatus;
  onTab: (tab: AdFilterStatus) => void;
  counts?: AdCounts;
  organizations: AdOrganization[];
  unchecked: string[];
  onToggle: (id: string) => void;
  uncheckedMadeBy: AdMadeBy[];
  onToggleMadeBy: (by: AdMadeBy) => void;
  onLimits: () => void;
  onConnections: () => void;
  // The organizations at their limit, each with its SpendLimit card (#23)
  reached?: AdLimitView[];
}> = ({
  tab,
  onTab,
  counts,
  organizations,
  unchecked,
  onToggle,
  uncheckedMadeBy,
  onToggleMadeBy,
  onLimits,
  onConnections,
  reached = [],
}) => {
  const t = useT();
  const labels = useAdTabLabels();
  const madeBy: { by: AdMadeBy; label: string }[] = [
    { by: 'AI', label: t('ads_made_by_ai', 'AI agent') },
    { by: 'HUMAN', label: t('ads_made_by_people', 'People') },
  ];

  return (
    <aside className="w-[260px] shrink-0 bg-newBgColorInner p-[8px] flex flex-col gap-[4px] text-newTextColor overflow-y-auto">
      {adTabs.map((status) => (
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
          <span className="text-[12px] text-textItemBlur">
            {adTabCount(counts, status)}
          </span>
        </button>
      ))}
      <div className="border-t border-newTableBorder mt-[12px] pt-[16px] px-[12px] flex flex-col gap-[14px]">
        <span className="text-[13px] text-textItemBlur">
          {t('ads_organizations', 'Organizations')}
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
      <div className="border-t border-newTableBorder mt-[12px] pt-[16px] px-[12px] flex flex-col gap-[14px]">
        <span className="text-[13px] text-textItemBlur">
          {t('ads_made_by', 'Made by')}
        </span>
        {madeBy.map(({ by, label }) => (
          <div key={by} className="flex items-center justify-between">
            <label className="flex items-center gap-[10px] text-[14px] cursor-pointer">
              <input
                type="checkbox"
                checked={!uncheckedMadeBy.includes(by)}
                onChange={() => onToggleMadeBy(by)}
                className="w-[16px] h-[16px] accent-[#612bd3]"
              />
              {label}
            </label>
            <span className="text-[12px] text-textItemBlur">
              {counts?.madeBy[by] ?? 0}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-auto pt-[16px] flex flex-col gap-[16px]">
        {reached.map((limit) => (
          <SpendLimit
            key={limit.organization.id}
            limit={limit}
            addDailyCents={0}
          />
        ))}
        <div className="px-[12px] flex flex-col gap-[8px] text-[12px] text-textItemBlur">
          <span>
            {t(
              'ads_rail_footer',
              'Results appear once an ad account is connected.'
            )}
          </span>
          <span className="flex items-center gap-[12px]">
            <button
              type="button"
              onClick={onLimits}
              className="text-newTextColor underline"
            >
              {t('ads_spending_limits', 'Spending limits')}
            </button>
            <button
              type="button"
              onClick={onConnections}
              className="text-newTextColor underline"
            >
              {t('ads_accounts_title', 'Ad accounts')}
            </button>
          </span>
        </div>
      </div>
    </aside>
  );
};
