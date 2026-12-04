'use client';

import { FC } from 'react';
import { useMediaQuery } from '@mantine/hooks';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useCampaigns } from '@gitroom/frontend/components/approvals/approvals.hooks';
import { CampaignCard } from '@gitroom/frontend/components/approvals/campaign.card';

// Placeholder until the mobile deck lands
const MobileApprovals: FC = () => {
  const t = useT();
  const { data } = useCampaigns(['AWAITING', 'FAILED'], null);
  const first = data?.[0];
  return (
    <div className="flex-1 p-[16px]">
      {first && (
        <CampaignCard
          campaign={first}
          statusLabel={t('campaign_awaiting', 'Awaiting approval')}
        />
      )}
    </div>
  );
};

// Placeholder until the desktop queue lands
const DesktopApprovals: FC = () => {
  const t = useT();
  const { data } = useCampaigns(['AWAITING', 'FAILED'], null);
  const first = data?.[0];
  return (
    <div className="flex-1 p-[24px] max-w-[420px]">
      {first && (
        <CampaignCard
          campaign={first}
          statusLabel={t('campaign_awaiting', 'Awaiting approval')}
        />
      )}
    </div>
  );
};

export const ApprovalsComponent: FC = () => {
  const mobile = useMediaQuery('(max-width: 1025px)');
  return mobile ? <MobileApprovals /> : <DesktopApprovals />;
};
