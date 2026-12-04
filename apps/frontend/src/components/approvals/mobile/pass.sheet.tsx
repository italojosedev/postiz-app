'use client';

import { FC, ReactNode } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  CampaignPassReason,
  CampaignView,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import type { Translate } from '@gitroom/frontend/components/approvals/campaign.format';
import { BottomSheet } from '@gitroom/frontend/components/ui/bottom.sheet.component';

const icon = (children: ReactNode) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
);

const reasonIcons: Record<CampaignPassReason, ReactNode> = {
  BUDGET_TOO_HIGH: icon(
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M15 9.5C14.5 8.6 13.4 8 12 8c-1.7 0-3 .8-3 2s1.3 1.8 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.6-3-1.5M12 6.5V8m0 8v1.5" />
    </>
  ),
  COPY_NOT_GOOD: icon(<path d="M4 6h16M4 12h10M4 18h16" />),
  WRONG_BRAND_VOICE: icon(
    <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  ),
};

export const passReasonLabel = (t: Translate, reason: CampaignPassReason) =>
  ({
    BUDGET_TOO_HIGH: t('campaign_pass_budget', 'Budget is too high'),
    COPY_NOT_GOOD: t('campaign_pass_copy', 'The copy is not good'),
    WRONG_BRAND_VOICE: t('campaign_pass_voice', 'Wrong brand voice'),
  }[reason]);

const reasons = Object.keys(reasonIcons) as CampaignPassReason[];

// The content is also rendered inside the desktop modal
export const PassReasons: FC<{
  onPick: (reason: CampaignPassReason) => void;
  onUndo: () => void;
}> = ({ onPick, onUndo }) => {
  const t = useT();
  return (
    <div className="flex flex-col gap-[10px] text-newTextColor">
      <p className="text-[14px] text-textItemBlur">
        {t(
          'campaign_pass_hint',
          'Pick one. The agent reads it before planning the next round.'
        )}
      </p>
      {reasons.map((reason) => (
        <button
          key={reason}
          type="button"
          onClick={() => onPick(reason)}
          className="flex items-center gap-[12px] h-[56px] px-[12px] rounded-[12px] border border-newTableBorder text-[15px] font-[600] text-start"
        >
          <span className="w-[32px] h-[32px] rounded-[8px] bg-newColColor text-textItemBlur flex items-center justify-center">
            {reasonIcons[reason]}
          </span>
          {passReasonLabel(t, reason)}
        </button>
      ))}
      <button
        type="button"
        onClick={onUndo}
        className="h-[44px] text-[14px] font-[600]"
      >
        {t('campaign_pass_undo', 'Undo, put the card back')}
      </button>
    </div>
  );
};

export const PassSheet: FC<{
  campaign: CampaignView;
  onPick: (reason: CampaignPassReason) => void;
  onUndo: () => void;
}> = ({ onPick, onUndo }) => {
  const t = useT();
  return (
    <BottomSheet
      title={t('campaign_pass_title', 'Why are you passing?')}
      onClose={onUndo}
    >
      <PassReasons onPick={onPick} onUndo={onUndo} />
    </BottomSheet>
  );
};
