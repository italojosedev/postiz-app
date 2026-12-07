import {
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const LOOKUP_KEYS = ['email', 'phone', 'cnpj', 'domain'];
const given = (body: Record<string, unknown>, key: string) =>
  typeof body[key] === 'string' && !!(body[key] as string).trim();

export class SalesPrivacyLookupDto {
  // At least one of the four is given: with none, the e-mail is the one
  // reported
  @ValidateIf(
    (body) =>
      given(body, 'email') || !LOOKUP_KEYS.some((key) => given(body, key))
  )
  @Transform(trim)
  @IsString({ message: 'Give an e-mail, phone, CNPJ or domain' })
  @Length(1, 254, { message: 'Give an e-mail, phone, CNPJ or domain' })
  email?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(30)
  cnpj?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(253)
  domain?: string;
}

export class SalesPrivacyEraseDto {
  @IsIn(['DELETED_ROWS', 'EVERYTHING'])
  kind: 'DELETED_ROWS' | 'EVERYTHING';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  confirm?: string;
}
