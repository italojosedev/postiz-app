'use client';

import { FC, ReactNode } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// Mobile (#21): the same form and recent searches on a single column, under a
// short heading and above the note on the hard limit
export const MobileSearch: FC<{ children: ReactNode }> = ({ children }) => {
  const t = useT();

  return (
    <div className="flex flex-col gap-[14px]">
      <div className="flex flex-col gap-[4px]">
        <h3 className="text-[18px]">{t('sales_find', 'Find businesses')}</h3>
        <span className="text-[13px] text-textItemBlur">
          {t(
            'sales_find_sub',
            'Search Google Maps for businesses that match a plan. You review every result before anything happens.'
          )}
        </span>
      </div>
      {children}
      <span className="text-center text-[12px] text-textItemBlur">
        {t(
          'sales_hard_limit_note',
          'Postiz never calls Google past the hard limit set in Settings, even if someone asks to continue.'
        )}
      </span>
    </div>
  );
};
