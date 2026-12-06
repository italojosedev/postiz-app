'use client';

import { FC } from 'react';
import clsx from 'clsx';

// What a contact may receive: e-mail under legitimate interest, WhatsApp with
// an opt-in, nothing when opted out
export const ConsentBadge: FC<{
  state: 'email' | 'whatsapp' | 'optedout' | 'none';
  label: string;
}> = ({ state, label }) => (
  <span
    data-state={state}
    className={clsx(
      'inline-flex items-center gap-[6px] h-[22px] px-[8px] rounded-full text-[11px] font-[600] whitespace-nowrap',
      state === 'optedout'
        ? 'bg-[#f97066]/10 text-[#f97066]'
        : 'bg-btnSimple text-newTextColor',
      state === 'none' && 'text-textItemBlur'
    )}
  >
    <i
      className={clsx(
        'w-[7px] h-[7px] rounded-full',
        state === 'email' && 'bg-[#5b9bf8]',
        state === 'whatsapp' && 'bg-[#32d583]',
        state === 'optedout' && 'bg-[#f97066]',
        state === 'none' && 'border-[1.5px] border-textItemBlur'
      )}
    />
    {label}
  </span>
);
