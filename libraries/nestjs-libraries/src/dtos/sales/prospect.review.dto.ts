import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class ProspectReviewDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  ids: string[];
}

export class ProspectAcceptDto extends ProspectReviewDto {
  @IsOptional()
  @IsString()
  planId?: string;
}

export class ProspectDiscardDto extends ProspectReviewDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class ProspectCandidatesQueryDto {
  @IsOptional()
  @IsIn(['pending', 'all', 'discarded'])
  show?: 'pending' | 'all' | 'discarded';
}
