'use client';

import { FC, useCallback, useEffect, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

type Step = 'loading' | 'ask' | 'done' | 'missing';

// The page of the footer link of a sales e-mail: no login. Opening it never
// unsubscribes (link scanners do), only the button does
export const UnsubscribePage: FC<{ id: string }> = ({ id }) => {
  const fetch = useFetch();
  const t = useT();
  const [step, setStep] = useState<Step>('loading');
  const [sender, setSender] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const response = await fetch(`/public/sales/u/${id}`);
      if (!response.ok) {
        setStep('missing');
        return;
      }
      setSender((await response.json()).sender);
      setStep('ask');
    })().catch(() => setStep('missing'));
  }, [id]);

  const unsubscribe = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch(`/public/sales/u/${id}`, {
        method: 'POST',
      });
      setStep(response.ok ? 'done' : 'missing');
    } catch {
      setStep('missing');
    } finally {
      setBusy(false);
    }
  }, [id]);

  return (
    <div className="bg-newBgColor min-h-screen text-newTextColor flex items-center justify-center p-[20px]">
      <div className="bg-newBgColorInner border border-newTableBorder rounded-[12px] p-[24px] max-w-[460px] w-full flex flex-col gap-[16px] text-[16px]">
        {step === 'ask' && (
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
        {step === 'done' && (
          <div>
            {t(
              'sales_unsubscribe_done',
              'Done. You will not receive e-mails from {{sender}} again.',
              { sender }
            )}
          </div>
        )}
        {step === 'missing' && (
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
