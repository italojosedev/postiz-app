'use client';

import { FC, ReactNode } from 'react';

// #28's layout: stacked cards and a footer that stays on screen
export const MobileAdsDetail: FC<{
  header: ReactNode;
  banner: ReactNode;
  summary: ReactNode;
  limit: ReactNode;
  variants: ReactNode;
  actions: ReactNode;
}> = ({ header, banner, summary, limit, variants, actions }) => {
  return (
    <div className="flex flex-1 flex-col text-newTextColor">
      <div className="flex flex-col gap-[16px] px-[16px] pb-[24px] pt-[12px]">
        {header}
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
