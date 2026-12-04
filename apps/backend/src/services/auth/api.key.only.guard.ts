import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
} from '@nestjs/common';
import { Request } from 'express';

// For public routes that only the organization API key may call, never an OAuth app
@Injectable()
export class ApiKeyOnlyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request: Request = context.switchToHttp().getRequest();
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-expect-error
    const { isOAuthApp }: { isOAuthApp?: boolean } = request;

    if (isOAuthApp) {
      throw new HttpException({ msg: 'Unauthorized' }, 403);
    }

    return true;
  }
}
