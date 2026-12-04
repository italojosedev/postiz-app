'use client';

import { FC } from 'react';
import { CampaignView } from '@gitroom/frontend/components/approvals/approvals.hooks';
import { SwipeDirection } from '@gitroom/frontend/components/approvals/mobile/use.swipe';

// Stub, replaced by the real sheet in the next task
export const DetailsSheet: FC<{
  campaign: CampaignView;
  onClose: () => void;
  onDecide: (dir: SwipeDirection) => void;
}> = ({ campaign, onClose }) => (
  <div>
    <p>{campaign.copy}</p>
    <button onClick={onClose}>Close</button>
  </div>
);
