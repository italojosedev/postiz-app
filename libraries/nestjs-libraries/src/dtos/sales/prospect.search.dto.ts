import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export const SEARCH_LIMIT_MAX = 60;
// Each source keeps its own cap below this (Google: 50 km)
export const SEARCH_RADIUS_MAX_KM = 100;
export const CNPJ_SEARCH_LIMIT_MAX = 200;
export const CNPJ_SEARCH_CNAES_MAX = 5;

// 56.11-2/01 -> 5611201
const digitsOnly = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((item) =>
        typeof item === 'string' ? item.replace(/[\s./-]/g, '') : item
      )
    : value;

const isPlaces = (body: { mode?: string }) =>
  (body.mode ?? 'places') === 'places';
const isCnpj = (body: { mode?: string }) => body.mode === 'cnpj';

export class ProspectEstimateDto {
  // an estimate never calls a provider; the search keeps each mode's own cap
  @IsInt()
  @Min(1)
  @Max(CNPJ_SEARCH_LIMIT_MAX)
  limit: number;

  // the CNPJ source to estimate; none means the search source
  @IsOptional()
  @IsString()
  @MaxLength(60)
  provider?: string;
}

export class ProspectSearchDto extends ProspectEstimateDto {
  // A search by CNAE and city finds up to 200; the service keeps a search by
  // name at SEARCH_LIMIT_MAX
  @IsInt()
  @Min(1)
  @Max(CNPJ_SEARCH_LIMIT_MAX)
  limit: number;

  @IsOptional()
  @IsIn(['places', 'cnpj'])
  mode?: 'places' | 'cnpj';

  @ValidateIf(isPlaces)
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  text: string;

  @ValidateIf(isCnpj)
  @Transform(digitsOnly)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CNPJ_SEARCH_CNAES_MAX)
  @Matches(/^\d{7}$/, { each: true, message: 'Each CNAE has 7 digits' })
  cnaes?: string[];

  @ValidateIf(isCnpj)
  @IsString()
  @Matches(/^\d{7}$/, { message: 'Pick a city' })
  municipalityCode?: string;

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
  @IsInt()
  @Min(1)
  @Max(SEARCH_RADIUS_MAX_KM)
  radiusKm?: number;

  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsIn(['continue_on_key', 'use_scraper'])
  confirm?: 'continue_on_key' | 'use_scraper';
}
