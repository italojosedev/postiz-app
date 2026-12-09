import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Logger, NotFoundException } from '@nestjs/common';
import { AdMatch, AdSalesGateway } from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsSourcesService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sources.service';
import { AdsSalesProviderManager } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.manager';
import { AdsSalesKeyError } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';

class FakeEncryption extends EncryptionService {
  async encrypt(value: string) {
    return value
      ? `enc:v1:test:${Buffer.from(value).toString('base64')}`
      : value;
  }
  async decrypt(value: string) {
    return value?.startsWith('enc:v1:test:')
      ? Buffer.from(value.slice(12), 'base64').toString('utf8')
      : value;
  }
}

// Two stub gateways: one takes a key, one only shows its address
const stripe = {
  gateway: AdSalesGateway.STRIPE,
  name: 'Stripe',
  fields: ['apiKey'],
  pastesUrl: false,
  connect: vi.fn(),
  disconnect: vi.fn(),
};
const pagarme = {
  gateway: AdSalesGateway.PAGARME,
  name: 'Pagar.me',
  fields: [],
  pastesUrl: true,
  connect: vi.fn(),
  disconnect: vi.fn(),
};
const manager = {
  get: (gateway: AdSalesGateway) =>
    gateway === AdSalesGateway.STRIPE ? stripe : pagarme,
  list: () => [stripe, pagarme],
} as unknown as AdsSalesProviderManager;

const KEY = 'rk_live_supersecretkey1234';
const SECRET = 'whsec_supersecretvalue';

