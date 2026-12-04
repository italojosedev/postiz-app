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
  const extraOrgs: string[] = [];

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    image1 = await ctx.seedMedia(ctx.a.id, 'image');
    image2 = await ctx.seedMedia(ctx.a.id, 'image');
    video1 = await ctx.seedMedia(ctx.a.id, 'video');
  });

  afterAll(async () => {
    await ctx.prisma.adCampaign.deleteMany({
      where: { organizationId: { in: extraOrgs } },
    });
    await ctx.prisma.organization.deleteMany({
      where: { id: { in: extraOrgs } },
    });
    await ctx.cleanup();
  });

  // An organization of its own, so counts are not mixed with other tests
  const newOrg = async () => {
    const { id } = await ctx.prisma.organization.create({
      data: { name: 'Ads extra fixture' },
      select: { id: true },
    });
    extraOrgs.push(id);

    return id;
  };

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

  it('create sets authorId to the user for HUMAN copies', async () => {
    const { id } = await ctx.repository.create(
      ctx.a.id,
      ctx.a.admin,
      draft({
        copies: [
          { name: 'H', text: 'h', author: AdAuthor.HUMAN },
          { name: 'A', text: 'a', author: AdAuthor.AI, originalAiText: 'a' },
        ],
      })
    );

    const row = await ctx.repository.findOne([ctx.a.id], id);
    expect(
      row?.copies.map(({ author, authorId, originalAiText }) => [
        author,
        authorId,
        originalAiText,
      ])
    ).toEqual([
      ['HUMAN', ctx.a.admin, null],
      ['AI', null, 'a'],
    ]);
  });

  it('create rejects a media id of another organization', async () => {
    const foreign = await ctx.seedMedia(ctx.b.id, 'image');

    await expect(
      ctx.repository.create(
        ctx.a.id,
        ctx.a.admin,
        draft({ assets: [{ mediaId: foreign }] })
      )
    ).rejects.toThrow('Media not found');
  });

  it("replaceDraft gives a new copy the user as authorId and keeps an existing copy's author", async () => {
    const { id } = await ctx.repository.create(
      ctx.a.id,
      ctx.a.admin,
      draft({
        copies: [
          { name: 'AI', text: 'x', author: AdAuthor.AI, originalAiText: 'x' },
        ],
      })
    );
    const [existing] = (await ctx.repository.findOne([ctx.a.id], id))!.copies;

    await ctx.repository.replaceDraft(
      id,
      ctx.a.user,
      draft({
        copies: [
          {
            id: existing.id,
            name: 'AI',
            text: 'edited',
            author: AdAuthor.HUMAN,
            originalAiText: 'other',
          },
          { name: 'New', text: 'n', author: AdAuthor.HUMAN },
        ],
      })
    );

    const copies = (await ctx.repository.findOne([ctx.a.id], id))!.copies;
    expect(
      copies.map(({ text, author, authorId, originalAiText }) => [
        text,
        author,
        authorId,
        originalAiText,
      ])
    ).toEqual([
      ['edited', 'AI', null, 'x'],
      ['n', 'HUMAN', ctx.a.user, null],
    ]);
  });

  it('replaceDraft soft-deletes a removed copy', async () => {
    const { id } = await ctx.repository.create(ctx.a.id, ctx.a.admin, draft());
    const before = await ctx.repository.findOne([ctx.a.id], id);
    const [first, , third] = before!.copies;

    await ctx.repository.replaceDraft(
      id,
      ctx.a.admin,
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
      await ctx.repository.transition(
        id,
        [AdCampaignStatus.AWAITING_APPROVAL],
        {
          status: AdCampaignStatus.APPROVED,
        }
      )
    ).toBe(true);
    expect(
      await ctx.repository.transition(
        id,
        [AdCampaignStatus.AWAITING_APPROVAL],
        {
          status: AdCampaignStatus.DRAFT,
        }
      )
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
      ctx.a.admin,
      draft({
        copies: [
          ...copies,
          { name: 'New', text: 'Four', author: AdAuthor.HUMAN },
          { name: 'Off', text: 'Five', author: AdAuthor.HUMAN },
        ],
        assets: row!.assets.map(({ id, mediaId }) => ({ id, mediaId })),
      })
    );
    const added = (await ctx.repository.findOne([ctx.a.id], id))!.copies.slice(
      3
    );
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

  it('hasLiveCampaign is true for APPROVED, ACTIVE and PAUSED and false for DRAFT/ENDED', async () => {
    const check = async (statuses: AdCampaignStatus[]) => {
      const orgId = await newOrg();
      for (const status of statuses) {
        await ctx.seedCampaign(orgId, { status });
      }

      return ctx.repository.hasLiveCampaign(orgId);
    };

    expect(await check([AdCampaignStatus.DRAFT, AdCampaignStatus.ENDED])).toBe(
      false
    );
    expect(await check([AdCampaignStatus.APPROVED])).toBe(true);
    expect(await check([AdCampaignStatus.ACTIVE])).toBe(true);
    expect(await check([AdCampaignStatus.PAUSED])).toBe(true);
  });

  it('saveLimits writes limit, warn percent and currency per org', async () => {
    await ctx.repository.saveLimits([
      { orgId: ctx.a.id, limitCents: 50000, warnPercent: 70, currency: 'BRL' },
      { orgId: ctx.b.id, limitCents: null, warnPercent: 90, currency: 'USD' },
    ]);

    expect(await ctx.repository.adminOrgs(ctx.a.admin)).toMatchObject([
      { adsMonthlyLimitCents: 50000, adsWarnPercent: 70, adsCurrency: 'BRL' },
    ]);
    expect(await ctx.repository.adminOrgs(ctx.b.admin)).toMatchObject([
      { adsMonthlyLimitCents: null, adsWarnPercent: 90, adsCurrency: 'USD' },
    ]);
  });

  it('applyPending promotes the pending budget and clears pending flags', async () => {
    const { id } = await ctx.repository.create(ctx.a.id, ctx.a.admin, draft());
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: { pendingDailyBudgetCents: 4000 },
    });
    await ctx.prisma.adCopy.updateMany({
      where: { adCampaignId: id },
      data: { pending: true },
    });
    await ctx.prisma.adAsset.updateMany({
      where: { adCampaignId: id },
      data: { pending: true },
    });

    await ctx.repository.applyPending(id);

    const row = await ctx.repository.findOne([ctx.a.id], id);
    expect(row).toMatchObject({
      dailyBudgetCents: 4000,
      pendingDailyBudgetCents: null,
    });
    expect(row?.copies).toHaveLength(3);
    expect(row?.copies.every(({ pending }) => !pending)).toBe(true);
    expect(row?.assets.every(({ pending }) => !pending)).toBe(true);
  });

  it('discardPending soft-deletes pending copies/assets and clears the pending budget', async () => {
    const { id } = await ctx.repository.create(ctx.a.id, ctx.a.admin, draft());
    const before = await ctx.repository.findOne([ctx.a.id], id);
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: { pendingDailyBudgetCents: 4000 },
    });
    await ctx.prisma.adCopy.update({
      where: { id: before!.copies[2].id },
      data: { pending: true },
    });
    await ctx.prisma.adAsset.update({
      where: { id: before!.assets[1].id },
      data: { pending: true },
    });

    await ctx.repository.discardPending(id);

    const row = await ctx.repository.findOne([ctx.a.id], id);
    expect(row).toMatchObject({
      dailyBudgetCents: 1500,
      pendingDailyBudgetCents: null,
    });
    expect(row?.copies).toHaveLength(2);
    expect(row?.assets).toHaveLength(1);
  });

  it("orgMedia returns only the org's non-deleted media", async () => {
    const gone = await ctx.seedMedia(ctx.a.id, 'image');
    await ctx.prisma.media.update({
      where: { id: gone },
      data: { deletedAt: new Date() },
    });
    const foreign = await ctx.seedMedia(ctx.b.id, 'image');

    const rows = await ctx.repository.orgMedia(ctx.a.id, [
      image1,
      gone,
      foreign,
    ]);
    expect(rows.map(({ id }) => id)).toEqual([image1]);
    expect(rows[0]).toMatchObject({ type: 'image', thumbnail: null });
  });

  it('countByStatus and countByAuthor zero-fill and count per org set', async () => {
    const orgId = await newOrg();
    await ctx.seedCampaign(orgId, { status: AdCampaignStatus.DRAFT });
    await ctx.seedCampaign(orgId, {
      status: AdCampaignStatus.DRAFT,
      createdByAi: true,
    });
    await ctx.seedCampaign(orgId, { status: AdCampaignStatus.PAUSED });
    await ctx.seedCampaign(orgId, {
      status: AdCampaignStatus.PAUSED,
      deletedAt: new Date(),
    });

    const all = await ctx.repository.countByStatus([orgId]);
    expect(all).toMatchObject({ DRAFT: 2, PAUSED: 1, APPROVED: 0, ENDED: 0 });
    expect(Object.keys(all)).toHaveLength(8);
    expect(await ctx.repository.countByStatus([orgId], 'AI')).toMatchObject({
      DRAFT: 1,
      PAUSED: 0,
    });
    expect(await ctx.repository.countByAuthor([orgId])).toEqual({
      AI: 1,
      HUMAN: 2,
    });
    expect(await ctx.repository.countByAuthor([])).toEqual({ AI: 0, HUMAN: 0 });
  });

  it('findMany filters by status and madeBy', async () => {
    const orgId = await newOrg();
    const human = await ctx.seedCampaign(orgId, {
      status: AdCampaignStatus.DRAFT,
    });
    const ai = await ctx.seedCampaign(orgId, {
      status: AdCampaignStatus.DRAFT,
      createdByAi: true,
    });
    const paused = await ctx.seedCampaign(orgId, {
      status: AdCampaignStatus.PAUSED,
    });

    const ids = async (filter: Parameters<typeof ctx.repository.findMany>[1]) =>
      (await ctx.repository.findMany([orgId], filter))
        .map(({ id }) => id)
        .sort();

    expect(await ids({})).toEqual([human, ai, paused].sort());
    expect(await ids({ statuses: [AdCampaignStatus.DRAFT] })).toEqual(
      [human, ai].sort()
    );
    expect(await ids({ madeBy: 'AI' })).toEqual([ai]);
    expect(
      await ids({ statuses: [AdCampaignStatus.DRAFT], madeBy: 'HUMAN' })
    ).toEqual([human]);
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
