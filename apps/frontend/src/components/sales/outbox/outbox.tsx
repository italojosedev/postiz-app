'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';

export const Outbox: FC = () => {
  const t = useT();

  return (
    <SalesLayout active="outbox">
      <h3 className="text-[18px]">{t('sales_outbox', 'Outbox')}</h3>
    </SalesLayout>
  );
};
