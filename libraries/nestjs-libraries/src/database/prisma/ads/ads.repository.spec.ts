import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AdAuthor, AdCampaignStatus, AdPlatform } from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdDraftInput } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';

describe('AdsRepository', () => {
  let ctx: AdsOrgs;
  let image1: string;
  let image2: string;
  let video1: string;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    image1 = await ctx.seedMedia(ctx.a.id, 'image');
    image2 = await ctx.seedMedia(ctx.a.id, 'image');
    video1 = await ctx.seedMedia(ctx.a.id, 'video');
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const draft = (overrides: Partial<AdDraftInput> = {}): AdDraftInput => ({
    name: 'Launch',
    objective: null,
    landingUrl: 'https://example.com',
    platforms: [AdPlatform.META],
    audience: { ageMin: 18, ageMax: 40, interests: [{ label: 'Running' }] },
    dailyBudgetCents: 1500,
    copies: [
      { name: 'Short', text: 'One', author: AdAuthor.HUMAN },
      { name: 'Long', text: 'Two', author: AdAuthor.HUMAN },
      { name: 'Mid', text: 'Three', author: AdAuthor.HUMAN },
    ],
    assets: [{ mediaId: image1 }, { mediaId: video1 }],
    ...overrides,
  });

  it('adminOrgs excludes USER and disabled memberships', async () => {
    expect(await ctx.repository.adminOrgs(ctx.a.admin)).toEqual([
      {
        id: ctx.a.id,
        name: expect.any(String),
        adsCurrency: 'USD',
        adsMonthlyLimitCents: null,
        adsWarnPercent: 80,
      },
    ]);
    expect(await ctx.repository.adminOrgs(ctx.a.user)).toEqual([]);
    expect(await ctx.repository.adminOrgs(ctx.a.disabledAdmin)).toEqual([]);
  });

  it('create writes copies and assets in order and a uc_ tracking key', async () => {
    const { id } = await ctx.repository.create(ctx.a.id, ctx.a.admin, draft());

    const row = await ctx.repository.findOne([ctx.a.id], id);
    expect(row?.trackingKey).toMatch(/^uc_[0-9a-f]{6}$/);
    expect(row).toMatchObject({
      status: AdCampaignStatus.DRAFT,
      createdBy: { id: ctx.a.admin },
      organization: { id: ctx.a.id, adsCurrency: 'USD' },
    });
    expect(row?.copies.map(({ name, position }) => [name, position])).toEqual([
      ['Short', 0],
      ['Long', 1],
      ['Mid', 2],
    ]);
    expect(
      row?.assets.map(({ mediaId, position, kind, label }) => [
        mediaId,
        position,
        kind,
        label,
      ])
    ).toEqual([
      [image1, 0, 'IMAGE', 'Image A'],
      [video1, 1, 'VIDEO', 'Video B'],
    ]);
    expect(row?.assets[0].media).toMatchObject({ id: image1 });
  });

  it('replaceDraft soft-deletes a removed copy', async () => {
    const { id } = await ctx.repository.create(ctx.a.id, ctx.a.admin, draft());
    const before = await ctx.repository.findOne([ctx.a.id], id);
    const [first, , third] = before!.copies;

    await ctx.repository.replaceDraft(
      id,
      draft({
        name: 'Renamed',
        copies: [
          { id: third.id, name: 'Mid', text: 'Three!', author: AdAuthor.HUMAN },
          { id: first.id, name: 'Short', text: 'One', author: AdAuthor.HUMAN },
        ],
        assets: [{ mediaId: image2 }],
      })
    );

    const after = await ctx.repository.findOne([ctx.a.id], id);
    expect(after?.name).toBe('Renamed');
    expect(
      after?.copies.map(({ id, text, position }) => [id, text, position])
    ).toEqual([
      [third.id, 'Three!', 0],
      [first.id, 'One', 1],
    ]);
    expect(after?.assets.map(({ mediaId }) => mediaId)).toEqual([image2]);

    const removed = await ctx.prisma.adCopy.findMany({
      where: { adCampaignId: id, deletedAt: { not: null } },
    });
    expect(removed).toHaveLength(1);
    expect(removed[0].name).toBe('Long');
  });

  it("findOne returns null for another org's campaign id", async () => {
    const id = await ctx.seedCampaign(ctx.b.id);

    expect(await ctx.repository.findOne([ctx.a.id], id)).toBeNull();
    expect(await ctx.repository.findOne([ctx.b.id], id)).not.toBeNull();
  });

  it('transition returns false when the status already changed', async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.AWAITING_APPROVAL,
    });

    expect(
      await ctx.repository.transition(id, [AdCampaignStatus.AWAITING_APPROVAL], {
        status: AdCampaignStatus.APPROVED,
      })
    ).toBe(true);
    expect(
      await ctx.repository.transition(id, [AdCampaignStatus.AWAITING_APPROVAL], {
        status: AdCampaignStatus.DRAFT,
      })
    ).toBe(false);
    expect((await ctx.repository.findOne([ctx.a.id], id))?.status).toBe(
      AdCampaignStatus.APPROVED
    );
  });

  it('createVariants makes copies x assets codes v-01..v-06 for 3 x 2', async () => {
    const { id } = await ctx.repository.create(ctx.a.id, ctx.a.admin, draft());

    await ctx.repository.createVariants(id, 1);
    // a second call finds nothing new
    await ctx.repository.createVariants(id, 1);

    const row = await ctx.repository.findOne([ctx.a.id], id);
    expect(row?.variants.map(({ code }) => code)).toEqual([
      'v-01',
      'v-02',
      'v-03',
      'v-04',
      'v-05',
      'v-06',
    ]);
    const [v1, v2] = row!.variants;
    expect(v1.copyId).toBe(row!.copies[0].id);
    expect(v1.assetId).toBe(row!.assets[0].id);
    expect(v2.copyId).toBe(row!.copies[0].id);
    expect(v2.assetId).toBe(row!.assets[1].id);
  });

  it('createVariants after adding a copy continues at v-07 and skips disabled ones', async () => {
    const { id } = await ctx.repository.create(ctx.a.id, ctx.a.admin, draft());
    await ctx.repository.createVariants(id, 1);

    const row = await ctx.repository.findOne([ctx.a.id], id);
    const copies = row!.copies.map(({ id, name, text, author }) => ({
      id,
      name,
      text,
      author,
    }));
    await ctx.repository.replaceDraft(
      id,
      draft({
        copies: [
          ...copies,
          { name: 'New', text: 'Four', author: AdAuthor.HUMAN },
          { name: 'Off', text: 'Five', author: AdAuthor.HUMAN },
        ],
        assets: row!.assets.map(({ id, mediaId }) => ({ id, mediaId })),
      })
    );
    const added = (await ctx.repository.findOne([ctx.a.id], id))!.copies.slice(3);
    await ctx.repository.setToggles(
      id,
      [{ id: added[1].id, enabled: false }],
      []
    );

    await ctx.repository.createVariants(id, 1);

    const after = await ctx.repository.findOne([ctx.a.id], id);
    expect(after?.variants).toHaveLength(8);
    expect(after?.variants.slice(6).map(({ code }) => code)).toEqual([
      'v-07',
      'v-08',
    ]);
    expect(after?.variants.slice(6).map(({ copyId }) => copyId)).toEqual([
      added[0].id,
      added[0].id,
    ]);
  });

  it('committedDailyCents sums APPROVED only', async () => {
    const approved = await ctx.seedCampaign(ctx.b.id, {
      status: AdCampaignStatus.APPROVED,
      dailyBudgetCents: 700,
    });
    await ctx.seedCampaign(ctx.b.id, {
      status: AdCampaignStatus.APPROVED,
      dailyBudgetCents: 300,
    });
    await ctx.seedCampaign(ctx.b.id, {
      status: AdCampaignStatus.DRAFT,
      dailyBudgetCents: 9000,
    });
    await ctx.seedCampaign(ctx.b.id, {
      status: AdCampaignStatus.APPROVED,
      dailyBudgetCents: 5000,
      deletedAt: new Date(),
    });

    expect(
      await ctx.repository.committedDailyCents([ctx.b.id, 'no-campaigns'])
    ).toEqual({ [ctx.b.id]: 1000, 'no-campaigns': 0 });
    expect(
      await ctx.repository.committedDailyCents([ctx.b.id], approved)
    ).toEqual({ [ctx.b.id]: 300 });
  });
});
