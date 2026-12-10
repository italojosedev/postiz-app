import { BrandFileSlot, Prisma } from '@prisma/client';
import {
  COLOR_ROLES,
  ColorRole,
  FONT_ROLES,
  FontRole,
  LogoKey,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto';
import {
  COMMENT_SCOPES,
  COMMENT_TONES,
  CommentReplyRules,
  DEFAULT_COMMENT_REPLY_RULES,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';
import {
  ASSET_KINDS,
  AssetKind,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/product.dto';

export type BrandFont = {
  family: string;
  weight: number;
};

// What BrandDna.visualIdentity holds, without its version
export interface BrandVisualIdentity {
  colors: Record<ColorRole, string | null>;
  fonts: Record<FontRole, BrandFont | null>;
}

export interface BrandSnapshotFile {
  id: string;
  name: string;
  svgToken: string;
}

// A Product asset: an SVG served by token, or a raster at its provider URL
export interface BrandSnapshotAsset {
  kind: AssetKind;
  svgToken: string | null;
  publicUrl: string | null;
}

// An Active, non-deleted Product
export interface BrandSnapshotProduct {
  id: string;
  name: string;
  description: string;
  valuePropositionMd: string;
  createdAt: Date;
  // ordered createdAt, id
  assets: BrandSnapshotAsset[];
}

// The only in-memory shape of an organization's brand, built only by
// BrandHubRepository.loadSnapshot
export interface BrandSnapshot {
  organizationName: string;
  brandVoiceMd: string | null;
  positioningMd: string | null;
  visualIdentity: BrandVisualIdentity | null;
  logos: Partial<Record<LogoKey, BrandSnapshotFile>>;
  // ordered createdAt, id
  elements: BrandSnapshotFile[];
  // Active, non-deleted, ordered createdAt, id
  products: BrandSnapshotProduct[];
  // null until the rules are saved
  commentReplies: CommentReplyRules | null;
}

// The BrandFile slot of each Logo Slot
export const LOGO_SLOTS: Record<LogoKey, BrandFileSlot> = {
  primary: BrandFileSlot.LOGO_PRIMARY,
  icon: BrandFileSlot.LOGO_ICON,
  lightBackground: BrandFileSlot.LOGO_LIGHT,
  monochrome: BrandFileSlot.LOGO_MONO,
};

// The BrandFile slot of each Product asset kind
export const ASSET_SLOTS: Record<AssetKind, BrandFileSlot> = {
  reference: BrandFileSlot.PRODUCT_REFERENCE,
  cutout: BrandFileSlot.PRODUCT_CUTOUT,
};

export const PRODUCT_ASSET_SLOTS = ASSET_KINDS.map((kind) => ASSET_SLOTS[kind]);

// The asset kind of a Product slot
export const assetKind = (slot: BrandFileSlot) =>
  ASSET_KINDS.find((kind) => ASSET_SLOTS[kind] === slot) as AssetKind;

// The stored kit ({ v: 1, colors, fonts }) as colors and fonts, every role
// present, or null when nothing is stored
export const toVisualIdentity = (
  value: Prisma.JsonValue | null | undefined
): BrandVisualIdentity | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const stored = value as any;
  return {
    colors: Object.fromEntries(
      COLOR_ROLES.map((role) => [
        role,
        typeof stored.colors?.[role] === 'string' ? stored.colors[role] : null,
      ])
    ) as BrandVisualIdentity['colors'],
    fonts: Object.fromEntries(
      FONT_ROLES.map((role) => {
        const font = stored.fonts?.[role];
        return [
          role,
          font && typeof font.family === 'string'
            ? { family: font.family, weight: Number(font.weight) }
            : null,
        ];
      })
    ) as BrandVisualIdentity['fonts'],
  };
};

// The stored rules ({ v: 1, ...rules }) as rules, the defaults for a value that
// is missing or invalid
export const toCommentReplies = (
  value: Prisma.JsonValue | null | undefined
): CommentReplyRules => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_COMMENT_REPLY_RULES };
  }

  const stored = value as any;
  const strings = (list: unknown) =>
    Array.isArray(list)
      ? list.filter((item): item is string => typeof item === 'string')
      : [];

  return {
    autoReply: stored.autoReply === true,
    scope: COMMENT_SCOPES.includes(stored.scope)
      ? stored.scope
      : DEFAULT_COMMENT_REPLY_RULES.scope,
    instructionsMd:
      typeof stored.instructionsMd === 'string' ? stored.instructionsMd : '',
    blockedHandles: strings(stored.blockedHandles),
    blockedEmails: strings(stored.blockedEmails),
    skipTones: Array.isArray(stored.skipTones)
      ? stored.skipTones.filter((tone: unknown) =>
          COMMENT_TONES.includes(tone as any)
        )
      : [...DEFAULT_COMMENT_REPLY_RULES.skipTones],
  };
};
