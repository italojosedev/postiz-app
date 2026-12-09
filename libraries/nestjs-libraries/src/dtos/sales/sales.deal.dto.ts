import {
  Equals,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  SalesLostReason,
  SalesPipeline,
  SalesStage,
  SalesWinBackStage,
} from '@prisma/client';

// OPTED_OUT is set only by an opt-out reply, never chosen by a person
export const MANUAL_LOST_REASONS = Object.values(SalesLostReason).filter(
  (reason) => reason !== SalesLostReason.OPTED_OUT
);

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SalesDealQueryDto {
  @IsIn(Object.values(SalesPipeline))
  pipeline: SalesPipeline;

  @IsOptional()
  @IsString()
  owner?: string;

  @IsOptional()
  @IsString()
  plan?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  minFit?: number;
}

export class SalesDealUpdateDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  valueCents?: number;

  @IsOptional()
  @IsString()
  ownerId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  nextAction?: string;

  @IsOptional()
  @IsDateString()
  nextActionAt?: string;

  // null takes the deal off its plan
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  planId?: string | null;
}

export class SalesStageDto {
  @IsIn([...Object.values(SalesStage), ...Object.values(SalesWinBackStage)])
  from: SalesStage | SalesWinBackStage;

  @IsIn([...Object.values(SalesStage), ...Object.values(SalesWinBackStage)])
  to: SalesStage | SalesWinBackStage;

  @ValidateIf((dto: SalesStageDto) => dto.to === SalesStage.LOST)
  @IsIn(MANUAL_LOST_REASONS)
  lostReason?: SalesLostReason;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  lostNote?: string;
}

export class SalesNoteDto {
  @Transform(trim)
  @IsString()
  @Length(1, 5000)
  body: string;
}

class SalesManualCompanyDto {
  @Transform(trim)
  @IsString()
  @Length(1, 160)
  name: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  website?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  city?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(30)
  cnpj?: string;
}

class SalesManualContactDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  role?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  email?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(40)
  phone?: string;
}

export class SalesManualDto {
  @ValidateNested()
  @Type(() => SalesManualCompanyDto)
  company: SalesManualCompanyDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => SalesManualContactDto)
  contact?: SalesManualContactDto;

  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  valueCents?: number;

  @Equals('manual')
  source: 'manual';

  @Transform(trim)
  @IsString()
  @Length(1, 60)
  legalBasis: string;
}

export class SalesCnpjDto {
  @Transform(trim)
  @IsString()
  @MaxLength(30)
  cnpj: string;
}
