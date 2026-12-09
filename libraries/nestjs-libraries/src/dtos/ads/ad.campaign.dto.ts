import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsDefined,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  AdAuthor,
  AdCampaignStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
} from '@prisma/client';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// A comma separated list made only of members of an enum
const commaList = (values: string[]) =>
  new RegExp(`^(${values.join('|')})(,(${values.join('|')}))*$`);

export const MAX_AD_COPIES = 10;
export const MAX_AD_ASSETS = 10;
export const MAX_AD_INTERESTS = 20;
export const AD_AGE_MIN = 13;
export const AD_AGE_MAX = 65;
export const MAX_DAILY_BUDGET_CENTS = 10_000_000;
export const MAX_MONTHLY_LIMIT_CENTS = 2_000_000_000;
export const MAX_AD_LIMIT_ROWS = 100;
export const MAX_AD_COPY_NAME = 40;
export const MAX_AD_COPY_REWRITE = 600;

// The maximum age may not be below the minimum age
@ValidatorConstraint({ name: 'ageMaxFromMin', async: false })
class AgeMaxFromMin implements ValidatorConstraintInterface {
  validate(ageMax: number | null | undefined, args: ValidationArguments) {
    const { ageMin } = args.object as AdAudienceDto;

    return ageMax == null || ageMin == null || ageMax >= ageMin;
  }

  defaultMessage() {
    return 'The maximum age cannot be below the minimum age.';
  }
}

export class AdInterestDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  label: string;
}

export class AdAudienceDto {
  @IsOptional()
  @IsInt()
  @Min(AD_AGE_MIN)
  @Max(AD_AGE_MAX)
  ageMin?: number | null;

  @IsOptional()
  @IsInt()
  @Min(AD_AGE_MIN)
  @Max(AD_AGE_MAX)
  @Validate(AgeMaxFromMin)
  ageMax?: number | null;

  @IsArray()
  @ArrayMaxSize(MAX_AD_INTERESTS)
  @ValidateNested({ each: true })
  @Type(() => AdInterestDto)
  interests: AdInterestDto[];
}

export class AdCopyDto {
  @IsOptional()
  @IsString()
  id?: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_AD_COPY_NAME)
  name: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  text: string;

  // A copy written with AI (POST /ads/copies/write) is saved as AI only while
  // its text is still originalAiText; anything else is HUMAN
  @IsOptional()
  @IsEnum(AdAuthor)
  author?: AdAuthor;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  originalAiText?: string;
}

export class AdAssetDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @IsNotEmpty()
  mediaId: string;
}

export class AdDraftDto {
  @IsString()
  @IsNotEmpty()
  organizationId: string;

  // A draft is saved whatever is missing, the checks run on send
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  name: string;

  @IsOptional()
  @IsEnum(AdObjective)
  objective?: AdObjective | null;

  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  landingUrl: string;

  @IsArray()
  @ArrayUnique()
  @IsEnum(AdPlatform, { each: true })
  platforms: AdPlatform[];

  @IsDefined()
  @ValidateNested()
  @Type(() => AdAudienceDto)
  audience: AdAudienceDto;

  @IsInt()
  @Min(0)
  @Max(MAX_DAILY_BUDGET_CENTS)
  dailyBudgetCents: number;

  @IsArray()
  @ArrayMaxSize(MAX_AD_COPIES)
  @ValidateNested({ each: true })
  @Type(() => AdCopyDto)
  copies: AdCopyDto[];

  @IsArray()
  @ArrayMaxSize(MAX_AD_ASSETS)
  @ValidateNested({ each: true })
  @Type(() => AdAssetDto)
  assets: AdAssetDto[];
}

export class AdRunningCopyDto extends AdCopyDto {
  @IsBoolean()
  enabled: boolean;
}

export class AdRunningAssetDto extends AdAssetDto {
  @IsBoolean()
  enabled: boolean;
}

// What can change in a campaign that was approved: no objective, no landing page
export class AdRunningEditDto {
  @IsInt()
  @Min(0)
  @Max(MAX_DAILY_BUDGET_CENTS)
  dailyBudgetCents: number;

  @IsArray()
  @ArrayMaxSize(MAX_AD_COPIES)
  @ValidateNested({ each: true })
  @Type(() => AdRunningCopyDto)
  copies: AdRunningCopyDto[];

  @IsArray()
  @ArrayMaxSize(MAX_AD_ASSETS)
  @ValidateNested({ each: true })
  @Type(() => AdRunningAssetDto)
  assets: AdRunningAssetDto[];

  @IsDefined()
  @ValidateNested()
  @Type(() => AdAudienceDto)
  audience: AdAudienceDto;
}

export const AD_RANGES = ['today', '7d', '30d', 'month'] as const;
export type AdRange = (typeof AD_RANGES)[number];

export class AdRangeQueryDto {
  @IsOptional()
  @IsIn(AD_RANGES)
  range?: AdRange;
}

export class AdListQueryDto {
  @IsOptional()
  @IsString()
  @Matches(commaList(Object.values(AdCampaignStatus)), {
    message: 'Use a comma separated list of campaign statuses.',
  })
  status?: string;

  @IsOptional()
  @IsString()
  orgs?: string;

