'use client';

import { FC } from 'react';
import { CampaignView } from '@gitroom/frontend/components/approvals/approvals.hooks';

// Stub, replaced by the real sheet in the next task
export const ReworkSheet: FC<{
  campaign: CampaignView;
  onSend: (note: string) => void;
  onCancel: () => void;
}> = ({ onSend, onCancel }) => (
  <div>
    <button onClick={() => onSend('Rework')}>Send</button>
    <button onClick={onCancel}>Cancel</button>
  </div>
);
