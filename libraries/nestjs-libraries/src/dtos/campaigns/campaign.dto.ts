import {
  ArrayMaxSize,
  ArrayUnique,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsDefined,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  Min,
  Validate,
  ValidateNested,
} from 'class-validator';
import {
  ValidUrlExtension,
  ValidUrlPath,
} from '@gitroom/helpers/utils/valid.url.path';
import { Transform, Type } from 'class-transformer';
import { CampaignPassReason, CampaignStatus } from '@prisma/client';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// A comma separated list made only of members of an enum
const commaList = (values: string[]) =>
  new RegExp(`^(${values.join('|')})(,(${values.join('|')}))*$`);

export const CAMPAIGN_CHANNEL_KINDS = [
  'POST',
  'POST_AND_AD',
  'NEWSLETTER',
] as const;

export class CampaignChannelDto {
  @IsString()
  @IsNotEmpty()
  integrationId: string;

  @IsEnum(CAMPAIGN_CHANNEL_KINDS)
  kind: (typeof CAMPAIGN_CHANNEL_KINDS)[number];

  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Use the HH:mm format.' })
  time: string;
}

export class CampaignChangeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  label: string;

  @IsString()
  @MaxLength(200)
  from: string;

  @IsString()
  @MaxLength(200)
  to: string;
}

export class CampaignVersionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  copy: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  imagePrompt?: string;

  @IsOptional()
  @IsUrl()
  @Validate(ValidUrlPath)
  @Validate(ValidUrlExtension)
  imageUrl?: string;

  @IsInt()
  @Min(0)
  budgetCents: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  videoSeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  renderMinutes?: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ArrayUnique((channel: CampaignChannelDto) => channel.integrationId, {
    message: 'Use each channel only once.',
  })
  @ValidateNested({ each: true })
  @Type(() => CampaignChannelDto)
  channels: CampaignChannelDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CampaignChangeDto)
  changes?: CampaignChangeDto[];
}

export class CreateCampaignDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @IsDateString()
  publishDate: string;

  @IsDefined()
  @ValidateNested()
  @Type(() => CampaignVersionDto)
  version: CampaignVersionDto;
}

export class PassCampaignDto {
  @IsEnum(CampaignPassReason)
  reason: CampaignPassReason;
}

export class ReworkCampaignDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Write what to change.' })
  @MaxLength(2000, { message: 'Use at most 2000 characters.' })
  note: string;
}

export class ApproveCampaignDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  excludeIntegrationIds?: string[];
}

// The draft as Approvals showed it: a draft changed since is not decided
export class DraftDecisionDto {
  @IsOptional()
  @IsDateString()
  expectedUpdatedAt?: string;
}

// GET /campaigns/drafts: absent means every organization the user decides for
export class DraftApprovalsQueryDto {
  @IsOptional()
  @IsString()
  orgs?: string;
}

export class CampaignListQueryDto {
  @IsString()
  @Matches(commaList(Object.values(CampaignStatus)), {
    message: 'Use a comma separated list of campaign statuses.',
  })
  status: string;

  @IsOptional()
  @IsString()
  orgs?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  renderWaiting?: string;
}

export class CampaignSummaryQueryDto {
  @IsDateString()
  from: string;

  @IsDateString()
  to: string;

  @IsOptional()
  @IsString()
  orgs?: string;
}
