'use client';

import { FC, useState } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  SalesLostReason,
  useSalesSettings,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';

// The reasons a person can choose, in the order the frame lists them
// (OPTED_OUT is set only by an opt-out reply)
export const LOST_REASONS: SalesLostReason[] = [
  'PRICE',
  'TIMING',
  'NO_ANSWER',
  'COMPETITOR',
  'NOT_ICP',
  'OTHER',
];

export const useLostReasonLabels = (): Record<SalesLostReason, string> => {
  const t = useT();
  return {
    PRICE: t('sales_lost_price', 'Price'),
    TIMING: t('sales_lost_timing', 'Timing, not now'),
    NO_ANSWER: t('sales_lost_no_answer', 'No answer'),
    COMPETITOR: t('sales_lost_competitor', 'Chose a competitor'),
    NOT_ICP: t('sales_lost_not_icp', 'Not our ICP'),
    OTHER: t('sales_lost_other', 'Other'),
    OPTED_OUT: t('sales_lost_opted_out', 'Opted out'),
  };
};

// Asks why a deal is lost; each reason shows when the deal comes back on the
// Win-back board
export const LostReasonModal: FC<{
  onConfirm: (reason: SalesLostReason, note?: string) => void;
  close: () => void;
}> = ({ onConfirm, close }) => {
  const t = useT();
  const labels = useLostReasonLabels();
  const { data: settings } = useSalesSettings();
  const [reason, setReason] = useState<SalesLostReason | null>(null);
  const [note, setNote] = useState('');

  const comesBack = (value: SalesLostReason) => {
    const days = settings?.winBackDays?.[value];
    return days
      ? t('sales_win_back_after', 'win back after {{days}} days', {
          days,
        })
      : t('sales_win_back_never', 'never');
  };

  return (
    <div className="flex flex-col gap-[10px] text-[14px] text-newTextColor">
      <span className="text-[12px] text-textItemBlur">
        {t('sales_reason_required', 'A reason is required')}
      </span>
      {LOST_REASONS.map((value) => (
        <label
          key={value}
          className={clsx(
            'flex items-center gap-[10px] rounded-[8px] border px-[12px] py-[10px] cursor-pointer',
            reason === value ? 'border-btnPrimary' : 'border-newTableBorder'
          )}
        >
          <input
            type="radio"
            name="lost-reason"
            checked={reason === value}
            onChange={() => setReason(value)}
          />
          <span className="flex-1">{labels[value]}</span>
          <span className="text-[12px] text-textItemBlur">
            {comesBack(value)}
          </span>
        </label>
      ))}
      <label className="flex flex-col gap-[4px]">
        <span>{t('sales_lost_note', 'Note (optional)')}</span>
        <textarea
          className={inputClass}
          rows={3}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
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
          disabled={!reason}
          onClick={() => reason && onConfirm(reason, note.trim() || undefined)}
          className="h-[40px] px-[16px] rounded-[8px] bg-[#f97066] text-white font-[600] disabled:opacity-50"
        >
          {t('sales_mark_lost', 'Mark as lost')}
        </button>
      </div>
    </div>
  );
};
