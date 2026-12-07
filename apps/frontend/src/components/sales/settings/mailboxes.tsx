'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { MobileSetupNote } from '@gitroom/frontend/components/sales/mobile.setup.note';

export const Mailboxes: FC = () => {
  const t = useT();
  const mobile = useIsMobile();

  return (
    <SalesLayout active="settings">
      {mobile ? (
        <MobileSetupNote />
      ) : (
        <h3 className="text-[18px]">{t('sales_mailboxes', 'Mailboxes')}</h3>
      )}
    </SalesLayout>
  );
};
