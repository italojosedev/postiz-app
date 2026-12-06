'use client';

import { FC, ReactNode } from 'react';
import Link from 'next/link';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// Mobile (#27): a back link, then the list and the add form in one column
export const MobileOptOut: FC<{ children: ReactNode }> = ({ children }) => {
  const t = useT();

  return (
    <div className="flex flex-col gap-[14px]">
      <Link href="/sales/settings" className="text-[13px] text-textItemBlur">
        {`‹ ${t('sales_sources_title', 'Sources and settings')}`}
      </Link>
      {children}
    </div>
  );
};
