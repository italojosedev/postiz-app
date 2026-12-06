'use client';

import { FC, ReactNode } from 'react';

// #20's layout: stacked cards and a footer that stays on screen. The cards are
// the manual form, or the brief and the lines of an agent draft
export const MobileAdsForm: FC<{
  header: ReactNode;
  segment?: ReactNode;
  banner: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}> = ({ header, segment, banner, actions, children }) => {
  return (
    <div className="flex flex-1 flex-col text-newTextColor">
      <div className="flex flex-col gap-[16px] px-[16px] pb-[24px] pt-[12px]">
        {header}
        {segment}
        {banner}
        {children}
      </div>
      <div
        data-testid="ads-form-footer"
        className="sticky bottom-0 z-20 flex gap-[8px] border-t border-newTableBorder bg-newBgColorInner px-[16px] py-[12px] [&>button]:flex-1"
      >
        {actions}
      </div>
    </div>
  );
};
