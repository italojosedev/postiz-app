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
  useAdSalesGateways,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { PlatformIcons } from '@gitroom/frontend/components/ads/list/ads.table';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';
import { useConnectSource } from '@gitroom/frontend/components/ads/connections/connect.source.dialog';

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

// The grid of the account, sales source and lead source rows
export const connectionColumns =
  'grid grid-cols-[36px_minmax(0,2.6fr)_minmax(0,0.9fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.8fr)_minmax(0,0.9fr)] items-center gap-[12px]';

const menuItemClass =
  'flex w-full items-center gap-[10px] px-3 py-[8px] text-start disabled:opacity-50';

// A trigger and the list it opens; children get the close of the list
const DropMenu: FC<{
  trigger: (open: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
}> = ({ trigger, children }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      {trigger(() => setOpen(!open))}
      {open && (
        <div
          role="menu"
          className="absolute end-0 z-30 mt-[6px] min-w-[220px] rounded-[10px] border border-newTableBorder bg-newBgColorInner py-1 text-[13px] text-newTextColor"
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
};

// No gateway logo is in the icon set: the first letter of its name
export const SourceIcon: FC<{ name: string }> = ({ name }) => (
  <span
    aria-hidden="true"
    className="flex h-[24px] w-[24px] items-center justify-center rounded-[6px] bg-newColColor text-[11px] font-bold text-newTextColor"
  >
    {name.charAt(0)}
  </span>
);

// One entry per gateway of the server; each opens its connect dialog
const GatewayItems: FC<{ organizationId?: string; close: () => void }> = ({
  organizationId,
  close,
}) => {
  const t = useT();
  const { data, error } = useAdSalesGateways();
  const connect = useConnectSource();
  return (
    <>
      {!!error && (
        <span className="block px-3 py-[8px] text-[#f97066]">
          {t('ads_gateways_load_failed', 'Could not load the gateways.')}
        </span>
      )}
      {(data || []).map((gateway) => (
        <button
          key={gateway.gateway}
          type="button"
          role="menuitem"
          onClick={() => {
            close();
            connect.sales(gateway, organizationId);
          }}
          className={menuItemClass}
        >
          <SourceIcon name={gateway.name} />
          {gateway.name}
        </button>
      ))}
    </>
  );
};

export const GatewayMenu: FC<{
  trigger: (open: () => void) => ReactNode;
  organizationId?: string;
}> = ({ trigger, organizationId }) => (
  <DropMenu trigger={trigger}>
    {(close) => <GatewayItems organizationId={organizationId} close={close} />}
  </DropMenu>
);

// One entry per platform of the server; a platform without its keys cannot be
// picked. withSources (#32) adds the gateways and the lead source
export const ConnectMenu: FC<{
  trigger: (open: () => void) => ReactNode;
  withSources?: boolean;
}> = ({ trigger, withSources }) => {
  const t = useT();
  const { data, error } = useAdPlatforms();
  const start = useStartConnect();
  const connect = useConnectSource();

  return (
    <DropMenu trigger={trigger}>
      {(close) => (
        <>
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
                close();
                start(platform);
              }}
              className={menuItemClass}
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
          {withSources && (
            <>
              <span className="mt-1 block border-t border-newTableBorder px-3 pb-[4px] pt-[8px] text-[11px] text-textItemBlur">
                {t('ads_connect_gateway', 'Connect a gateway')}
              </span>
              <GatewayItems close={close} />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  connect.lead();
                }}
                className={`${menuItemClass} border-t border-newTableBorder`}
              >
                {t('ads_connect_lead_source', 'Connect a lead source')}
              </button>
            </>
          )}
        </>
      )}
    </DropMenu>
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
