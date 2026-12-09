'use client';

import { FC } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { AdAccountView } from '@gitroom/frontend/components/ads/ads.hooks';
import { PlatformIcons } from '@gitroom/frontend/components/ads/list/ads.table';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';
import {
  amberBox,
  ConnectMenu,
  ExpiredBanner,
  StatusDot,
  useStartConnect,
} from '@gitroom/frontend/components/ads/connections/connect.menu';
import { SalesSources } from '@gitroom/frontend/components/ads/connections/sales.sources';
import { LeadSources } from '@gitroom/frontend/components/ads/connections/lead.sources';

// #32: one card per account, then the sources; the "+" opens the platforms
// of the desktop menu, the gateways and the lead source
export const MobileAdsConnections: FC<{
  accounts: AdAccountView[];
  failed: boolean;
}> = ({ accounts, failed }) => {
  const t = useT();
  const router = useRouter();
  const start = useStartConnect();

  const campaigns = ({ running, paused }: AdAccountView['campaigns']) =>
    [
      running
        ? t('ads_account_running', '{{count}} running', { count: running })
        : '',
      paused
        ? t('ads_account_paused', '{{count}} paused', { count: paused })
        : '',
    ]
      .filter(Boolean)
      .join(', ');

  return (
    <div className="flex flex-1 flex-col gap-[12px] px-[16px] pb-[24px] pt-[12px] text-newTextColor">
      <div className="flex items-center gap-[12px]">
        <button
          type="button"
          aria-label={t('ads_limits_back', '‹ Campaigns')}
          onClick={() => router.push('/ads')}
          className="text-[20px] text-textItemBlur"
        >
          ‹
        </button>
        <h1 className="flex-1 text-[18px] font-semibold">
          {t('ads_connections', 'Connections')}
        </h1>
        <ConnectMenu
          withSources
          trigger={(open) => (
            <button
              type="button"
              aria-label={t('ads_connect_account', 'Connect an account')}
              onClick={open}
              className="h-[36px] w-[36px] rounded-full bg-btnPrimary text-[22px] leading-none text-white"
            >
              +
            </button>
          )}
        />
      </div>
      {accounts
        .filter((account) => account.status === 'EXPIRED')
        .map((account) => (
          <ExpiredBanner
            key={account.id}
            mobile
            account={account}
            onReconnect={() => start(account.platform, account.id)}
          />
        ))}
      <h2 className="text-[15px] font-semibold">
        {t('ads_accounts_title', 'Ad accounts')}
      </h2>
      {failed ? (
        <span className="text-[13px] text-[#f97066]">
          {t('ads_accounts_load_failed', 'Could not load the ad accounts.')}
        </span>
      ) : (
        !accounts.length && (
          <span className="text-[13px] text-textItemBlur">
            {t('ads_accounts_none', 'No ad account is connected yet.')}
          </span>
        )
      )}
      {accounts.map((account) => {
        const expired = account.status === 'EXPIRED';
        return (
          <div
            key={account.id}
            className={`flex items-start gap-[12px] rounded-[12px] border bg-newBgColorInner p-[14px] ${
              expired ? amberBox : 'border-newTableBorder'
            }`}
          >
            <PlatformIcons platforms={[account.platform]} />
            <div className="flex min-w-0 flex-1 flex-col">
              <b className="truncate text-[15px] font-semibold">
                {account.name}
              </b>
              <small className="text-[12px] text-textItemBlur">
                {[
                  platformName(account.platform),
                  account.organization.name,
                  campaigns(account.campaigns),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>
            <StatusDot ok={!expired}>
              {expired
                ? t('ads_account_expired', 'Expired')
                : t('ads_account_connected', 'Connected')}
            </StatusDot>
          </div>
        );
      })}
      <SalesSources mobile />
      <LeadSources mobile />
    </div>
  );
};
