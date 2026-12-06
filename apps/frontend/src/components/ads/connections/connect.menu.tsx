'use client';

import { FC, ReactNode, useState } from 'react';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import {
  adAccountActions,
  AdAccountView,
  AdPlatform,
  useAdPlatforms,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { PlatformIcons } from '@gitroom/frontend/components/ads/list/ads.table';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';

export const amberBox = 'border-[#ffac30] bg-[#ffac30]/10';

// Sends the person to the sign in of the platform; with reconnectId the
// account they pick replaces the tokens of that one
export const useStartConnect = () => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  return async (platform: AdPlatform, reconnectId?: string) => {
    const result = await adAccountActions(fetch).auth(platform, reconnectId);
    if ('status' in result) {
      toaster.show(
        t('ads_connect_failed', 'Could not start the sign in. Try again.'),
        'warning'
      );
      return;
    }
    window.location.href = result.data.url;
  };
};

// One entry per platform of the server; a platform without its keys cannot be
// picked
export const ConnectMenu: FC<{
  trigger: (open: () => void) => ReactNode;
}> = ({ trigger }) => {
  const t = useT();
  const { data, error } = useAdPlatforms();
  const start = useStartConnect();
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      {trigger(() => setOpen(!open))}
      {open && (
        <div
          role="menu"
          className="absolute end-0 z-30 mt-[6px] min-w-[220px] rounded-[10px] border border-newTableBorder bg-newBgColorInner py-1 text-[13px] text-newTextColor"
        >
          {!!error && (
            <span className="block px-3 py-[8px] text-[#f97066]">
              {t('ads_platforms_load_failed', 'Could not load the platforms.')}
            </span>
          )}
          {(data || []).map(({ platform, available }) => (
            <button
              key={platform}
              type="button"
              role="menuitem"
              disabled={!available}
              onClick={() => {
                setOpen(false);
                start(platform);
              }}
              className="flex w-full items-center gap-[10px] px-3 py-[8px] text-start disabled:opacity-50"
            >
              <PlatformIcons platforms={[platform]} />
              <span className="flex flex-col">
                {platformName(platform)}
                {!available && (
                  <small className="text-[11px] text-textItemBlur">
                    {t('ads_platform_not_set_up', 'Not set up on this server')}
                  </small>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// One per expired account, above the list
export const ExpiredBanner: FC<{
  account: AdAccountView;
  onReconnect: () => void;
  mobile?: boolean;
}> = ({ account, onReconnect, mobile }) => {
  const t = useT();
  return (
    <div
      className={`flex gap-[12px] rounded-[12px] border px-[20px] py-[14px] ${amberBox} ${
        mobile ? 'flex-col' : 'items-center'
      }`}
    >
      <div className="flex flex-1 flex-col gap-[2px]">
        <b className="text-[15px] font-semibold">
          {t(
            'ads_account_reconnect_title',
            '{{platform}} of {{org}} needs to be reconnected',
            {
              platform: platformName(account.platform),
              org: account.organization.name,
            }
          )}
        </b>
        <span className="text-[13px] text-textItemBlur">
          {t(
            'ads_account_reconnect_text',
            'Access expired on {{date}}. Its campaigns keep running there, but Postiz cannot read their results or turn them off until you reconnect.',
            {
              date: dayjs(account.expiredAt ?? account.connectedAt).format(
                'MMM D'
              ),
            }
          )}
        </span>
      </div>
      <button
        type="button"
        onClick={onReconnect}
        className="h-[44px] rounded-[8px] bg-btnSimple px-[20px] text-[14px] font-semibold"
      >
        {t('ads_reconnect', 'Reconnect')}
      </button>
    </div>
  );
};

export const StatusDot: FC<{ ok: boolean; children: ReactNode }> = ({
  ok,
  children,
}) => (
  <span
    className={`inline-flex items-center gap-[6px] text-[13px] ${
      ok ? 'text-newTextColor' : 'text-[#ffac30]'
    }`}
  >
    <i
      className={`block h-[8px] w-[8px] rounded-full ${
        ok ? 'bg-[#32d583]' : 'bg-[#ffac30]'
      }`}
    />
    {children}
  </span>
);
