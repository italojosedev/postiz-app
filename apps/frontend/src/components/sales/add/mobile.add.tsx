'use client';

import { FC, ReactNode } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// Mobile (#24): only the manual form; a spreadsheet is a computer's job
export const MobileAdd: FC<{ children: ReactNode }> = ({ children }) => {
  const t = useT();

  return (
    <div className="flex flex-col gap-[14px]">
      <h3 className="text-[18px]">{t('sales_add_company', 'Add company')}</h3>
      {children}
      <span className="text-center text-[12px] text-textItemBlur">
        {t('sales_csv_computer', 'CSV import is available on a computer.')}
      </span>
    </div>
  );
};
