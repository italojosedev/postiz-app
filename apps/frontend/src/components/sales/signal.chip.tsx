'use client';

import { FC } from 'react';
import clsx from 'clsx';

// One visible need or contact signal: need = a reason to buy, info = plain
// data, bad = a disqualifier
export const SignalChip: FC<{
  tone?: 'need' | 'info' | 'bad';
  label: string;
}> = ({ tone = 'need', label }) => (
  <span
    data-tone={tone}
    className={clsx(
      'inline-flex items-center h-[22px] px-[8px] rounded-[6px] border text-[11px] font-[500] whitespace-nowrap',
      tone === 'need' &&
        'border-[#612bd3]/55 bg-[#612bd3]/15 text-newTextColor',
      tone === 'info' && 'border-newTableBorder text-textItemBlur',
      tone === 'bad' && 'border-[#f97066]/50 text-[#f97066]'
    )}
  >
    {label}
  </span>
);
