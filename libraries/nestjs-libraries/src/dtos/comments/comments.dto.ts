import { SocialCommentStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CommentsListQueryDto {
  @IsOptional()
  @IsString()
  integrationId?: string;

  @IsOptional()
  @IsEnum(SocialCommentStatus)
  status?: SocialCommentStatus;

  // starts at 0, 30 comments per page
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  page?: number = 0;
}

export class CommentReplyDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(2200)
  text: string;
}

export class CommentMonitorDto {
  @IsBoolean()
  enabled: boolean;
}

export class CommentResolveDto {
  @IsIn(['REPLIED', 'FAILED'])
  status: 'REPLIED' | 'FAILED';
}
