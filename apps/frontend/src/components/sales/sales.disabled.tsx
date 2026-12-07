'use client';

import { FC, useCallback, useState } from 'react';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Button } from '@gitroom/react/form/button';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useSalesActions } from '@gitroom/frontend/components/sales/sales.hooks';

// Shown instead of a Sales screen while Sales is off for the organization
export const SalesDisabled: FC = () => {
  const t = useT();
  const user = useUser();
  const { mutate } = useSWRConfig();
  const actions = useSalesActions();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const turnOn = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    const result = await actions.setEnabled(true);
    setLoading(false);
    if (!result.ok) {
      setFailed(true);
      return;
    }
    // the layout keeps the 403 of the settings call until it is asked again
    await Promise.all([mutate('/user/self'), mutate('/sales/settings')]);
  }, [actions, mutate]);

  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-[12px] p-[24px] text-center">
      {user?.isSuperAdmin ? (
        <>
          <h3 className="text-[18px] font-[500]">
            {t('sales_off', 'Sales is off for this organization')}
          </h3>
          <Button onClick={turnOn} loading={loading}>
            {t('sales_turn_on', 'Turn on Sales')}
          </Button>
          {failed && (
            <span className="text-[12px] text-[#f97066]">
              {t('sales_turn_on_failed', 'Sales could not be turned on.')}
            </span>
          )}
        </>
      ) : (
        <h3 className="text-[18px] font-[500]">
          {t(
            'sales_unavailable',
            'Sales is not available for this organization yet.'
          )}
        </h3>
      )}
    </div>
  );
};
