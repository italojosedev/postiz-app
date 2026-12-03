'use client';

import { usePathname } from 'next/navigation';
import { useMemo } from 'react';
import { useMenuItem } from '@gitroom/frontend/components/layout/top.menu';
export const Title = () => {
  const path = usePathname();
  const { all: menuItems } = useMenuItem();
  const currentTitle = useMemo(() => {
    const item = menuItems.find((item) => path.indexOf(item.path) > -1);
    return item?.title ?? item?.name;
  }, [path]);

  return <h1 className="truncate">{currentTitle}</h1>;
};
