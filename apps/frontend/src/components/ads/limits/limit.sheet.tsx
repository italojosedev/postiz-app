'use client';

import { FC, useState } from 'react';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import {
  AdCurrency,
  AdLimitsBody,
  AdLimitView,
  useAdActions,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { parseAdMoney } from '@gitroom/frontend/components/ads/ads.format';
import { toBudgetText } from '@gitroom/frontend/components/ads/running/running.changes';
import { BottomSheet } from '@gitroom/frontend/components/ui/bottom.sheet.component';

// The values the server accepts for warnPercent
export const WARN_PERCENTS = [70, 80, 90];
export const CURRENCIES: AdCurrency[] = ['USD', 'BRL'];

export const inputClass =
  'w-full rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[14px] text-newTextColor outline-none disabled:opacity-60';

// The server answers a 400 with the reason in `message`
const serverMessage = (body: unknown) => {
  const message = (body as { message?: unknown } | undefined)?.message;
  return Array.isArray(message)
    ? message.join(' ')
    : typeof message === 'string'
    ? message
    : '';
};

export const limitText = (limit: AdLimitView) =>
  limit.limitCents === null
    ? ''
    : toBudgetText(limit.limitCents, limit.currency);

// An empty text is "No monthly limit" (null); text that is not an amount is
// undefined, which blocks Save
export const parseLimit = (text: string, currency: AdCurrency) =>
  text.trim() === '' ? null : parseAdMoney(text, currency) ?? undefined;

export const useWarnLabel = () => {
  const t = useT();
  return (percent: number) =>
    t('ads_limits_warn_at', 'At {{percent}}% spent', { percent });
};

export const useLimitFormat = () => {
  const t = useT();
  return t(
    'ads_limits_format',
    'Enter an amount, like 1200.00, or leave it empty.'
  );
};

// One PUT for the rows it is given; the other organizations are not touched.
// Resolves true when the server saved them, and says why when it did not.
export const useSaveLimits = () => {
  const t = useT();
  const toaster = useToaster();
  const { mutate } = useSWRConfig();
  const actions = useAdActions();

  return async (rows: AdLimitsBody['rows']) => {
    const failed = () =>
      toaster.show(
        t('ads_limits_failed', 'Could not save the limits.'),
        'warning'
      );
    try {
      const result = await actions.saveLimits({ rows });
      if (!result.ok) {
        const reason =
          'status' in result && result.status === 400
            ? serverMessage(result.body)
            : '';
        if (reason) {
          toaster.show(reason, 'warning');
        } else {
          failed();
        }
        return false;
      }
      toaster.show(t('ads_limits_saved', 'Limits saved'), 'success');
      await mutate((key) => typeof key === 'string' && key.startsWith('ads-'));
      return true;
    } catch {
      failed();
      return false;
    }
  };
};

// Mobile (#33): the limit, currency and warning of one organization
export const LimitSheet: FC<{
  limit: AdLimitView;
  onClose: () => void;
}> = ({ limit, onClose }) => {
  const t = useT();
  const warnLabel = useWarnLabel();
  const formatError = useLimitFormat();
  const saveLimits = useSaveLimits();
  const [text, setText] = useState(limitText(limit));
  const [currency, setCurrency] = useState(limit.currency);
  const [warn, setWarn] = useState(limit.warnPercent);
  const [busy, setBusy] = useState(false);

  const limitCents = parseLimit(text, currency);
  const error = limitCents === undefined ? formatError : '';

  const save = async () => {
    if (limitCents === undefined) {
      return;
    }
    setBusy(true);
    try {
      const saved = await saveLimits([
        {
          organizationId: limit.organization.id,
          limitCents,
          warnPercent: warn,
          currency,
        },
      ]);
      if (saved) {
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="ads-limit-sheet">
      <BottomSheet
        title={limit.organization.name}
        onClose={onClose}
        button={{
          label: t('ads_limits_sheet_save', 'Save'),
          onClick: save,
          disabled: busy || !!error,
        }}
      >
        <fieldset
          disabled={busy}
          className="m-0 flex min-w-0 flex-col gap-[16px] border-0 p-0 text-newTextColor"
        >
          <div className="flex flex-col gap-[6px]">
            <label htmlFor="ads-limit-sheet-limit" className="text-[14px]">
              {t('ads_limits_monthly', 'Monthly limit')}
            </label>
            <input
              id="ads-limit-sheet-limit"
              inputMode="decimal"
              className={`${inputClass} ${error ? 'border-[#f97066]' : ''}`}
              value={text}
              placeholder={t('ads_limits_none', 'No monthly limit')}
              onChange={(e) => setText(e.target.value)}
            />
            {error && (
              <span className="text-[12px] text-[#f97066]">{error}</span>
            )}
          </div>
          <div className="flex flex-col gap-[6px]">
            <label htmlFor="ads-limit-sheet-currency" className="text-[14px]">
              {t('ads_limits_currency', 'Currency')}
            </label>
            <select
              id="ads-limit-sheet-currency"
              className={inputClass}
              value={currency}
              disabled={busy || limit.currencyLocked}
              onChange={(e) => setCurrency(e.target.value as AdCurrency)}
            >
              {CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
            {limit.currencyLocked && (
              <span className="text-[12px] text-textItemBlur">
                {t(
                  'ads_limits_currency_locked',
                  'The currency can change only while no campaign is approved or running.'
                )}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-[6px]">
            <label htmlFor="ads-limit-sheet-warn" className="text-[14px]">
              {t('ads_limits_warn', 'Warn before the limit')}
            </label>
            <select
              id="ads-limit-sheet-warn"
              className={inputClass}
              value={warn}
              onChange={(e) => setWarn(Number(e.target.value))}
            >
              {WARN_PERCENTS.map((percent) => (
                <option key={percent} value={percent}>
                  {warnLabel(percent)}
                </option>
              ))}
            </select>
          </div>
        </fieldset>
      </BottomSheet>
    </div>
  );
};

const POINT_ICONS = {
  stop: (
    <>
      <path d="M8 1.8v5.4" strokeLinecap="round" />
      <path d="M4.3 4.2a5.3 5.3 0 1 0 7.4 0" strokeLinecap="round" />
    </>
  ),
  lock: (
    <>
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </>
  ),
  clock: (
    <>
      <circle cx="8" cy="8" r="6.7" />
      <path d="M8 4.5V8l2.3 1.5" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  info: (
    <>
      <circle cx="8" cy="8" r="6.7" />
      <path d="M8 7.2v4M8 4.7v.3" strokeLinecap="round" />
    </>
  ),
};

// One point of "How the limit works"
export const LimitPoint: FC<{
  icon: keyof typeof POINT_ICONS;
  title: string;
  text: string;
}> = ({ icon, title, text }) => (
  <div className="flex items-start gap-[10px] text-[13px] leading-[1.5] text-textItemBlur">
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      className="mt-[3px] shrink-0"
    >
      {POINT_ICONS[icon]}
    </svg>
    <span>
      <b className="font-semibold text-newTextColor">{title}</b> {text}
    </span>
  </div>
);
