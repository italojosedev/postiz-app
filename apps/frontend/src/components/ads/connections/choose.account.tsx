'use client';

import { FC, ReactNode, useState } from 'react';
import { useRouter } from 'next/navigation';
import i18next from 'i18next';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import {
  adAccountActions,
  AdAccountChoiceReason,
  AdAccountChoices,
  AdPlatform,
  useAdAccounts,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  maskAdAccountId,
  serverMessage,
} from '@gitroom/frontend/components/ads/ads.format';
import { PlatformIcons } from '@gitroom/frontend/components/ads/list/ads.table';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { CloseIcon } from '@gitroom/frontend/components/ui/icons';

// The page and the frame around the choice, also for its errors
export const ConnectCard: FC<{
  platform: AdPlatform | null;
  title: string;
  onClose: () => void;
  children: ReactNode;
}> = ({ platform, title, onClose, children }) => {
  const t = useT();
  return (
    <div className="flex flex-1 items-start justify-center overflow-y-auto bg-newBgColorInner px-[16px] py-[40px] text-newTextColor">
      <div className="flex w-full max-w-[580px] flex-col gap-[20px] rounded-[16px] border border-newTableBorder bg-newBgColor p-[32px]">
        <div className="flex items-center gap-[12px]">
          {platform && <PlatformIcons platforms={[platform]} />}
          <h2 className="flex-1 text-[22px] font-semibold">{title}</h2>
          <button
            type="button"
            aria-label={t('ads_close', 'Close')}
            onClick={onClose}
            className="text-textItemBlur"
          >
            <CloseIcon />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

const regionName = (country: string) => {
  try {
    return (
      new Intl.DisplayNames([i18next.resolvedLanguage || 'en'], {
        type: 'region',
      }).of(country) || country
    );
  } catch {
    return country;
  }
};

// #11: the accounts the person reaches on the platform; one is connected to an
// organization they admin
export const ChooseAdAccount: FC<{
  platform: AdPlatform;
  state: string;
  choices: AdAccountChoices;
}> = ({ platform, state, choices }) => {
  const t = useT();
  const router = useRouter();
  const fetch = useFetch();
  const toaster = useToaster();
  const { data: connected, mutate } = useAdAccounts();
  const name = platformName(platform);
  const titles: Record<AdPlatform, string> = {
    META: t('ads_choose_title_meta', 'Choose a Meta ad account'),
    GOOGLE_ADS: t('ads_choose_title_google', 'Choose a Google Ads account'),
  };

  // A reconnect starts on the organization of the account it renews
  const reconnecting = connected?.find(({ id }) => id === choices.reconnectId);
  const [orgId, setOrgId] = useState<string | null>(null);
  const org =
    choices.organizations.find(
      ({ id }) => id === (orgId ?? reconnecting?.organization.id)
    ) ?? choices.organizations[0];

  const rows = choices.accounts.map((account) => {
    const reason: AdAccountChoiceReason | null =
      account.reason ??
      (org && account.currency !== org.currency ? 'CURRENCY' : null);
    return { ...account, reason, selectable: account.selectable && !reason };
  });
  const [picked, setPicked] = useState<string | null>(null);
  const chosen =
    rows.find((row) => row.selectable && row.externalId === picked) ??
    rows.find((row) => row.selectable);

  // Only a platform whose ads speak as a page gets one; a single page is
  // picked without asking
  const [pageId, setPageId] = useState<string | null>(null);
  const page = choices.needsPage
    ? choices.pages.find(({ id }) => id === pageId) ?? choices.pages[0]
    : undefined;

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reasons: Record<AdAccountChoiceReason, (currency: string) => string> = {
    NO_PAYMENT: () =>
      t('ads_choose_no_payment', 'no payment method, so it cannot run ads'),
    CURRENCY: (currency) =>
      t(
        'ads_choose_currency',
        'Uses {{account}}, this organization uses {{org}}',
        { account: currency, org: org?.currency }
      ),
    NO_COUNTRY: () =>
      t('ads_choose_no_country', 'no business country set in {{platform}}', {
        platform: name,
      }),
  };
  const note = (row: (typeof rows)[number]) =>
    row.reason
      ? reasons[row.reason](row.currency)
      : row.fundingOk
      ? t('ads_choose_payment_ok', 'payment method on file')
      : t('ads_choose_payment_unknown', 'payment not verified');

  const close = () => router.push('/ads/connections');

  const connect = async () => {
    if (!chosen || !org) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await adAccountActions(fetch).connect({
        state,
        externalId: chosen.externalId,
        organizationId: org.id,
        ...(page ? { pageId: page.id } : {}),
      });
      if ('status' in result) {
        setError(
          serverMessage(result.body) ||
            t('ads_choose_failed', 'Could not connect the account. Try again.')
        );
        return;
      }
      mutate();
      toaster.show(
        t('ads_account_connected_done', 'Account connected'),
        'success'
      );
      close();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConnectCard platform={platform} title={titles[platform]} onClose={close}>
      <span className="text-[15px] text-textItemBlur">
        {t(
          'ads_choose_signed_in',
          'You signed in to {{platform}} as {{name}}. Pick the account this organization will advertise from. One account per platform for each organization.',
          { platform: name, name: choices.userName }
        )}
      </span>
      <div className="flex flex-col gap-[6px]">
        <label htmlFor="ads-choose-org" className="text-[14px]">
          {t('ads_choose_org', 'Connect it to')}
        </label>
        <select
          id="ads-choose-org"
          className={inputClass}
          value={org?.id}
          onChange={(e) => setOrgId(e.target.value)}
        >
          {choices.organizations.map(({ id, name: orgName }) => (
            <option key={id} value={id}>
              {orgName}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-[8px]">
        {!rows.length && (
          <span className="text-[14px] text-textItemBlur">
            {t(
              'ads_choose_none',
              'This sign in reaches no ad account. Sign in with another user.'
            )}
          </span>
        )}
        {rows.map((row) => (
          <label
            key={row.externalId}
            className={`flex items-center gap-[12px] rounded-[10px] border px-[16px] py-[12px] ${
              chosen?.externalId === row.externalId
                ? 'border-btnPrimary'
                : 'border-newTableBorder'
            } ${row.selectable ? 'cursor-pointer' : 'opacity-[0.55]'}`}
          >
            <input
              type="radio"
              name="ads-choose-account"
              aria-label={row.name}
              disabled={!row.selectable}
              checked={chosen?.externalId === row.externalId}
              onChange={() => setPicked(row.externalId)}
              className="h-[16px] w-[16px] accent-[#612bd3]"
            />
            <span className="flex min-w-0 flex-col">
              <b className="truncate text-[15px] font-semibold">{row.name}</b>
              <small className="text-[12px] text-textItemBlur">
                <span className="font-mono">
                  {maskAdAccountId(row.externalId)}
                </span>
                {` · ${row.currency} · ${note(row)}`}
              </small>
            </span>
          </label>
        ))}
      </div>
      {choices.needsPage && choices.pages.length > 1 && (
        <div className="flex flex-col gap-[6px]">
          <label htmlFor="ads-choose-page" className="text-[14px]">
            {t('ads_choose_page', 'Page')}
          </label>
          <select
            id="ads-choose-page"
            className={inputClass}
            value={page?.id}
            onChange={(e) => setPageId(e.target.value)}
          >
            {choices.pages.map(({ id, name: pageName }) => (
              <option key={id} value={id}>
                {pageName}
              </option>
            ))}
          </select>
        </div>
      )}
      {!!chosen?.country && (
        <span className="text-[14px]">
          {t('ads_choose_country', 'Ads run in {{country}}', {
            country: regionName(chosen.country),
          })}
        </span>
      )}
      <div className="flex flex-col gap-[10px] border-t border-newTableBorder pt-[16px] text-[13px]">
        <span className="flex items-start gap-[10px]">
          <i className="mt-[6px] block h-[8px] w-[8px] shrink-0 rounded-full bg-[#32d583]" />
          {t(
            'ads_choose_can',
            'Postiz can create, pause and turn off campaigns here, and read their results every hour.'
          )}
        </span>
        <span className="flex items-start gap-[10px] text-textItemBlur">
          <i className="mt-[6px] block h-[8px] w-[8px] shrink-0 rounded-full bg-textItemBlur" />
          {t(
            'ads_choose_cannot',
            'It cannot change billing, payment methods or who has access to the account.'
          )}
        </span>
      </div>
      {!!error && <span className="text-[13px] text-[#f97066]">{error}</span>}
      <div className="flex justify-end gap-[12px]">
        <button
          type="button"
          onClick={close}
          className="h-[44px] rounded-[8px] bg-btnSimple px-[24px] text-[14px] font-semibold"
        >
          {t('ads_cancel', 'Cancel')}
        </button>
        <button
          type="button"
          disabled={busy || !chosen || !org}
          onClick={connect}
          className="h-[44px] rounded-[8px] bg-btnPrimary px-[24px] text-[14px] font-semibold text-white disabled:opacity-50"
        >
          {chosen
            ? t('ads_choose_connect', 'Connect {{name}}', { name: chosen.name })
            : t('ads_connect', 'Connect')}
        </button>
      </div>
    </ConnectCard>
  );
};
