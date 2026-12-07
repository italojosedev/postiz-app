import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export const IMPORT_MAX_ROWS = 2000;

export class SalesSuppressionDto {
  @IsIn(['EMAIL', 'PHONE', 'DOMAIN'])
  kind: 'EMAIL' | 'PHONE' | 'DOMAIN';

  @Transform(trim)
  @IsString()
  @Length(1, 320)
  value: string;

  @Transform(trim)
  @IsString()
  @Length(1, 200)
  reason: string;
}

export class SalesImportRowDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(160)
  company?: string;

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
  @MaxLength(200)
  email?: string;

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

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  contactName?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  role?: string;
}

export class SalesImportDto {
  @Equals('csv')
  source: 'csv';

  // Where the list came from, shown as the company's source reference
  @Transform(trim)
  @IsString()
  @Length(1, 200)
  origin: string;

  @Transform(trim)
  @IsString()
  @Length(1, 60)
  legalBasis: string;

  @IsOptional()
  @IsString()
  planId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(IMPORT_MAX_ROWS)
  @ValidateNested({ each: true })
  @Type(() => SalesImportRowDto)
  rows: SalesImportRowDto[];
}
