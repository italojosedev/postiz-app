'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { CampaignView } from '@gitroom/frontend/components/approvals/approvals.hooks';
import { BottomSheet } from '@gitroom/frontend/components/ui/bottom.sheet.component';

// The content is also rendered inside the desktop modal
export const ReworkForm: FC<{
  onSend: (note: string) => void;
  onCancel: () => void;
}> = ({ onSend, onCancel }) => {
  const t = useT();
  const [note, setNote] = useState('');
  const trimmed = note.trim();

  return (
    <div className="flex flex-col gap-[12px] text-newTextColor">
      <textarea
        autoFocus
        maxLength={2000}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        className="w-full h-[140px] p-[12px] rounded-[12px] bg-newBgColor border border-newTableBorder focus:border-btnPrimary outline-none text-[15px] resize-none"
      />
      <button
        type="button"
        disabled={!trimmed}
        onClick={() => onSend(trimmed)}
        className="h-[44px] rounded-[8px] bg-btnPrimary text-white text-[15px] font-[600] disabled:bg-btnSimple disabled:text-textItemBlur"
      >
        {t('campaign_rework_send', 'Send for rework')}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="h-[44px] text-[14px] font-[600]"
      >
        {t('campaign_rework_cancel', 'Cancel, put the card back')}
      </button>
    </div>
  );
};

export const ReworkSheet: FC<{
  campaign: CampaignView;
  onSend: (note: string) => void;
  onCancel: () => void;
}> = ({ onSend, onCancel }) => {
  const t = useT();
  return (
    <BottomSheet
      title={t('campaign_rework_title', 'What should be changed?')}
      onClose={onCancel}
    >
      <ReworkForm onSend={onSend} onCancel={onCancel} />
    </BottomSheet>
  );
};
