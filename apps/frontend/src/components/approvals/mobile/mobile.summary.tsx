'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// Stub, replaced by the real summary in the next task
export const MobileSummary: FC<{ orgIds: string[] | null }> = () => {
  const t = useT();
  return (
    <div className="flex-1 flex items-center justify-center text-newTextColor">
      {t('campaign_all_caught_up', 'All caught up')}
    </div>
  );
};
