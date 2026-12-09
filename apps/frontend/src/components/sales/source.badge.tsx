'use client';

import { FC } from 'react';
import clsx from 'clsx';

export type SalesSourceKind =
  | 'google'
  | 'scraper'
  | 'cnpj'
  | 'csv'
  | 'ad'
  | 'manual';

// Where a company or contact came from (the LGPD origin)
export const SourceBadge: FC<{ source: SalesSourceKind; label: string }> = ({
  source,
  label,
}) => (
  <span
    data-source={source}
    className="inline-flex items-center gap-[5px] h-[20px] px-[7px] rounded-[4px] bg-newBgColor text-[10px] font-[600] tracking-[0.02em] text-textItemBlur whitespace-nowrap"
  >
    <i
      className={clsx(
        'w-[6px] h-[6px] rounded-[2px]',
        (source === 'google' || source === 'scraper') && 'bg-[#5b9bf8]',
        source === 'cnpj' && 'bg-[#32d583]',
        (source === 'csv' || source === 'manual') && 'bg-textItemBlur',
        source === 'ad' && 'bg-ai'
      )}
    />
    {label}
  </span>
);
