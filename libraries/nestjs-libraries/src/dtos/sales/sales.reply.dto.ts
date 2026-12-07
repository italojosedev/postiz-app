import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export const REPLY_KINDS = [
  'NEW',
  'INTERESTED',
  'NOT_NOW',
  'OPT_OUT',
  'OUT_OF_OFFICE',
  'BOUNCE',
] as const;

export class SalesReplyQueryDto {
  @IsOptional()
  @IsIn(REPLY_KINDS)
  kind?: (typeof REPLY_KINDS)[number];

  // The service keeps it inside its own limits
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  days?: number;
}

export class SalesReplyClassifyDto {
  @IsIn(['INTERESTED', 'NOT_NOW'])
  kind: 'INTERESTED' | 'NOT_NOW';
}

export class SalesReplyLinkDto {
  @IsString()
  dealId: string;
}
