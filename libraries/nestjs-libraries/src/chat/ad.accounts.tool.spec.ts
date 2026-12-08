import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestContext } from '@mastra/core/request-context';
import { AdAccountsTool } from '@gitroom/nestjs-libraries/chat/tools/ad.accounts.tool';
import { toolList } from '@gitroom/nestjs-libraries/chat/tools/tool.list';

describe('adAccountsTool', () => {
  let accounts: any;
  let ads: any;
  let manager: any;
  let tool: any;
  let instance: AdAccountsTool;

  const call = (user?: string) => {
    const requestContext = new RequestContext();
    requestContext.set('organization', JSON.stringify({ id: 'org1' }));
    if (user) {
      requestContext.set('user', user);
    }
    return tool.execute({}, { requestContext });
  };

  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://app.test';
    accounts = {
      forOrganization: vi.fn().mockResolvedValue({
        accounts: [
          {
            platform: 'META',
            name: 'Acc',
            status: 'CONNECTED',
            currency: 'USD',
            token: 'secret',
            id: 'a1',
          },
        ],
      }),
    };
    ads = { limits: vi.fn().mockResolvedValue([{ limitCents: 1000 }]) };
    manager = {
      list: vi.fn().mockReturnValue([
        { platform: 'META', available: () => true },
        { platform: 'GOOGLE', available: () => false },
      ]),
    };
    instance = new AdAccountsTool(accounts, ads, manager);
    tool = instance.run();
  });

  it('is registered, optional on self-hosted and read only', () => {
    expect(toolList).toContain(AdAccountsTool);
    expect(instance.name).toBe('adAccountsTool');
    expect(instance.optionalOnSelfHosted).toBe(true);
    expect(tool.mcp.annotations).toMatchObject({ readOnlyHint: true });
  });

  it('is available only when an ads provider is available', () => {
    expect(instance.available()).toBe(true);
    manager.list.mockReturnValue([{ platform: 'META', available: () => false }]);
    expect(instance.available()).toBe(false);
  });

  it('asks for an admin when there is no user', async () => {
    const out = await call();

    expect(out.state).toBe('needs_admin');
    expect(out.message).toContain('admin');
    expect(accounts.forOrganization).not.toHaveBeenCalled();
  });

  it('asks for an admin when the user is not one', async () => {
    accounts.forOrganization.mockResolvedValue(null);

    const out = await call('u1');

    expect(out.state).toBe('needs_admin');
    expect(out).not.toHaveProperty('accounts');
  });

  it('shows the accounts of the connected organization only, with four keys', async () => {
    const out = await call('u1');

    expect(accounts.forOrganization).toHaveBeenCalledWith('u1', 'org1');
    expect(ads.limits).toHaveBeenCalledWith('u1', ['org1']);
    expect(out).toEqual({
      state: 'ok',
      connectUrl: 'https://app.test/ads/connections',
      platforms: [
        { platform: 'META', available: true },
        { platform: 'GOOGLE', available: false },
      ],
      accounts: [
        { platform: 'META', name: 'Acc', status: 'CONNECTED', currency: 'USD' },
      ],
      spendingLimitSet: true,
      limitsUrl: 'https://app.test/ads/limits',
    });
  });

  it('reports no spending limit', async () => {
    ads.limits.mockResolvedValue([{ limitCents: null }]);

    expect((await call('u1')).spendingLimitSet).toBe(false);
  });
});
