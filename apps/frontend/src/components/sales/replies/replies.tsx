'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';

export const Replies: FC = () => {
  const t = useT();

  return (
    <SalesLayout active="replies">
      <h3 className="text-[18px]">{t('sales_replies', 'Replies')}</h3>
    </SalesLayout>
  );
};
