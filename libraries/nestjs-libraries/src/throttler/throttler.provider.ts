import { ThrottlerGuard } from '@nestjs/throttler';
import { ExecutionContext, Injectable } from '@nestjs/common';
import { Request } from 'express';
import { createHash } from 'crypto';

const isPublicComment = (method: string, url: string) =>
  method === 'POST' && /^\/public\/posts\/[^/]+\/comments/.test(url);

@Injectable()
export class ThrottlerBehindProxyGuard extends ThrottlerGuard {
  public override async canActivate(
    context: ExecutionContext
  ): Promise<boolean> {
    const { url, method } = context.switchToHttp().getRequest<Request>();
    if (
      (method === 'POST' && url.includes('/public/v1/posts')) ||
      isPublicComment(method, url)
    ) {
      return super.canActivate(context);
    }

    return true;
  }

  protected override async getTracker(
    req: Record<string, any>
  ): Promise<string> {
    if (!req.org) {
      const forwarded = String(req.headers?.['x-forwarded-for'] || '')
        .split(',')[0]
        .trim();
      return 'ip_' + (forwarded || req.ip || 'unknown');
    }

    return (
      req.org.id + '_' + (req.url.indexOf('/posts') > -1 ? 'posts' : 'other')
    );
  }
}

// route-level guard for public endpoints, keyed by the client address the
// proxy forwards rather than the org the global guard expects
@Injectable()
export class ThrottlerRealIpGuard extends ThrottlerGuard {
  protected override async getTracker(
    req: Record<string, any>
  ): Promise<string> {
    const forwarded = String(req.headers?.['x-forwarded-for'] || '');
    return forwarded.split(',')[0].trim() || req.ip;
  }
}

// route-level guard for authenticated endpoints, keyed by the logged-in user
// so the limit follows the person across organizations and addresses
@Injectable()
export class ThrottlerUserGuard extends ThrottlerGuard {
  protected override async getTracker(
    req: Record<string, any>
  ): Promise<string> {
    if (req.user?.id) {
      return 'user_' + req.user.id;
    }

    const forwarded = String(req.headers?.['x-forwarded-for'] || '')
      .split(',')[0]
      .trim();
    return 'ip_' + (forwarded || req.ip || 'unknown');
  }
}

// The brand context budget of one Organization, shared by the export endpoint
// and the MCP tool
export const ORG_THROTTLE = { limit: 60, ttl: 60000 };

// The tracker ThrottlerOrgGuard gives a request of this Organization
export const orgTracker = (organizationId: string) => 'org_' + organizationId;

// One bucket per Organization whatever the route or channel, so ThrottlerOrgGuard
// and the code that throttles outside a request count against the same hits
export const orgThrottleKey = (tracker: string, name: string) =>
  createHash('sha256')
    .update(`ThrottlerOrgGuard-${name}-${tracker}`)
    .digest('hex');

// route-level guard for public API endpoints, keyed by the Organization the
// credential belongs to so every key and token of one Organization shares it
@Injectable()
export class ThrottlerOrgGuard extends ThrottlerGuard {
  protected override generateKey(
    _context: ExecutionContext,
    tracker: string,
    name: string
  ): string {
    return orgThrottleKey(tracker, name);
  }

  protected override async getTracker(
    req: Record<string, any>
  ): Promise<string> {
    if (req.org?.id) {
      return orgTracker(req.org.id);
    }

    const forwarded = String(req.headers?.['x-forwarded-for'] || '')
      .split(',')[0]
      .trim();
    return 'ip_' + (forwarded || req.ip || 'unknown');
  }
}
