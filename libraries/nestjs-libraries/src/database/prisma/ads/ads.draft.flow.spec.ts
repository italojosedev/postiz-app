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
import { ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { WorkflowNotFoundError } from '@temporalio/common';
import { TemporalService } from 'nestjs-temporal-core';
import {
  AdAuthor,
  AdCampaignStatus,
  AdObjective,
  AdPlatform,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import {
  AdDraftFailure,
  AdDraftSources,
  AdsDraftService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.draft.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { BrandContextService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import { OpenaiService } from '@gitroom/nestjs-libraries/openai/openai.service';

// No real Temporal: the raw client and the workflow handle are stubs
const handle = { terminate: vi.fn() };
const rawClient = { workflow: { start: vi.fn() } };
const temporal = {
  client: {
    getRawClient: vi.fn(),
    getWorkflowHandle: vi.fn(),
  },
};

describe('AdsDraftService runs', () => {
  let ctx: AdsOrgs;
  let ads: AdsService;
  let draft: AdsDraftService;

  const row = (id: string) =>
    ctx.prisma.adCampaign.findUniqueOrThrow({ where: { id } });

  // A draft of the agent that ended, with the failure it stored
  const aiDraft = async (orgId: string, failure?: AdDraftFailure) => {
    const id = await ctx.seedCampaign(orgId, {
      status: AdCampaignStatus.DRAFT,
      createdByAi: true,
      brief: 'Old brief',
    });
    if (failure) {
      await ctx.prisma.adCampaign.update({
        where: { id },
        data: { draftFailure: { ...failure } },
      });
    }

    return id;
  };

  const startedWith = () => rawClient.workflow.start.mock.calls.at(-1)!;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    ads = new AdsService(
      ctx.repository,
      {} as MediaService,
      { request: async () => undefined } as unknown as AdsSyncService,
      ctx.metrics,
      ctx.sales
    );
    draft = new AdsDraftService(
      ctx.repository,
      ads,
      {} as BrandContextService,
      {} as OpenaiService,
      temporal as unknown as TemporalService
    );
  });

  beforeEach(() => {
    // the failures these tests cause on purpose are logged, not printed
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    temporal.client.getRawClient.mockReturnValue(rawClient);
    temporal.client.getWorkflowHandle.mockResolvedValue(handle);
    rawClient.workflow.start.mockResolvedValue({});
    handle.terminate.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    temporal.client.getRawClient.mockReset();
    temporal.client.getWorkflowHandle.mockReset();
    rawClient.workflow.start.mockReset();
    handle.terminate.mockReset();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('creates a DRAFTING AI campaign and starts adDraftWorkflow with from 1', async () => {
    const view = await draft.draft(ctx.a.admin, {
      organizationId: ctx.a.id,
      brief: 'Spring sale on running shoes.',
    });

    expect(view.status).toBe(AdCampaignStatus.DRAFTING);
    expect(view.createdByAi).toBe(true);
    expect(view.createdBy).toBeNull();
    expect(view.brief).toBe('Spring sale on running shoes.');
    // the run starts with the campaign; what the agent read comes with start
    expect(view.draft).toEqual({
      startedAt: expect.any(String),
      from: 1,
      sources: null,
      lines: [],
      failure: null,
    });
    const campaign = await row(view.id);
    expect(campaign.createdById).toBeNull();

    expect(rawClient.workflow.start).toHaveBeenCalledTimes(1);
    const [name, options] = startedWith();
    expect(name).toBe('adDraftWorkflow');
    expect(options).toMatchObject({
      workflowId: `ad_draft_${view.id}`,
      taskQueue: 'main',
      args: [{ campaignId: view.id, from: 1 }],
    });
    expect(options.typedSearchAttributes).toBeDefined();
  });

  it('fails line 1 when Temporal is down', async () => {
    temporal.client.getRawClient.mockReturnValue(null);

    const view = await draft.draft(ctx.a.admin, {
      organizationId: ctx.a.id,
      brief: 'Spring sale.',
    });

    expect(view.status).toBe(AdCampaignStatus.DRAFT);
    expect(view.draft?.failure).toEqual({
      line: 1,
      key: 'name',
      reason: 'ERROR',
    });
  });

  it('fails line 1 when the workflow cannot start', async () => {
    rawClient.workflow.start.mockRejectedValue(new Error('unavailable'));

    const view = await draft.draft(ctx.a.admin, {
      organizationId: ctx.a.id,
      brief: 'Spring sale.',
    });

    expect(view.status).toBe(AdCampaignStatus.DRAFT);
    expect(view.draft?.failure).toEqual({
      line: 1,
      key: 'name',
      reason: 'ERROR',
    });
  });

  it('stop terminates and returns DRAFT', async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.DRAFTING,
      createdByAi: true,
      brief: 'Spring sale.',
    });

    const view = await draft.stopDraft(ctx.a.admin, id);

    expect(temporal.client.getWorkflowHandle).toHaveBeenCalledWith(
      `ad_draft_${id}`
    );
    expect(handle.terminate).toHaveBeenCalled();
    expect(view.status).toBe(AdCampaignStatus.DRAFT);
    expect(view.draft?.failure).toBeNull();
  });

  it('stop ignores a workflow that is not found', async () => {
    handle.terminate.mockRejectedValue(
      new WorkflowNotFoundError('not found', `ad_draft_x`, undefined)
    );
    const id = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.DRAFTING,
      createdByAi: true,
    });

    const view = await draft.stopDraft(ctx.a.admin, id);

    expect(view.status).toBe(AdCampaignStatus.DRAFT);
  });

  it('stop on a DRAFT campaign is a no-op', async () => {
    const id = await aiDraft(ctx.a.id);
    const before = await row(id);

    const view = await draft.stopDraft(ctx.a.admin, id);

    expect(view.status).toBe(AdCampaignStatus.DRAFT);
    expect(handle.terminate).not.toHaveBeenCalled();
    expect((await row(id)).updatedAt).toEqual(before.updatedAt);
  });

  it('stop on a campaign waiting for approval is 409', async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.AWAITING_APPROVAL,
      createdByAi: true,
    });

    await expect(draft.stopDraft(ctx.a.admin, id)).rejects.toBeInstanceOf(
      ConflictException
    );
  });

  it('retry starts from the failed line', async () => {
    const id = await aiDraft(ctx.a.id, {
      line: 4,
      key: 'landingUrl',
      reason: 'NO_LANDING',
    });

    const view = await draft.retryDraft(ctx.a.admin, id);

    expect(view.status).toBe(AdCampaignStatus.DRAFTING);
    expect(view.draft?.failure).toBeNull();
    // a run that may still be there is ended before the new one starts
    expect(handle.terminate).toHaveBeenCalled();
    expect(handle.terminate.mock.invocationCallOrder[0]).toBeLessThan(
      rawClient.workflow.start.mock.invocationCallOrder[0]
    );
    expect(startedWith()[1]).toMatchObject({
      workflowId: `ad_draft_${id}`,
      args: [{ campaignId: id, from: 4 }],
    });
  });

  it('retry that cannot start fails the line it was retrying', async () => {
    temporal.client.getRawClient.mockReturnValue(null);
    const id = await aiDraft(ctx.a.id, {
      line: 7,
      key: 'copyShort',
      reason: 'TIMEOUT',
    });

    const view = await draft.retryDraft(ctx.a.admin, id);

    expect(view.status).toBe(AdCampaignStatus.DRAFT);
    expect(view.draft?.failure).toEqual({
      line: 7,
      key: 'copyShort',
      reason: 'ERROR',
    });
  });

  // Every run has its own id and start: a call of an ended run writes
  // nothing, and the screen counts only the lines of this run
  const seedRun = async (id: string) => {
    const startedAt = new Date(Date.now() - 600000).toISOString();
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: {
        draftLines: {
          runId: 'old-run',
          startedAt,
          from: 1,
          sources: null,
          lines: [],
        },
      },
    });

    return startedAt;
  };

  const runOf = async (id: string) =>
    (await row(id)).draftLines as {
      runId: string;
      startedAt: string;
      from: number;
    };

  it('retry is a new run from the failed line, after the old one ended', async () => {
    const id = await aiDraft(ctx.a.id, {
      line: 4,
      key: 'landingUrl',
      reason: 'NO_LANDING',
    });
    const before = await seedRun(id);
    // the old run is ended while the campaign is still a DRAFT
    const seen: string[] = [];
    handle.terminate.mockImplementation(async () => {
      seen.push((await row(id)).status);
    });

    const view = await draft.retryDraft(ctx.a.admin, id);

    expect(seen[0]).toBe(AdCampaignStatus.DRAFT);
    const run = await runOf(id);
    expect(run.runId).not.toBe('old-run');
    expect(run.from).toBe(4);
    expect(new Date(run.startedAt).getTime()).toBeGreaterThan(
      new Date(before).getTime()
    );
    expect(view.draft).toMatchObject({ startedAt: run.startedAt, from: 4 });
  });

  it('again is a new run from line 1, after the old one ended', async () => {
    const id = await aiDraft(ctx.a.id);
    const before = await seedRun(id);
    const seen: string[] = [];
    handle.terminate.mockImplementation(async () => {
      seen.push((await row(id)).status);
    });

    await draft.draftAgain(ctx.a.admin, id, { brief: 'Autumn sale.' });

    expect(seen[0]).toBe(AdCampaignStatus.DRAFT);
    const run = await runOf(id);
    expect(run.runId).not.toBe('old-run');
    expect(run.from).toBe(1);
    expect(new Date(run.startedAt).getTime()).toBeGreaterThan(
      new Date(before).getTime()
    );
  });

  it('retry without a failure is 409', async () => {
    const id = await aiDraft(ctx.a.id);

    await expect(draft.retryDraft(ctx.a.admin, id)).rejects.toBeInstanceOf(
      ConflictException
    );
    expect(rawClient.workflow.start).not.toHaveBeenCalled();
  });

  it('again stores the new brief and starts from 1', async () => {
    const id = await aiDraft(ctx.a.id, {
      line: 5,
      key: 'audience',
      reason: 'NO_AUDIENCE',
    });

    const view = await draft.draftAgain(ctx.a.admin, id, {
      brief: 'Autumn sale instead.',
    });

    expect(view.status).toBe(AdCampaignStatus.DRAFTING);
    expect(view.brief).toBe('Autumn sale instead.');
    expect(view.draft?.failure).toBeNull();
    expect(handle.terminate).toHaveBeenCalled();
    expect(handle.terminate.mock.invocationCallOrder[0]).toBeLessThan(
      rawClient.workflow.start.mock.invocationCallOrder[0]
    );
    expect(startedWith()[1]).toMatchObject({
      args: [{ campaignId: id, from: 1 }],
    });
  });

  it('again on a manual campaign is 409', async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.DRAFT,
      createdById: ctx.a.admin,
    });

    await expect(
      draft.draftAgain(ctx.a.admin, id, { brief: 'Anything.' })
    ).rejects.toBeInstanceOf(ConflictException);
    expect((await row(id)).brief).toBeNull();
  });

  it('again while drafting is 409', async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.DRAFTING,
      createdByAi: true,
    });

    await expect(
      draft.draftAgain(ctx.a.admin, id, { brief: 'Anything.' })
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('update and send refuse DRAFTING with 409', async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.DRAFTING,
      createdByAi: true,
    });

    await expect(
      ads.update(ctx.a.admin, id, {
        organizationId: ctx.a.id,
        name: 'Mine',
        objective: AdObjective.SALES,
        landingUrl: 'https://shop.example.com',
        platforms: [AdPlatform.META],
        audience: { ageMin: null, ageMax: null, interests: [] },
        dailyBudgetCents: 1000,
        copies: [],
        assets: [],
      })
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(ads.send(ctx.a.admin, id)).rejects.toBeInstanceOf(
      ConflictException
    );
    expect((await row(id)).status).toBe(AdCampaignStatus.DRAFTING);
  });

  it('the Draft tab and count include DRAFTING', async () => {
    const draftId = await ctx.seedCampaign(ctx.b.id, {
      status: AdCampaignStatus.DRAFT,
    });
    const draftingId = await ctx.seedCampaign(ctx.b.id, {
      status: AdCampaignStatus.DRAFTING,
      createdByAi: true,
    });
    const endedId = await ctx.seedCampaign(ctx.b.id, {
      status: AdCampaignStatus.ENDED,
    });

    const drafts = await ads.list(ctx.b.admin, { status: 'DRAFT' });
    expect(drafts.map(({ id }) => id).sort()).toEqual(
      [draftId, draftingId].sort()
    );

    // DRAFTING ranks with DRAFT: both before ENDED
    const all = (await ads.list(ctx.b.admin, {})).map(({ id }) => id);
    expect(all.indexOf(draftingId)).toBeLessThan(all.indexOf(endedId));
    expect(all.indexOf(draftId)).toBeLessThan(all.indexOf(endedId));

    const { status } = await ads.counts(ctx.b.admin, [ctx.b.id]);
    expect(status.DRAFT).toBe(2);
    // counted once, so the sum of the tabs stays right
    expect(status.DRAFTING).toBe(0);
    expect(Object.values(status).reduce((sum, n) => sum + n, 0)).toBe(3);
  });

  it('the view carries the draft lines with editedBy names', async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.DRAFT,
      createdByAi: true,
      brief: 'Spring sale.',
    });
    const copy = await ctx.prisma.adCopy.create({
      data: {
        adCampaignId: id,
        position: 0,
        name: 'Short',
        text: 'Written by hand',
        author: AdAuthor.HUMAN,
        authorId: ctx.a.admin,
        originalAiText: 'Run faster.',
      },
      select: { id: true },
    });
    const sources: AdDraftSources = {
      brandVoice: true,
      positioning: false,
      productId: null,
      productName: null,
      mediaCount: 1,
    };
    const startedAt = new Date().toISOString();
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: {
        draftLines: {
          startedAt,
          sources,
          lines: [
            {
              key: 'name',
              author: 'HUMAN',
              value: 'My own name',
              originalAi: 'Spring sale',
              rationale: 'Names the offer.',
              note: null,
              editedById: ctx.a.admin,
            },
            {
              key: 'objective',
              author: 'AI',
              value: AdObjective.SALES,
              originalAi: AdObjective.SALES,
              rationale: 'It sells.',
              note: null,
              editedById: null,
            },
            // the line still says AI: the copy row decides
            {
              key: 'copyShort',
              author: 'AI',
              value: 'Run faster.',
              originalAi: 'Run faster.',
              rationale: 'Short.',
              note: null,
              editedById: null,
              copyId: copy.id,
            },
          ],
        } as object,
      },
    });

    const view = await ads.get(ctx.a.admin, id);

    expect(view.draft?.startedAt).toBe(startedAt);
    expect(view.draft?.sources).toEqual(sources);
    expect(view.draft?.failure).toBeNull();
    const [name, objective, short] = view.draft!.lines;
    expect(name).toMatchObject({
      key: 'name',
      author: 'HUMAN',
      editedBy: { id: ctx.a.admin, name: 'Admin' },
    });
    expect(objective).toMatchObject({ author: 'AI', editedBy: null });
    expect(short).toMatchObject({
      key: 'copyShort',
      author: 'HUMAN',
      originalAi: 'Run faster.',
      copyId: copy.id,
      editedById: ctx.a.admin,
      editedBy: { id: ctx.a.admin, name: 'Admin' },
    });

    // a manual campaign has no draft
    const manual = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.DRAFT,
    });
    expect((await ads.get(ctx.a.admin, manual)).draft).toBeNull();
  });

  it('a non-admin gets 404 on every draft route', async () => {
    const drafting = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.DRAFTING,
      createdByAi: true,
    });
    const failed = await aiDraft(ctx.a.id, {
      line: 1,
      key: 'name',
      reason: 'ERROR',
    });

    for (const userId of [ctx.a.user, ctx.a.disabledAdmin, ctx.b.admin]) {
      await expect(
        draft.draft(userId, { organizationId: ctx.a.id, brief: 'Spring.' })
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(draft.stopDraft(userId, drafting)).rejects.toBeInstanceOf(
        NotFoundException
      );
      await expect(draft.retryDraft(userId, failed)).rejects.toBeInstanceOf(
        NotFoundException
      );
      await expect(
        draft.draftAgain(userId, failed, { brief: 'Spring.' })
      ).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(rawClient.workflow.start).not.toHaveBeenCalled();
    expect(handle.terminate).not.toHaveBeenCalled();
    expect((await row(drafting)).status).toBe(AdCampaignStatus.DRAFTING);
  });
});
