import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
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

const trimEach = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? value.map((item) => trim({ value: item })) : value;

export const PLAN_PRESETS = [
  'digital_services',
  'digital_products',
  'physical_services',
  'physical_products',
  'marketing_creative',
  'saas',
] as const;

export class SalesPlanRatesDto {
  @IsInt()
  @Min(1)
  @Max(100)
  reply: number;

  @IsInt()
  @Min(1)
  @Max(100)
  meeting: number;

  @IsInt()
  @Min(1)
  @Max(100)
  proposal: number;

  @IsInt()
  @Min(1)
  @Max(100)
  won: number;
}

export class SalesPlanIcpDto {
  @IsArray()
  @ArrayMaxSize(30)
  @Transform(trimEach)
  @IsString({ each: true })
  @Length(1, 60, { each: true })
  categories: string[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  city?: string;

  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(50)
  radiusKm?: number;

  @IsArray()
  @ArrayMaxSize(30)
  @Transform(trimEach)
  @IsString({ each: true })
  @Length(1, 60, { each: true })
  exclude: string[];
}

export class SalesPlanDto {
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  name: string;

  @IsOptional()
  @IsIn(PLAN_PRESETS)
  preset?: (typeof PLAN_PRESETS)[number];

  @IsOptional()
  @IsInt()
  @Min(0)
  goalCents?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  ticketCents?: number;

  @Transform(trim)
  @IsString()
  @Length(3, 3)
  currency: string;

  @IsIn(['MONTH', 'QUARTER'])
  period: 'MONTH' | 'QUARTER';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  cycleDays?: number;

  @ValidateNested()
  @Type(() => SalesPlanRatesDto)
  rates: SalesPlanRatesDto;

  @ValidateNested()
  @Type(() => SalesPlanIcpDto)
  icp: SalesPlanIcpDto;

  @IsString()
  @MaxLength(50_000)
  markdown: string;
}
