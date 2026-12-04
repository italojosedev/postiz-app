'use client';

import { FC } from 'react';
import { useMediaQuery } from '@mantine/hooks';
import { MobileApprovals } from '@gitroom/frontend/components/approvals/mobile/mobile.approvals';
import { DesktopApprovals } from '@gitroom/frontend/components/approvals/desktop/desktop.approvals';

export const ApprovalsComponent: FC = () => {
  const query = '(max-width: 1025px)';
  // read synchronously, so a phone never mounts the desktop queue first
  const mobile = useMediaQuery(query, window.matchMedia(query).matches, {
    getInitialValueInEffect: false,
  });
  return mobile ? <MobileApprovals /> : <DesktopApprovals />;
};
