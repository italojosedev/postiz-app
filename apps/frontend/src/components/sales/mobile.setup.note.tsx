'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// Mobile: mailboxes and sequences are a computer's job, so this is all it shows
export const MobileSetupNote: FC = () => {
  const t = useT();

  return (
    <span className="text-center text-[13px] text-textItemBlur">
      {t(
        'sales_setup_computer',
        'Mailboxes and sequences are set up on a computer.'
      )}
    </span>
  );
};
