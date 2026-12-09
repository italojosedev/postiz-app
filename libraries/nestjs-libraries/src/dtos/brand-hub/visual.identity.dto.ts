import {
  IsArray,
  IsDefined,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import fonts from './brand.fonts.json';

export const LOGO_KEYS = [
  'primary',
  'icon',
  'lightBackground',
  'monochrome',
] as const;
export type LogoKey = (typeof LOGO_KEYS)[number];

export const COLOR_ROLES = [
  'primary',
  'secondary',
  'accent',
  'background',
  'surface',
  'text',
] as const;
export type ColorRole = (typeof COLOR_ROLES)[number];

export const FONT_ROLES = ['headings', 'body'] as const;
export type FontRole = (typeof FONT_ROLES)[number];

export const MAX_ELEMENTS = 20;

// Multer's per-part cap on the kit route: well above the 200 KB SVG limit, so
// a slightly bigger file still gets the acceptSvg message for its slot
export const KIT_PART_MAX_BYTES = 1024 * 1024;

// The only list of fonts a Font Role can use, shared by the UI and the server
export const FONT_CATALOG: { family: string; weights: number[] }[] = fonts;

// The export key of a Graphic Element: used by the duplicate check and the
// renderer, so two names that give the same key can never both be saved
export const elementKey = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

export class VisualIdentityColorsDto {
  @IsOptional()
  @IsString()
  primary?: string | null;

  @IsOptional()
  @IsString()
  secondary?: string | null;

  @IsOptional()
  @IsString()
  accent?: string | null;

  @IsOptional()
  @IsString()
  background?: string | null;

  @IsOptional()
  @IsString()
  surface?: string | null;

  @IsOptional()
  @IsString()
  text?: string | null;
}

export class VisualIdentityFontDto {
  @IsOptional()
  @IsString()
  family?: string | null;

  @IsOptional()
  @IsInt()
  weight?: number | null;
}

export class VisualIdentityFontsDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => VisualIdentityFontDto)
  headings?: VisualIdentityFontDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => VisualIdentityFontDto)
  body?: VisualIdentityFontDto | null;
}

export class VisualIdentityElementDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsDefined()
  @IsString()
  name: string;
}

// The JSON kit field of PUT /brand-hub/visual-identity. Only the shapes are
// checked here, the values are checked by BrandHubService.saveVisualIdentity so
// every problem is reported at once with its own path
export class VisualIdentityDto {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => VisualIdentityColorsDto)
  colors: VisualIdentityColorsDto;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => VisualIdentityFontsDto)
  fonts: VisualIdentityFontsDto;

  @IsOptional()
  @IsArray()
  @IsIn(LOGO_KEYS, { each: true })
  clear?: LogoKey[];

  @IsDefined()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VisualIdentityElementDto)
  elements: VisualIdentityElementDto[];
}
