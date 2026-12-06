'use client';

import { FC, ReactNode } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useSalesSearches } from '@gitroom/frontend/components/sales/sales.hooks';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

export type SalesSection =
  | 'pipeline'
  | 'winback'
  | 'find'
  | 'review'
  | 'plans'
  | 'settings';

// The tabs of group A; the outreach tabs of group B are not rendered here
export const SalesNav: FC<{
  active: SalesSection;
  // a row of tabs for the single column of a phone
  compact?: boolean;
  children?: ReactNode;
}> = ({ active, compact, children }) => {
  const t = useT();
  // Review opens the newest search's list, the first one of the API list
  const { data: searches } = useSalesSearches();
  const newest = searches?.[0];
  const tabs: { key: SalesSection; path: string; label: string }[] = [
    { key: 'pipeline', path: '/sales', label: t('sales_pipeline', 'Pipeline') },
    {
      key: 'winback',
      path: '/sales/win-back',
      label: t('sales_win_back', 'Win-back'),
    },
    {
      key: 'find',
      path: '/sales/search',
      label: t('sales_find', 'Find businesses'),
    },
    {
      key: 'review',
      path: newest ? `/sales/search/${newest.id}` : '/sales/search',
      label: t('sales_review', 'Review'),
    },
    { key: 'plans', path: '/sales/plans', label: t('sales_plans', 'Plans') },
    {
      key: 'settings',
      path: '/sales/settings',
      label: t('sales_settings', 'Settings'),
    },
  ];

  return (
    <nav
      className={clsx(
        'bg-newBgColorInner flex gap-[4px]',
        compact
          ? 'w-full overflow-x-auto px-[12px] py-[8px]'
          : 'w-[240px] flex-none flex-col p-[20px]'
      )}
    >
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.path}
          data-active={tab.key === active}
          className={clsx(
            'flex items-center h-[34px] text-[14px] whitespace-nowrap',
            compact
              ? 'px-[12px] rounded-[8px]'
              : 'rounded-e-[8px] -ms-[12px] ps-[12px] pe-[10px] border-s-[4px] border-transparent',
            tab.key === active && 'bg-boxHover',
            tab.key === active && !compact && 'border-btnPrimary'
          )}
        >
          {tab.label}
        </Link>
      ))}
      {!compact && children && (
        <div className="flex flex-col gap-[8px] flex-1 min-h-0 border-t border-newTableBorder mt-[8px] pt-[12px]">
          {children}
        </div>
      )}
    </nav>
  );
};
