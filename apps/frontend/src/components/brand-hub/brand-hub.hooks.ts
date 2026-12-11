'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import type { AssetKind } from '@gitroom/nestjs-libraries/dtos/brand-hub/product.dto';
import type { CommentReplyRules } from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';
import type {
  ColorRole,
  FontRole,
  LogoKey,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto';

export interface BrandDocument {
  markdown: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

export type BrandLogoKey = LogoKey;
export type BrandColorRole = ColorRole;
export type BrandFontRole = FontRole;

export interface BrandFont {
  family: string;
  weight: number;
}

export interface BrandKitFile {
  id: string;
  name: string;
  url: string;
  size: number;
}

export interface BrandVisualIdentity {
  colors: Record<BrandColorRole, string | null>;
  fonts: Record<BrandFontRole, BrandFont | null>;
  logos: Record<BrandLogoKey, BrandKitFile | null>;
  elements: BrandKitFile[];
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface BrandAudience {
  ageMin: number | null;
  ageMax: number | null;
  interests: string[];
}

export interface BrandCommentReplies extends CommentReplyRules {
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface BrandDna {
  brandVoice: BrandDocument;
  positioning: BrandDocument;
  audience: BrandAudience;
  visualIdentity: BrandVisualIdentity;
  commentReplies: BrandCommentReplies;
}

export interface BrandProductAsset {
  id: string;
  kind: AssetKind;
  name: string;
  contentType: string;
  url: string;
}

export interface BrandProduct {
  id: string;
  name: string;
  description: string;
  valueProposition: string;
  landingUrl: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
  assets: BrandProductAsset[];
}

export interface BrandPermissions {
  canEdit: boolean;
  canManageEditors: boolean;
}

export type BrandMemberRole = 'SUPERADMIN' | 'ADMIN' | 'USER';

export interface BrandEditorMember {
  id: string;
  name: string | null;
  email: string;
  role: BrandMemberRole;
  permanent: boolean;
  granted: boolean;
  editor: boolean;
}

export interface BrandEditors {
  userRole: boolean;
  members: BrandEditorMember[];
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
    visualIdentity: { lines: number } | null;
    products: { count: number } | null;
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

export const useBrandEditors = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/brand-hub/editors')).json();
  }, []);
  return useSWR<BrandEditors>('brand-hub-editors', load);
};

export const useBrandExport = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/brand-hub/export')).json();
  }, []);
  return useSWR<BrandExport>('brand-hub-export', load);
};

export const useBrandProducts = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/brand-hub/products')).json();
  }, []);
  return useSWR<BrandProduct[]>('brand-hub-products', load);
};
