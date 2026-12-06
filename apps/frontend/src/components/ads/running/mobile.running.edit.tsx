'use client';

import { FC, ReactNode } from 'react';

// #31's layout: stacked cards and a footer that stays on screen
export const MobileRunningEdit: FC<{
  header: ReactNode;
  banner: ReactNode;
  variants: ReactNode;
  strategy: ReactNode;
  aside: ReactNode;
  actions: ReactNode;
}> = ({ header, banner, variants, strategy, aside, actions }) => {
  return (
    <div className="flex flex-1 flex-col text-newTextColor">
      <div className="flex flex-col gap-[16px] px-[16px] pb-[24px] pt-[12px]">
        {header}
        {banner}
        {aside}
        {variants}
        {strategy}
      </div>
      <div
        data-testid="ads-running-footer"
        className="sticky bottom-0 z-20 flex gap-[8px] border-t border-newTableBorder bg-newBgColorInner px-[16px] py-[12px] [&>button]:flex-1"
      >
        {actions}
      </div>
    </div>
  );
};
