import {
  IsDefined,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  Length,
  Max,
  Min,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { SalesLostReason, SalesStage } from '@prisma/client';
import { PLACES_SKUS } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export const OPEN_STAGES = Object.values(SalesStage).filter(
  (stage) => stage !== SalesStage.WON && stage !== SalesStage.LOST
);

// An object whose keys are among the allowed ones and whose values are whole
// numbers inside the range (or null, when it is allowed)
const mapOf = (
  keys: string[],
  min: number,
  max: number,
  allowNull: boolean
) => {
  @ValidatorConstraint({ name: 'boundedMap', async: false })
  class BoundedMap implements ValidatorConstraintInterface {
    validate(value: unknown) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return false;
      }

      return Object.entries(value).every(
        ([key, amount]) =>
          keys.includes(key) &&
          ((allowNull && amount === null) ||
            (Number.isInteger(amount) &&
              (amount as number) >= min &&
              (amount as number) <= max))
      );
    }

    defaultMessage(args: ValidationArguments) {
      return `${args.property} only takes ${keys.join(
        ', '
      )} with whole numbers from ${min} to ${max}${
        allowNull ? ' or null' : ''
      }.`;
    }
  }

  return BoundedMap;
};

export class SalesGoogleKeyDto {
  @Transform(trim)
  @IsString()
  @Length(1, 200)
  apiKey: string;
}

export class SalesSettingsDto {
  @IsIn(['BRL', 'USD'])
  currency: 'BRL' | 'USD';

  @IsInt()
  @Min(0)
  @Max(100)
  readyFit: number;

  @IsInt()
  @Min(0)
  @Max(100)
  readyEngagement: number;

  @IsDefined()
  @IsObject()
  @Validate(mapOf(OPEN_STAGES, 1, 365, false))
  staleDays: Partial<Record<SalesStage, number>>;

  @IsDefined()
  @IsObject()
  @Validate(mapOf(Object.values(SalesLostReason), 1, 730, true))
  winBackDays: Partial<Record<SalesLostReason, number | null>>;

  @IsDefined()
  @IsObject()
  @Validate(mapOf(Object.keys(PLACES_SKUS), 0, 1_000_000, false))
  skuLimits: Partial<Record<keyof typeof PLACES_SKUS, number>>;
}
