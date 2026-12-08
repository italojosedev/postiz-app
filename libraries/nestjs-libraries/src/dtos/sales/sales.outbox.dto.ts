import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';

export const OUTBOX_IDS_MAX = 200;

export class SalesOutboxQueryDto {
  @IsOptional()
  @IsString()
  sequenceId?: string;

  @IsOptional()
  @IsString()
  mailboxId?: string;

  @IsOptional()
  @IsIn(['ready', 'held'])
  show?: 'ready' | 'held';
}

export class SalesOutboxIdsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(OUTBOX_IDS_MAX)
  @IsString({ each: true })
  ids: string[];
}

export class SalesOutboxEditDto {
  @IsString()
  @Length(1, 300)
  subject: string;

  @IsString()
  @Length(1, 10_000)
  body: string;
}
