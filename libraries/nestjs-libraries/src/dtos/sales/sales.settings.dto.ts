import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  Length,
  Max,
  Min,
  Validate,
  ValidateIf,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { SalesLostReason, SalesStage } from '@prisma/client';
import { MANUAL_LOST_REASONS } from '@gitroom/nestjs-libraries/dtos/sales/sales.deal.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export const OPEN_STAGES = Object.values(SalesStage).filter(
  (stage) => stage !== SalesStage.WON && stage !== SalesStage.LOST
);

// An object whose keys are among the allowed ones and whose values are whole
// numbers inside the range (or null, when it is allowed)
const mapOf = (
  keys: string[] | null,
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
          (!keys || keys.includes(key)) &&
          ((allowNull && amount === null) ||
            (Number.isInteger(amount) &&
              (amount as number) >= min &&
              (amount as number) <= max))
      );
    }

    defaultMessage(args: ValidationArguments) {
      return `${args.property} only takes ${
        keys ? keys.join(', ') : 'known keys'
      } with whole numbers from ${min} to ${max}${
        allowNull ? ' or null' : ''
      }.`;
    }
  }

  return BoundedMap;
};

// A superadmin turns Sales on or off for the current organization
export class SalesEnabledDto {
  @IsBoolean()
  enabled: boolean;
}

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
  @Validate(mapOf(MANUAL_LOST_REASONS, 1, 730, true))
  winBackDays: Partial<Record<SalesLostReason, number | null>>;

  @IsDefined()
  @IsObject()
  @Validate(mapOf(null, 0, 1_000_000, false))
  skuLimits: Record<string, number>;
}

export class SalesScraperDto {
  @IsBoolean()
  on: boolean;
}

export class SalesCnpjProviderDto {
  // null clears the default
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Length(1, 60)
  provider: string | null;
}
