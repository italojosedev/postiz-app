import 'reflect-metadata';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { McpConfirmationService } from '@gitroom/nestjs-libraries/chat/mcp.confirmation.service';

const service = new McpConfirmationService();
const scope = { organizationId: 'org-1', userId: 'user-1', action: 'post' };
const payload = { text: 'Hello', channels: ['a', 'b'], settings: { x: 1, y: 2 } };

describe('McpConfirmationService', () => {
  afterAll(() => {
    vi.restoreAllMocks();
  });

  it('issues a token with a 600 seconds TTL', async () => {
    const set = vi.spyOn(ioRedis, 'set');
    const { token, expiresInSeconds } = await service.issue(scope, payload);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(expiresInSeconds).toBe(600);
    expect(set).toHaveBeenCalledWith(
      `mcpConfirm:${token}`,
      expect.any(String),
      'EX',
      600
    );
    set.mockRestore();
    await ioRedis.del(`mcpConfirm:${token}`);
  });

  it('redeems once, then refuses the same token', async () => {
    const { token } = await service.issue(scope, payload);
    expect(await service.redeem(scope, payload, token)).toBe(true);
    expect(await service.redeem(scope, payload, token)).toBe(false);
  });

  it('redeems only once when the same token is sent twice at the same time', async () => {
    const { token } = await service.issue(scope, payload);
    const results = await Promise.all([
      service.redeem(scope, payload, token),
      service.redeem(scope, payload, token),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('refuses a changed payload', async () => {
    const { token } = await service.issue(scope, payload);
    expect(
      await service.redeem(scope, { ...payload, text: 'Hellp' }, token)
    ).toBe(false);
  });

  it('accepts the same payload with keys in another order', async () => {
    const { token } = await service.issue(scope, payload);
    const reordered = {
      settings: { y: 2, x: 1 },
      channels: ['a', 'b'],
      text: 'Hello',
      ignored: undefined,
    };
    expect(await service.redeem(scope, reordered, token)).toBe(true);
  });

  it('refuses another organization, user, action or user vs none', async () => {
    for (const other of [
      { ...scope, organizationId: 'org-2' },
      { ...scope, userId: 'user-2' },
      { ...scope, userId: undefined },
      { ...scope, action: 'approve' },
    ]) {
      const { token } = await service.issue(scope, payload);
      expect(await service.redeem(other, payload, token)).toBe(false);
    }
    const none = { organizationId: 'org-1', action: 'post' };
    const { token } = await service.issue(none, payload);
    expect(await service.redeem(scope, payload, token)).toBe(false);
  });

  it('refuses an unknown token', async () => {
    expect(await service.redeem(scope, payload, 'nope')).toBe(false);
  });
});
