'use client';

import { FC, ReactNode, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { AdLimitView } from '@gitroom/frontend/components/ads/ads.hooks';
import { SpendLimit } from '@gitroom/frontend/components/ads/spend.limit';
import {
  LimitPoint,
  LimitSheet,
} from '@gitroom/frontend/components/ads/limits/limit.sheet';

// #33: one SpendLimit card per organization, a tap opens its sheet
export const MobileAdsLimits: FC<{
  limits: AdLimitView[];
  subtitle: ReactNode;
}> = ({ limits, subtitle }) => {
  const t = useT();
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = limits.find(({ organization }) => organization.id === openId);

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
        <h1 className="text-[18px] font-semibold">
          {t('ads_limits_title', 'Spending limits')}
        </h1>
      </div>
      <div className="text-[12px] leading-[1.5] text-textItemBlur">
        {subtitle}
      </div>
      {limits.map((limit) => (
        <button
          key={limit.organization.id}
          type="button"
          onClick={() => setOpenId(limit.organization.id)}
          className="w-full text-start"
        >
          <SpendLimit limit={limit} addDailyCents={0} />
        </button>
      ))}
      <div className="text-[12px] text-textItemBlur">
        {t(
          'ads_limits_mobile_hint',
          'Tap a card to change its limit. Only admins of the organization can.'
        )}
      </div>
      <div className="flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px]">
        <b className="font-semibold">
          {t('ads_limits_how', 'How the limit works')}
        </b>
        <LimitPoint
          icon="stop"
          title={t('ads_limits_m_stop_title', 'It is a hard stop.')}
          text={t(
            'ads_limits_m_stop',
            'At the limit, every campaign of the organization is turned off until the month resets.'
          )}
        />
        <LimitPoint
          icon="lock"
          title={t('ads_limits_m_ai_title', 'The AI agent cannot raise it,')}
          text={t(
            'ads_limits_m_ai',
            'and a budget that does not fit cannot be approved.'
          )}
        />
        <LimitPoint
          icon="clock"
          title={t('ads_limits_m_hour_title', 'Spend is read every hour,')}
          text={t(
            'ads_limits_m_hour',
            'so the last hour can pass the limit by a little.'
          )}
        />
      </div>
      {open && <LimitSheet limit={open} onClose={() => setOpenId(null)} />}
    </div>
  );
};
