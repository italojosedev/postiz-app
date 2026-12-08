import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestContext } from '@mastra/core/request-context';
import { SetupStatusTool } from '@gitroom/nestjs-libraries/chat/tools/setup.status.tool';
import { toolList } from '@gitroom/nestjs-libraries/chat/tools/tool.list';

const parts = (filled: boolean) =>
  ['voice', 'positioning', 'audience', 'colors', 'fonts', 'logo'].map(
    (key) => ({ key, filled, required: true })
  );

describe('setupStatusTool', () => {
  let integrations: any;
  let brand: any;
  let accounts: any;
  let ads: any;
  let manager: any;
  let tool: any;
  let instance: SetupStatusTool;

  const channel = (over: Record<string, unknown> = {}) => ({
    id: 'i1',
    name: 'Page',
    customName: null,
    providerIdentifier: 'facebook',
    disabled: false,
    refreshNeeded: false,
    token: 'secret',
    ...over,
  });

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
    integrations = {
      getIntegrationsList: vi.fn().mockResolvedValue([channel()]),
    };
    brand = {
      completeness: vi
        .fn()
        .mockResolvedValue({ parts: parts(true), complete: true }),
    };
    accounts = {
      forOrganization: vi.fn().mockResolvedValue({
        accounts: [
          { platform: 'META', name: 'Acc', status: 'CONNECTED', currency: 'USD' },
        ],
      }),
    };
    ads = { limits: vi.fn().mockResolvedValue([{ limitCents: 1000 }]) };
    manager = { list: vi.fn().mockReturnValue([{ available: () => true }]) };
    instance = new SetupStatusTool(integrations, brand, accounts, ads, manager);
    tool = instance.run();
  });

  it('is registered, optional on self-hosted and read only', () => {
    expect(toolList).toContain(SetupStatusTool);
    expect(instance.name).toBe('setupStatusTool');
    expect(instance.optionalOnSelfHosted).toBe(true);
    expect(tool.mcp.annotations).toMatchObject({
      readOnlyHint: true,
      idempotentHint: true,
    });
  });

  it('reports everything done', async () => {
    const out = await call('u1');

    expect(out).toEqual({
      brand: {
        complete: true,
        parts: parts(true),
        editUrl: 'https://app.test/brand',
      },
      channels: {
        count: 1,
        items: [
          {
            name: 'Page',
            platform: 'facebook',
            disabled: false,
            refreshNeeded: false,
          },
        ],
      },
      adAccounts: {
        state: 'ok',
        accounts: [
          { platform: 'META', name: 'Acc', status: 'CONNECTED', currency: 'USD' },
        ],
        spendingLimitSet: true,
        connectUrl: 'https://app.test/ads/connections',
      },
      nextStep: 'done',
      docsUrl: 'https://app.test/help/mcp',
    });
    expect(ads.limits).toHaveBeenCalledWith('u1', ['org1']);
  });

  it('channel items carry exactly four keys', async () => {
    integrations.getIntegrationsList.mockResolvedValue([
      channel({ customName: 'Custom' }),
    ]);

    const out = await call('u1');

    expect(Object.keys(out.channels.items[0]).sort()).toEqual([
      'disabled',
      'name',
      'platform',
      'refreshNeeded',
    ]);
    expect(out.channels.items[0].name).toBe('Custom');
  });

  it('an API-key connection with the brand and channels complete is done, the ad accounts need an admin', async () => {
    const out = await call();

    expect(out.adAccounts).toEqual({ state: 'needs_admin' });
    expect(out.nextStep).toBe('done');
    expect(accounts.forOrganization).not.toHaveBeenCalled();
  });

  it('a user who is not an admin needs an admin and is never blocked by it', async () => {
    accounts.forOrganization.mockResolvedValue(null);

    const out = await call('u1');

    expect(out.adAccounts).toEqual({ state: 'needs_admin' });
    expect(out.nextStep).toBe('done');
  });

  it('without an available provider the ad accounts are not available and never block', async () => {
    manager.list.mockReturnValue([{ available: () => false }]);

    const out = await call();

    expect(out.adAccounts).toEqual({ state: 'not_available' });
    expect(out.nextStep).toBe('done');
  });

  it('an incomplete brand comes first even with no channels', async () => {
    brand.completeness.mockResolvedValue({
      parts: parts(false),
      complete: false,
    });
    integrations.getIntegrationsList.mockResolvedValue([]);

    expect((await call('u1')).nextStep).toBe('brand');
  });

  it('no channels come before the ad accounts', async () => {
    integrations.getIntegrationsList.mockResolvedValue([]);

    expect((await call('u1')).nextStep).toBe('channels');
  });

  it('an admin with no connected account is asked for one', async () => {
    accounts.forOrganization.mockResolvedValue({
      accounts: [
        { platform: 'META', name: 'Acc', status: 'EXPIRED', currency: 'USD' },
      ],
    });
    ads.limits.mockResolvedValue([{ limitCents: null }]);

    const out = await call('u1');

    expect(out.adAccounts.spendingLimitSet).toBe(false);
    expect(out.nextStep).toBe('ad_accounts');
  });
});
