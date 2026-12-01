import { IsDefined, IsString, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class CreateOrganizationDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsDefined()
  @IsString()
  @MinLength(3, {
    message: 'The organization name must have between 3 and 128 characters',
  })
  @MaxLength(128, {
    message: 'The organization name must have between 3 and 128 characters',
  })
  name: string;
}
