'use client';

import { FC, useState } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { FitParts } from '@gitroom/frontend/components/sales/sales.hooks';
import type { ScoreTone } from '@gitroom/frontend/components/sales/sales.format';

const DOT: Record<ScoreTone, string> = {
  high: 'bg-[#32d583]',
  mid: 'bg-[#ffac30]',
  low: 'bg-[#f97066]',
  off: 'bg-textItemBlur',
};

// The label of each Fit row, shared by the popover and the mobile breakdown
export const useFitLabels = (): Record<string, string> => {
  const t = useT();
  return {
    no_website: t('sales_fit_no_website', 'No website'),
    site_down: t('sales_fit_site_down', 'Website is down'),
    low_rating: t('sales_fit_low_rating', 'Low rating'),
    icp_category: t('sales_fit_icp_category', 'Category in the ideal profile'),
    in_radius: t('sales_fit_in_radius', 'Inside the radius'),
    new_company: t('sales_fit_new_company', 'New company'),
    has_phone: t('sales_fit_has_phone', 'Has a phone'),
    has_email: t('sales_fit_has_email', 'Has an e-mail'),
  };
};

// A Fit or Engagement score as a chip; hovering it opens "Why this score"
export const ScoreChip: FC<{
  kind: 'fit' | 'eng';
  value: number | null;
  tone: ScoreTone;
  parts?: FitParts;
  // the deal has no sales plan, so the ICP rows could not score
  noPlan?: boolean;
}> = ({ kind, value, tone, parts, noPlan }) => {
  const t = useT();
  const [hovered, setHovered] = useState(false);
  // a click or tap pins it open, as a phone has no hover
  const [pinned, setPinned] = useState(false);
  const explains = !!parts && (parts.length > 0 || !!noPlan);

  const labels = useFitLabels();

  return (
    <span
      data-testid="score-chip"
      data-tone={tone}
      className="relative inline-flex"
      role={explains ? 'button' : undefined}
      onMouseEnter={() => explains && setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={() => explains && setPinned(!pinned)}
    >
      <span
        className={clsx(
          'inline-flex items-center gap-[6px] h-[22px] px-[8px] rounded-full bg-btnSimple text-[11px] font-[600] whitespace-nowrap',
          tone === 'off' && 'text-textItemBlur line-through'
        )}
      >
        <span className={clsx('w-[6px] h-[6px] rounded-full', DOT[tone])} />
        <b className="font-[500] text-textItemBlur">
          {kind === 'fit'
            ? t('sales_fit', 'Fit')
            : t('sales_engagement', 'Eng')}
        </b>
        <span>{value ?? '—'}</span>
      </span>
      {(hovered || pinned) && explains && (
        <div className="absolute z-[300] top-[26px] start-0 w-[240px] rounded-[8px] border border-newTableBorder bg-newBgColorInner p-[12px] flex flex-col gap-[6px] text-[12px] text-newTextColor">
          <b>{t('sales_why_score', 'Why this score')}</b>
          {parts!.map((part) => (
            <div key={part.key} className="flex justify-between gap-[8px]">
              <span>{labels[part.key] || part.key}</span>
              <span>{`+${part.points}`}</span>
            </div>
          ))}
          {noPlan && (
            <span className="text-textItemBlur">
              {t('sales_icp_note', 'ICP rows score 0 without a plan.')}
            </span>
          )}
        </div>
      )}
    </span>
  );
};
