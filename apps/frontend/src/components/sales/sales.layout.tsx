'use client';

import { FC, ReactNode } from 'react';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import {
  SalesRequestError,
  useSalesSettings,
} from '@gitroom/frontend/components/sales/sales.hooks';
import {
  SalesNav,
  SalesSection,
} from '@gitroom/frontend/components/sales/sales.nav';
import { SalesDisabled } from '@gitroom/frontend/components/sales/sales.disabled';

// Two columns on desktop (the nav with the screen filters, then the screen) and
// a single one on a phone. Sales being off shows SalesDisabled instead.
export const SalesLayout: FC<{
  active: SalesSection;
  filters?: ReactNode;
  children: ReactNode;
}> = ({ active, filters, children }) => {
  const user = useUser();
  const mobile = useIsMobile();
  // the guard of the API answers 403 while Sales is off
  const { error } = useSalesSettings();
  const off =
    !user?.salesEnabled ||
    (error instanceof SalesRequestError && error.status === 403);

  return (
    <div className="flex flex-1 min-h-0 flex-col bg-newTableBorder rounded-[12px] overflow-hidden gap-[1px]">
      {off ? (
        <SalesDisabled />
      ) : mobile ? (
        <>
          <SalesNav active={active} compact />
          <section className="flex-1 min-w-0 bg-newBgColorInner p-[16px] flex flex-col gap-[14px]">
            {children}
          </section>
        </>
      ) : (
        <div className="flex flex-1 min-h-0 gap-[1px]">
          <SalesNav active={active}>{filters}</SalesNav>
          <section className="flex-1 min-w-0 bg-newBgColorInner p-[20px] flex flex-col gap-[14px] overflow-auto">
            {children}
          </section>
        </div>
      )}
    </div>
  );
};
