'use client';

import React, { FC } from 'react';
import clsx from 'clsx';

export const Switch: FC<{
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}> = ({ checked, label, disabled, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={(e) => {
      e.stopPropagation();
      onChange(!checked);
    }}
    className={clsx(
      'relative shrink-0 w-[36px] h-[20px] rounded-full transition-colors',
      checked ? 'bg-btnPrimary' : 'bg-newColColor border border-newBorder',
      disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
    )}
  >
    <span
      className={clsx(
        'absolute top-1/2 -translate-y-1/2 w-[14px] h-[14px] rounded-full bg-white transition-all',
        checked ? 'start-[19px]' : 'start-[2px]'
      )}
    />
  </button>
);
