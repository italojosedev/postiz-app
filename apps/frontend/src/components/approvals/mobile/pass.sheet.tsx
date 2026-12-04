'use client';

import { FC } from 'react';
import {
  CampaignPassReason,
  CampaignView,
} from '@gitroom/frontend/components/approvals/approvals.hooks';

// Stub, replaced by the real sheet in the next task
export const PassSheet: FC<{
  campaign: CampaignView;
  onPick: (reason: CampaignPassReason) => void;
  onUndo: () => void;
}> = ({ onPick, onUndo }) => (
  <div>
    <button onClick={() => onPick('BUDGET_TOO_HIGH')}>Pass</button>
    <button onClick={onUndo}>Undo</button>
  </div>
);
