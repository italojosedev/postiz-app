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
import { Logger } from '@nestjs/common';
import {
  AdAssetKind,
  AdAuthor,
  AdMatch,
  AdPlatform,
  AdSalesGateway,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsOrdersService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.orders.service';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import { AdsSalesProviderManager } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.manager';
import {
  AdsGatewayEvent,
  AdsHookRequest,
  AdsPaidOrder,
} from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

// One stub gateway: each test says what it trusts and what it reads
const gateway = {
  gateway: AdSalesGateway.STRIPE,
  name: 'Stub gateway',
  fields: [],
  pastesUrl: false,
  connect: vi.fn(),
  disconnect: vi.fn(),
  verify: vi.fn(),
  events: vi.fn(),
};
const salesManager = {
  get: () => gateway,
} as unknown as AdsSalesProviderManager;

// A platform that tracks variants and one that does not
const adsManager = {
  list: () => [
    { platform: AdPlatform.META, utmSource: 'meta', variantTracked: true },
    {
      platform: AdPlatform.GOOGLE_ADS,
      utmSource: 'google',
      variantTracked: false,
    },
  ],
} as unknown as AdsProviderManager;

const paidAt = new Date(Date.UTC(2031, 4, 10, 12, 0, 0));

const request = (overrides: Partial<AdsHookRequest> = {}): AdsHookRequest => ({
  rawBody: Buffer.from('{}'),
  body: {},
  headers: {},
  query: {},
  ...overrides,
});

describe('AdsOrdersService', () => {
  let ctx: AdsOrgs;
  let service: AdsOrdersService;

  const salesToken = async (sourceId: string) =>
    (
      await ctx.prisma.adSalesSource.findUniqueOrThrow({
        where: { id: sourceId },
        select: { hookToken: true },
      })
    ).hookToken;
  const leadToken = async (sourceId: string) =>
    (
      await ctx.prisma.adLeadSource.findUniqueOrThrow({
        where: { id: sourceId },
        select: { hookToken: true },
      })
    ).hookToken;
  const orders = (sourceId: string) =>
    ctx.prisma.adOrder.findMany({ where: { salesSourceId: sourceId } });
  const leads = (sourceId: string) =>
    ctx.prisma.adLead.findMany({ where: { leadSourceId: sourceId } });

  // A campaign with the variant v-01
  const campaign = async (orgId: string) => {
    const id = await ctx.seedCampaign(orgId);
    const copy = await ctx.prisma.adCopy.create({
      data: {
        adCampaignId: id,
        position: 0,
        name: 'Short and direct',
        text: 'Buy now',
        author: AdAuthor.HUMAN,
      },
    });
    const asset = await ctx.prisma.adAsset.create({
      data: {
        adCampaignId: id,
        position: 0,
        label: 'Beach photo',
        mediaId: await ctx.seedMedia(orgId, 'image'),
        kind: AdAssetKind.IMAGE,
      },
    });
    await ctx.prisma.adVariant.create({
      data: {
        adCampaignId: id,
        version: 1,
        code: 'v-01',
        copyId: copy.id,
        assetId: asset.id,
      },
    });
    const { trackingKey } = await ctx.prisma.adCampaign.findUniqueOrThrow({
      where: { id },
      select: { trackingKey: true },
    });

    return { id, trackingKey };
  };

  const paid = (overrides: Partial<AdsPaidOrder> = {}): AdsPaidOrder => ({
    externalId: `pi_${makeId(10)}`,
    paidAt,
    amountCents: 4900,
    currency: 'USD',
    refundedCents: 0,
    utm: { source: null, campaign: null, content: null },
    referrer: null,
    ...overrides,
  });

  // The gateway sends these events to a new source of organization A
  const sell = async (...events: AdsGatewayEvent[]) => {
    const source = await ctx.seedSalesSource(ctx.a.id);
    gateway.events.mockResolvedValue(events);
    const received = await service.receiveSales(
      await salesToken(source),
      request()
    );

    return { source, received };
  };

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    service = new AdsOrdersService(
      ctx.sales,
      ctx.repository,
      adsManager,
      salesManager,
      new EncryptionService()
    );
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  beforeEach(() => {
    gateway.verify.mockReset().mockReturnValue(true);
    gateway.events.mockReset().mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('orders', () => {
    it('a matched order credits the variant', async () => {
      const { id, trackingKey } = await campaign(ctx.a.id);
      const { source, received } = await sell({
        kind: 'PAID',
        order: paid({
          utm: { source: 'meta', campaign: trackingKey, content: 'v-01' },
        }),
      });

      expect(received).toBe(true);
      const rows = await orders(source);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        match: AdMatch.MATCHED,
        adCampaignId: id,
        platform: AdPlatform.META,
        variantCode: 'v-01',
        amountCents: 4900,
        paidAt,
      });
      const { lastOrderAt } = await ctx.prisma.adSalesSource.findUniqueOrThrow({
        where: { id: source },
        select: { lastOrderAt: true },
      });
      expect(lastOrderAt).toEqual(paidAt);
    });

    it('a platform without variants credits the campaign', async () => {
      const { id, trackingKey } = await campaign(ctx.a.id);
      const { source } = await sell({
        kind: 'PAID',
        order: paid({
          utm: { source: 'google', campaign: trackingKey, content: null },
        }),
      });

      const [row] = await orders(source);
      expect(row).toMatchObject({
        match: AdMatch.MATCHED,
        adCampaignId: id,
        platform: AdPlatform.GOOGLE_ADS,
        variantCode: '',
      });
    });

    it('no tracking fields is NO_TRACKING', async () => {
      await campaign(ctx.a.id);
      const { source } = await sell({ kind: 'PAID', order: paid() });

      const [row] = await orders(source);
      expect(row).toMatchObject({
        match: AdMatch.NO_TRACKING,
        adCampaignId: null,
        platform: null,
        variantCode: null,
      });
    });

    it('an unknown variant is VARIANT_MISSING', async () => {
      const { id, trackingKey } = await campaign(ctx.a.id);
      const { source } = await sell(
        {
          kind: 'PAID',
          order: paid({
            utm: { source: 'meta', campaign: trackingKey, content: 'v-99' },
          }),
        },
        // no known platform: the variant rule applies
        {
          kind: 'PAID',
          order: paid({
            utm: { source: 'newsletter', campaign: trackingKey, content: null },
          }),
        }
      );

      const rows = await orders(source);
      expect(rows).toHaveLength(2);
      const meta = rows.find((row) => row.utmSource === 'meta');
      expect(meta).toMatchObject({
        match: AdMatch.VARIANT_MISSING,
        adCampaignId: id,
        platform: AdPlatform.META,
        variantCode: null,
      });
      const unknown = rows.find((row) => row.utmSource === 'newsletter');
      expect(unknown).toMatchObject({
        match: AdMatch.VARIANT_MISSING,
        adCampaignId: id,
        platform: null,
        variantCode: null,
      });
    });

    it("another organization's campaign is not credited", async () => {
      const other = await campaign(ctx.b.id);
      const deleted = await ctx.seedCampaign(ctx.a.id, {
        deletedAt: new Date(),
      });
      const { trackingKey: deletedKey } =
        await ctx.prisma.adCampaign.findUniqueOrThrow({
          where: { id: deleted },
          select: { trackingKey: true },
        });
      const { source } = await sell(
        {
          kind: 'PAID',
          order: paid({
            utm: {
              source: 'meta',
              campaign: other.trackingKey,
              content: 'v-01',
            },
          }),
        },
        {
          kind: 'PAID',
          order: paid({
            utm: { source: 'meta', campaign: deletedKey, content: 'v-01' },
          }),
        }
      );

      const rows = await orders(source);
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row).toMatchObject({
          match: AdMatch.NOT_FROM_POSTIZ,
          adCampaignId: null,
          variantCode: null,
        });
      }
    });

    it('another currency is OTHER_CURRENCY', async () => {
      const { trackingKey } = await campaign(ctx.a.id);
      const { source } = await sell({
        kind: 'PAID',
        order: paid({
          currency: 'BRL',
          utm: { source: 'meta', campaign: trackingKey, content: 'v-01' },
        }),
      });

      const [row] = await orders(source);
      expect(row).toMatchObject({
        match: AdMatch.OTHER_CURRENCY,
        adCampaignId: null,
        currency: 'BRL',
      });
    });

    it('a redelivered order counts once', async () => {
      const { id, trackingKey } = await campaign(ctx.a.id);
      const order = paid({
        utm: { source: 'meta', campaign: trackingKey, content: 'v-01' },
      });
      // two events for one payment in one delivery, then a retry
      const { source } = await sell(
        { kind: 'PAID', order },
        { kind: 'PAID', order }
      );
      expect(
        await service.receiveSales(await salesToken(source), request())
      ).toBe(true);

      expect(await orders(source)).toHaveLength(1);
      const confirmed = await ctx.sales.confirmed(
        [id],
        new Date(paidAt.getTime() - 1000),
        new Date(paidAt.getTime() + 1000)
      );
      expect(confirmed[id]).toEqual({ purchases: 1, revenueCents: 4900 });
    });

    it('a refund lowers the order it belongs to', async () => {
      const order = paid();
      const { source } = await sell(
        { kind: 'PAID', order },
        { kind: 'REFUNDED', externalId: order.externalId, refundedCents: 900 }
      );

      const [row] = await orders(source);
      expect(row.refundedCents).toBe(900);
    });

    it('a refund for an unknown order is ignored', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn');
      const { source, received } = await sell({
        kind: 'REFUNDED',
        externalId: 'ch_never_received',
        refundedCents: 4900,
      });

      expect(received).toBe(true);
      expect(await orders(source)).toHaveLength(0);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(source));
    });

    it('a paid order with an invalid date is skipped', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn');
      const good = paid();
      const { source, received } = await sell(
        { kind: 'PAID', order: paid({ paidAt: new Date('not a date') }) },
        { kind: 'PAID', order: good }
      );

      expect(received).toBe(true);
      const rows = await orders(source);
      expect(rows).toHaveLength(1);
      expect(rows[0].externalId).toBe(good.externalId);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(source));
    });

    it('a paid order with an unreadable currency is skipped', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn');
      const good = paid({ currency: 'brl' });
      const { source, received } = await sell(
        { kind: 'PAID', order: paid({ currency: '' }) },
        { kind: 'PAID', order: paid({ currency: 'US DOLLAR' }) },
        { kind: 'PAID', order: paid({ currency: 'R$' }) },
        { kind: 'PAID', order: good }
      );

      expect(received).toBe(true);
      const rows = await orders(source);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        externalId: good.externalId,
        currency: 'BRL',
      });
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          `${source}: a paid order without a readable currency`
        )
      );
    });
  });

  describe('trust', () => {
    it('a bad signature stores nothing', async () => {
      gateway.verify.mockReturnValue(false);
      const { source, received } = await sell({
        kind: 'PAID',
        order: paid(),
      });

      expect(received).toBe(false);
      expect(gateway.events).not.toHaveBeenCalled();
      expect(await orders(source)).toHaveLength(0);
    });

    it('the gateway gets the decrypted secret and key', async () => {
      const encryption = new EncryptionService();
      const source = await ctx.seedSalesSource(ctx.a.id);
      await ctx.prisma.adSalesSource.update({
        where: { id: source },
        data: {
          apiKey: await encryption.encrypt('rk_test_plain'),
          hookSecret: await encryption.encrypt('whsec_plain'),
        },
      });
      const sent = request({ headers: { 'stripe-signature': 't=1,v1=x' } });

      await service.receiveSales(await salesToken(source), sent);

      expect(gateway.verify).toHaveBeenCalledWith(sent, 'whsec_plain');
      expect(gateway.events).toHaveBeenCalledWith(sent, 'rk_test_plain');
    });

    it('an unknown token stores nothing', async () => {
      const deleted = await ctx.seedSalesSource(ctx.a.id, { deleted: true });
      gateway.events.mockResolvedValue([{ kind: 'PAID', order: paid() }]);

      expect(await service.receiveSales(makeId(32), request())).toBe(false);
      expect(
        await service.receiveSales(await salesToken(deleted), request())
      ).toBe(false);
      expect(gateway.verify).not.toHaveBeenCalled();
      expect(await orders(deleted)).toHaveLength(0);
    });

    it('a provider that throws is not received', async () => {
      const error = vi.spyOn(Logger.prototype, 'error');
      const source = await ctx.seedSalesSource(ctx.a.id);
      const token = await salesToken(source);
      gateway.events.mockRejectedValue(new Error('payment not found'));

      expect(await service.receiveSales(token, request())).toBe(false);

      gateway.verify.mockImplementation(() => {
        throw new Error('bad header');
      });
      expect(await service.receiveSales(token, request())).toBe(false);

      expect(await orders(source)).toHaveLength(0);
      expect(error).toHaveBeenCalledWith(expect.stringContaining(source));
      for (const [message] of error.mock.calls) {
        expect(String(message)).not.toContain(token);
      }
    });
  });

  describe('leads', () => {
    const customer = {
      email: 'ana.souza@example.com',
      name: 'Ana Souza',
      phone: '+55 11 99999-0000',
    };

    it('a lead keeps only its fields', async () => {
      const { id, trackingKey } = await campaign(ctx.a.id);
      const fields = (leadId: string) => ({
        lead_id: leadId,
        created_at: '2031-05-10T12:00:00.000Z',
        utm_source: 'meta',
        utm_campaign: trackingKey,
        utm_content: 'v-01',
        ...customer,
      });
      const sources = {
        json: await ctx.seedLeadSource(ctx.a.id),
        form: await ctx.seedLeadSource(ctx.a.id),
        query: await ctx.seedLeadSource(ctx.a.id),
      };

      // a JSON body
      expect(
        await service.receiveLead(
          await leadToken(sources.json),
          request({ body: fields('lead-json') })
        )
      ).toBe(true);
      // a form body, parsed into an object of strings
      expect(
        await service.receiveLead(
          await leadToken(sources.form),
          request({
            body: Object.fromEntries(
              new URLSearchParams(fields('lead-form')).entries()
            ),
          })
        )
      ).toBe(true);
      // query parameters, no body
      expect(
        await service.receiveLead(
          await leadToken(sources.query),
          request({ rawBody: undefined, query: fields('lead-query') })
        )
      ).toBe(true);

      for (const [kind, source] of Object.entries(sources)) {
        const rows = await leads(source);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          leadId: `lead-${kind}`,
          createdAt: paidAt,
          utmSource: 'meta',
          utmCampaign: trackingKey,
          utmContent: 'v-01',
          match: AdMatch.MATCHED,
          adCampaignId: id,
          platform: AdPlatform.META,
          variantCode: 'v-01',
        });
        const stored = JSON.stringify(rows[0]);
        for (const value of Object.values(customer)) {
          expect(stored).not.toContain(value);
        }
        const { lastLeadAt } = await ctx.prisma.adLeadSource.findUniqueOrThrow({
          where: { id: source },
          select: { lastLeadAt: true },
        });
        expect(lastLeadAt).not.toBeNull();
      }
    });

    it('a lead without lead_id is not received', async () => {
      const source = await ctx.seedLeadSource(ctx.a.id);
      const token = await leadToken(source);

      expect(
        await service.receiveLead(
          token,
          request({ body: { utm_campaign: 'uc_x', ...customer } })
        )
      ).toBe(false);
      expect(
        await service.receiveLead(token, request({ body: { lead_id: '   ' } }))
      ).toBe(false);
      expect(
        await service.receiveLead(
          token,
          request({ body: { lead_id: 'x'.repeat(201) } })
        )
      ).toBe(false);
      expect(await leads(source)).toHaveLength(0);
    });

    it('a lead is stored once', async () => {
      const source = await ctx.seedLeadSource(ctx.a.id);
      const token = await leadToken(source);
      const sent = request({ body: { lead_id: 'crm-42' } });

      expect(await service.receiveLead(token, sent)).toBe(true);
      expect(await service.receiveLead(token, sent)).toBe(true);

      const rows = await leads(source);
      expect(rows).toHaveLength(1);
      expect(rows[0].match).toBe(AdMatch.NO_TRACKING);
    });

    it('a lead with an unreadable created_at counts from when it arrived', async () => {
      const source = await ctx.seedLeadSource(ctx.a.id);
      const before = new Date();

      expect(
        await service.receiveLead(
          await leadToken(source),
          request({ body: { lead_id: 'crm-7', created_at: 'yesterday' } })
        )
      ).toBe(true);

      const [row] = await leads(source);
      expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
      expect(row.createdAt.getTime()).toBeLessThanOrEqual(Date.now());
    });

    it('a lead skips the currency step', async () => {
      const { trackingKey } = await campaign(ctx.a.id);
      const source = await ctx.seedLeadSource(ctx.a.id);

      await service.receiveLead(
        await leadToken(source),
        request({
          query: {
            lead_id: 'crm-9',
            utm_source: 'google',
            utm_campaign: trackingKey,
          },
        })
      );

      const [row] = await leads(source);
      expect(row).toMatchObject({
        match: AdMatch.MATCHED,
        platform: AdPlatform.GOOGLE_ADS,
        variantCode: '',
      });
    });

    it('an unknown or disconnected lead token stores nothing', async () => {
      const deleted = await ctx.seedLeadSource(ctx.a.id, { deleted: true });

      expect(
        await service.receiveLead(
          makeId(32),
          request({ body: { lead_id: 'crm-1' } })
        )
      ).toBe(false);
      expect(
        await service.receiveLead(
          await leadToken(deleted),
          request({ body: { lead_id: 'crm-1' } })
        )
      ).toBe(false);
      expect(await leads(deleted)).toHaveLength(0);
    });
  });
});
