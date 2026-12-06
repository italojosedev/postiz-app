'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { SalesEstimate } from '@gitroom/frontend/components/sales/sales.hooks';

export type QuotaReason = 'PASSES_FREE' | 'HARD_LIMIT';

// The SKU the search leans on most: the one that needs the most calls
export const mainLine = (estimate: SalesEstimate) =>
  estimate.lines.reduce<SalesEstimate['lines'][number] | undefined>(
    (best, line) => (!best || line.needed > best.needed ? line : best),
    undefined
  );

// 2b: the search would pass the free Google quota, so it waits for an answer.
// Never silent: Continue bills the organization's own Google key.
export const QuotaDialog: FC<{
  reason: QuotaReason;
  estimate: SalesEstimate;
  limit: number;
  label: string;
  // answers the reason the server still refuses with, nothing once it started
  onContinue: () => Promise<QuotaReason | undefined>;
  close: () => void;
}> = ({ reason: first, estimate, limit, label, onContinue, close }) => {
  const t = useT();
  const number = new Intl.NumberFormat('en-US');
  const [reason, setReason] = useState(first);
  const [busy, setBusy] = useState(false);
  const line = mainLine(estimate);

  const run = async () => {
    setBusy(true);
    const refused = await onContinue();
    setBusy(false);
    if (refused) {
      setReason(refused);
    }
  };

  return (
    <div className="flex flex-col gap-[14px] text-[14px] text-newTextColor">
      {line && (
        <p className="text-textItemBlur">
          {t(
            'sales_quota_body',
            'About {{limit}} businesses need {{needed}} {{label}} calls. You have {{left}} free calls left this month, counted by Postiz. Nothing has run yet.',
            {
              limit,
              needed: number.format(line.needed),
              label,
              left: number.format(Math.max(0, line.freeCap - line.used)),
            }
          )}
        </p>
      )}
      {reason === 'HARD_LIMIT' && (
        <p className="rounded-[8px] border border-[#f97066]/50 px-[12px] py-[10px] text-[#f97066]">
          {t(
            'sales_hard_limit',
            'Your monthly limit for this key is reached. An admin can raise it in Sources.'
          )}
        </p>
      )}
      <div className="flex justify-end gap-[8px]">
        <button
          type="button"
          onClick={close}
          className="h-[40px] px-[16px] rounded-[8px] bg-btnSimple"
        >
          {t('sales_cancel', 'Cancel')}
        </button>
        <button
          type="button"
          disabled={reason === 'HARD_LIMIT' || busy}
          onClick={run}
          className="h-[40px] px-[16px] rounded-[8px] bg-btnPrimary text-white font-[600] disabled:opacity-50"
        >
          {t('sales_continue_on_key', 'Continue on my key (Google bills you)')}
        </button>
      </div>
    </div>
  );
};
