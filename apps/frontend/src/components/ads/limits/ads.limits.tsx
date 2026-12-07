'use client';

import { FC, useState } from 'react';
import { useRouter } from 'next/navigation';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AdCurrency,
  AdLimitView,
  useAdLimits,
  useIsMobile,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdMoney } from '@gitroom/frontend/components/ads/ads.format';
import {
  limitRoom,
  useLimitWhen,
} from '@gitroom/frontend/components/ads/spend.limit';
import {
  CURRENCIES,
  inputClass,
  LimitPoint,
  limitText,
  parseLimit,
  useLimitFormat,
  useSaveLimits,
  useWarnLabel,
  WARN_PERCENTS,
} from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { MobileAdsLimits } from '@gitroom/frontend/components/ads/limits/mobile.ads.limits';

interface RowEdit {
  text?: string;
  currency?: AdCurrency;
}

const LimitRow: FC<{
  limit: AdLimitView;
  edit: RowEdit;
  warn: number;
  onEdit: (edit: RowEdit) => void;
}> = ({ limit, edit, warn, onEdit }) => {
  const t = useT();
  const when = useLimitWhen();
  const formatError = useLimitFormat();
  const { organization, spentCents, committedDailyCents, runningCount } = limit;
  const text = edit.text ?? limitText(limit);
  const currency = edit.currency ?? limit.currency;
  const money = (cents: number) => formatAdMoney(cents, currency);

  // undefined: the text is not an amount, so the saved limit stays on screen
  const typed = parseLimit(text, currency);
  const shown = typed === undefined ? limit.limitCents : typed;
  // A limit of 0 is accepted by the server and means nothing can run
  const zero = shown === 0;
  const percent = zero
    ? 100
    : shown
    ? Math.round((spentCents / shown) * 100)
    : 0;
  const past = shown !== null && percent >= warn;
  // What the committed run-rate still leaves until the reset (Spec 7.5)
  const overrun =
    shown !== null &&
    !zero &&
    limitRoom({ ...limit, limitCents: shown }).available < 0;
  const reset = dayjs(limit.resetsOn).format('MMM D');

  return (
    <div
      className={`grid grid-cols-[150px_150px_minmax(0,1fr)_130px] items-center gap-[24px] rounded-[12px] border bg-newTableHeader px-[20px] py-[18px] ${
        past ? 'border-[#ffac30]' : 'border-newTableBorder'
      }`}
    >
      <div>
        <h4 className="text-[16px] font-semibold">{organization.name}</h4>
        <small className="mt-[3px] block text-[12px] text-textItemBlur">
          {t(
            'ads_limits_running',
            '{{count}} campaigns running, {{daily}} a day',
            { count: runningCount, daily: money(committedDailyCents) }
          )}
        </small>
      </div>
      <div className="flex flex-col gap-[6px]">
        <label
          htmlFor={`ads-limit-${organization.id}`}
          className="text-[12px] text-textItemBlur"
        >
          {t('ads_limits_monthly', 'Monthly limit')}
        </label>
        <input
          id={`ads-limit-${organization.id}`}
          aria-label={t('ads_limits_monthly_for', 'Monthly limit, {{org}}', {
            org: organization.name,
          })}
          inputMode="decimal"
          className={`${inputClass} ${
            typed === undefined ? 'border-[#f97066]' : ''
          }`}
          value={text}
          onChange={(e) => onEdit({ ...edit, text: e.target.value })}
        />
        {typed === undefined && (
          <span className="text-[12px] text-[#f97066]">{formatError}</span>
        )}
        <div
          data-tooltip-id={limit.currencyLocked ? 'tooltip' : undefined}
          data-tooltip-content={
            limit.currencyLocked
              ? t(
                  'ads_limits_currency_locked',
                  'The currency can change only while no campaign is approved or running.'
                )
              : undefined
          }
        >
          <select
            aria-label={t('ads_limits_currency_for', 'Currency, {{org}}', {
              org: organization.name,
            })}
            className={inputClass}
            value={currency}
            disabled={limit.currencyLocked}
            onChange={(e) =>
              onEdit({ ...edit, currency: e.target.value as AdCurrency })
            }
          >
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <div className="h-[8px] overflow-hidden rounded-[4px] bg-btnSimple">
          <i
            className={`block h-full rounded-[4px] ${
              zero ? 'bg-[#f97066]' : past ? 'bg-[#ffac30]' : 'bg-textItemBlur'
            }`}
            style={{ width: `${Math.min(100, percent)}%` }}
          />
        </div>
        <div className="mt-[6px] flex justify-between text-[12px] text-textItemBlur">
          <span>
            {t('ads_limits_spent', '{{spent}} spent, {{percent}}%', {
              spent: money(spentCents),
              percent,
            })}
          </span>
          {shown !== null && (
            <span className="flex flex-col items-end">
              {!!limit.reached && (
                <span className="text-[#f97066]">
                  {t('ads_limits_reached', 'Reached on {{when}}', {
                    when: when(limit.reached.at),
                  })}
                </span>
              )}
              {past && !zero && (
                <span className="text-[#ffac30]">
                  {t('ads_limits_past', 'Past the {{warn}}% warning', { warn })}
                </span>
              )}
              {zero && (
                <span className="text-[#f97066]">
                  {t('ads_limit_zero', 'Nothing can run with a limit of 0.')}
                </span>
              )}
              {overrun && (
                <span className="text-[#f97066]">
                  {t(
                    'ads_limit_overrun',
                    'Running campaigns pass the limit before {{reset}}.',
                    { reset }
                  )}
                </span>
              )}
              {!past && !zero && !overrun && !limit.reached && (
                <span>
                  {t('ads_limits_fits', 'Fits until {{date}}', { date: reset })}
                </span>
              )}
            </span>
          )}
        </div>
      </div>
      <div className="text-end">
        {shown === null ? (
          <b className="block text-[14px] font-semibold text-textItemBlur">
            {t('ads_limits_none', 'No monthly limit')}
          </b>
        ) : (
          <>
            <b className="block text-[22px] font-semibold leading-[28px]">
              {money(Math.max(0, shown - spentCents))}
            </b>
            <small className="text-[12px] text-textItemBlur">
              {t('ads_limits_left', 'left this month')}
            </small>
          </>
        )}
      </div>
    </div>
  );
};

