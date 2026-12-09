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
import {
  AdCampaignStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import {
  AdCampaignView,
  AdsService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import {
  AdDraftDto,
  AdRunningEditDto,
} from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

describe('AdsService running edit', () => {
  let ctx: AdsOrgs;
  let service: AdsService;
  let imageA1: string;
  let imageA2: string;
  let imageB: string;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    service = new AdsService(
      ctx.repository,
      {} as MediaService,
      { request: async () => undefined } as unknown as AdsSyncService,
      ctx.metrics,
      ctx.sales
    );
    imageA1 = await ctx.seedMedia(ctx.a.id, 'image');
    imageA2 = await ctx.seedMedia(ctx.a.id, 'image');
    imageB = await ctx.seedMedia(ctx.b.id, 'image');
    // org A sells through a gateway, so its Sales campaigns can go out
    await ctx.seedSalesSource(ctx.a.id);
  });

  beforeEach(async () => {
    await ctx.prisma.adCampaign.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
    await ctx.prisma.organization.updateMany({
      where: { id: { in: [ctx.a.id, ctx.b.id] } },
      data: {
        adsMonthlyLimitCents: null,
        adsWarnPercent: 80,
        adsCurrency: AdCurrency.USD,
      },
    });
    vi.spyOn(service, 'checkLanding').mockResolvedValue({
      ok: true,
      status: 200,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  // 2 copies x 2 assets = v-01..v-04
  const approved = async (overrides: Partial<AdDraftDto> = {}) => {
    const { id } = await service.create(ctx.a.admin, {
      organizationId: ctx.a.id,
      name: 'Black Friday',
      objective: AdObjective.SALES,
      landingUrl: 'https://shop.example.com/offer',
      platforms: [AdPlatform.META],
      audience: { ageMin: 18, ageMax: 45, interests: [] },
      dailyBudgetCents: 2500,
      copies: [
        { name: 'One', text: 'Run faster' },
        { name: 'Two', text: 'Run longer' },
      ],
      assets: [{ mediaId: imageA1 }, { mediaId: imageA2 }],
      ...overrides,
    });
    expect((await service.send(ctx.a.admin, id)).ok).toBe(true);
    expect((await service.approve(ctx.a.admin, id)).ok).toBe(true);

    return id;
  };

  // The body that changes nothing, then the changes on top of it
  const same = (
    campaign: AdCampaignView,
    overrides: Partial<AdRunningEditDto> = {}
  ): AdRunningEditDto => ({
    dailyBudgetCents: campaign.dailyBudgetCents,
    audience: campaign.audience,
    copies: campaign.copies.map(({ id, name, text, enabled }) => ({
      id,
      name,
      text,
      enabled,
    })),
    assets: campaign.assets.map(({ id, mediaId, enabled }) => ({
      id,
      mediaId,
      enabled,
    })),
    ...overrides,
  });

  // The first copy off, the second one on
  const firstOff = (campaign: AdCampaignView) =>
    campaign.copies.map(({ id, name, text }, index) => ({
      id,
      name,
      text,
      enabled: index !== 0,
    }));

  const withNewCopy = (campaign: AdCampaignView) => [
    ...same(campaign).copies,
    { name: 'Three', text: 'Run harder', enabled: true },
  ];

  it('turning a copy off applies right away', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);

    const result = await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, { copies: firstOff(campaign) })
    );

    expect(result.applied).toEqual([`copy_off:${campaign.copies[0].id}`]);
    expect(result.pending).toEqual([]);
    expect(result.campaign.copies.map(({ enabled }) => enabled)).toEqual([
      false,
      true,
    ]);
    expect(result.campaign.hasPendingChanges).toBe(false);
  });

  it('turning a copy back on applies right away', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);
    await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, { copies: firstOff(campaign) })
    );

    const result = await service.saveRunning(ctx.a.admin, id, same(campaign));

    expect(result.applied).toEqual([`copy_on:${campaign.copies[0].id}`]);
  });

  it('switching on an approved copy that never had variants creates its variants', async () => {
    const { id } = await service.create(ctx.a.admin, {
      organizationId: ctx.a.id,
      name: 'Black Friday',
      objective: AdObjective.SALES,
      landingUrl: 'https://shop.example.com/offer',
      platforms: [AdPlatform.META],
      audience: { ageMin: 18, ageMax: 45, interests: [] },
      dailyBudgetCents: 2500,
      copies: [
        { name: 'One', text: 'Run faster' },
        { name: 'Two', text: 'Run longer' },
      ],
      assets: [{ mediaId: imageA1 }, { mediaId: imageA2 }],
    });
    // the second copy is off when the campaign is approved, so it has no variants
    const off = await service.get(ctx.a.admin, id);
    await ctx.prisma.adCopy.update({
      where: { id: off.copies[1].id },
      data: { enabled: false },
    });
    expect((await service.send(ctx.a.admin, id)).ok).toBe(true);
    expect((await service.approve(ctx.a.admin, id)).ok).toBe(true);
    const campaign = await service.get(ctx.a.admin, id);
    expect(campaign.variants).toHaveLength(2);

    await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, {
        copies: campaign.copies.map(({ id: copyId, name, text }) => ({
          id: copyId,
          name,
          text,
          enabled: true,
        })),
      })
    );

    const after = await service.get(ctx.a.admin, id);
    expect(after.variants).toHaveLength(4);
    expect(after.variants.map(({ code }) => code)).toEqual([
      'v-01',
      'v-02',
      'v-03',
      'v-04',
    ]);
  });

  it('a budget decrease applies right away', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);

    const result = await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, { dailyBudgetCents: 1500 })
    );

    expect(result.applied).toEqual(['budget_down']);
    expect(result.campaign.dailyBudgetCents).toBe(1500);
    expect(result.campaign.pendingDailyBudgetCents).toBeNull();
  });

  it('a budget increase is pending and the campaign keeps the old budget', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);

    const result = await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, { dailyBudgetCents: 4000 })
    );

    expect(result.applied).toEqual([]);
    expect(result.pending).toEqual(['budget_up']);
    expect(result.campaign.dailyBudgetCents).toBe(2500);
    expect(result.campaign.pendingDailyBudgetCents).toBe(4000);
    expect(result.campaign.hasPendingChanges).toBe(true);
  });

  it('an audience change applies right away', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);

    const result = await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, {
        audience: { ageMin: 25, ageMax: 40, interests: [{ label: 'Running' }] },
      })
    );

    expect(result.applied).toEqual(['audience']);
    expect(result.campaign.audience).toEqual({
      ageMin: 25,
      ageMax: 40,
      interests: [{ label: 'Running' }],
    });
  });

  it('a new copy is pending and gets v-05, v-06 after approveChanges', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);
    expect(campaign.variants).toHaveLength(4);

    const result = await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, { copies: withNewCopy(campaign) })
    );

    const added = result.campaign.copies.find(({ name }) => name === 'Three')!;
    expect(result.pending).toEqual([`copy_new:${added.id}`]);
    expect(added.pending).toBe(true);
    expect(result.campaign.variants).toHaveLength(4);

    const decision = await service.approveChanges(ctx.a.admin, id);

    expect(decision.ok).toBe(true);
    const after = await service.get(ctx.a.admin, id);
    expect(after.hasPendingChanges).toBe(false);
    expect(after.copies.find((copy) => copy.id === added.id)).toMatchObject({
      pending: false,
      locked: true,
    });
    expect(
      after.variants
        .filter(({ copyId }) => copyId === added.id)
        .map(({ code }) => code)
        .sort()
    ).toEqual(['v-05', 'v-06']);
  });

  it('a new asset is pending and gets variants after approveChanges', async () => {
    const id = await approved({ assets: [{ mediaId: imageA1 }] });
    const campaign = await service.get(ctx.a.admin, id);

    const result = await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, {
        assets: [...same(campaign).assets, { mediaId: imageA2, enabled: true }],
      })
    );

    const added = result.campaign.assets.find(
      ({ mediaId }) => mediaId === imageA2
    )!;
    expect(result.pending).toEqual([`asset_new:${added.id}`]);

    await service.approveChanges(ctx.a.admin, id);

    const after = await service.get(ctx.a.admin, id);
    expect(
      after.variants.filter(({ assetId }) => assetId === added.id)
    ).toHaveLength(2);
  });

  it('approveChanges applies the pending budget', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);
    await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, { dailyBudgetCents: 4000 })
    );

    const decision = await service.approveChanges(ctx.a.admin, id);

    expect(decision.ok).toBe(true);
    const after = await service.get(ctx.a.admin, id);
    expect(after.dailyBudgetCents).toBe(4000);
    expect(after.pendingDailyBudgetCents).toBeNull();
    expect(after.status).toBe(AdCampaignStatus.APPROVED);
  });

  it('rewriting a locked copy is 400', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);
    expect(campaign.copies[0].locked).toBe(true);

    await expect(
      service.saveRunning(
        ctx.a.admin,
        id,
        same(campaign, {
          copies: campaign.copies.map(({ id: copy, name, text }, index) => ({
            id: copy,
            name,
            text: index === 0 ? 'Rewritten' : text,
            enabled: true,
          })),
        })
      )
    ).rejects.toMatchObject({
      status: 400,
      message:
        'Text that already ran cannot be rewritten; add a new copy instead.',
    });
  });

  it('turning every asset off is 400', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);

    await expect(
      service.saveRunning(
        ctx.a.admin,
        id,
        same(campaign, {
          assets: campaign.assets.map(({ id: asset, mediaId }) => ({
            id: asset,
            mediaId,
            enabled: false,
          })),
        })
      )
    ).rejects.toMatchObject({
      status: 400,
      message: 'At least one copy and one asset must stay on.',
    });

    const after = await service.get(ctx.a.admin, id);
    expect(after.assets.every(({ enabled }) => enabled)).toBe(true);
  });

  it('a pending copy does not count as a copy that stays on', async () => {
    const id = await approved({
      copies: [{ name: 'One', text: 'Run faster' }],
    });
    const campaign = await service.get(ctx.a.admin, id);
    const [one] = campaign.copies;

    await expect(
      service.saveRunning(
        ctx.a.admin,
        id,
        same(campaign, {
          copies: [
            { id: one.id, name: one.name, text: one.text, enabled: false },
            { name: 'Two', text: 'Run longer', enabled: true },
          ],
        })
      )
    ).rejects.toMatchObject({ status: 400 });
  });

  it('removing an existing asset is 400', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);

    await expect(
      service.saveRunning(
        ctx.a.admin,
        id,
        same(campaign, { assets: same(campaign).assets.slice(0, 1) })
      )
    ).rejects.toMatchObject({
      status: 400,
      message: 'Switch it off instead.',
    });
  });

  it('removing an existing copy is 400', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);

    await expect(
      service.saveRunning(
        ctx.a.admin,
        id,
        same(campaign, { copies: same(campaign).copies.slice(0, 1) })
      )
    ).rejects.toMatchObject({ status: 400, message: 'Switch it off instead.' });
  });

  it('a pending copy left out of the body is removed', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);
    const added = await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, { copies: withNewCopy(campaign) })
    );
    const pendingCopy = added.campaign.copies.find(({ pending }) => pending)!;

    const result = await service.saveRunning(ctx.a.admin, id, same(campaign));

    expect(result.pending).toEqual([`copy_removed:${pendingCopy.id}`]);
    expect(result.campaign.copies).toHaveLength(2);
    expect(result.campaign.hasPendingChanges).toBe(false);
  });

  it('a media of another organization is 400', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);

    await expect(
      service.saveRunning(
        ctx.a.admin,
        id,
        same(campaign, {
          assets: [
            ...same(campaign).assets,
            { mediaId: imageB, enabled: true },
          ],
        })
      )
    ).rejects.toMatchObject({ status: 400 });
  });

  it('approveChanges over the limit returns OVER_LIMIT', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);
    await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, { dailyBudgetCents: 4000 })
    );
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 30, 12));
    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsMonthlyLimitCents: 6000 },
      select: { id: true },
    });

    const decision = await service.approveChanges(ctx.a.admin, id);

    // two days left: 6000 / 2 = 3000 a day, the campaign is not counted twice
    expect(decision).toEqual({
      ok: false,
      reason: 'OVER_LIMIT',
      maxDailyCents: 3000,
    });
    const after = await service.get(ctx.a.admin, id);
    expect(after.dailyBudgetCents).toBe(2500);
    expect(after.pendingDailyBudgetCents).toBe(4000);
  });

  it('discardChanges removes pending copies and the pending budget', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);
    await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, {
        dailyBudgetCents: 4000,
        copies: withNewCopy(campaign),
      })
    );

    const result = await service.discardChanges(ctx.a.admin, id);

    expect(result.hasPendingChanges).toBe(false);
    expect(result.copies).toHaveLength(2);
    expect(result.pendingDailyBudgetCents).toBeNull();
    expect(result.dailyBudgetCents).toBe(2500);
  });

  it('works on a PAUSED campaign, not on an ended one', async () => {
    const id = await approved();
    await service.pause(ctx.a.admin, id);
    const campaign = await service.get(ctx.a.admin, id);
    await expect(
      service.saveRunning(
        ctx.a.admin,
        id,
        same(campaign, { dailyBudgetCents: 1500 })
      )
    ).resolves.toMatchObject({ applied: ['budget_down'] });

    await service.end(ctx.a.admin, id);
    await expect(
      service.saveRunning(ctx.a.admin, id, same(campaign))
    ).rejects.toMatchObject({ status: 409 });
    await expect(service.approveChanges(ctx.a.admin, id)).rejects.toMatchObject(
      { status: 409 }
    );
    await expect(service.discardChanges(ctx.a.admin, id)).rejects.toMatchObject(
      { status: 409 }
    );
  });

  it('a foreign organization or a non-admin gets 404', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);

    await expect(
      service.saveRunning(ctx.b.admin, id, same(campaign))
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      service.saveRunning(ctx.a.user, id, same(campaign))
    ).rejects.toMatchObject({ status: 404 });
    await expect(service.approveChanges(ctx.b.admin, id)).rejects.toMatchObject(
      { status: 404 }
    );
    await expect(service.discardChanges(ctx.a.user, id)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('discardChanges returns 409 when the campaign ended meanwhile', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);
    await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, { dailyBudgetCents: 4000 })
    );
    // the status is read, then the campaign ends before the discard is written
    const find = ctx.repository.findOne.bind(ctx.repository);
    vi.spyOn(ctx.repository, 'findOne').mockImplementationOnce(
      async (orgIds, campaignId) => {
        const row = await find(orgIds, campaignId);
        await service.end(ctx.a.admin, id);

        return row;
      }
    );

    await expect(service.discardChanges(ctx.a.admin, id)).rejects.toMatchObject(
      { status: 409 }
    );
    const after = await service.get(ctx.a.admin, id);
    expect(after.pendingDailyBudgetCents).toBe(4000);
  });

  it('a pending copy removed and a new copy added in the same save both work', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);
    const first = await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, { copies: withNewCopy(campaign) })
    );
    const dropped = first.campaign.copies.find(({ pending }) => pending)!;

    const result = await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, {
        copies: [
          ...same(campaign).copies,
          { name: 'Four', text: 'Run further', enabled: true },
        ],
      })
    );

    const added = result.campaign.copies.find(({ name }) => name === 'Four')!;
    expect(result.pending.sort()).toEqual(
      [`copy_new:${added.id}`, `copy_removed:${dropped.id}`].sort()
    );
    expect(result.campaign.copies.map(({ id: copy }) => copy)).toContain(
      added.id
    );
    expect(result.campaign.copies.map(({ id: copy }) => copy)).not.toContain(
      dropped.id
    );
    const row = await ctx.prisma.adCopy.findUniqueOrThrow({
      where: { id: dropped.id },
      select: { deletedAt: true },
    });
    expect(row.deletedAt).not.toBeNull();
  });

  it('version scoping: proposal rows are not in the campaign view', async () => {
    const id = await approved();
    const before = await service.get(ctx.a.admin, id);
    await ctx.seedVersionRows(id, 2, {
      copies: ['Run smarter'],
      mediaIds: [imageA1],
    });
    // a version-2 variant, as an approved proposal would have written it
    const v2 = await ctx.prisma.adCopy.findFirstOrThrow({
      where: { adCampaignId: id, version: 2 },
      select: { id: true },
    });
    const v2Asset = await ctx.prisma.adAsset.findFirstOrThrow({
      where: { adCampaignId: id, version: 2 },
      select: { id: true },
    });
    await ctx.prisma.adVariant.create({
      data: {
        adCampaignId: id,
        version: 2,
        code: 'v2-01',
        copyId: v2.id,
        assetId: v2Asset.id,
      },
    });

    const campaign = await service.get(ctx.a.admin, id);
    const [listed] = (await service.list(ctx.a.admin, {})).filter(
      ({ id: listedId }) => listedId === id
    );

    for (const view of [campaign, listed]) {
      expect(view.copies.map(({ id: copy }) => copy)).toEqual(
        before.copies.map(({ id: copy }) => copy)
      );
      expect(view.assets.map(({ id: asset }) => asset)).toEqual(
        before.assets.map(({ id: asset }) => asset)
      );
      expect(view.variants.map(({ code }) => code)).toEqual([
        'v-01',
        'v-02',
        'v-03',
        'v-04',
      ]);
      expect(view.hasPendingChanges).toBe(false);
    }
  });

  it('version scoping: a running edit ignores proposal rows', async () => {
    const id = await approved();
    // the screen was opened before the proposal wrote its rows
    const campaign = await service.get(ctx.a.admin, id);
    const v2 = await ctx.seedVersionRows(id, 2, {
      copies: ['Run smarter'],
      mediaIds: [imageA2],
    });

    // the proposal's copy is not one the edit has to send
    const result = await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, { copies: withNewCopy(campaign) })
    );
    const added = result.campaign.copies.find(({ pending }) => pending)!;
    expect(result.pending).toEqual([`copy_new:${added.id}`]);
    expect(
      await ctx.prisma.adCopy.findUniqueOrThrow({
        where: { id: added.id },
        select: { version: true, position: true },
      })
    ).toEqual({ version: 1, position: 2 });

    expect((await service.approveChanges(ctx.a.admin, id)).ok).toBe(true);

    const variants = await ctx.prisma.adVariant.findMany({
      where: { adCampaignId: id },
      orderBy: { code: 'asc' },
      select: { code: true, copyId: true, assetId: true, version: true },
    });
    expect(variants.map(({ code }) => code)).toEqual([
      'v-01',
      'v-02',
      'v-03',
      'v-04',
      'v-05',
      'v-06',
    ]);
    expect(variants.every(({ version }) => version === 1)).toBe(true);
    expect(
      variants.some(
        ({ copyId, assetId }) =>
          v2.copyIds.includes(copyId) || v2.assetIds.includes(assetId)
      )
    ).toBe(false);
    // the proposal rows are untouched
    expect(
      await ctx.prisma.adCopy.findMany({
        where: { id: { in: v2.copyIds } },
        select: { enabled: true, pending: true, deletedAt: true },
      })
    ).toEqual([{ enabled: true, pending: false, deletedAt: null }]);
  });

  it('version scoping: discarding a running edit leaves the proposal rows', async () => {
    const id = await approved();
    const campaign = await service.get(ctx.a.admin, id);
    await service.saveRunning(
      ctx.a.admin,
      id,
      same(campaign, { copies: withNewCopy(campaign) })
    );
    const v2 = await ctx.seedVersionRows(id, 2, {
      copies: ['Run smarter'],
      mediaIds: [imageA2],
    });
    // a pending row of version 2 is the proposal's, not the edit's
    await ctx.prisma.adCopy.update({
      where: { id: v2.copyIds[0] },
      data: { pending: true },
    });

    const after = await service.discardChanges(ctx.a.admin, id);

    expect(after.copies.map(({ name }) => name)).toEqual(['One', 'Two']);
    expect(
      await ctx.prisma.adCopy.findUniqueOrThrow({
        where: { id: v2.copyIds[0] },
        select: { deletedAt: true },
      })
    ).toEqual({ deletedAt: null });
  });
});
