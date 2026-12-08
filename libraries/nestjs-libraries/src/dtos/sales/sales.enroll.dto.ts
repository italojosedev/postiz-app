import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export const ENROLL_DEALS_MAX = 200;

export class SalesEnrollDto {
  @IsString()
  sequenceId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(ENROLL_DEALS_MAX)
  @IsString({ each: true })
  dealIds: string[];

  @IsOptional()
  @IsString()
  mailboxId?: string;
}

export class SalesEnrollmentStopDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class SalesSequenceQueryDto {
  @IsOptional()
  @IsString()
  locale?: string;
}

export class SalesSequencePreviewQueryDto {
  @IsString()
  dealId: string;
}

export class SalesIbgeQueryDto {
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  q: string;
}
