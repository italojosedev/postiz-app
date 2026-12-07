import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
} from '@nestjs/common';
import { Request } from 'express';
import { Organization } from '@prisma/client';

// Sales is rolled out per organization where there is billing, and is always
// on for a self-hosted instance
@Injectable()
export class SalesEnabledGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request: Request = context.switchToHttp().getRequest();
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-expect-error
    const { org }: { org?: Organization } = request;

    if (!process.env.STRIPE_PUBLISHABLE_KEY || org?.salesEnabled) {
      return true;
    }

    throw new HttpException(
      { msg: 'Sales is not enabled for this organization.' },
      403
    );
  }
}
