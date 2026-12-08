import {
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// The form's fields. The service has a type of this shape and imports nothing
// from here
export class SalesMailboxDto {
  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  address: string;

  @Transform(trim)
  @IsString()
  @Length(1, 120)
  fromName: string;

  @Transform(trim)
  @IsString()
  @Length(1, 253)
  smtpHost: string;

  @IsInt()
  @Min(1)
  @Max(65535)
  smtpPort: number;

  @Transform(trim)
  @IsString()
  @Length(1, 253)
  imapHost: string;

  @IsInt()
  @Min(1)
  @Max(65535)
  imapPort: number;

  @IsString()
  @Length(1, 500)
  password: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(63)
  dkimSelector?: string;
}

export class SalesMailboxUpdateDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  fromName?: string;

  // The service holds the limit (MAILBOX_CAP_MAX)
  @IsOptional()
  @IsInt()
  @Min(1)
  dailyCap?: number;

  // null clears the selector
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(63)
  dkimSelector?: string | null;
}

export class SalesMailboxPauseDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  reason?: string;
}
