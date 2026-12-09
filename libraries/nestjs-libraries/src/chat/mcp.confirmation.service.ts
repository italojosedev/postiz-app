import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';

export interface McpConfirmationScope {
  organizationId: string;
  userId?: string;
  action: string;
}

// Object keys sorted recursively, arrays in order, undefined keys dropped
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => canonical(item));
  }

  if (value && typeof value === 'object') {
    return Object.keys(value)
      .sort()
      .reduce((all, key) => {
        const item = (value as Record<string, unknown>)[key];
        if (item !== undefined) {
          all[key] = canonical(item);
        }
        return all;
      }, {} as Record<string, unknown>);
  }

  return value;
};

@Injectable()
export class McpConfirmationService {
  private hash(payload: unknown) {
    return createHash('sha256')
      .update(JSON.stringify(canonical(payload)) ?? '')
      .digest('hex');
  }

  async issue(scope: McpConfirmationScope, payload: unknown) {
    const token = randomBytes(32).toString('hex');
    await ioRedis.set(
      `mcpConfirm:${token}`,
      JSON.stringify({
        organizationId: scope.organizationId,
        userId: scope.userId ?? null,
        action: scope.action,
        hash: this.hash(payload),
      }),
      'EX',
      600
    );
    return { token, expiresInSeconds: 600 as const };
  }

  async redeem(scope: McpConfirmationScope, payload: unknown, token: string) {
    // Read and delete in one transaction so a token can never be used twice
    // (MULTI instead of GETDEL, which needs Redis 6.2)
    const key = `mcpConfirm:${token}`;
    const [read] = (await ioRedis.multi().get(key).del(key).exec()) || [];
    const raw = read && !read[0] ? (read[1] as string | null) : null;
    if (!raw) {
      return false;
    }

    try {
      const found = JSON.parse(raw);
      return (
        found.organizationId === scope.organizationId &&
        found.userId === (scope.userId ?? null) &&
        found.action === scope.action &&
        found.hash === this.hash(payload)
      );
    } catch {
      return false;
    }
  }
}