describe('AdsSourcesService', () => {
  let ctx: AdsOrgs;
  let service: AdsSourcesService;
  const now = new Date();

  const hours = (back: number) => new Date(now.getTime() - back * 3600000);

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    service = new AdsSourcesService(
      ctx.sales,
      ctx.repository,
      manager,
      new FakeEncryption()
    );
  });

  beforeEach(() => {
    stripe.connect.mockResolvedValue({
      externalId: 'acct_1234567890abcdef',
      name: 'Stripe',
      hookSecret: SECRET,
      remoteHookId: 'we_123',
    });
    pagarme.connect.mockResolvedValue({
      externalId: 'pagarme-1',
      name: 'Pagar.me',
      hookSecret: null,
      remoteHookId: null,
    });
    stripe.disconnect.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    stripe.connect.mockReset();
    pagarme.connect.mockReset();
    stripe.disconnect.mockReset();
    const where = { organizationId: { in: [ctx.a.id, ctx.b.id] } };
    await ctx.prisma.adOrder.deleteMany({ where });
    await ctx.prisma.adLead.deleteMany({ where });
    await ctx.prisma.adSalesSource.deleteMany({ where });
    await ctx.prisma.adLeadSource.deleteMany({ where });
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const connect = (
    userId = ctx.a.admin,
    body: Partial<{
      organizationId: string;
      gateway: AdSalesGateway;
      apiKey: string;
      hookSecret: string;
    }> = {}
  ) =>
    service.connect(userId, {
      organizationId: ctx.a.id,
      gateway: AdSalesGateway.STRIPE,
      apiKey: KEY,
      ...body,
    });

  it('lists the gateways with what each one needs', async () => {
    expect(await service.gateways(ctx.a.admin)).toEqual([
      {
        gateway: 'STRIPE',
        name: 'Stripe',
        fields: ['apiKey'],
        pastesUrl: false,
      },
      { gateway: 'PAGARME', name: 'Pagar.me', fields: [], pastesUrl: true },
    ]);
    await expect(service.gateways(ctx.a.user)).rejects.toBeInstanceOf(
      NotFoundException
    );
  });

  it('connect stores the secrets encrypted and returns none', async () => {
    const result = await connect();
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    const row = await ctx.prisma.adSalesSource.findFirstOrThrow({
      where: { organizationId: ctx.a.id },
    });
    expect(row.apiKey).not.toBe(KEY);
    expect(row.apiKey).toBe(await new FakeEncryption().encrypt(KEY));
    expect(row.hookSecret).not.toBe(SECRET);
    expect(row.hookSecret).toBe(await new FakeEncryption().encrypt(SECRET));

    // the provider got the decrypted input and the hook URL
    expect(stripe.connect).toHaveBeenCalledWith({
      apiKey: KEY,
      hookSecret: null,
      hookUrl: expect.stringContaining(`/ads-hooks/sales/${row.hookToken}`),
    });

    const json = JSON.stringify(result);
    expect(json).not.toContain(KEY);
    expect(json).not.toContain(SECRET);
    expect(json).not.toContain(row.hookToken);
    expect(json).not.toContain('apiKey');
    expect(json).not.toContain('hookSecret');
    expect(json).not.toContain('hookToken');
    expect(result.source).toMatchObject({
      id: row.id,
      organization: { id: ctx.a.id },
      gateway: 'STRIPE',
      name: 'Stripe',
      externalLabel: 'acct_12 … cdef',
      currency: 'USD',
      lastOrderAt: null,
      orders30: 0,
      matched30: 0,
      recent: { total: 0, tracked: 0 },
      hookUrl: null,
    });
    expect((await service.list(ctx.a.admin))[0]).not.toHaveProperty('apiKey');

    // the repository views carry no secret either, and a retired source has
    // no token to answer to
    const active = await ctx.sales.activeSource(ctx.a.id);
    expect(active).not.toHaveProperty('apiKey');
    expect(active).not.toHaveProperty('hookSecret');
    await service.disconnect(ctx.a.admin, row.id);
    expect(await ctx.sales.sourceByToken(row.hookToken)).toBeNull();
  });

  it('a second source is refused', async () => {
    expect((await connect()).ok).toBe(true);
    stripe.connect.mockClear();

    expect(await connect()).toEqual({
      ok: false,
      reason: 'ALREADY_CONNECTED',
    });
    expect(stripe.connect).not.toHaveBeenCalled();
    expect(
      await ctx.prisma.adSalesSource.count({
        where: { organizationId: ctx.a.id },
      })
    ).toBe(1);
  });

  it('a refused key is not stored', async () => {
    stripe.connect.mockRejectedValueOnce(
      new AdsSalesKeyError('NOT_RESTRICTED', 'Use a restricted key')
    );
    expect(await connect()).toEqual({
      ok: false,
      reason: 'NOT_RESTRICTED',
      message: 'Use a restricted key',
    });

    // anything else becomes KEY_REFUSED, without the provider's words
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation();
    stripe.connect.mockRejectedValueOnce(new Error(`boom ${KEY}`));
    expect(await connect()).toEqual({ ok: false, reason: 'KEY_REFUSED' });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(KEY);

    expect(
      await ctx.prisma.adSalesSource.count({
        where: { organizationId: ctx.a.id },
      })
    ).toBe(0);
  });

  it('the hook URL is shown only for gateways that paste it', async () => {
    process.env.NEXT_PUBLIC_BACKEND_URL = 'https://api.example.test';
    const result = await connect(ctx.a.admin, {
      gateway: AdSalesGateway.PAGARME,
      apiKey: undefined,
    });
    expect(result.ok).toBe(true);
    const row = await ctx.prisma.adSalesSource.findFirstOrThrow({
      where: { organizationId: ctx.a.id },
    });
    expect(row.hookToken).toHaveLength(32);
    const [view] = await service.list(ctx.a.admin);
    expect(view.hookUrl).toBe(
      `https://api.example.test/ads-hooks/sales/${row.hookToken}`
    );
    expect(JSON.stringify(view)).not.toContain('"hookToken"');

    await service.disconnect(ctx.a.admin, row.id);
    await connect();
    expect((await service.list(ctx.a.admin))[0].hookUrl).toBeNull();
  });

  it("another organization's source is 404", async () => {
    const sourceId = await ctx.seedSalesSource(ctx.b.id);
    const leadId = await ctx.seedLeadSource(ctx.b.id);

    await expect(
      service.disconnect(ctx.a.admin, sourceId)
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.orders(ctx.a.admin, sourceId, '30d')
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.disconnectLead(ctx.a.admin, leadId)
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      connect(ctx.a.admin, { organizationId: ctx.b.id })
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(connect(ctx.a.user)).rejects.toBeInstanceOf(NotFoundException);
    expect(await service.list(ctx.a.admin)).toEqual([]);
    expect(await ctx.sales.activeSource(ctx.b.id)).not.toBeNull();
  });

  it('disconnect keeps the orders', async () => {
    const sourceId = await ctx.seedSalesSource(ctx.a.id);
    await ctx.seedOrder(sourceId, {
      match: AdMatch.NO_TRACKING,
      paidAt: hours(2),
      amountCents: 4900,
    });

    expect(await service.disconnect(ctx.a.admin, sourceId)).toEqual({
      ok: true,
    });
    expect(stripe.disconnect).toHaveBeenCalledOnce();
    const row = await ctx.prisma.adSalesSource.findUniqueOrThrow({
      where: { id: sourceId },
    });
    expect(row.deletedAt).not.toBeNull();
    expect(row.apiKey).toBeNull();
    expect(row.hookSecret).toBeNull();
    expect(await service.list(ctx.a.admin)).toEqual([]);

    const view = await service.orders(ctx.a.admin, sourceId, '30d');
    expect(view.paid).toBe(1);
    expect(view.without).toBe(1);
  });

  it('a gateway that fails to disconnect still retires the source', async () => {
    const sourceId = await ctx.seedSalesSource(ctx.a.id);
    stripe.disconnect.mockRejectedValue(new Error(`down ${KEY}`));
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation();

    expect(await service.disconnect(ctx.a.admin, sourceId)).toEqual({
      ok: true,
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(KEY);
    expect(await ctx.sales.activeSource(ctx.a.id)).toBeNull();
  });

  it('orders without tracking lists the unmatched', async () => {
    const sourceId = await ctx.seedSalesSource(ctx.a.id);
    const campaign = await ctx.seedCampaign(ctx.a.id, { name: 'Summer sale' });
    await ctx.seedOrder(sourceId, {
      match: AdMatch.MATCHED,
      campaign,
      paidAt: hours(1),
      amountCents: 1000,
    });
    await ctx.seedOrder(sourceId, {
      match: AdMatch.NO_TRACKING,
      paidAt: hours(5),
      amountCents: 2000,
    });
    await ctx.seedOrder(sourceId, {
      match: AdMatch.VARIANT_MISSING,
      campaign,
      paidAt: hours(3),
      amountCents: 3000,
    });
    await ctx.seedOrder(sourceId, {
      match: AdMatch.OTHER_CURRENCY,
      paidAt: hours(9),
      amountCents: 4000,
    });
    // outside the range
    await ctx.seedOrder(sourceId, {
      match: AdMatch.NO_TRACKING,
      paidAt: new Date(now.getTime() - 90 * 86400000),
      amountCents: 500,
    });

    const view = await service.orders(ctx.a.admin, sourceId, '30d');
    expect(view).toMatchObject({
      source: {
        id: sourceId,
        gateway: 'STRIPE',
        organization: { id: ctx.a.id },
      },
      currency: 'USD',
      paid: 4,
      matched: 1,
      without: 3,
      notCreditedCents: 9000,
      variantMissing: 1,
    });
    expect(view.orders.map((o) => o.amountCents)).toEqual([3000, 2000, 4000]);
    expect(view.orders.map((o) => o.match)).toEqual([
      'VARIANT_MISSING',
      'NO_TRACKING',
      'OTHER_CURRENCY',
    ]);
    expect(view.orders[0].campaignName).toBe('Summer sale');
    expect(view.orders[1].campaignName).toBeNull();
    expect(JSON.stringify(view)).not.toContain('hookToken');
  });

  it('a lead source is created with its address', async () => {
    process.env.NEXT_PUBLIC_BACKEND_URL = 'https://api.example.test';
    const result = await service.connectLead(ctx.a.admin, {
      organizationId: ctx.a.id,
      name: 'Landing form',
    });
    expect(result.ok).toBe(true);
    const row = await ctx.prisma.adLeadSource.findFirstOrThrow({
      where: { organizationId: ctx.a.id },
    });
    expect(row.hookToken).toHaveLength(32);
    if (result.ok) {
      expect(result.source).toMatchObject({
        id: row.id,
        name: 'Landing form',
        organization: { id: ctx.a.id },
        lastLeadAt: null,
        leads30: 0,
        matched30: 0,
        hookUrl: `https://api.example.test/ads-hooks/leads/${row.hookToken}`,
      });
      expect(JSON.stringify(result)).not.toContain('"hookToken"');
    }

    expect(
      await service.connectLead(ctx.a.admin, {
        organizationId: ctx.a.id,
        name: 'Another',
      })
    ).toEqual({ ok: false, reason: 'ALREADY_CONNECTED' });
    expect(await service.listLeads(ctx.a.admin)).toHaveLength(1);

    expect(await service.disconnectLead(ctx.a.admin, row.id)).toEqual({
      ok: true,
    });
    expect(await service.listLeads(ctx.a.admin)).toEqual([]);
    expect(await ctx.sales.leadSourceByToken(row.hookToken)).toBeNull();
  });
});
