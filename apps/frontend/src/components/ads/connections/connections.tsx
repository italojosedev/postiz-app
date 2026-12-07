'use client';

import { FC, useState } from 'react';
import { useRouter } from 'next/navigation';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import {
  adAccountActions,
  AdAccountView,
  useAdAccounts,
  useIsMobile,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { PlatformIcons } from '@gitroom/frontend/components/ads/list/ads.table';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';
import {
  amberBox,
  connectionColumns,
  ConnectMenu,
  ExpiredBanner,
  StatusDot,
  useStartConnect,
} from '@gitroom/frontend/components/ads/connections/connect.menu';
import { MobileAdsConnections } from '@gitroom/frontend/components/ads/connections/mobile.connections';
import { SalesSources } from '@gitroom/frontend/components/ads/connections/sales.sources';
import { LeadSources } from '@gitroom/frontend/components/ads/connections/lead.sources';

const AccountRow: FC<{
  account: AdAccountView;
  busy: boolean;
  onDisconnect: () => void;
  onReconnect: () => void;
}> = ({ account, busy, onDisconnect, onReconnect }) => {
  const t = useT();
  const expired = account.status === 'EXPIRED';
  const { running, paused } = account.campaigns;

  return (
    <div
      className={`${connectionColumns} rounded-[12px] border bg-newTableHeader px-[16px] py-[14px] ${
        expired ? amberBox : 'border-newTableBorder'
      }`}
    >
      <PlatformIcons platforms={[account.platform]} />
      <div className="flex min-w-0 flex-col">
        <b className="truncate text-[15px] font-semibold">{account.name}</b>
        <small className="truncate text-[12px] text-textItemBlur">
          {`${platformName(account.platform)} · ${account.externalId} · ${
            account.currency
          }`}
        </small>
      </div>
      <span className="truncate text-[14px]">{account.organization.name}</span>
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-[14px]">
          {account.connectedBy?.name || t('ads_none', '—')}
        </span>
        <small className="text-[12px] text-textItemBlur">
          {dayjs(account.connectedAt).format('MMM D')}
        </small>
      </div>
      <div className="flex flex-col text-[14px]">
        {!running && !paused && t('ads_none', '—')}
        {!!running && (
          <span>
            {t('ads_account_running', '{{count}} running', {
              count: running,
            })}
          </span>
        )}
        {!!paused && (
          <small className="text-[12px] text-textItemBlur">
            {t('ads_account_paused', '{{count}} paused', { count: paused })}
          </small>
        )}
      </div>
      <StatusDot ok={!expired}>
        {expired
          ? t('ads_account_expired_on', 'Access expired, {{date}}', {
              date: dayjs(account.expiredAt ?? account.connectedAt).format(
                'MMM D'
              ),
            })
          : t('ads_account_connected', 'Connected')}
      </StatusDot>
      <span className="flex flex-col items-end gap-[4px] justify-self-end text-[13px]">
        {expired && (
          <button
            type="button"
            disabled={busy}
            onClick={onReconnect}
            className="text-newTextColor underline"
          >
            {t('ads_reconnect', 'Reconnect')}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onDisconnect}
          className="text-textItemBlur"
        >
          {t('ads_disconnect', 'Disconnect')}
        </button>
      </span>
    </div>
  );
};

const DesktopAdsConnections: FC<{
  accounts: AdAccountView[];
  failed: boolean;
}> = ({ accounts, failed }) => {
  const t = useT();
  const router = useRouter();
  const fetch = useFetch();
  const toaster = useToaster();
  const { mutate } = useAdAccounts();
  const start = useStartConnect();
  const [busy, setBusy] = useState(false);

  const disconnect = async (account: AdAccountView) => {
    if (
      !(await deleteDialog(
        t(
          'ads_disconnect_confirm',
          'Disconnect {{name}}? Its campaigns stop running on {{platform}}. Past results stay in Postiz.',
          { name: account.name, platform: platformName(account.platform) }
        ),
        t('ads_disconnect_yes', 'Yes, disconnect'),
        t('ads_disconnect_title', 'Disconnect the account?'),
        t('ads_disconnect_no', 'No, keep it'),
        true
      ))
    ) {
      return;
    }
    setBusy(true);
    try {
      const result = await adAccountActions(fetch).disconnect(account.id);
      if ('status' in result) {
        toaster.show(
          t('ads_disconnect_failed', 'Could not disconnect the account.'),
          'warning'
        );
        return;
      }
      await mutate(result.data, { revalidate: false });
      toaster.show(t('ads_disconnected', 'Account disconnected'), 'success');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-1 flex-col gap-[16px] overflow-y-auto bg-newBgColorInner p-[20px] text-newTextColor">
      <div className="flex items-center gap-[12px]">
        <div className="flex flex-1 flex-col gap-[4px]">
          <span className="flex items-center gap-[4px] text-[13px] text-textItemBlur">
            <button type="button" onClick={() => router.push('/ads')}>
              {t('ads_limits_back', '‹ Campaigns')}
            </button>
            <span>· {t('ads_connections', 'Connections')}</span>
          </span>
          <h2 className="text-[20px] font-semibold">
            {t('ads_accounts_title', 'Ad accounts')}
          </h2>
          <span className="text-[14px] text-textItemBlur">
            {t(
              'ads_accounts_subtitle',
              'Where each organization spends its ad budget. One account per platform for each organization.'
            )}
          </span>
        </div>
        <ConnectMenu
          trigger={(open) => (
            <button
              type="button"
              onClick={open}
              className="h-[44px] rounded-[8px] bg-btnPrimary px-[20px] text-[14px] font-semibold text-white"
            >
              {t('ads_connect_account', 'Connect an account')}
            </button>
          )}
        />
      </div>
      {accounts
        .filter((account) => account.status === 'EXPIRED')
        .map((account) => (
          <ExpiredBanner
            key={account.id}
            account={account}
            onReconnect={() => start(account.platform, account.id)}
          />
        ))}
      {failed ? (
        <span className="text-[14px] text-[#f97066]">
          {t('ads_accounts_load_failed', 'Could not load the ad accounts.')}
        </span>
      ) : accounts.length ? (
        <div className="flex flex-col gap-[12px]">
          <div
            className={`${connectionColumns} px-[16px] text-[13px] text-textItemBlur`}
          >
            <span />
            <span>{t('ads_column_account', 'Account')}</span>
            <span>{t('ads_column_organization', 'Organization')}</span>
            <span>{t('ads_column_connected_by', 'Connected by')}</span>
            <span>{t('ads_column_campaigns', 'Campaigns')}</span>
            <span>{t('ads_column_status', 'Status')}</span>
            <span />
          </div>
          {accounts.map((account) => (
            <AccountRow
              key={account.id}
              account={account}
              busy={busy}
              onDisconnect={() => disconnect(account)}
              onReconnect={() => start(account.platform, account.id)}
            />
          ))}
        </div>
      ) : (
        <span className="text-[14px] text-textItemBlur">
          {t('ads_accounts_none', 'No ad account is connected yet.')}
        </span>
      )}
      <SalesSources />
      <LeadSources />
      <span className="text-[12px] text-textItemBlur">
        {t(
          'ads_accounts_footer',
          'Disconnecting an account first turns off the campaigns that run on it, then removes the access. Past results stay in Postiz.'
        )}
      </span>
    </section>
  );
};

export const AdsConnections: FC = () => {
  const mobile = useIsMobile();
  const { data, error } = useAdAccounts();
  const accounts = data || [];

  return mobile ? (
    <MobileAdsConnections accounts={accounts} failed={!!error} />
  ) : (
    <DesktopAdsConnections accounts={accounts} failed={!!error} />
  );
};
