'use client';

import { FC, ReactNode, useEffect } from 'react';
import clsx from 'clsx';

export type ApprovalToastTone = 'success' | 'warning' | 'danger';

const tones: Record<ApprovalToastTone, string> = {
  success: 'border-[#32d583] text-[#32d583]',
  warning: 'border-[#ffac30] text-[#ffac30]',
  danger: 'border-[#f97066] text-[#f97066]',
};

const symbols: Record<ApprovalToastTone, string> = {
  success: '✓',
  warning: '↻',
  danger: '!',
};

// Local toast of the mobile deck. Without onClose it stays until its owner removes it.
export const ApprovalToast: FC<{
  tone: ApprovalToastTone;
  title: ReactNode;
  children?: ReactNode;
  onClose?: () => void;
}> = ({ tone, title, children, onClose }) => {
  useEffect(() => {
    if (!onClose) {
      return;
    }
    const timer = setTimeout(onClose, 6000);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <div
      role="status"
      onClick={onClose}
      className={clsx(
        'flex gap-[10px] rounded-[12px] border bg-newBgColorInner px-3 py-[10px] shadow-lg',
        onClose && 'cursor-pointer',
        tones[tone]
      )}
    >
      <span className="mt-[1px] w-[20px] h-[20px] shrink-0 rounded-full border border-current flex items-center justify-center text-[12px] font-bold">
        {symbols[tone]}
      </span>
      <div className="flex flex-col gap-[2px] text-[13px] leading-[1.4]">
        <b className="text-[15px] text-newTextColor">{title}</b>
        {!!children && <span className="text-textItemBlur">{children}</span>}
      </div>
    </div>
  );
};
