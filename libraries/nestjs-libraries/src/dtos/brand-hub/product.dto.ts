import {
  IsBoolean,
  IsDefined,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { marked, Token } from 'marked';

export const MAX_PRODUCTS = 50;

// The kind of a Product asset is the field name of its multipart part
export const ASSET_KINDS = ['reference', 'cutout'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

export const MAX_ASSETS = 20;

// The limit of a PNG, JPG or WebP asset. SVGs keep the acceptSvg limit
export const ASSET_MAX_BYTES = 10 * 1024 * 1024;

// Multer's per-part cap on the asset route: well above the 10 MB limit, so a
// slightly bigger file still gets the per-file message
export const ASSET_PART_MAX_BYTES = 16 * 1024 * 1024;

const SINGLE_LINE = /^[^\r\n\u2028\u2029]*$/;

const HAS_CONTENT = /[\p{L}\p{N}]/u;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// A Value Proposition names a pain when it holds more than headings: a list
// item or any other block with a letter or a digit. The DTO check, exported so
// the Products screen resolver can reuse it
export const hasPain = (markdown: string) =>
  marked.lexer(markdown || '').some((token: Token) => {
    if (
      token.type === 'heading' ||
      token.type === 'space' ||
      token.type === 'hr'
    ) {
      return false;
    }

    if (token.type === 'list') {
      return token.items.some((item: { text: string }) =>
        HAS_CONTENT.test(item.text)
      );
    }

    return HAS_CONTENT.test(
      'text' in token && typeof token.text === 'string' ? token.text : token.raw
    );
  });

@ValidatorConstraint({ name: 'hasPain', async: false })
export class HasPain implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return typeof value === 'string' && hasPain(value);
  }

  defaultMessage() {
    return 'Write at least one pain this product solves.';
  }
}

export class ProductDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Name is required.' })
  @MaxLength(100, { message: 'Use at most 100 characters.' })
  @Matches(SINGLE_LINE, { message: 'Use one line for the name.' })
  name: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Use at most 500 characters.' })
  @Matches(SINGLE_LINE, {
    message: 'Write the description as one paragraph, with no line breaks.',
  })
  description?: string;

  // stored as sent, never trimmed
  @IsString()
  @MaxLength(4000, { message: 'Use at most 4,000 characters.' })
  @Validate(HasPain)
  valueProposition: string;

  // omitted keeps the stored page, '' or null clears it
  @Transform(({ value }) => {
    const text = trim({ value });
    return text === '' ? null : text;
  })
  @IsOptional()
  @IsString()
  @MaxLength(2048, { message: 'Use at most 2,048 characters.' })
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    { message: 'Use a full https:// address.' }
  )
  landingUrl?: string | null;
}

export class CreateProductDto extends ProductDto {
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class ProductActiveDto {
  @IsDefined()
  @IsBoolean()
  active: boolean;
}
