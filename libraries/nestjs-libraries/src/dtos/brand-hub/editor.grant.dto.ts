import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Role } from '@prisma/client';

// One change of the Brand Editors: the USER Role or one member, granted or
// revoked. The service refuses a body with both or neither of role and userId
export class EditorGrantDto {
  @IsOptional()
  @IsIn([Role.USER], { message: 'Only the User role can be granted.' })
  role?: 'USER';

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  userId?: string;

  @IsBoolean()
  @IsDefined()
  granted: boolean;
}
