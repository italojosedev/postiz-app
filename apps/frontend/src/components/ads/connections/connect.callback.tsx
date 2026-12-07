'use client';

import { FC, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import {
  adAccountActions,
  AdAccountChoices,
  adPlatformFromSlug,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { serverMessage } from '@gitroom/frontend/components/ads/ads.format';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import {
  ChooseAdAccount,
  ConnectCard,
} from '@gitroom/frontend/components/ads/connections/choose.account';

// Where the platform sends the person back after the sign in. Without a code
// (the person said no) nothing is sent; a code is good for one call only
export const AdsConnectCallback: FC<{
  slug: string;
  code?: string;
  state?: string;
}> = ({ slug, code, state }) => {
  const t = useT();
  const router = useRouter();
  const fetch = useFetch();
  const platform = adPlatformFromSlug(slug);
  const cancelled = t(
    'ads_connect_cancelled',
    'The sign in did not finish, so nothing was connected.'
  );
  const [choices, setChoices] = useState<AdAccountChoices | null>(null);
  const [error, setError] = useState(
    !platform || !code || !state ? cancelled : ''
  );
  const sent = useRef(false);

  useEffect(() => {
    if (!platform || !code || !state || sent.current) {
      return;
    }
    sent.current = true;
    adAccountActions(fetch)
      .callback(platform, { code, state })
      .then((result) => {
        if (!('status' in result)) {
          setChoices(result.data);
          return;
        }
        setError(
          result.status === 404
            ? t(
                'ads_connect_expired',
                'The sign in expired. Start again from Connections.'
              )
            : serverMessage(result.body) || cancelled
        );
      });
  }, []);

  if (platform && state && choices) {
    return (
      <ChooseAdAccount platform={platform} state={state} choices={choices} />
    );
  }

  if (!error) {
    return <LoadingComponent />;
  }

  return (
    <ConnectCard
      platform={platform}
      title={t('ads_connect_failed_title', 'Could not connect {{platform}}', {
        platform: platform ? platformName(platform) : slug,
      })}
      onClose={() => router.push('/ads/connections')}
    >
      <span className="text-[15px] text-textItemBlur">{error}</span>
      <Link
        href="/ads/connections"
        className="self-start text-[14px] text-newTextColor underline"
      >
        {t('ads_back_to_connections', 'Back to Connections')}
      </Link>
    </ConnectCard>
  );
};
