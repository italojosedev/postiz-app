'use client';

import { FC, ReactNode } from 'react';

// Mobile (#26): the same cards in one column
export const MobileSettings: FC<{ children: ReactNode }> = ({ children }) => (
  <div className="flex flex-col gap-[14px]">{children}</div>
);
