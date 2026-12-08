'use client';

import { FC, useCallback, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUnsubscribeInfo } from '@gitroom/frontend/components/sales/sales.hooks';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The page of the footer link of a sales e-mail: no login. Opening it never
// unsubscribes (link scanners do), only the button does
export const UnsubscribePage: FC<{ id: string }> = ({ id }) => {
  const fetch = useFetch();
  const t = useT();
  const valid = UUID.test(id);
  const { data, error } = useUnsubscribeInfo(valid ? id : undefined);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const sender = data?.sender ?? '';

  const unsubscribe = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch(
        `/public/sales/u/${encodeURIComponent(id)}`,
        { method: 'POST' }
      );
      setDone(response.ok);
      setFailed(!response.ok);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }, [id, fetch]);

  const missing = !valid || !!error || failed;

  return (
    <div className="bg-newBgColor min-h-screen text-newTextColor flex items-center justify-center p-[20px]">
      <div className="bg-newBgColorInner border border-newTableBorder rounded-[12px] p-[24px] max-w-[460px] w-full flex flex-col gap-[16px] text-[16px]">
        {!missing && !!data && !done && (
          <>
            <div>
              {t(
                'sales_unsubscribe_ask',
                'Stop receiving e-mails from {{sender}}?',
                { sender }
              )}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={unsubscribe}
              className="bg-btnPrimary text-white rounded-[8px] h-[44px] px-[20px] disabled:opacity-50"
            >
              {t('sales_unsubscribe_button', 'Unsubscribe')}
            </button>
          </>
        )}
        {!missing && done && (
          <div>
            {t(
              'sales_unsubscribe_done',
              'Done. You will not receive e-mails from {{sender}} again.',
              { sender }
            )}
          </div>
        )}
        {missing && (
          <div>
            {t(
              'sales_unsubscribe_missing',
              'This link is not valid or could not be processed. Try again later.'
            )}
          </div>
        )}
      </div>
    </div>
  );
};
