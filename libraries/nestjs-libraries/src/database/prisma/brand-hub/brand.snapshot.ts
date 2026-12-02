import { BrandFileSlot, Prisma } from '@prisma/client';
import {
  COLOR_ROLES,
  ColorRole,
  FONT_ROLES,
  FontRole,
  LogoKey,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto';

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

// An Active, non-deleted Product
export interface BrandSnapshotProduct {
  id: string;
  name: string;
  description: string;
  valuePropositionMd: string;
  createdAt: Date;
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
}

// The BrandFile slot of each Logo Slot
export const LOGO_SLOTS: Record<LogoKey, BrandFileSlot> = {
  primary: BrandFileSlot.LOGO_PRIMARY,
  icon: BrandFileSlot.LOGO_ICON,
  lightBackground: BrandFileSlot.LOGO_LIGHT,
  monochrome: BrandFileSlot.LOGO_MONO,
};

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
