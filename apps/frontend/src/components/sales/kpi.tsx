'use client';

import { FC } from 'react';
import clsx from 'clsx';

export const Kpi: FC<{
  label: string;
  value: string | number;
  note?: string;
  tone?: 'default' | 'good' | 'warn' | 'bad';
}> = ({ label, value, note, tone = 'default' }) => (
  <div className="flex-1 min-w-0 rounded-[12px] border border-newTableBorder bg-newBgColor px-[16px] py-[12px] flex flex-col">
    <span className="text-[12px] text-textItemBlur">{label}</span>
    <b
      className={clsx(
        'text-[28px] leading-[36px] font-[600]',
        tone === 'good' && 'text-[#32d583]',
        tone === 'warn' && 'text-[#ffac30]',
        tone === 'bad' && 'text-[#f97066]'
      )}
    >
      {value}
    </b>
    {!!note && <span className="text-[12px] text-textItemBlur">{note}</span>}
  </div>
);
