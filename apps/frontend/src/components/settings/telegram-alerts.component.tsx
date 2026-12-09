'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import useSWR from 'swr';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

interface AdsTelegram {
  enabled: boolean;
  linked: boolean;
  name: string | null;
}

// The link of the bot works for 15 minutes
const WAIT_MS = 15 * 60 * 1000;

export const useAdsTelegram = (waiting: boolean) => {
  const fetch = useFetch();

  const load = useCallback(async () => {
    return (await fetch('/ads/telegram')).json();
  }, []);

  return useSWR<AdsTelegram>('ads-telegram', load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
    revalidateOnMount: true,
    refreshWhenHidden: false,
    refreshWhenOffline: false,
    refreshInterval: waiting ? 3000 : 0,
  });
};

const TelegramAlertsComponent = () => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const [waiting, setWaiting] = useState(false);
  const { data, isLoading, mutate } = useAdsTelegram(waiting);

  useEffect(() => {
    if (!waiting) {
      return;
    }

    const timer = setTimeout(() => setWaiting(false), WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  useEffect(() => {
    if (data?.linked) {
      setWaiting(false);
    }
  }, [data?.linked]);

  const connect = useCallback(async () => {
    const response = await fetch('/ads/telegram/link', { method: 'POST' });
    if (!response.ok) {
      toaster.show(
        t('ads_telegram_error', 'Telegram could not be updated, try again'),
        'warning'
      );
      return;
    }

    const { url } = await response.json();
    window.open(url, '_blank');
    setWaiting(true);
  }, []);

  const disconnect = useCallback(async () => {
    const response = await fetch('/ads/telegram', { method: 'DELETE' });
    if (!response.ok) {
      toaster.show(
        t('ads_telegram_error', 'Telegram could not be updated, try again'),
        'warning'
      );
      return;
    }

    await mutate();
  }, [mutate]);

  if (isLoading || !data?.enabled) {
    return null;
  }

  return (
    <div className="my-[16px] mt-[16px] bg-sixth border-fifth border rounded-[4px] p-[24px] flex flex-col gap-[24px]">
      <div className="mt-[4px]">
        {t('ads_telegram_title', 'Telegram alerts')}
      </div>
      <div className="flex items-center justify-between gap-[16px]">
        <div className="text-[14px]">
          {data.linked
            ? t('ads_telegram_connected', 'Connected as {{name}}', {
                name: data.name,
              })
            : waiting
            ? t(
                'ads_telegram_waiting',
                'Open Telegram and press Start. The link works for 15 minutes.'
              )
            : t(
                'ads_telegram_description',
                'Get the ads alerts of the organizations you administer in Telegram, and answer them from the chat.'
              )}
        </div>
        {data.linked ? (
          <Button onClick={disconnect}>
            {t('ads_telegram_disconnect', 'Disconnect')}
          </Button>
        ) : (
          <Button onClick={connect}>
            {t('ads_telegram_connect', 'Connect Telegram')}
          </Button>
        )}
      </div>
    </div>
  );
};

export default TelegramAlertsComponent;
