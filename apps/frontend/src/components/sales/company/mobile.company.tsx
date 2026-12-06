'use client';

import { FC } from 'react';
import {
  CompanyBody,
  CompanyHeader,
  CompanyScreen,
} from '@gitroom/frontend/components/sales/company/company.detail';

// Mobile (#22): the company on a single column, the origin and the delete
// under the timeline
export const MobileCompany: FC<CompanyScreen> = (screen) => (
  <div className="flex flex-col gap-[14px]">
    <CompanyHeader company={screen.company} />
    <CompanyBody {...screen} columns={false} />
  </div>
);
