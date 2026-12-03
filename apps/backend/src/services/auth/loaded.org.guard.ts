import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { Organization } from '@prisma/client';

export const LOADED_ORG_HEADER = 'x-loaded-org';
export const LOADED_ORG_MISMATCH_CODE = 'loaded_org_mismatch';
export const LOADED_ORG_MISMATCH_MESSAGE =
  'Your active organization changed. Reload to continue.';

// The showorg cookie is shared by every tab, so a tab still showing another
// Organization must not write into the current one. The header only refuses,
// it never selects the Organization
@Injectable()
export class LoadedOrgGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request: Request = context.switchToHttp().getRequest();
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-expect-error
    const { org }: { org?: Organization } = request;
    const loadedOrg = request.headers[LOADED_ORG_HEADER];

    if (!org?.id || typeof loadedOrg !== 'string' || loadedOrg !== org.id) {
      throw new HttpException(
        {
          message: LOADED_ORG_MISMATCH_MESSAGE,
          code: LOADED_ORG_MISMATCH_CODE,
        },
        HttpStatus.CONFLICT
      );
    }

    return true;
  }
}

export const RequireLoadedOrg = () => UseGuards(LoadedOrgGuard);
