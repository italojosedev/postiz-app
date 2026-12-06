import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidateIf,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { Transform } from 'class-transformer';
import {
  AD_AGE_MAX,
  AD_AGE_MIN,
} from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

export const MAX_AUDIENCE_INTERESTS = 20;
export const MAX_AUDIENCE_INTEREST_LENGTH = 40;

const AGES_MESSAGE = `Use whole ages from ${AD_AGE_MIN} to ${AD_AGE_MAX}, both set or both empty.`;

const trimAll = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item.trim() : item))
    : value;

const hasAge = (dto: BrandAudienceDto) =>
  dto.ageMin != null || dto.ageMax != null;

// The maximum age may not be below the minimum age
@ValidatorConstraint({ name: 'audienceAgeMaxFromMin', async: false })
class AudienceAgeMaxFromMin implements ValidatorConstraintInterface {
  validate(ageMax: number | null, args: ValidationArguments) {
    const { ageMin } = args.object as BrandAudienceDto;

    return ageMax == null || ageMin == null || ageMax >= ageMin;
  }

  defaultMessage() {
    return 'The maximum age cannot be below the minimum age.';
  }
}

export class BrandAudienceDto {
  @ValidateIf(hasAge)
  @IsInt({ message: AGES_MESSAGE })
  @Min(AD_AGE_MIN, { message: AGES_MESSAGE })
  @Max(AD_AGE_MAX, { message: AGES_MESSAGE })
  ageMin: number | null;

  @ValidateIf(hasAge)
  @IsInt({ message: AGES_MESSAGE })
  @Min(AD_AGE_MIN, { message: AGES_MESSAGE })
  @Max(AD_AGE_MAX, { message: AGES_MESSAGE })
  @Validate(AudienceAgeMaxFromMin)
  ageMax: number | null;

  @Transform(trimAll)
  @IsArray()
  @ArrayMaxSize(MAX_AUDIENCE_INTERESTS, {
    message: `Use at most ${MAX_AUDIENCE_INTERESTS} interests.`,
  })
  @IsString({ each: true })
  @IsNotEmpty({ each: true, message: 'An interest cannot be empty.' })
  @MaxLength(MAX_AUDIENCE_INTEREST_LENGTH, {
    each: true,
    message: `Use at most ${MAX_AUDIENCE_INTEREST_LENGTH} characters for each interest.`,
  })
  interests: string[];
}
