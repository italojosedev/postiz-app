import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { SEARCH_LIMIT_MAX } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ProspectEstimateDto {
  @IsInt()
  @Min(1)
  @Max(SEARCH_LIMIT_MAX)
  limit: number;
}

export class ProspectSearchDto extends ProspectEstimateDto {
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  text: string;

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
  @Max(50)
  radiusKm?: number;

  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsIn(['continue_on_key'])
  confirm?: 'continue_on_key';
}
