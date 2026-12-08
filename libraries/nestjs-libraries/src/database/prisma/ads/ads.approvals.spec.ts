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
import { randomUUID } from 'crypto';
import {
  AdAssetKind,
  AdCampaignStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
  AdProposalStatus,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { AdDraftDto } from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

describe('AdsService approvals', () => {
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
    // both sell through a gateway, so their Sales campaigns can go out
    await ctx.seedSalesSource(ctx.a.id);
    await ctx.seedSalesSource(ctx.b.id);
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
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  // 2 copies and 2 assets, 25.00 a day
  const draft = async (
    org: 'a' | 'b' = 'a',
    overrides: Partial<AdDraftDto> = {}
  ) => {
    const { id } = await service.create(ctx[org].admin, {
      organizationId: ctx[org].id,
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
      assets:
        org === 'a'
          ? [{ mediaId: imageA1 }, { mediaId: imageA2 }]
          : [{ mediaId: imageB }],
      ...overrides,
    });

    return id;
  };

  const awaiting = async (
    org: 'a' | 'b' = 'a',
    overrides: Partial<AdDraftDto> = {}
  ) => {
    const id = await draft(org, overrides);
    expect((await service.send(ctx[org].admin, id)).ok).toBe(true);

    return id;
  };

  const approved = async (org: 'a' | 'b' = 'a') => {
    const id = await awaiting(org);
    expect((await service.approve(ctx[org].admin, id)).ok).toBe(true);

    return id;
  };

  // A running edit: the budget and new copies, which wait for approval
  const saveRunning = async (
    id: string,
    dailyBudgetCents: number,
    newCopies: { name: string; text: string; enabled: boolean }[]
  ) => {
    const campaign = await service.get(ctx.a.admin, id);
    await service.saveRunning(ctx.a.admin, id, {
      dailyBudgetCents,
      audience: campaign.audience,
      copies: [
        ...campaign.copies.map(({ id: copy, name, text, enabled }) => ({
          id: copy,
          name,
          text,
          enabled,
        })),
        ...newCopies,
      ],
      assets: campaign.assets.map(({ id: asset, mediaId, enabled }) => ({
        id: asset,
        mediaId,
        enabled,
      })),
    });
  };

  // A higher budget and a new copy, both waiting for approval
  const withChanges = async (dailyBudgetCents = 4000) => {
    const id = await approved();
    await saveRunning(id, dailyBudgetCents, [
      { name: 'Three', text: 'Run harder', enabled: true },
    ]);

    return id;
  };

  // V1 paused with a V2 of 3 copies, 2 assets and 30.00 a day
  const withProposal = async (
    status: AdProposalStatus = AdProposalStatus.READY
  ) => {
    const id = await approved();
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: { status: AdCampaignStatus.PAUSED },
    });
    await ctx.seedVersionRows(id, 2, {
      copies: ['Go far', 'Go fast', 'Go now'],
      mediaIds: [imageA2, imageA1],
    });
    const proposal = await ctx.prisma.adProposal.create({
      data: {
        organizationId: ctx.a.id,
        adCampaignId: id,
        version: 2,
        status,
        runId: randomUUID(),
        dailyBudgetCents: 3000,
      },
      select: { id: true, updatedAt: true },
    });

    return { id, proposal };
  };

  const updatedAt = async (id: string) =>
    (
      await ctx.prisma.adCampaign.findUniqueOrThrow({
        where: { id },
        select: { updatedAt: true },
      })
    ).updatedAt;

  it('lists awaiting campaigns, ready proposals and running changes', async () => {
    const campaign = await awaiting();
    const { id: proposed } = await withProposal();
    const changed = await withChanges();

    const items = await service.approvals(ctx.a.admin);

    expect(items.map(({ key }) => key).sort()).toEqual(
      [
        `CAMPAIGN:${campaign}`,
        `PROPOSAL:${proposed}`,
        `CHANGES:${changed}`,
      ].sort()
    );
    const first = items.find(({ kind }) => kind === 'CAMPAIGN')!;
    expect(first).toMatchObject({
      id: campaign,
      organization: { id: ctx.a.id },
      name: 'Black Friday',
      currency: AdCurrency.USD,
      objective: AdObjective.SALES,
      platforms: [AdPlatform.META],
      createdByAi: false,
      version: 1,
      dailyBudgetCents: 2500,
      copy: 'Run faster',
      image: { kind: AdAssetKind.IMAGE, thumbnail: null },
      copies: 2,
      assets: 2,
      changes: [],
      remainingCents: null,
    });
    const at = (await updatedAt(campaign)).toISOString();
    expect(first.waitingSince).toBe(at);
    expect(first.expectedUpdatedAt).toBe(at);
    expect(first.image?.path).toMatch(/^https:\/\/fixture\.test\//);
  });

  it('leaves out drafts, working proposals and running campaigns without changes', async () => {
    await draft();
    await approved();
    await withProposal(AdProposalStatus.WORKING);
    const ended = await approved();
    await ctx.prisma.adCampaign.update({
      where: { id: ended },
      data: { status: AdCampaignStatus.ENDED },
    });

    expect(await service.approvals(ctx.a.admin)).toEqual([]);
  });

  it('only the organizations the user administers', async () => {
    const a = await awaiting('a');
    const b = await awaiting('b');

    expect((await service.approvals(ctx.a.admin)).map(({ id }) => id)).toEqual([
      a,
    ]);
    expect((await service.approvals(ctx.b.admin)).map(({ id }) => id)).toEqual([
      b,
    ]);
    expect(await service.approvals(ctx.a.admin, [ctx.b.id])).toEqual([]);
    expect(
      (await service.approvals(ctx.a.admin, [ctx.a.id])).map(({ id }) => id)
    ).toEqual([a]);
    expect(await service.approvals(ctx.a.user)).toEqual([]);
    expect(await service.approvals(ctx.a.disabledAdmin)).toEqual([]);
  });

  it('a proposal item shows the budget and counts it changes', async () => {
    const { id, proposal } = await withProposal();

    const [item] = await service.approvals(ctx.a.admin);

    expect(item).toMatchObject({
      kind: 'PROPOSAL',
      key: `PROPOSAL:${id}`,
      id,
      version: 2,
      dailyBudgetCents: 3000,
      copy: 'Go far',
      copies: 3,
      assets: 2,
      changes: [
        { key: 'budget', from: 2500, to: 3000 },
        { key: 'copies', from: 2, to: 3 },
      ],
      waitingSince: proposal.updatedAt.toISOString(),
      expectedUpdatedAt: proposal.updatedAt.toISOString(),
    });
    const media = await ctx.prisma.media.findUniqueOrThrow({
      where: { id: imageA2 },
      select: { path: true },
    });
    expect(item.image?.path).toBe(media.path);
  });

  it('a changes item shows the pending budget and the new copies', async () => {
    const id = await withChanges(4000);

    const [item] = await service.approvals(ctx.a.admin);

    expect(item).toMatchObject({
      kind: 'CHANGES',
      key: `CHANGES:${id}`,
      id,
      version: 1,
      dailyBudgetCents: 4000,
      copy: 'Run faster',
      copies: 3,
      assets: 2,
      changes: [
        { key: 'budget', from: 2500, to: 4000 },
        { key: 'copies', from: 2, to: 3 },
      ],
      expectedUpdatedAt: (await updatedAt(id)).toISOString(),
    });
  });

  it('remainingCents is the available amount of the limit', async () => {
    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsMonthlyLimitCents: 100000 },
    });
    await approved();
    await awaiting();

    const [limit] = await service.limits(ctx.a.admin, [ctx.a.id]);
    const [item] = await service.approvals(ctx.a.admin);

    expect(limit.committedDailyCents).toBe(2500);
    expect(service.available(limit)).toBe(
      100000 - limit.spentCents - 2500 * limit.daysLeft
    );
    expect(item.remainingCents).toBe(service.available(limit));
  });

  it('null without a limit', async () => {
    await awaiting();

    const [limit] = await service.limits(ctx.a.admin, [ctx.a.id]);
    const [item] = await service.approvals(ctx.a.admin);

    expect(service.available(limit)).toBeNull();
    expect(item.remainingCents).toBeNull();
  });

  it('oldest first', async () => {
    const campaign = await awaiting();
    const changed = await withChanges();
    const { id: proposed, proposal } = await withProposal();
    await ctx.prisma.adCampaign.update({
      where: { id: campaign },
      data: { updatedAt: new Date('2026-12-03T10:00:00.000Z') },
    });
    await ctx.prisma.adCampaign.update({
      where: { id: changed },
      data: { updatedAt: new Date('2026-12-01T10:00:00.000Z') },
    });
    // the proposal waits since it was last saved, not since V1 changed
    await ctx.prisma.adCampaign.update({
      where: { id: proposed },
      data: { updatedAt: new Date('2026-12-04T10:00:00.000Z') },
    });
    await ctx.prisma.adProposal.update({
      where: { id: proposal.id },
      data: { updatedAt: new Date('2026-12-02T10:00:00.000Z') },
    });

    const items = await service.approvals(ctx.a.admin);

    expect(items.map(({ key }) => key)).toEqual([
      `CHANGES:${changed}`,
      `PROPOSAL:${proposed}`,
      `CAMPAIGN:${campaign}`,
    ]);
    expect(items.map(({ waitingSince }) => waitingSince)).toEqual([
      '2026-12-01T10:00:00.000Z',
      '2026-12-02T10:00:00.000Z',
      '2026-12-03T10:00:00.000Z',
    ]);
  });

  it('a disabled pending copy keeps the item without a copies row', async () => {
    const id = await approved();
    await saveRunning(id, 2500, [
      { name: 'Three', text: 'Run harder', enabled: false },
    ]);

    const [item] = await service.approvals(ctx.a.admin);

    expect(item).toMatchObject({
      kind: 'CHANGES',
      key: `CHANGES:${id}`,
      dailyBudgetCents: 2500,
      copies: 2,
      assets: 2,
      changes: [],
    });
  });

  it('changes approve with a stale expectedUpdatedAt changes nothing', async () => {
    const id = await withChanges(4000);
    const [item] = await service.approvals(ctx.a.admin);

    // a teammate saves more changes after the card loaded
    await saveRunning(id, 5000, [
      { name: 'Four', text: 'Run further', enabled: true },
    ]);
    const select = {
      dailyBudgetCents: true,
      pendingDailyBudgetCents: true,
      updatedAt: true,
    };
    const before = await ctx.prisma.adCampaign.findUniqueOrThrow({
      where: { id },
      select,
    });
    expect(before.pendingDailyBudgetCents).toBe(5000);
    expect(before.updatedAt.toISOString()).not.toBe(item.expectedUpdatedAt);

    await expect(
      service.approveChanges(ctx.a.admin, id, item.expectedUpdatedAt)
    ).rejects.toMatchObject({
      status: 409,
      message: 'The campaign changed, open it again.',
    });
    expect(
      await ctx.prisma.adCampaign.findUniqueOrThrow({ where: { id }, select })
    ).toEqual(before);
    expect(
      (await service.get(ctx.a.admin, id)).copies.filter(
        ({ pending }) => pending
      )
    ).toHaveLength(2);

    // the version the card shows now is approved
    const [fresh] = await service.approvals(ctx.a.admin);
    const decision = await service.approveChanges(
      ctx.a.admin,
      id,
      fresh.expectedUpdatedAt
    );
    expect(decision.ok).toBe(true);
    expect(await service.approvals(ctx.a.admin)).toEqual([]);
  });

  it('campaign approve with a stale expectedUpdatedAt changes nothing', async () => {
    const id = await awaiting();
    const [item] = await service.approvals(ctx.a.admin);

    // a teammate edits it and sends it again with a new budget
    await service.update(ctx.a.admin, id, {
      organizationId: ctx.a.id,
      name: 'Black Friday',
      objective: AdObjective.SALES,
      landingUrl: 'https://shop.example.com/offer',
      platforms: [AdPlatform.META],
      audience: { ageMin: 18, ageMax: 45, interests: [] },
      dailyBudgetCents: 4000,
      copies: [
        { name: 'One', text: 'Run faster' },
        { name: 'Two', text: 'Run longer' },
      ],
      assets: [{ mediaId: imageA1 }, { mediaId: imageA2 }],
    });
    expect((await service.send(ctx.a.admin, id)).ok).toBe(true);
    const select = {
      status: true,
      dailyBudgetCents: true,
      approvedAt: true,
      updatedAt: true,
    };
    const before = await ctx.prisma.adCampaign.findUniqueOrThrow({
      where: { id },
      select,
    });
    expect(before.status).toBe(AdCampaignStatus.AWAITING_APPROVAL);
    expect(before.updatedAt.toISOString()).not.toBe(item.expectedUpdatedAt);

    await expect(
      service.approve(ctx.a.admin, id, item.expectedUpdatedAt)
    ).rejects.toMatchObject({
      status: 409,
      message: 'The campaign changed, open it again.',
    });
    expect(
      await ctx.prisma.adCampaign.findUniqueOrThrow({ where: { id }, select })
    ).toEqual(before);

    // the version the card shows now is approved
    const [fresh] = await service.approvals(ctx.a.admin);
    expect(fresh.dailyBudgetCents).toBe(4000);
    const decision = await service.approve(
      ctx.a.admin,
      id,
      fresh.expectedUpdatedAt
    );
    expect(decision.ok).toBe(true);
    expect(await service.approvals(ctx.a.admin)).toEqual([]);
  });

  it('campaign approve without expectedUpdatedAt works as before', async () => {
    const id = await awaiting();

    const decision = await service.approve(ctx.a.admin, id);

    expect(decision.ok).toBe(true);
    expect((await service.get(ctx.a.admin, id)).status).toBe(
      AdCampaignStatus.APPROVED
    );
  });

  it('changes approve without expectedUpdatedAt works as before', async () => {
    const id = await withChanges(4000);

    const decision = await service.approveChanges(ctx.a.admin, id);

    expect(decision.ok).toBe(true);
    const view = await service.get(ctx.a.admin, id);
    expect(view.dailyBudgetCents).toBe(4000);
    expect(view.pendingDailyBudgetCents).toBeNull();
    expect(view.hasPendingChanges).toBe(false);
  });
});
