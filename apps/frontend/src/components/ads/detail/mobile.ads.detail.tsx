'use client';

import { FC, ReactNode } from 'react';

// #28's layout: stacked cards and a footer that stays on screen. alert is
// the open proposal (C5-12) and the loss alert of #18, under the header
export const MobileAdsDetail: FC<{
  header: ReactNode;
  alert: ReactNode;
  banner: ReactNode;
  summary: ReactNode;
  limit: ReactNode;
  variants: ReactNode;
  actions: ReactNode;
}> = ({ header, alert, banner, summary, limit, variants, actions }) => {
  return (
    <div className="flex flex-1 flex-col text-newTextColor">
      <div className="flex flex-col gap-[16px] px-[16px] pb-[24px] pt-[12px]">
        {header}
        {alert}
        {banner}
        {summary}
        {limit}
        {variants}
      </div>
      <div
        data-testid="ads-detail-footer"
        className="sticky bottom-0 z-20 flex gap-[8px] border-t border-newTableBorder bg-newBgColorInner px-[16px] py-[12px] [&>button]:flex-1"
      >
        {actions}
      </div>
    </div>
  );
};
