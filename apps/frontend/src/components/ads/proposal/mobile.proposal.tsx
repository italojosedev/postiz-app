'use client';

import { FC, ReactNode } from 'react';

// #19 / #30 (C5-12): the cards of the proposal stacked in one column, in the
// order of the desktop frames, and a footer that stays on screen. The cards
// are the steps of a working proposal, or the review (#6) and the editor (#9)
// of a ready one
export const MobileProposal: FC<{
  header: ReactNode;
  banner?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}> = ({ header, banner, actions, children }) => {
  return (
    <div className="flex flex-1 flex-col text-newTextColor">
      <div className="flex flex-col gap-[16px] px-[16px] pb-[24px] pt-[12px]">
        {header}
        {banner}
        {children}
      </div>
      <div
        data-testid="ads-proposal-footer"
        className="sticky bottom-0 z-20 flex gap-[8px] border-t border-newTableBorder bg-newBgColorInner px-[16px] py-[12px] [&>button]:flex-1"
      >
        {actions}
      </div>
    </div>
  );
};
