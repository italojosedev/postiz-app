import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class AdAccountAuthDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reconnectId?: string;
}

export class AdAccountCallbackDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  code: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  state: string;
}

export class AdAccountConnectDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  state: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  externalId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  organizationId: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  pageId?: string;
}
