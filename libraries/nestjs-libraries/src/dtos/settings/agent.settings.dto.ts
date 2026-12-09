import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class AgentSettingsDto {
  @IsOptional()
  @IsString()
  @MinLength(20)
  @MaxLength(500)
  @Matches(/^[A-Za-z0-9_-]+$/)
  apiKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9._:-]*$/)
  model?: string;
}
