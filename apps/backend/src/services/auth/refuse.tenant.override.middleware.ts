import { HttpStatus, Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';

// Runs before PublicAuthMiddleware on routes that must only ever serve the
// Organization owning the credential, so no header can pick another one
@Injectable()
export class RefuseTenantOverrideMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    if (
      req.headers['x-postiz-org'] !== undefined ||
      req.headers['x-postiz-include-deleted'] !== undefined
    ) {
      res.status(HttpStatus.BAD_REQUEST).json({
        msg: 'This endpoint does not accept organization overrides.',
      });
      return;
    }

    next();
  }
}
