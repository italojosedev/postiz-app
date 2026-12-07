'use client';

import { FC } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdCampaignView,
  AdLimitView,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdMoney } from '@gitroom/frontend/components/ads/ads.format';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';
import { useLimitWhen } from '@gitroom/frontend/components/ads/spend.limit';

const PowerIcon: FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
    <path
      d="M8 1.8v5.4"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    <path
      d="M4.3 4.2a5.3 5.3 0 1 0 7.4 0"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

// #23 / C2-14: an organization that reached its limit this month and still
// has campaigns off for it. offCampaigns are the OFF_LIMIT campaigns, which
// say the platforms that were turned off
export const LimitReachedBanner: FC<{
  limit: AdLimitView;
  offCampaigns: AdCampaignView[];
  onSee: () => void;
  onRaise: () => void;
  mobile?: boolean;
}> = ({ limit, offCampaigns, onSee, onRaise, mobile }) => {
  const t = useT();
  const when = useLimitWhen();
  if (!limit.reached) {
    return null;
  }
  const { at, limitCents, offCount } = limit.reached;
  const names = [
    ...new Set(
      offCampaigns
        .filter(({ organization }) => organization.id === limit.organization.id)
        .flatMap(({ platforms }) => platforms)
    ),
  ].map(platformName);
  const platforms =
    names.length > 1
      ? t('ads_metrics_and', '{{list}} and {{last}}', {
          list: names.slice(0, -1).join(', '),
          last: names[names.length - 1],
        })
      : names[0] || '';
  // the platforms are left out while the off campaigns are not loaded
  const values = {
    limit: formatAdMoney(limitCents, limit.currency),
    month: dayjs(at).format('MMMM'),
    when: dayjs(at).isSame(dayjs(), 'day')
      ? t('ads_limit_today_at', 'today at {{time}}', {
          time: dayjs(at).format('h:mm A'),
        })
      : t('ads_limit_on_when', 'on {{when}}', { when: when(at) }),
    n: offCount,
    platforms,
    resetsOn: dayjs(limit.resetsOn).format('MMM D'),
  };

  return (
    <div
      role="alert"
      className={clsx(
        'flex gap-[16px] rounded-[12px] border border-[#f97066] bg-[#f97066]/10 px-[20px] py-[16px] text-newTextColor',
        mobile ? 'flex-col' : 'items-center'
      )}
    >
      <span className="flex flex-1 items-center gap-[16px]">
        <span className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-[#f97066]/15 text-[#f97066]">
          <PowerIcon size={20} />
        </span>
        <span className="flex flex-col gap-[2px]">
          <b className="text-[16px] font-semibold">
            {t(
              'ads_limit_reached_title',
              '{{org}} reached its spending limit',
              {
                org: limit.organization.name,
              }
            )}
          </b>
          <span className="text-[14px] leading-[1.5] text-textItemBlur">
            {offCount === 1
              ? platforms
                ? t(
                    'ads_limit_reached_text_one',
                    '{{limit}} for {{month}} was reached {{when}}. Postiz turned off 1 campaign on {{platforms}}. It comes back on {{resetsOn}} if its daily budget fits the monthly limit, or sooner if an admin raises the limit.',
                    values
                  )
                : t(
                    'ads_limit_reached_text_no_platforms_one',
                    '{{limit}} for {{month}} was reached {{when}}. Postiz turned off 1 campaign. It comes back on {{resetsOn}} if its daily budget fits the monthly limit, or sooner if an admin raises the limit.',
                    values
                  )
              : platforms
              ? t(
                  'ads_limit_reached_text',
                  '{{limit}} for {{month}} was reached {{when}}. Postiz turned off {{n}} campaigns on {{platforms}}. They come back on {{resetsOn}} if their daily budget fits the monthly limit, or sooner if an admin raises the limit.',
                  values
                )
              : t(
                  'ads_limit_reached_text_no_platforms',
                  '{{limit}} for {{month}} was reached {{when}}. Postiz turned off {{n}} campaigns. They come back on {{resetsOn}} if their daily budget fits the monthly limit, or sooner if an admin raises the limit.',
                  values
                )}
          </span>
        </span>
      </span>
      <span className="flex shrink-0 gap-[8px]">
        <button
          type="button"
          onClick={onSee}
          className="h-[44px] flex-1 whitespace-nowrap rounded-[8px] bg-btnSimple px-[20px] text-[14px] font-semibold text-newTextColor"
        >
          {t('ads_limit_see_what_ran', 'See what ran')}
        </button>
        <button
          type="button"
          onClick={onRaise}
          className="h-[44px] flex-1 whitespace-nowrap rounded-[8px] bg-btnPrimary px-[20px] text-[14px] font-semibold text-white"
        >
          {t('ads_limit_raise', 'Raise the limit')}
        </button>
      </span>
    </div>
  );
};

// The line of #23 under the campaigns while the organization is at its limit
export const LimitReachedFooter: FC<{ limit: AdLimitView }> = ({ limit }) => {
  const t = useT();
  return (
    <span className="text-[12px] leading-[1.5] text-textItemBlur">
      {t(
        'ads_limit_reached_footer',
        'While {{org}} is at its limit, new campaigns and V2 proposals for it cannot be approved. Other organizations are not affected.',
        { org: limit.organization.name }
      )}
    </span>
  );
};
