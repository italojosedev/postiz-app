'use client';

import { FC, ReactNode } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// Mobile (25): the plans and the preset gallery in one column
export const MobilePlans: FC<{ children: ReactNode }> = ({ children }) => {
  const t = useT();

  return (
    <div className="flex flex-col gap-[14px]">
      <h3 className="text-[18px]">{t('sales_plans_title', 'Sales plans')}</h3>
      <span className="text-[13px] text-textItemBlur">
        {t(
          'sales_plans_note',
          'Goal, ideal customer, offers and cadence, drawn as a mind map. A plan’s ICP feeds Find businesses and the Fit score.'
        )}
      </span>
      {children}
    </div>
  );
};
