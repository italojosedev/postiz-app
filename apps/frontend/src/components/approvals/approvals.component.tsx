'use client';

import { FC } from 'react';
import { useMediaQuery } from '@mantine/hooks';
import { MobileApprovals } from '@gitroom/frontend/components/approvals/mobile/mobile.approvals';
import { DesktopApprovals } from '@gitroom/frontend/components/approvals/desktop/desktop.approvals';

export const ApprovalsComponent: FC = () => {
  const mobile = useMediaQuery('(max-width: 1025px)');
  return mobile ? <MobileApprovals /> : <DesktopApprovals />;
};
