import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { AdSalesGateway } from '@prisma/client';

export class AdSalesSourceConnectDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  organizationId: string;

  @IsIn(Object.values(AdSalesGateway))
  gateway: AdSalesGateway;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  apiKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  hookSecret?: string;
}

export class AdLeadSourceConnectDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  organizationId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name: string;
}
