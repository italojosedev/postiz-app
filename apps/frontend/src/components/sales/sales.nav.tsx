'use client';

import { FC, ReactNode } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import {
  useOutbox,
  useReplies,
  useSalesSearches,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

export type SalesSection =
  | 'pipeline'
  | 'winback'
  | 'find'
  | 'review'
  | 'plans'
  | 'sequences'
  | 'outbox'
  | 'replies'
  | 'settings';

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
  // Outbox counts the messages waiting for a person, Replies the unclassified
  // ones (the lists with their default filters)
  const { data: outbox } = useOutbox({});
  const { data: replies } = useReplies({ kind: 'NEW' });
  const tabs: {
    key: SalesSection;
    path: string;
    label: string;
    count?: number;
    // starts the outreach group of tabs
    group?: boolean;
  }[] = [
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
      key: 'sequences',
      path: '/sales/sequences',
      label: t('sales_sequences', 'Sequences'),
      group: true,
    },
    {
      key: 'outbox',
      path: '/sales/outbox',
      label: t('sales_outbox', 'Outbox'),
      count: outbox?.kpis?.waiting,
    },
    {
      key: 'replies',
      path: '/sales/replies',
      label: t('sales_replies', 'Replies'),
      count: replies?.length,
    },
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
            'flex items-center gap-[8px] h-[34px] text-[14px] whitespace-nowrap',
            tab.group && !compact && 'mt-[8px]',
            compact
              ? 'px-[12px] rounded-[8px]'
              : 'rounded-e-[8px] -ms-[12px] ps-[12px] pe-[10px] border-s-[4px] border-transparent',
            tab.key === active && 'bg-boxHover',
            tab.key === active && !compact && 'border-btnPrimary'
          )}
        >
          <span className="flex-1">{tab.label}</span>
          {!!tab.count && (
            <span className="text-[12px] text-textItemBlur">{tab.count}</span>
          )}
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
