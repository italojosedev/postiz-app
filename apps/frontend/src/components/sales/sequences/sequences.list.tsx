'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { MobileSetupNote } from '@gitroom/frontend/components/sales/mobile.setup.note';

export const SequencesList: FC = () => {
  const t = useT();
  const mobile = useIsMobile();

  return (
    <SalesLayout active="sequences">
      {mobile ? (
        <MobileSetupNote />
      ) : (
        <h3 className="text-[18px]">{t('sales_sequences', 'Sequences')}</h3>
      )}
    </SalesLayout>
  );
};
