import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// WhatsApp steps arrive in group C
export const SEQUENCE_STEP_KINDS = ['EMAIL', 'TASK'] as const;
export const SEQUENCE_LOCALES = ['pt', 'en'] as const;

export class SalesSequenceStepDto {
  @IsIn(SEQUENCE_STEP_KINDS)
  kind: (typeof SEQUENCE_STEP_KINDS)[number];

  @IsInt()
  @Min(0)
  @Max(365)
  dayOffset: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  subject?: string;

  @IsString()
  @Length(1, 10_000)
  body: string;

  @IsOptional()
  @IsBoolean()
  asReply?: boolean;
}

export class SalesSequenceDto {
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  name: string;

  @IsIn(SEQUENCE_LOCALES)
  locale: (typeof SEQUENCE_LOCALES)[number];

  @IsOptional()
  @IsString()
  planId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SalesSequenceStepDto)
  steps: SalesSequenceStepDto[];
}
