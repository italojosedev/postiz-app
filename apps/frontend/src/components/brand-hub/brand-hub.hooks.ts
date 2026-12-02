'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

export interface BrandDocument {
  markdown: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface BrandDna {
  brandVoice: BrandDocument;
  positioning: BrandDocument;
}

export interface BrandPermissions {
  canEdit: boolean;
  canManageEditors: boolean;
}

export interface BrandPartSize {
  words: number;
  chars: number;
}

export interface BrandExport {
  markdown: string;
  chars: number;
  cap: number;
  tokensApprox: number;
  included: {
    brandVoice: BrandPartSize | null;
    positioning: BrandPartSize | null;
  };
}

export const useBrandDna = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/brand-hub')).json();
  }, []);
  return useSWR<BrandDna>('brand-hub', load);
};

export const useBrandPermissions = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/brand-hub/permissions')).json();
  }, []);
  return useSWR<BrandPermissions>('brand-hub-permissions', load);
};

export const useBrandExport = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/brand-hub/export')).json();
  }, []);
  return useSWR<BrandExport>('brand-hub-export', load);
};