  @IsOptional()
  @IsIn(['AI', 'HUMAN'])
  madeBy?: 'AI' | 'HUMAN';

  @IsOptional()
  @IsIn(AD_RANGES)
  range?: AdRange;
}

// C6-1 GET /ads/approvals: absent means every organization the user
// administers
export class AdApprovalsQueryDto {
  @IsOptional()
  @IsString()
  orgs?: string;
}

export class AdMediaQueryDto {
  @IsString()
  @IsNotEmpty()
  org: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}

export class AdLandingDto {
  @IsString()
  @IsNotEmpty()
  organizationId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  url: string;
}

export class AdLimitRowDto {
  @IsString()
  @IsNotEmpty()
  organizationId: string;

  // null means no limit, it has to be sent explicitly
  @IsDefined()
  @ValidateIf((o) => o.limitCents !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_MONTHLY_LIMIT_CENTS)
  limitCents: number | null;

  @IsIn([70, 80, 90])
  warnPercent: number;

  @IsEnum(AdCurrency)
  currency: AdCurrency;
}

export class AdLimitsDto {
  @IsArray()
  @ArrayMaxSize(MAX_AD_LIMIT_ROWS)
  @ValidateNested({ each: true })
  @Type(() => AdLimitRowDto)
  rows: AdLimitRowDto[];
}

// C3-12: "Keep running" or "Turn off only"; C5-3: "Turn off and propose V2"
export const AD_LOSING_MONEY_CHOICES = ['KEEP', 'TURN_OFF', 'V2'] as const;
export type AdLosingMoneyChoice = (typeof AD_LOSING_MONEY_CHOICES)[number];

export class AdLosingMoneyChoiceDto {
  @IsIn(AD_LOSING_MONEY_CHOICES)
  choice: AdLosingMoneyChoice;
}

// C5-6: what an admin tells the agent to change in a V2 proposal
export const AD_PROPOSAL_NOTE_MAX = 2000;

export class AdProposalRewriteDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(AD_PROPOSAL_NOTE_MAX)
  note: string;
}

// C5-10: a copy of the V2 proposal; without an id it is new. Who wrote it is
// decided against what is stored, never sent
export class AdProposalCopyDto {
  @IsOptional()
  @IsString()
  id?: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_AD_COPY_NAME)
  name: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  text: string;
}

// C5-10 PUT /ads/:id/proposal: the V2 proposal as the editor saves it. A row
// left out is removed; expectedUpdatedAt is the proposal as it was opened
export class AdProposalEditDto {
  @IsDateString()
  expectedUpdatedAt: string;

  @IsInt()
  @Min(0)
  @Max(MAX_DAILY_BUDGET_CENTS)
  dailyBudgetCents: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_AD_COPIES)
  @ValidateNested({ each: true })
  @Type(() => AdProposalCopyDto)
  copies: AdProposalCopyDto[];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_AD_ASSETS)
  @ValidateNested({ each: true })
  @Type(() => AdAssetDto)
  assets: AdAssetDto[];
}

// C5-10 POST /ads/:id/proposal/approve: the proposal as the admin reviewed
// it; approving one that changed since is refused (final review ruling)
export class AdProposalApproveDto {
  @IsDateString()
  expectedUpdatedAt: string;
}

// POST /ads/:id/approve: Approvals sends the campaign as its card showed it,
// since an awaiting campaign can be edited and sent again; the Ads detail
// screen sends nothing
export class AdApproveDto {
  @IsOptional()
  @IsDateString()
  expectedUpdatedAt?: string;
}

// C6-2 POST /ads/:id/changes/approve: Approvals sends the campaign as its
// card showed it; the Ads detail screen sends nothing
export class AdChangesApproveDto {
  @IsOptional()
  @IsDateString()
  expectedUpdatedAt?: string;
}

// C5-8: why the local render worker could not cut a video
export const AD_RENDER_CUT_REASON_MAX = 500;

export class AdRenderCutFailedDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(AD_RENDER_CUT_REASON_MAX)
  reason: string;
}

export const AD_BRIEF_MAX = 2000;

// What the agent drafts from
export class AdRedraftDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(AD_BRIEF_MAX)
  brief: string;
}

export class AdDraftStartDto extends AdRedraftDto {
  @IsString()
  @IsNotEmpty()
  organizationId: string;
}

// What the form already says, so the copy fits the campaign
export class AdCopyContextDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsEnum(AdObjective)
  objective?: AdObjective;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  landingUrl?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_AD_INTERESTS)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  interests?: string[];

  @IsArray()
  @ArrayMaxSize(MAX_AD_COPIES)
  @IsString({ each: true })
  @MaxLength(2000, { each: true })
  otherCopies: string[];
}

// One copy written with AI for the form, saved only when the form is
export class AdCopyWriteDto {
  @IsString()
  @IsNotEmpty()
  organizationId: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_AD_COPY_NAME)
  name: string;

  // The text to rewrite; without it a new copy is written
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(MAX_AD_COPY_REWRITE)
  rewrite?: string;

  @IsDefined()
  @ValidateNested()
  @Type(() => AdCopyContextDto)
  context: AdCopyContextDto;
}