const DesktopAdsLimits: FC<{
  limits: AdLimitView[];
  subtitle: string;
}> = ({ limits, subtitle }) => {
  const t = useT();
  const router = useRouter();
  const warnLabel = useWarnLabel();
  const saveLimits = useSaveLimits();
  const [edits, setEdits] = useState<Record<string, RowEdit>>({});
  const [warnEdit, setWarnEdit] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const first = limits[0]?.warnPercent ?? WARN_PERCENTS[1];
  const warn = warnEdit ?? first;
  const mixed = limits.some(({ warnPercent }) => warnPercent !== first);

  const rows = limits.map((limit) => {
    const edit = edits[limit.organization.id] || {};
    const currency = edit.currency ?? limit.currency;
    return {
      organizationId: limit.organization.id,
      limitCents: parseLimit(edit.text ?? limitText(limit), currency),
      warnPercent: warn,
      currency,
    };
  });
  const invalid = rows.some(({ limitCents }) => limitCents === undefined);

  const save = async () => {
    if (invalid) {
      return;
    }
    setBusy(true);
    try {
      const saved = await saveLimits(
        rows.map((row) => ({ ...row, limitCents: row.limitCents ?? null }))
      );
      if (saved) {
        setEdits({});
        setWarnEdit(null);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
      <section className="flex flex-1 flex-col gap-[16px] bg-newBgColorInner p-[20px] text-newTextColor">
        <div className="flex items-center gap-[12px]">
          <div className="flex flex-1 flex-col gap-[4px]">
            <button
              type="button"
              onClick={() => router.push('/ads')}
              className="self-start text-[13px] text-textItemBlur"
            >
              {t('ads_limits_back', '‹ Campaigns')}
            </button>
            <h2 className="text-[20px] font-semibold">
              {t('ads_limits_title', 'Spending limits')}
            </h2>
            <span className="text-[14px] text-textItemBlur">{subtitle}</span>
          </div>
          <button
            type="button"
            disabled={busy || invalid}
            onClick={save}
            className="h-[44px] rounded-[8px] bg-btnPrimary px-[20px] text-[14px] font-semibold text-white disabled:opacity-50"
          >
            {t('ads_limits_save', 'Save limits')}
          </button>
        </div>
        <div className="flex items-start gap-[16px]">
          <div className="flex min-w-0 flex-1 flex-col gap-[12px]">
            {limits.map((limit) => (
              <LimitRow
                key={limit.organization.id}
                limit={limit}
                warn={warn}
                edit={edits[limit.organization.id] || {}}
                onEdit={(edit) =>
                  setEdits((all) => ({
                    ...all,
                    [limit.organization.id]: edit,
                  }))
                }
              />
            ))}
            <div className="flex items-center gap-[12px] rounded-[12px] border border-newTableBorder px-[20px] py-[14px]">
              <div className="flex-1">
                <label htmlFor="ads-limits-warn" className="font-semibold">
                  {t('ads_limits_warn', 'Warn before the limit')}
                </label>
                <div className="mt-[2px] text-[13px] text-textItemBlur">
                  {t(
                    'ads_limits_warn_note',
                    'A notification and a Telegram message to the admins of the organization.'
                  )}
                </div>
                {mixed && (
                  <div className="mt-[2px] text-[12px] text-textItemBlur">
                    {t(
                      'ads_warn_mixed',
                      'Organizations have different warnings; saving applies this one to all.'
                    )}
                  </div>
                )}
              </div>
              <select
                id="ads-limits-warn"
                className={`${inputClass} !w-[150px]`}
                value={warn}
                onChange={(e) => setWarnEdit(Number(e.target.value))}
              >
                {WARN_PERCENTS.map((percent) => (
                  <option key={percent} value={percent}>
                    {warnLabel(percent)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <aside className="w-[360px] shrink-0 rounded-[12px] border border-newTableBorder">
            <div className="border-b border-newTableBorder px-[20px] py-[14px]">
              <b className="text-[15px] font-semibold">
                {t('ads_limits_how', 'How the limit works')}
              </b>
            </div>
            <div className="flex flex-col gap-[14px] px-[20px] py-[16px]">
              <LimitPoint
                icon="stop"
                title={t('ads_limits_stop_title', 'It is a hard stop.')}
                text={t(
                  'ads_limits_stop',
                  'When an organization reaches its limit, every one of its campaigns is turned off on Meta and Google until the month resets.'
                )}
              />
              <LimitPoint
                icon="lock"
                title={t('ads_limits_admins_title', 'Only admins change it.')}
                text={t(
                  'ads_limits_admins',
                  'The AI agent cannot raise a limit, and a budget that does not fit in what is left cannot be approved.'
                )}
              />
              <LimitPoint
                icon="clock"
                title={t('ads_limits_hour_title', 'Spend is read every hour.')}
                text={t(
                  'ads_limits_hour',
                  'The last hour can pass the limit by a little, so Postiz also sets the same cap on the ad account where the platform allows it.'
                )}
              />
              <LimitPoint
                icon="info"
                title={t(
                  'ads_limits_shown_title',
                  'It is shown wherever a budget is set.'
                )}
                text={t(
                  'ads_limits_shown',
                  'New campaign, the V2 proposal and the approval screens show what is left before anyone approves.'
                )}
              />
            </div>
          </aside>
        </div>
      </section>
    </fieldset>
  );
};

export const AdsLimits: FC = () => {
  const t = useT();
  const mobile = useIsMobile();
  const { data } = useAdLimits(null);
  const limits = data || [];

  const reset = limits[0]?.resetsOn ?? dayjs().add(1, 'month').startOf('month');
  const subtitle = t(
    'ads_limits_subtitle',
    'The most each organization can spend on ads in a month, across every campaign and platform. {{month}} resets on {{date}}.',
    {
      month: dayjs().format('MMMM'),
      date: dayjs(reset).format('MMM D'),
    }
  );

  return mobile ? (
    <MobileAdsLimits limits={limits} subtitle={subtitle} />
  ) : (
    <DesktopAdsLimits limits={limits} subtitle={subtitle} />
  );
};
