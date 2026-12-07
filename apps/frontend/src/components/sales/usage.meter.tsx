'use client';

import { FC } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { UsageMeterView } from '@gitroom/frontend/components/sales/sales.hooks';

// How much of a monthly quota Postiz counted: ok, near (80% and up) or full
export const UsageMeter: FC<{ meter: UsageMeterView }> = ({ meter }) => {
  const t = useT();
  const number = new Intl.NumberFormat('en-US');
  const percent = meter.hardLimit
    ? Math.min(100, Math.round((meter.used / meter.hardLimit) * 100))
    : 0;

  return (
    <div
      data-testid="usage-meter"
      data-state={meter.state}
      className="flex flex-col gap-[6px] w-full text-[14px]"
    >
      <div className="flex items-baseline gap-[12px]">
        <span className="flex-1 min-w-0">{meter.label}</span>
        <b
          className={clsx(
            'font-[600] whitespace-nowrap',
            meter.state === 'full' && 'text-[#f97066]'
          )}
        >
          {`${number.format(meter.used)} / ${number.format(
            meter.hardLimit ?? 0
          )}`}
        </b>
      </div>
      <div className="h-[6px] rounded-full bg-newBgColor overflow-hidden">
        <div
          data-testid="usage-meter-bar"
          style={{ width: `${percent}%` }}
          className={clsx(
            'h-full rounded-full',
            meter.state === 'ok' && 'bg-btnPrimary',
            meter.state === 'near' && 'bg-[#ffac30]',
            meter.state === 'full' && 'bg-[#f97066]'
          )}
        />
      </div>
      <small className="text-[12px] text-textItemBlur">
        {t(
          'sales_usage_note',
          'Counted by Postiz this month · free cap {{cap}}',
          { cap: number.format(meter.freeCap) }
        )}
      </small>
    </div>
  );
};
