'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { SalesSearchView } from '@gitroom/frontend/components/sales/sales.hooks';

// While a search is RUNNING: how many of the businesses found have had their
// website and data checked
export const SearchProgress: FC<{
  search: Pick<SalesSearchView, 'found' | 'enriched'>;
}> = ({ search }) => {
  const t = useT();
  const percent = search.found
    ? Math.min(100, Math.round((search.enriched / search.found) * 100))
    : 0;

  return (
    <div
      data-testid="search-progress"
      className="flex flex-col gap-[6px] text-[13px]"
    >
      <div className="h-[6px] rounded-full bg-newBgColor overflow-hidden">
        <div
          style={{ width: `${percent}%` }}
          className="h-full rounded-full bg-btnPrimary"
        />
      </div>
      <span className="text-textItemBlur">
        {t(
          'sales_search_progress',
          '{{enriched}} of {{found}} checked · you can leave this page',
          { enriched: search.enriched, found: search.found }
        )}
      </span>
    </div>
  );
};
