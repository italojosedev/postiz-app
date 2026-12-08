import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AdAuthor,
  AdCampaignStatus,
  AdPlatform,
  AdProposalStatus,
  Prisma,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import {
  AdProposalCut,
  AdProposalInput,
  AdProposalPart,
  AdProposalStep,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.repository';

describe('AdsProposalRepository', () => {
  let ctx: AdsOrgs;
  let image: string;
  let video: string;
  let cutVideo: string;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    image = await ctx.seedMedia(ctx.a.id, 'image');
    video = await ctx.seedMedia(ctx.a.id, 'video');
    cutVideo = await ctx.seedMedia(ctx.a.id, 'video');
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const steps: AdProposalStep[] = [
    {
      key: 'OFF',
      platform: AdPlatform.META,
      state: 'NEXT',
      at: null,
      tries: 0,
      params: {},
    },
    {
      key: 'READ',
      platform: null,
      state: 'NEXT',
      at: null,
      tries: 0,
      params: {},
    },
  ];

  // A running campaign of version 1: Short and Long x Image A and Video B
  const campaign = async () => {
    const { id } = await ctx.repository.create(ctx.a.id, ctx.a.admin, {
      name: 'Black Friday',
      objective: null,
      landingUrl: 'https://shop.example.com',
      platforms: [AdPlatform.META],
      audience: { ageMin: null, ageMax: null, interests: [] },
      dailyBudgetCents: 3000,
      copies: [
        { name: 'Short', text: 'Run faster', author: AdAuthor.HUMAN },
        { name: 'Long', text: 'Run longer', author: AdAuthor.HUMAN },
      ],
      assets: [{ mediaId: image }, { mediaId: video }],
    });
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: { status: AdCampaignStatus.PAUSED },
    });

    return id;
  };

  const input = (campaignId: string): AdProposalInput => ({
    organizationId: ctx.a.id,
    adCampaignId: campaignId,
    version: 2,
    runId: 'run-1',
    steps,
    dailyBudgetCents: 3000,
    agentDailyBudgetCents: 3000,
    startedById: ctx.a.admin,
  });

  const copy = (text: string) => ({
    name: text,
    text,
    author: AdAuthor.AI,
    authorId: null,
    originalAiText: text,
    fromId: null,
    replaces: false,
  });

  const v1Rows = async (campaignId: string) => ({
    copies: await ctx.prisma.adCopy.findMany({
      where: { adCampaignId: campaignId, version: 1 },
      orderBy: { position: 'asc' },
    }),
    assets: await ctx.prisma.adAsset.findMany({
      where: { adCampaignId: campaignId, version: 1 },
      orderBy: { position: 'asc' },
    }),
  });

  it('one open proposal per campaign', async () => {
    const id = await campaign();

    const first = await ctx.proposals.create(input(id));
    expect(first).toMatchObject({
      adCampaignId: id,
      organizationId: ctx.a.id,
      version: 2,
      status: AdProposalStatus.WORKING,
      runId: 'run-1',
      steps,
      parts: [],
      findings: [],
      cut: null,
      editedByIds: [],
    });
    expect(await ctx.repository.openProposal(id)).toEqual({
      id: first!.id,
      status: AdProposalStatus.WORKING,
      version: 2,
    });

    // WORKING, ON_HOLD, STOPPED and READY are open
    for (const status of [
      AdProposalStatus.WORKING,
      AdProposalStatus.ON_HOLD,
      AdProposalStatus.STOPPED,
      AdProposalStatus.READY,
    ]) {
      await ctx.prisma.adProposal.update({
        where: { id: first!.id },
        data: { status },
      });
      expect(await ctx.proposals.create(input(id))).toBeNull();
      expect((await ctx.proposals.open(id))?.id).toBe(first!.id);
    }

    // a closed one does not count
    expect(
      await ctx.proposals.transition(first!.id, [AdProposalStatus.READY], {
        status: AdProposalStatus.DISCARDED,
      })
    ).toBe(true);
    expect(
      await ctx.proposals.transition(first!.id, [AdProposalStatus.READY], {
        status: AdProposalStatus.APPROVED,
      })
    ).toBe(false);
    expect(await ctx.proposals.open(id)).toBeNull();
    expect(await ctx.repository.openProposal(id)).toBeNull();

    const second = await ctx.proposals.create(input(id));
    expect(second?.id).not.toBe(first!.id);
    expect((await ctx.proposals.byId(first!.id))?.status).toBe(
      AdProposalStatus.DISCARDED
    );
  });

  it('a step of an old run changes nothing', async () => {
    const id = await campaign();
    const proposal = (await ctx.proposals.create(input(id)))!;
    // Try again started a new run
    expect(
      await ctx.proposals.transition(proposal.id, [AdProposalStatus.WORKING], {
        runId: 'run-2',
      })
    ).toBe(true);
    const done: AdProposalStep = {
      ...steps[0],
      state: 'DONE',
      at: new Date().toISOString(),
      tries: 1,
      params: { nativeType: 'Sales campaign' },
    };

    expect(await ctx.proposals.saveStep(proposal.id, 'run-1', 0, done)).toBe(
      false
    );
    expect(
      await ctx.proposals.update(proposal.id, 'run-1', { note: 'old run' })
    ).toBe(false);
    expect(
      await ctx.proposals.writeCopy(proposal.id, 'run-1', id, 2, copy('Old'))
    ).toBeNull();
    expect(
      await ctx.proposals.writeAsset(proposal.id, 'run-1', id, 2, {
        mediaId: image,
        fromId: null,
        replaces: false,
      })
    ).toBeNull();
    const untouched = await ctx.proposals.byId(proposal.id);
    expect(untouched).toMatchObject({ steps, parts: [], note: null });
    expect(
      await ctx.prisma.adCopy.count({ where: { adCampaignId: id, version: 2 } })
    ).toBe(0);
    expect(
      await ctx.prisma.adAsset.count({
        where: { adCampaignId: id, version: 2 },
      })
    ).toBe(0);

    // the current run writes
    expect(await ctx.proposals.saveStep(proposal.id, 'run-2', 0, done)).toBe(
      true
    );
    expect(
      await ctx.proposals.update(proposal.id, 'run-2', { note: 'new run' })
    ).toBe(true);
    expect(await ctx.proposals.byId(proposal.id)).toMatchObject({
      steps: [done, steps[1]],
      note: 'new run',
    });

    // and nothing writes once it is no longer WORKING
    await ctx.proposals.transition(proposal.id, [AdProposalStatus.WORKING], {
      status: AdProposalStatus.STOPPED,
    });
    expect(
      await ctx.proposals.saveStep(proposal.id, 'run-2', 1, {
        ...steps[1],
        state: 'RUNNING',
      })
    ).toBe(false);
    expect(
      await ctx.proposals.writeCopy(proposal.id, 'run-2', id, 2, copy('Late'))
    ).toBeNull();
    expect((await ctx.proposals.byId(proposal.id))?.steps).toEqual([
      done,
      steps[1],
    ]);
  });

  it('writes the rows of the proposed version with their parts', async () => {
    const id = await campaign();
    const proposal = (await ctx.proposals.create(input(id)))!;
    const v1 = await v1Rows(id);

    const kept = await ctx.proposals.writeCopy(proposal.id, 'run-1', id, 2, {
      ...copy('Run faster'),
      name: 'Short',
      author: AdAuthor.HUMAN,
      authorId: ctx.a.admin,
      originalAiText: null,
      fromId: v1.copies[0].id,
    });
    const rewritten = await ctx.proposals.writeCopy(
      proposal.id,
      'run-1',
      id,
      2,
      {
        ...copy('Run with proof'),
        name: 'Proof',
        fromId: v1.copies[1].id,
        replaces: true,
      }
    );
    // Video B is kept, a cut of it is new
    const keptAsset = await ctx.proposals.writeAsset(
      proposal.id,
      'run-1',
      id,
      2,
      { mediaId: video, fromId: v1.assets[1].id, replaces: false }
    );
    const newAsset = await ctx.proposals.writeAsset(
      proposal.id,
      'run-1',
      id,
      2,
      { mediaId: cutVideo, fromId: null, replaces: false }
    );

    expect(
      await ctx.prisma.adCopy.findMany({
        where: { adCampaignId: id, version: 2 },
        orderBy: { position: 'asc' },
        select: {
          id: true,
          position: true,
          name: true,
          author: true,
          authorId: true,
          enabled: true,
          pending: true,
        },
      })
    ).toEqual([
      {
        id: kept,
        position: 0,
        name: 'Short',
        author: AdAuthor.HUMAN,
        authorId: ctx.a.admin,
        enabled: true,
        pending: false,
      },
      {
        id: rewritten,
        position: 1,
        name: 'Proof',
        author: AdAuthor.AI,
        authorId: null,
        enabled: true,
        pending: false,
      },
    ]);
    // a kept asset keeps its label and position, a new one comes after
    expect(
      await ctx.prisma.adAsset.findMany({
        where: { adCampaignId: id, version: 2 },
        orderBy: { position: 'asc' },
        select: { id: true, position: true, label: true, kind: true },
      })
    ).toEqual([
      { id: keptAsset, position: 1, label: 'Video B', kind: 'VIDEO' },
      { id: newAsset, position: 2, label: 'Video C', kind: 'VIDEO' },
    ]);
    const parts: AdProposalPart[] = [
      { kind: 'COPY', id: kept!, fromId: v1.copies[0].id, replaces: false },
      { kind: 'COPY', id: rewritten!, fromId: v1.copies[1].id, replaces: true },
      {
        kind: 'ASSET',
        id: keptAsset!,
        fromId: v1.assets[1].id,
        replaces: false,
      },
      { kind: 'ASSET', id: newAsset!, fromId: null, replaces: false },
    ];
    expect((await ctx.proposals.byId(proposal.id))?.parts).toEqual(parts);

    // a file of another organization is refused
    const foreign = await ctx.seedMedia(ctx.b.id, 'image');
    await expect(
      ctx.proposals.writeAsset(proposal.id, 'run-1', id, 2, {
        mediaId: foreign,
        fromId: null,
        replaces: false,
      })
    ).rejects.toThrow('Media not found');
  });

  it('removeRows soft-deletes only the rows of a version above the campaign', async () => {
    const id = await campaign();
    const v2 = await ctx.seedVersionRows(id, 2, {
      copies: ['Run smarter'],
      mediaIds: [image],
    });

    // the campaign's own version is never removed this way
    await ctx.proposals.removeRows(id, 1);
    const v1 = await v1Rows(id);
    expect(v1.copies.every(({ deletedAt }) => deletedAt === null)).toBe(true);
    expect(v1.assets.every(({ deletedAt }) => deletedAt === null)).toBe(true);

    await ctx.proposals.removeRows(id, 2);
    expect(
      await ctx.prisma.adCopy.findMany({
        where: { id: { in: v2.copyIds } },
        select: { deletedAt: true },
      })
    ).toEqual([{ deletedAt: expect.any(Date) }]);
    expect(
      await ctx.prisma.adAsset.findMany({
        where: { id: { in: v2.assetIds } },
        select: { deletedAt: true },
      })
    ).toEqual([{ deletedAt: expect.any(Date) }]);
    expect((await v1Rows(id)).copies.map(({ deletedAt }) => deletedAt)).toEqual(
      [null, null]
    );
  });

  it('discarding soft-deletes the proposal rows', async () => {
    const id = await campaign();
    const proposal = (await ctx.proposals.create(input(id)))!;
    const copyId = await ctx.proposals.writeCopy(
      proposal.id,
      'run-1',
      id,
      2,
      copy('Run smarter')
    );
    const assetId = await ctx.proposals.writeAsset(
      proposal.id,
      'run-1',
      id,
      2,
      {
        mediaId: image,
        fromId: null,
        replaces: false,
      }
    );
    await ctx.proposals.transition(proposal.id, [AdProposalStatus.WORKING], {
      status: AdProposalStatus.READY,
    });

    expect(await ctx.repository.discardOpenProposal(id)).toBe(true);

    expect((await ctx.proposals.byId(proposal.id))?.status).toBe(
      AdProposalStatus.DISCARDED
    );
    expect(
      await ctx.prisma.adCopy.findUniqueOrThrow({
        where: { id: copyId! },
        select: { deletedAt: true },
      })
    ).toEqual({ deletedAt: expect.any(Date) });
    expect(
      await ctx.prisma.adAsset.findUniqueOrThrow({
        where: { id: assetId! },
        select: { deletedAt: true },
      })
    ).toEqual({ deletedAt: expect.any(Date) });
    // version 1 stays as it was
    const v1 = await v1Rows(id);
    expect(v1.copies.map(({ deletedAt }) => deletedAt)).toEqual([null, null]);
    expect(v1.assets.map(({ deletedAt }) => deletedAt)).toEqual([null, null]);

    // nothing is open any more
    expect(await ctx.repository.discardOpenProposal(id)).toBe(false);
    expect(await ctx.repository.openProposal(id)).toBeNull();
  });

  it('cuts wait for the worker of their organization only', async () => {
    const id = await campaign();
    const proposal = (await ctx.proposals.create(input(id)))!;
    const [, videoB] = (await v1Rows(id)).assets;
    const cut: AdProposalCut = {
      fromAssetId: videoB.id,
      label: 'Video C',
      seconds: 15,
      replaces: null,
      state: 'WAITING',
      requestedAt: new Date().toISOString(),
      mediaId: null,
      tries: 1,
    };
    expect(
      await ctx.proposals.update(proposal.id, 'run-1', {
        cut: cut as unknown as Prisma.InputJsonValue,
      })
    ).toBe(true);
    // a WAITING cut of a proposal that is not WORKING is not offered
    const other = await campaign();
    const stopped = (await ctx.proposals.create(input(other)))!;
    await ctx.proposals.update(stopped.id, 'run-1', {
      cut: cut as unknown as Prisma.InputJsonValue,
    });
    await ctx.proposals.transition(stopped.id, [AdProposalStatus.WORKING], {
      status: AdProposalStatus.STOPPED,
    });
    const source = await ctx.prisma.media.findUniqueOrThrow({
      where: { id: videoB.mediaId },
      select: { path: true },
    });

    expect(await ctx.proposals.cutsWaiting(ctx.a.id)).toEqual([
      {
        id: proposal.id,
        campaignName: 'Black Friday',
        cut,
        videoPath: source.path,
      },
    ]);
    expect(await ctx.proposals.cutsWaiting(ctx.b.id)).toEqual([]);

    // another organization cannot finish it
    expect(await ctx.proposals.finishCut(ctx.b.id, proposal.id, cutVideo)).toBe(
      false
    );
    expect(await ctx.proposals.finishCut(ctx.a.id, proposal.id, cutVideo)).toBe(
      true
    );
    expect((await ctx.proposals.byId(proposal.id))?.cut).toEqual({
      ...cut,
      state: 'DONE',
      mediaId: cutVideo,
    });
    // a cut that is no longer waiting is not finished or failed again
    expect(await ctx.proposals.finishCut(ctx.a.id, proposal.id, cutVideo)).toBe(
      false
    );
    expect(await ctx.proposals.failCut(ctx.a.id, proposal.id)).toBe(false);
    expect(await ctx.proposals.cutsWaiting(ctx.a.id)).toEqual([]);
  });

  it('a cut can fail while it waits', async () => {
    const id = await campaign();
    const proposal = (await ctx.proposals.create(input(id)))!;
    const [, videoB] = (await v1Rows(id)).assets;
    const cut: AdProposalCut = {
      fromAssetId: videoB.id,
      label: 'Video C',
      seconds: 10,
      replaces: videoB.id,
      state: 'WAITING',
      requestedAt: new Date().toISOString(),
      mediaId: null,
      tries: 1,
    };
    await ctx.proposals.update(proposal.id, 'run-1', {
      cut: cut as unknown as Prisma.InputJsonValue,
    });

    expect(await ctx.proposals.failCut(ctx.b.id, proposal.id)).toBe(false);
    expect(await ctx.proposals.failCut(ctx.a.id, proposal.id)).toBe(true);
    expect((await ctx.proposals.byId(proposal.id))?.cut).toEqual({
      ...cut,
      state: 'FAILED',
    });
  });
});
