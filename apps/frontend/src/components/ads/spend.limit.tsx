'use client';

import { FC } from 'react';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { AdLimitView } from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdMoney } from '@gitroom/frontend/components/ads/ads.format';

const percent = (cents: number, limitCents: number) =>
  limitCents > 0 ? Math.min(100, (cents / limitCents) * 100) : 0;

// What the month still has room for once the running campaigns are counted.
// excludeDailyCents is the budget of the campaign being edited or approved when
// the limit already counts it as committed.
export const limitRoom = (limit: AdLimitView, excludeDailyCents = 0) => {
  const { limitCents, spentCents, daysLeft } = limit;
  const committed = Math.max(0, limit.committedDailyCents - excludeDailyCents);
  const hasLimit = limitCents !== null;
  const available = hasLimit
    ? limitCents - spentCents - committed * daysLeft
    : 0;
  return {
    committed,
    hasLimit,
    available,
    fits: (addDailyCents: number) =>
      !hasLimit || addDailyCents * daysLeft <= available,
    maxDaily: Math.max(0, Math.floor(available / Math.max(daysLeft, 1))),
  };
};

// When an organization reached its limit: "Nov 30 at 2:10 PM"
export const useLimitWhen = () => {
  const t = useT();
  return (at: string) =>
    t('ads_limit_when', '{{date}} at {{time}}', {
      date: dayjs(at).format('MMM D'),
      time: dayjs(at).format('h:mm A'),
    });
};

// The monthly spending limit of an organization with what this campaign would
// add (Spec 7.5). excludeDailyCents is the budget of the campaign being edited
// or approved when the limit already counts it as committed. Without a
// campaign (addDailyCents 0), an organization that reached its limit says
// when instead of the run rate (#23).
export const SpendLimit: FC<{
  limit: AdLimitView;
  addDailyCents: number;
  excludeDailyCents?: number;
}> = ({ limit, addDailyCents, excludeDailyCents = 0 }) => {
  const t = useT();
  const when = useLimitWhen();
  const money = (cents: number) => formatAdMoney(cents, limit.currency);
  const { limitCents, spentCents, daysLeft } = limit;

  const room = limitRoom(limit, excludeDailyCents);
  const { committed, maxDaily } = room;
  const hasLimit = limitCents !== null;
  const left = hasLimit ? Math.max(0, limitCents - spentCents) : 0;
  const reached = !addDailyCents && hasLimit ? limit.reached : null;
  const fits = !reached && room.fits(addDailyCents);

  const fill = hasLimit ? percent(spentCents, limitCents) : 0;
  const add = hasLimit
    ? Math.min(100 - fill, percent(addDailyCents * daysLeft, limitCents))
    : 0;

  const note = t(
    'ads_limit_note',
    'Running campaigns use {{running}} a day. With this one, {{total}} a day: {{until}} until the limit resets on {{date}}.',
    {
      running: money(committed),
      total: money(committed + addDailyCents),
      until: money((committed + addDailyCents) * daysLeft),
      date: dayjs(limit.resetsOn).format('MMM D'),
    }
  );

  return (
    <div
      data-state={fits ? 'ok' : 'over'}
      className={`flex flex-col gap-[10px] rounded-[12px] border bg-newTableHeader px-[20px] py-[16px] text-[14px] text-newTextColor ${
        fits ? 'border-newTableBorder' : 'border-[#f97066]'
      }`}
    >
      <div className="flex items-center gap-[8px] text-textItemBlur">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
          <rect
            x="1.7"
            y="3.5"
            width="12.6"
            height="9.5"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <path
            d="M10.3 8.3h4v2.4h-4a1.2 1.2 0 0 1 0-2.4Z"
            stroke="currentColor"
            strokeWidth="1.4"
          />
        </svg>
        <b className="flex-1 text-[15px] font-semibold text-newTextColor">
          {t('ads_limit_title', 'Spending limit')}
        </b>
        <span className="text-[12px]">{limit.organization.name}</span>
      </div>
      {!hasLimit ? (
        <div className="text-[13px] text-textItemBlur">
          {t('ads_limit_none', 'No monthly limit')}
        </div>
      ) : (
        <>
          <div className="flex items-baseline gap-[8px]">
            <b className="text-[28px] leading-[34px] font-semibold tracking-[-0.01em]">
              {money(left)}
            </b>
            <span className="text-[13px] text-textItemBlur">
              {t('ads_limit_left', 'left this month')}
            </span>
          </div>
          <div className="flex h-[8px] gap-[2px] overflow-hidden rounded-[4px] bg-btnSimple">
            <i
              className="block rounded-l-[4px] bg-textItemBlur"
              style={{ width: `${fill}%` }}
            />
            <u
              className={`block no-underline rounded-r-[4px] ${
                fits ? 'bg-btnPrimary' : 'bg-[#f97066]'
              }`}
              style={{ width: `${add}%` }}
            />
          </div>
          <div className="flex justify-between text-[12px] text-textItemBlur">
            <span>
              {t('ads_limit_spent', '{{amount}} spent', {
                amount: money(spentCents),
              })}
            </span>
            <span>
              {t('ads_limit_of', 'of {{amount}} a month', {
                amount: money(limitCents),
              })}
            </span>
          </div>
          <div className="flex items-start gap-[8px] border-t border-newTableBorder pt-[10px] text-[13px] leading-[1.45]">
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              className={`mt-[2px] shrink-0 ${
                fits ? 'text-[#32d583]' : 'text-[#f97066]'
              }`}
            >
              {fits ? (
                <>
                  <circle
                    cx="8"
                    cy="8"
                    r="6.7"
                    stroke="currentColor"
                    strokeWidth="1.6"
                  />
                  <path
                    d="M5.2 8.2l1.9 1.9 3.7-3.9"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              ) : (
                <>
                  <path
                    d="M8 2l6.5 11.5h-13L8 2Z"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M8 6.5v3M8 11.5v.3"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </>
              )}
            </svg>
            {reached ? (
              <span>
                {[
                  t('ads_limit_reached_note', 'Reached on {{when}}.', {
                    when: when(reached.at),
                  }),
                  // C2-4: shown only once the measured spend passed the limit
                  spentCents > limitCents
                    ? t(
                        'ads_limit_went_over',
                        '{{amount}} went over in the last hour before the cut.',
                        { amount: money(spentCents - limitCents) }
                      )
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              </span>
            ) : (
              <span>
                {note}{' '}
                {fits
                  ? t('ads_limit_fits', 'It fits.')
                  : t(
                      'ads_limit_over',
                      'It does not fit: the most that fits is {{max}} a day.',
                      { max: money(maxDaily) }
                    )}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
};
