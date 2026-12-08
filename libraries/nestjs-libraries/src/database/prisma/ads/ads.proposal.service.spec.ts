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
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
  RequestMethod,
} from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { TemporalService } from 'nestjs-temporal-core';
import { WorkflowNotFoundError } from '@temporalio/common';
import {
  AdAccountStatus,
  AdAlertKind,
  AdAssetKind,
  AdAuthor,
  AdCampaignStatus,
  AdCurrency,
  AdMatch,
  AdObjective,
  AdPlatform,
  AdProposalStatus,
  AdSyncStatus,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
  OrderSeed,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import {
  AdCampaignView,
  AdsService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { AdsAccountsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.repository';
import { AdsRoasService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.roas.service';
import {
  AdProposalView,
  AdsProposalService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.service';
import { AdsDraftService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.draft.service';
import { BrandContextService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import { OpenaiService } from '@gitroom/nestjs-libraries/openai/openai.service';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { MediaRepository } from '@gitroom/nestjs-libraries/database/prisma/media/media.repository';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { buildCampaigns } from '@gitroom/nestjs-libraries/database/prisma/campaigns/test/campaigns.fixture';
import { PublicAdsController } from '@gitroom/backend/public-api/routes/v1/public.ads.controller';
import { PublicApiModule } from '@gitroom/backend/public-api/public.api.module';
import { ApiKeyOnlyGuard } from '@gitroom/backend/services/auth/api.key.only.guard';
import { RefuseTenantOverrideMiddleware } from '@gitroom/backend/services/auth/refuse.tenant.override.middleware';
import { PublicAuthMiddleware } from '@gitroom/backend/services/auth/public.auth.middleware';
import { ThrottlerOrgGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import {
  AdsAuthExpiredError,
  AdsSyncError,
  AdsSyncInput,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

// No real Temporal: the raw client and the workflow handle are stubs
const rawClient = { workflow: { start: vi.fn(), signalWithStart: vi.fn() } };
const handle = { terminate: vi.fn(), signal: vi.fn(), describe: vi.fn() };
const temporal = {
  client: { getRawClient: vi.fn(), getWorkflowHandle: vi.fn() },
};

// One stub provider per platform; each test says what its sync does
const providers = {
  [AdPlatform.META]: { platform: AdPlatform.META, name: 'Meta', sync: vi.fn() },
  [AdPlatform.GOOGLE_ADS]: {
    platform: AdPlatform.GOOGLE_ADS,
    name: 'Google Ads',
    sync: vi.fn(),
  },
};
const manager = {
  get: (platform: AdPlatform) => providers[platform],
} as unknown as AdsProviderManager;

// The agent: what the model answers, and the Brand Hub it reads
const openai = { draftAdLine: vi.fn() };
const brand = { buildForAgent: vi.fn() };

// The Media library: what the upload streamed to storage is saved as a row
const media = { saveFile: vi.fn() };

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const synced = (input: AdsSyncInput, platform: AdPlatform) => ({
  nativeType: platform === AdPlatform.META ? 'Sales' : 'Search',
  externalIds: { campaign: `remote-${input.campaign.trackingKey}` },
  texts: [],
  interests: [],
});

describe('AdsProposalService', () => {
  let ctx: AdsOrgs;
  let ads: AdsService;
  let sync: AdsSyncService;
  let roas: AdsRoasService;
  let proposals: AdsProposalService;
  let campaigns: CampaignsService;
  let image: string;
  let video: string;
  let source: string;

  const proposalOf = (campaignId: string) =>
    ctx.prisma.adProposal.findFirstOrThrow({
      where: { adCampaignId: campaignId },
      orderBy: { createdAt: 'desc' },
    });
  const campaignRow = (id: string) =>
    ctx.prisma.adCampaign.findUniqueOrThrow({ where: { id } });
  const alertsOf = (campaignId: string, kind: AdAlertKind) =>
    ctx.prisma.adAlert.findMany({
      where: { adCampaignId: campaignId, kind },
      orderBy: { createdAt: 'asc' },
      select: { key: true, data: true },
    });
  const started = () => rawClient.workflow.start.mock.calls;

  // An ACTIVE Sales campaign on Meta and Google Ads, both synced, with an
  // open loss alert
  const losing = async (
    platforms: AdPlatform[] = [AdPlatform.META, AdPlatform.GOOGLE_ADS],
    rows: {
      copies?: { name: string; text: string }[];
      mediaIds?: string[];
    } = {}
  ) => {
    for (const platform of platforms) {
      await ctx.seedAccount(ctx.a.id, platform, {
        pageId: platform === AdPlatform.META ? 'page-1' : null,
      });
    }
    const { id } = await ads.create(ctx.a.admin, {
      organizationId: ctx.a.id,
      name: `Spring sale ${Math.random().toString(36).slice(2, 8)}`,
      objective: AdObjective.SALES,
      landingUrl: 'https://shop.example.com/offer',
      platforms,
      audience: { ageMin: 18, ageMax: 45, interests: [] },
      dailyBudgetCents: 4000,
      copies: rows.copies ?? [{ name: 'One', text: 'Run faster' }],
      assets: (rows.mediaIds ?? [image]).map((mediaId) => ({ mediaId })),
    });
    expect((await ads.send(ctx.a.admin, id)).ok).toBe(true);
    expect((await ads.approve(ctx.a.admin, id)).ok).toBe(true);
    expect((await ads.start(ctx.a.admin, id)).ok).toBe(true);
    for (const platform of platforms) {
      await sync.syncPlatform(id, platform);
    }
    await sync.finish(id);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.ACTIVE);
    await ctx.prisma.adAlert.create({
      data: {
        organizationId: ctx.a.id,
        adCampaignId: id,
        kind: AdAlertKind.LOSING_MONEY,
        key: `losing-money:${id}:test`,
        data: {
          roas: 0.5,
          spentCents: 10000,
          revenueCents: 5000,
          currency: AdCurrency.USD,
        },
      },
    });
    rawClient.workflow.start.mockClear();
    rawClient.workflow.signalWithStart.mockClear();

    return id;
  };

  // "Turn off and propose V2", and the run the workflow reads first
  const propose = async (campaignId: string) => {
    expect(await roas.choose(ctx.a.admin, campaignId, 'V2')).toEqual({
      ok: true,
    });
    const { id } = await proposalOf(campaignId);
    const run = await proposals.run(id);
    expect(run).not.toBeNull();

    return { id, runId: run!.runId };
  };

  // What the workflow does when a platform refuses (C5-4): Google expired
  const onHold = async (campaignId: string) => {
    providers[AdPlatform.GOOGLE_ADS].sync.mockRejectedValue(
      new AdsAuthExpiredError('expired')
    );
    const { id, runId } = await propose(campaignId);
    expect(await proposals.turnOff(id, runId, AdPlatform.META, 1)).toBe('done');
    expect(await proposals.turnOff(id, runId, AdPlatform.GOOGLE_ADS, 1)).toBe(
      'failed'
    );
    expect(
      await proposals.hold(id, runId, AdPlatform.GOOGLE_ADS, 'ERROR', 1)
    ).toBe('done');

    return { id, runId };
  };

  // What the model answers: the plan of READ, and a copy for every other
  // call (by default a new text that fits 90 characters)
  const agent = (
    plan: Record<string, unknown> = {},
    copy: (instruction: string) => unknown = () => ({
      text: 'Run further, for less.',
      rationale: 'A new angle.',
    })
  ) =>
    openai.draftAdLine.mockImplementation(
      async (kind: string, context: string, instruction: string) =>
        kind === 'proposal'
          ? {
              findings: [
                {
                  title: 'Long copy loses',
                  body: 'It spent the most and sold the least.',
                  evidence: 'v-01: ROAS 0.5',
                },
              ],
              copies: [],
              assets: [],
              cut: null,
              dailyBudget: null,
              rationale: 'Keep what sells.',
              ...plan,
            }
          : copy(instruction)
    );
  const calls = (kind: string) =>
    openai.draftAdLine.mock.calls.filter(([called]) => called === kind);

  // V1 is off on every platform: what the workflow does before READ
  const off = async (campaignId: string) => {
    const { id, runId } = await propose(campaignId);
    const run = await proposals.run(id);
    for (const { key, platform } of run!.steps) {
      if (key === 'OFF' && platform) {
        expect(await proposals.turnOff(id, runId, platform, 1)).toBe('done');
      }
    }
    expect(await proposals.offDone(id, runId)).toBe('done');

    return { id, runId };
  };

  // The agent's steps of one run, as the workflow calls them
  const writeAll = async (id: string, runId: string) => {
    const { copies } = (await proposals.run(id))!;
    const results: string[] = [];
    for (let index = 0; index < copies; index++) {
      results.push(await proposals.writeCopy(id, runId, index));
    }

    return results;
  };
  const agentRun = async (id: string, runId: string) => {
    expect(await proposals.read(id, runId)).toBe('done');
    const results = await writeAll(id, runId);
    expect(await proposals.limits(id, runId)).toBe('done');
    expect(await proposals.finishRun(id, runId)).toBe('done');

    return results;
  };

  // C5-8: a campaign with an image and a video whose agent planned a cut
  // while the render worker was online, its copies written: the workflow is
  // at the CUT step
  const toCut = async (plan: Record<string, unknown> = {}) => {
    const id = await losing(undefined, { mediaIds: [image, video] });
    const { id: proposalId, runId } = await off(id);
    await campaigns.heartbeat(ctx.a.id);
    agent({
      cut: { from: 'Video B', seconds: 15, replaces: null },
      ...plan,
    });
    expect(await proposals.read(proposalId, runId)).toBe('done');
    await writeAll(proposalId, runId);

    return { id, proposalId, runId };
  };
  // What the upload streamed to storage, as multer hands it over
  const uploaded = (ext = 'mp4') => {
    const name = `cut-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    return { filename: name, path: `https://fixture.test/${name}` };
  };
  const cutStep = async (campaignId: string) =>
    ((await proposalOf(campaignId)).steps as { key: string }[]).find(
      ({ key }) => key === 'CUT'
    );

  const rowsOf = (campaignId: string, version: number) =>
    Promise.all([
      ctx.prisma.adCopy.findMany({
        where: { adCampaignId: campaignId, version, deletedAt: null },
        orderBy: { position: 'asc' },
      }),
      ctx.prisma.adAsset.findMany({
        where: { adCampaignId: campaignId, version, deletedAt: null },
        orderBy: { position: 'asc' },
      }),
    ]);

  const threeCopies = [
    { name: 'One', text: 'Run faster' },
    { name: 'Two', text: 'Run longer' },
    { name: 'Three', text: 'Run cheaper' },
  ];
  // One kept, Two rewritten, Three replaced by Proof
  const threeActions = {
    copies: [
      { name: 'One', action: 'KEEP', newName: null, reason: 'It sells.' },
      {
        name: 'Two',
        action: 'REWRITE',
        newName: null,
        reason: 'Too vague.',
      },
      {
        name: 'Three',
        action: 'REPLACE',
        newName: 'Proof',
        reason: 'Price does not sell.',
      },
    ],
  };
  const copyText = (instruction: string) => ({
    text: instruction.includes('"Proof"')
      ? '9 of 10 runners finish faster.'
      : 'Run longer, rest less.',
    rationale: 'A new angle.',
  });

  // C5-10: a campaign whose V2 proposal the agent wrote from the plan: READY
  const ready = async (
    rows: Parameters<typeof losing>[1] = {},
    plan: Record<string, unknown> = {}
  ) => {
    const id = await losing(undefined, rows);
    const { id: proposalId, runId } = await off(id);
    agent(plan, copyText);
    await agentRun(proposalId, runId);
    expect((await proposalOf(id)).status).toBe(AdProposalStatus.READY);

    return { id, proposalId };
  };
  const viewOf = async (campaignId: string) =>
    (await proposals.view(ctx.a.admin, campaignId))!;
  // What the editor sends back: the proposal as it was opened
  const editOf = (view: AdProposalView) => ({
    expectedUpdatedAt: view.updatedAt,
    dailyBudgetCents: view.dailyBudgetCents,
    copies: view.copies.map(({ id, name, text }) => ({ id, name, text })),
    assets: view.assets.map(({ id, mediaId }) => ({ id, mediaId })),
  });
  // "Approve and launch V2" on the proposal as it was opened
  const approveOf = async (campaignId: string) =>
    proposals.approve(ctx.a.admin, campaignId, {
      expectedUpdatedAt: (await viewOf(campaignId)).updatedAt,
    });
  const deploymentsOf = (campaignId: string) =>
    ctx.prisma.adDeployment.findMany({
      where: { adCampaignId: campaignId },
      orderBy: { platform: 'asc' },
      select: { platform: true, syncStatus: true },
    });
  // Review Focus 4: nothing switched, and the proposal is still READY
  const unchanged = async (
    campaignId: string,
    deployments: { platform: AdPlatform; syncStatus: AdSyncStatus }[]
  ) => {
    expect(await campaignRow(campaignId)).toMatchObject({
      version: 1,
      status: AdCampaignStatus.PAUSED,
      dailyBudgetCents: 4000,
    });
    expect(await proposalOf(campaignId)).toMatchObject({
      status: AdProposalStatus.READY,
      decidedById: null,
      decidedAt: null,
    });
    const [copies, assets] = await rowsOf(campaignId, 1);
    expect([...copies, ...assets].every(({ enabled }) => enabled)).toBe(true);
    expect(
      await ctx.prisma.adVariant.count({
        where: { adCampaignId: campaignId, version: 2 },
      })
    ).toBe(0);
    expect(await deploymentsOf(campaignId)).toEqual(deployments);
  };

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    const accounts = new AdsAccountsService(
      new AdsAccountsRepository(
        new PrismaRepository<'adAccount'>(ctx.prisma),
        new EncryptionService()
      ),
      ctx.repository,
      manager,
      new EncryptionService()
    );
    sync = new AdsSyncService(
      ctx.repository,
      accounts,
      manager,
      temporal as unknown as TemporalService
    );
    ads = new AdsService(
      ctx.repository,
      {} as MediaService,
      sync,
      ctx.metrics,
      ctx.sales
    );
    campaigns = new CampaignsService(
      buildCampaigns(ctx.prisma),
      {} as PostsService,
      ads
    );
    proposals = new AdsProposalService(
      ads,
      ctx.repository,
      ctx.proposals,
      sync,
      temporal as unknown as TemporalService,
      ctx.metrics,
      ctx.sales,
      new AdsDraftService(
        ctx.repository,
        ads,
        brand as unknown as BrandContextService,
        openai as unknown as OpenaiService,
        temporal as unknown as TemporalService
      ),
      openai as unknown as OpenaiService,
      campaigns,
      media as unknown as MediaService
    );
    roas = new AdsRoasService(
      ads,
      ctx.repository,
      ctx.metrics,
      ctx.sales,
      proposals
    );
    image = await ctx.seedMedia(ctx.a.id, 'image');
    video = await ctx.seedMedia(ctx.a.id, 'video');
    // org A sells through a gateway, so its Sales campaigns can go out
    source = await ctx.seedSalesSource(ctx.a.id);
  });

  beforeEach(async () => {
    const orgs = { organizationId: { in: [ctx.a.id, ctx.b.id] } };
    await ctx.prisma.adCampaign.deleteMany({ where: orgs });
    await ctx.prisma.adAccount.deleteMany({ where: orgs });
    await ctx.prisma.adAlert.deleteMany({ where: orgs });
    // the render worker of each organization is offline
    await ctx.prisma.campaignRenderWorker.deleteMany({ where: orgs });
    await ctx.prisma.organization.updateMany({
      where: { id: { in: [ctx.a.id, ctx.b.id] } },
      data: { adsMonthlyLimitCents: null, adsCurrency: AdCurrency.USD },
    });
    vi.spyOn(ads, 'checkLanding').mockResolvedValue({ ok: true, status: 200 });
    // the failures these tests cause on purpose are logged, not printed
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    temporal.client.getRawClient.mockReturnValue(rawClient);
    temporal.client.getWorkflowHandle.mockResolvedValue(handle);
    rawClient.workflow.start.mockResolvedValue({});
    rawClient.workflow.signalWithStart.mockResolvedValue({});
    handle.terminate.mockResolvedValue(undefined);
    handle.signal.mockResolvedValue(undefined);
    // the workflow of a proposal is still there
    handle.describe.mockResolvedValue({ status: { name: 'RUNNING' } });
    brand.buildForAgent.mockResolvedValue('# Brand\n\nWe make shoes.');
    const library = new MediaRepository(
      new PrismaRepository<'media'>(ctx.prisma)
    );
    media.saveFile.mockImplementation(
      (orgId: string, name: string, path: string) =>
        library.saveFile(orgId, name, path)
    );
    for (const provider of Object.values(providers)) {
      provider.sync.mockImplementation(async (input: AdsSyncInput) =>
        synced(input, provider.platform)
      );
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    temporal.client.getRawClient.mockReset();
    temporal.client.getWorkflowHandle.mockReset();
    rawClient.workflow.start.mockReset();
    rawClient.workflow.signalWithStart.mockReset();
    handle.terminate.mockReset();
    handle.signal.mockReset();
    handle.describe.mockReset();
    openai.draftAdLine.mockReset();
    brand.buildForAgent.mockReset();
    media.saveFile.mockReset();
    for (const provider of Object.values(providers)) {
      provider.sync.mockReset();
    }
  });

  afterAll(async () => {
    await ctx.prisma.campaignRenderWorker.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
    await ctx.cleanup();
  });

  it('turn off and propose V2 pauses V1 and starts the workflow', async () => {
    const id = await losing();
    const request = vi.spyOn(sync, 'request');

    expect(await roas.choose(ctx.a.admin, id, 'V2')).toEqual({ ok: true });

    // V1 is off in Postiz at once, and its platforms wait for the workflow
    const campaign = await campaignRow(id);
    expect(campaign.status).toBe(AdCampaignStatus.PAUSED);
    const deployments = await ctx.prisma.adDeployment.findMany({
      where: { adCampaignId: id },
    });
    expect(deployments.map(({ syncStatus }) => syncStatus)).toEqual([
      AdSyncStatus.PENDING,
      AdSyncStatus.PENDING,
    ]);
    // the workflow syncs each platform itself
    expect(request).not.toHaveBeenCalled();
    expect(rawClient.workflow.signalWithStart).not.toHaveBeenCalled();

    const proposal = await proposalOf(id);
    expect(proposal).toMatchObject({
      organizationId: ctx.a.id,
      version: 2,
      status: AdProposalStatus.WORKING,
      dailyBudgetCents: 4000,
      agentDailyBudgetCents: 4000,
      startedById: ctx.a.admin,
      failure: null,
    });
    const next = { state: 'NEXT', at: null, tries: 0, params: {} };
    expect(proposal.steps).toEqual([
      { key: 'OFF', platform: AdPlatform.META, ...next },
      { key: 'OFF', platform: AdPlatform.GOOGLE_ADS, ...next },
      { key: 'READ', platform: null, ...next },
      { key: 'COPIES', platform: null, ...next },
      { key: 'CUT', platform: null, ...next },
      { key: 'LIMITS', platform: null, ...next },
    ]);

    expect(started()).toHaveLength(1);
    const [name, options] = started()[0];
    expect(name).toBe('adProposalWorkflow');
    expect(options).toMatchObject({
      workflowId: `ad_proposal_${proposal.id}`,
      taskQueue: 'main',
      workflowIdConflictPolicy: 'TERMINATE_EXISTING',
      args: [{ proposalId: proposal.id, from: 1, runId: proposal.runId }],
    });
    expect(options.typedSearchAttributes).toBeDefined();

    // the alert records the choice
    const [alert] = await ctx.prisma.adAlert.findMany({
      where: { adCampaignId: id, kind: AdAlertKind.LOSING_MONEY },
    });
    expect(alert).toMatchObject({ choice: 'V2', choiceById: ctx.a.admin });

    // the campaign and the proposal say so
    expect((await ads.get(ctx.a.admin, id)).proposal).toEqual({
      id: proposal.id,
      status: AdProposalStatus.WORKING,
      version: 2,
    });
    const view = await proposals.view(ctx.a.admin, id);
    expect(view).toMatchObject({
      id: proposal.id,
      campaignId: id,
      version: 2,
      fromVersion: 1,
      status: AdProposalStatus.WORKING,
      startedBy: { id: ctx.a.admin, name: 'Admin' },
      steps: proposal.steps,
      failure: null,
      results: null,
      findings: [],
      copies: [],
      assets: [],
      removed: [],
      variants: [],
      dailyBudgetCents: 4000,
      agentDailyBudgetCents: 4000,
      fromDailyBudgetCents: 4000,
      budgetChange: 'KEPT',
      cut: null,
      editedBy: [],
      turnedOffBy: { id: ctx.a.admin, name: 'Admin' },
    });

    // the workflow turns each platform off, then tells the admins
    const run = await proposals.run(proposal.id);
    expect(run).toEqual({
      runId: proposal.runId,
      from: 1,
      copies: 0,
      steps: [
        { key: 'OFF', platform: AdPlatform.META, state: 'NEXT' },
        { key: 'OFF', platform: AdPlatform.GOOGLE_ADS, state: 'NEXT' },
        { key: 'READ', platform: null, state: 'NEXT' },
        { key: 'COPIES', platform: null, state: 'NEXT' },
        { key: 'CUT', platform: null, state: 'NEXT' },
        { key: 'LIMITS', platform: null, state: 'NEXT' },
      ],
    });
    for (const platform of [AdPlatform.META, AdPlatform.GOOGLE_ADS]) {
      expect(
        await proposals.turnOff(proposal.id, run!.runId, platform, 1)
      ).toBe('done');
      expect(providers[platform].sync.mock.calls.at(-1)![0]).toMatchObject({
        campaign: { wanted: 'PAUSED' },
      });
    }
    expect(await proposals.offDone(proposal.id, run!.runId)).toBe('done');

    const off = await proposalOf(id);
    expect(off.status).toBe(AdProposalStatus.WORKING);
    expect(off.steps).toMatchObject([
      { key: 'OFF', state: 'DONE', params: { nativeType: 'Sales' } },
      { key: 'OFF', state: 'DONE', params: { nativeType: 'Search' } },
      { key: 'READ', state: 'NEXT' },
      { key: 'COPIES', state: 'NEXT' },
      { key: 'CUT', state: 'NEXT' },
      { key: 'LIMITS', state: 'NEXT' },
    ]);
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_V1_OFF)).toEqual([
      {
        key: `proposal-off:${proposal.id}`,
        data: {
          proposalId: proposal.id,
          version: 2,
          platforms: [AdPlatform.META, AdPlatform.GOOGLE_ADS],
        },
      },
    ]);
    // written once
    expect(await proposals.offDone(proposal.id, run!.runId)).toBe('done');
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_V1_OFF)).toHaveLength(1);
  });

  it('a campaign that is not on Google Ads has no limits step', async () => {
    const id = await losing([AdPlatform.META]);
    await roas.choose(ctx.a.admin, id, 'V2');

    expect(
      ((await proposalOf(id)).steps as { key: string }[]).map(({ key }) => key)
    ).toEqual(['OFF', 'READ', 'COPIES', 'CUT']);
  });

  it('two presses make one proposal', async () => {
    const id = await losing();

    const results = await Promise.all([
      roas.choose(ctx.a.admin, id, 'V2'),
      roas.choose(ctx.a.admin, id, 'V2'),
    ]);

    expect(results).toContainEqual({ ok: true });
    expect(results).toContainEqual({ ok: false, reason: 'NO_ALERT' });
    expect(
      await ctx.prisma.adProposal.count({ where: { adCampaignId: id } })
    ).toBe(1);
    expect(started()).toHaveLength(1);
  });

  it('a refused turn-off puts the proposal on hold', async () => {
    const id = await losing();
    const { id: proposalId, runId } = await onHold(id);

    const held = await proposalOf(id);
    expect(held.status).toBe(AdProposalStatus.ON_HOLD);
    expect(held.failure).toEqual({
      step: 2,
      key: 'OFF',
      platform: AdPlatform.GOOGLE_ADS,
      reason: 'ACCOUNT_EXPIRED',
      at: expect.any(String),
    });
    // the steps after the failed one wait
    expect(held.steps).toMatchObject([
      { key: 'OFF', state: 'DONE', params: { nativeType: 'Sales' } },
      {
        key: 'OFF',
        state: 'FAILED',
        tries: 1,
        params: { reason: 'ACCOUNT_EXPIRED', tries: 1 },
      },
      { key: 'READ', state: 'NEXT', at: null },
      { key: 'COPIES', state: 'NEXT', at: null },
      { key: 'CUT', state: 'NEXT', at: null },
      { key: 'LIMITS', state: 'NEXT', at: null },
    ]);
    const failure = held.failure as { at: string };
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_FAILED)).toEqual([
      {
        key: `proposal-failed:${proposalId}:2:${failure.at}`,
        data: {
          proposalId,
          version: 2,
          state: 'ON_HOLD',
          step: 2,
          key: 'OFF',
          platform: AdPlatform.GOOGLE_ADS,
          reason: 'ACCOUNT_EXPIRED',
          label: null,
          notOff: [AdPlatform.GOOGLE_ADS],
        },
      },
    ]);
    // nothing of V2 is read or written
    expect(held.results).toBeNull();
    expect(held.findings).toEqual([]);
    expect(held.parts).toEqual([]);
    expect(
      await ctx.prisma.adCopy.count({ where: { adCampaignId: id, version: 2 } })
    ).toBe(0);
    // #26: V1 may still run there
    expect(await viewOf(id)).toMatchObject({
      status: AdProposalStatus.ON_HOLD,
      notOff: [AdPlatform.GOOGLE_ADS],
    });

    // the hourly try finds the account expired: still refused, one alert
    expect(
      await proposals.turnOff(proposalId, runId, AdPlatform.GOOGLE_ADS, 1)
    ).toBe('failed');
    expect(
      await proposals.hold(proposalId, runId, AdPlatform.GOOGLE_ADS, 'ERROR', 1)
    ).toBe('done');
    const again = await proposalOf(id);
    expect(again.status).toBe(AdProposalStatus.ON_HOLD);
    expect((again.steps as { tries: number }[])[1].tries).toBe(2);
    expect(again.failure).toEqual(held.failure);
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_FAILED)).toHaveLength(1);
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_V1_OFF)).toHaveLength(0);
  });

  it('try again continues once the platform is off', async () => {
    const id = await losing();
    const { id: proposalId, runId } = await onHold(id);

    // "Try again" wakes the running workflow up
    expect(await proposals.retry(ctx.a.admin, id)).toMatchObject({
      status: AdProposalStatus.ON_HOLD,
    });
    expect((await proposalOf(id)).runId).toBe(runId);
    expect(temporal.client.getWorkflowHandle).toHaveBeenCalledWith(
      `ad_proposal_${proposalId}`
    );
    expect(handle.signal).toHaveBeenCalledWith('adProposalAgain');
    expect(started()).toHaveLength(1);

    // reconnected, but the platform limits the calls: thrown so Temporal
    // tries again, and after the last of 3 attempts it is still on hold
    await ctx.prisma.adAccount.updateMany({
      where: { organizationId: ctx.a.id },
      data: { status: AdAccountStatus.CONNECTED },
    });
    providers[AdPlatform.GOOGLE_ADS].sync.mockRejectedValue(
      new AdsSyncError('RATE_LIMITED', 'Too many calls')
    );
    for (const attempt of [1, 2, 3]) {
      await expect(
        proposals.turnOff(proposalId, runId, AdPlatform.GOOGLE_ADS, attempt)
      ).rejects.toBeInstanceOf(AdsSyncError);
    }
    expect(
      await proposals.hold(proposalId, runId, AdPlatform.GOOGLE_ADS, 'ERROR', 3)
    ).toBe('done');
    const limited = await proposalOf(id);
    expect(limited.status).toBe(AdProposalStatus.ON_HOLD);
    expect((limited.steps as unknown[])[1]).toMatchObject({
      state: 'FAILED',
      tries: 4,
      params: { reason: 'RATE_LIMITED', tries: 4 },
    });

    // the next try turns it off: the proposal continues by itself
    providers[AdPlatform.GOOGLE_ADS].sync.mockImplementation(
      async (input: AdsSyncInput) => synced(input, AdPlatform.GOOGLE_ADS)
    );
    expect(
      await proposals.turnOff(proposalId, runId, AdPlatform.GOOGLE_ADS, 1)
    ).toBe('done');
    expect(await proposals.offDone(proposalId, runId)).toBe('done');

    const working = await proposalOf(id);
    expect(working.status).toBe(AdProposalStatus.WORKING);
    expect(working.failure).toBeNull();
    expect(working.steps).toMatchObject([
      { state: 'DONE' },
      { state: 'DONE', tries: 5, params: { nativeType: 'Search' } },
      { key: 'READ', state: 'NEXT' },
      { key: 'COPIES', state: 'NEXT' },
      { key: 'CUT', state: 'NEXT' },
      { key: 'LIMITS', state: 'NEXT' },
    ]);
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_V1_OFF)).toHaveLength(1);
  });

  it('a turn-off counts every attempt as a try', async () => {
    const id = await losing();
    const { id: proposalId, runId } = await propose(id);
    const google = async () => (await proposalOf(id)).steps as unknown[];

    // two attempts throw, so Temporal tries again; the third is refused
    providers[AdPlatform.GOOGLE_ADS].sync.mockRejectedValue(
      new AdsSyncError('RATE_LIMITED', 'Too many calls')
    );
    for (const attempt of [1, 2]) {
      await expect(
        proposals.turnOff(proposalId, runId, AdPlatform.GOOGLE_ADS, attempt)
      ).rejects.toBeInstanceOf(AdsSyncError);
      expect((await google())[1]).toMatchObject({
        state: 'RUNNING',
        tries: attempt,
      });
    }
    providers[AdPlatform.GOOGLE_ADS].sync.mockRejectedValue(
      new AdsAuthExpiredError('expired')
    );
    expect(
      await proposals.turnOff(proposalId, runId, AdPlatform.GOOGLE_ADS, 3)
    ).toBe('failed');
    // the workflow only knows the last attempt returned
    expect(
      await proposals.hold(proposalId, runId, AdPlatform.GOOGLE_ADS, 'ERROR', 1)
    ).toBe('done');
    expect((await google())[1]).toMatchObject({
      state: 'FAILED',
      tries: 3,
      params: { reason: 'ACCOUNT_EXPIRED', tries: 3 },
    });

    // and when every attempt threw, it says 3 as well
    providers[AdPlatform.GOOGLE_ADS].sync.mockImplementation(
      async (input: AdsSyncInput) => synced(input, AdPlatform.GOOGLE_ADS)
    );
    const other = await losing();
    const second = await propose(other);
    providers[AdPlatform.GOOGLE_ADS].sync.mockRejectedValue(
      new AdsSyncError('RATE_LIMITED', 'Too many calls')
    );
    for (const attempt of [1, 2, 3]) {
      await expect(
        proposals.turnOff(
          second.id,
          second.runId,
          AdPlatform.GOOGLE_ADS,
          attempt
        )
      ).rejects.toBeInstanceOf(AdsSyncError);
    }
    await proposals.hold(
      second.id,
      second.runId,
      AdPlatform.GOOGLE_ADS,
      'ERROR',
      3
    );
    expect(((await proposalOf(other)).steps as unknown[])[1]).toMatchObject({
      state: 'FAILED',
      tries: 3,
      params: { reason: 'RATE_LIMITED', tries: 3 },
    });
  });

  it('try again restarts a proposal on hold whose workflow is gone', async () => {
    const gone = [
      () =>
        handle.describe.mockRejectedValue(
          new WorkflowNotFoundError('not found', 'ad_proposal_x', undefined)
        ),
      () => handle.describe.mockResolvedValue({ status: { name: 'FAILED' } }),
    ];
    for (const workflowIsGone of gone) {
      const id = await losing();
      const { id: proposalId, runId } = await onHold(id);
      workflowIsGone();
      rawClient.workflow.start.mockClear();

      expect(await proposals.retry(ctx.a.admin, id)).toMatchObject({
        status: AdProposalStatus.WORKING,
        failure: null,
      });

      // a new run from the OFF that failed, which waits to be tried again
      expect(handle.signal).not.toHaveBeenCalled();
      const restarted = await proposalOf(id);
      expect(restarted.runId).not.toBe(runId);
      expect(restarted.steps).toMatchObject([
        { state: 'DONE' },
        { state: 'NEXT', tries: 1 },
        { key: 'READ', state: 'NEXT' },
        { key: 'COPIES', state: 'NEXT' },
        { key: 'CUT', state: 'NEXT' },
        { key: 'LIMITS', state: 'NEXT' },
      ]);
      expect(started()).toHaveLength(1);
      expect(started()[0][1]).toMatchObject({
        workflowId: `ad_proposal_${proposalId}`,
        workflowIdConflictPolicy: 'TERMINATE_EXISTING',
        args: [{ proposalId, from: 2 }],
      });
      expect(await proposals.run(proposalId)).toMatchObject({
        runId: restarted.runId,
        from: 2,
      });
      // a step of the old run changes nothing
      expect(
        await proposals.turnOff(proposalId, runId, AdPlatform.GOOGLE_ADS, 1)
      ).toBe('stopped');
    }
  });

  it('two refusing platforms are both tried again', async () => {
    const id = await losing();
    const refuses = (platform: AdPlatform) =>
      providers[platform].sync.mockRejectedValue(
        new AdsSyncError('REJECTED', 'Refused')
      );
    const comesBack = (platform: AdPlatform) =>
      providers[platform].sync.mockImplementation(async (input: AdsSyncInput) =>
        synced(input, platform)
      );
    const offStates = async () =>
      ((await proposalOf(id)).steps as { key: string; state: string }[])
        .filter(({ key }) => key === 'OFF')
        .map(({ state }) => state);
    const failureOf = async () =>
      (await proposalOf(id)).failure as { step: number; platform: string };

    // both refuse, and Google's hold lands first
    refuses(AdPlatform.META);
    refuses(AdPlatform.GOOGLE_ADS);
    const { id: proposalId, runId } = await propose(id);
    for (const platform of [AdPlatform.GOOGLE_ADS, AdPlatform.META]) {
      expect(await proposals.turnOff(proposalId, runId, platform, 1)).toBe(
        'failed'
      );
      expect(
        await proposals.hold(proposalId, runId, platform, 'ERROR', 1)
      ).toBe('done');
    }
    expect(await failureOf()).toMatchObject({
      step: 2,
      platform: AdPlatform.GOOGLE_ADS,
    });
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_FAILED)).toHaveLength(2);

    // 7 days later it stops: V1 may still run on both
    expect(await proposals.stop(proposalId, runId, 2, 'ERROR')).toBe('done');
    const [, , stoppedAlert] = await alertsOf(id, AdAlertKind.PROPOSAL_FAILED);
    expect(stoppedAlert.data).toMatchObject({
      state: 'STOPPED',
      platform: AdPlatform.GOOGLE_ADS,
      reason: 'REJECTED',
      notOff: [AdPlatform.META, AdPlatform.GOOGLE_ADS],
    });

    // Try again: both are tried again, not only the one the failure names
    await proposals.retry(ctx.a.admin, id);
    expect(await offStates()).toEqual(['NEXT', 'NEXT']);
    const second = await proposalOf(id);
    const run = await proposals.run(proposalId);
    expect(
      run!.steps.filter(({ key, state }) => key === 'OFF' && state !== 'DONE')
    ).toHaveLength(2);

    // Meta refuses again first, then Google
    for (const platform of [AdPlatform.META, AdPlatform.GOOGLE_ADS]) {
      expect(
        await proposals.turnOff(proposalId, second.runId, platform, 1)
      ).toBe('failed');
      await proposals.hold(proposalId, second.runId, platform, 'ERROR', 1);
    }
    expect(await failureOf()).toMatchObject({
      step: 1,
      platform: AdPlatform.META,
    });

    // Meta comes back: the failure moves to Google, which still refuses,
    // and the run is not done while Google runs V1
    comesBack(AdPlatform.META);
    expect(
      await proposals.turnOff(proposalId, second.runId, AdPlatform.META, 1)
    ).toBe('done');
    expect(await failureOf()).toMatchObject({
      step: 2,
      platform: AdPlatform.GOOGLE_ADS,
      reason: 'REJECTED',
    });
    expect(await proposals.offDone(proposalId, second.runId)).toBe('stopped');
    expect((await proposalOf(id)).status).toBe(AdProposalStatus.ON_HOLD);
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_V1_OFF)).toHaveLength(0);

    // Google comes back: every OFF is DONE, and the run goes on
    comesBack(AdPlatform.GOOGLE_ADS);
    expect(
      await proposals.turnOff(
        proposalId,
        second.runId,
        AdPlatform.GOOGLE_ADS,
        1
      )
    ).toBe('done');
    expect(await offStates()).toEqual(['DONE', 'DONE']);
    expect(await proposals.offDone(proposalId, second.runId)).toBe('done');
    const working = await proposalOf(id);
    expect(working.status).toBe(AdProposalStatus.WORKING);
    expect(working.failure).toBeNull();
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_V1_OFF)).toHaveLength(1);
  });

  it('once V1 is off everywhere, a sync pass settles it', async () => {
    const id = await losing();
    const request = vi.spyOn(sync, 'request');
    const { id: proposalId, runId } = await propose(id);
    for (const platform of [AdPlatform.META, AdPlatform.GOOGLE_ADS]) {
      expect(await proposals.turnOff(proposalId, runId, platform, 1)).toBe(
        'done'
      );
    }
    // a pass already in flight may have pushed ACTIVE after the OFF steps:
    // one more pass converges on PAUSED
    expect(request).not.toHaveBeenCalled();
    expect(await proposals.offDone(proposalId, runId)).toBe('done');
    expect(request.mock.calls).toEqual([[id]]);
    expect(rawClient.workflow.signalWithStart).toHaveBeenCalledWith(
      'adSyncWorkflow',
      expect.objectContaining({ workflowId: `ad_sync_${id}` })
    );

    // Temporal down: the proposal goes on all the same
    const other = await losing();
    const second = await propose(other);
    temporal.client.getRawClient.mockReturnValue(null);
    for (const platform of [AdPlatform.META, AdPlatform.GOOGLE_ADS]) {
      await proposals.turnOff(second.id, second.runId, platform, 1);
    }
    expect(await proposals.offDone(second.id, second.runId)).toBe('done');
    expect((await proposalOf(other)).status).toBe(AdProposalStatus.WORKING);
  });

  it('a turn-off whose run was lost asks for a sync pass', async () => {
    const id = await losing();
    const request = vi.spyOn(sync, 'request');
    const { id: proposalId, runId } = await propose(id);
    // the proposal is cancelled while Meta is being turned off
    providers[AdPlatform.META].sync.mockImplementation(
      async (input: AdsSyncInput) => {
        await proposals.cancel(ctx.a.admin, id);
        return synced(input, AdPlatform.META);
      }
    );

    expect(await proposals.turnOff(proposalId, runId, AdPlatform.META, 1)).toBe(
      'stopped'
    );

    expect(request.mock.calls).toEqual([[id]]);
  });

  it('a step finishing after cancel changes nothing', async () => {
    const id = await losing();
    const { id: proposalId, runId } = await propose(id);
    const { copyIds, assetIds } = await ctx.seedVersionRows(id, 2, {
      copies: ['Run further'],
      mediaIds: [image],
    });

    // the admin cancels while Meta is being turned off
    let steps: unknown;
    providers[AdPlatform.META].sync.mockImplementation(
      async (input: AdsSyncInput) => {
        await proposals.cancel(ctx.a.admin, id);
        steps = (await proposalOf(id)).steps;

        return synced(input, AdPlatform.META);
      }
    );
    expect(await proposals.turnOff(proposalId, runId, AdPlatform.META, 1)).toBe(
      'stopped'
    );

    const cancelled = await proposalOf(id);
    expect(cancelled.status).toBe(AdProposalStatus.DISCARDED);
    expect(cancelled.steps).toEqual(steps);
    expect(handle.terminate).toHaveBeenCalled();
    expect(temporal.client.getWorkflowHandle).toHaveBeenCalledWith(
      `ad_proposal_${proposalId}`
    );
    // the rows it wrote for V2 are removed; V1 stays off
    const copies = await ctx.prisma.adCopy.findMany({
      where: { id: { in: copyIds } },
    });
    const assets = await ctx.prisma.adAsset.findMany({
      where: { id: { in: assetIds } },
    });
    expect([...copies, ...assets].every(({ deletedAt }) => !!deletedAt)).toBe(
      true
    );
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.PAUSED);

    // whatever finishes later writes nothing
    expect(
      await proposals.turnOff(proposalId, runId, AdPlatform.GOOGLE_ADS, 1)
    ).toBe('stopped');
    expect(
      await proposals.hold(proposalId, runId, AdPlatform.META, 'ERROR', 1)
    ).toBe('stopped');
    expect(await proposals.offDone(proposalId, runId)).toBe('stopped');
    expect(await proposals.stop(proposalId, runId, 3, 'TIMEOUT')).toBe(
      'stopped'
    );
    expect(await proposals.run(proposalId)).toBeNull();
    const after = await proposalOf(id);
    expect(after.status).toBe(AdProposalStatus.DISCARDED);
    expect(after.steps).toEqual(steps);
    expect(after.failure).toBeNull();
    expect(
      await ctx.prisma.adAlert.count({
        where: {
          adCampaignId: id,
          kind: {
            in: [AdAlertKind.PROPOSAL_FAILED, AdAlertKind.PROPOSAL_V1_OFF],
          },
        },
      })
    ).toBe(0);
    expect(await proposals.view(ctx.a.admin, id)).toBeNull();
    expect((await ads.get(ctx.a.admin, id)).proposal).toBeNull();
  });

  it("try again from an old proposal's alert changes nothing", async () => {
    const id = await losing();
    const { id: proposalId } = await onHold(id);
    const before = await proposalOf(id);

    // the button of an alert of another proposal of this campaign
    await expect(
      proposals.retry(ctx.a.admin, id, 'an-older-proposal')
    ).rejects.toBeInstanceOf(ConflictException);
    expect(handle.signal).not.toHaveBeenCalled();
    expect(started()).toHaveLength(1);
    expect(await proposalOf(id)).toEqual(before);

    // the alert of this proposal still tries again
    await proposals.retry(ctx.a.admin, id, proposalId);
    expect(handle.signal).toHaveBeenCalledWith('adProposalAgain');
  });

  it('cancel, discard and retry follow the status', async () => {
    const id = await losing();
    await propose(id);

    // only a READY proposal is discarded, and a WORKING one is not retried
    await expect(proposals.discard(ctx.a.admin, id)).rejects.toBeInstanceOf(
      ConflictException
    );
    await expect(proposals.retry(ctx.a.admin, id)).rejects.toBeInstanceOf(
      ConflictException
    );

    const proposal = await proposalOf(id);
    await ctx.prisma.adProposal.update({
      where: { id: proposal.id },
      data: { status: AdProposalStatus.READY },
    });
    await expect(proposals.cancel(ctx.a.admin, id)).rejects.toBeInstanceOf(
      ConflictException
    );
    handle.terminate.mockRejectedValue(
      new WorkflowNotFoundError('not found', 'ad_proposal_x', undefined)
    );
    await proposals.discard(ctx.a.admin, id);
    expect((await proposalOf(id)).status).toBe(AdProposalStatus.DISCARDED);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.PAUSED);

    // nothing open any more
    await expect(proposals.cancel(ctx.a.admin, id)).rejects.toBeInstanceOf(
      ConflictException
    );
  });

  it('temporal down still turns V1 off', async () => {
    const id = await losing();
    const request = vi.spyOn(sync, 'request');
    rawClient.workflow.start.mockRejectedValue(new Error('connection refused'));

    expect(await roas.choose(ctx.a.admin, id, 'V2')).toEqual({ ok: true });

    const stopped = await proposalOf(id);
    expect(stopped.status).toBe(AdProposalStatus.STOPPED);
    expect(stopped.failure).toEqual({
      step: 1,
      key: 'OFF',
      platform: AdPlatform.META,
      reason: 'UNAVAILABLE',
      at: expect.any(String),
    });
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.PAUSED);
    // the sync turns V1 off instead
    expect(request).toHaveBeenCalledWith(id);
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_FAILED)).toMatchObject([
      {
        data: {
          state: 'STOPPED',
          step: 1,
          reason: 'UNAVAILABLE',
          // none was turned off by the proposal yet
          notOff: [AdPlatform.META, AdPlatform.GOOGLE_ADS],
        },
      },
    ]);

    // back up: "Try again" starts a new run from the failed step
    rawClient.workflow.start.mockResolvedValue({});
    expect(await proposals.retry(ctx.a.admin, id)).toMatchObject({
      status: AdProposalStatus.WORKING,
      failure: null,
    });
    const retried = await proposalOf(id);
    expect(retried.runId).not.toBe(stopped.runId);
    expect((retried.steps as { state: string }[])[0].state).toBe('NEXT');
    expect(started().at(-1)![1]).toMatchObject({
      workflowId: `ad_proposal_${stopped.id}`,
      args: [{ proposalId: stopped.id, from: 1 }],
    });
    // a step of the old run changes nothing
    expect(
      await proposals.turnOff(stopped.id, stopped.runId, AdPlatform.META, 1)
    ).toBe('stopped');
  });

  it('a refused resume keeps the proposal', async () => {
    const id = await losing();
    const { id: proposalId } = await propose(id);
    const { copyIds } = await ctx.seedVersionRows(id, 2, {
      copies: ['Run further'],
      mediaIds: [image],
    });
    // the limit no longer fits V1
    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsMonthlyLimitCents: 100 },
    });

    expect(await ads.resume(ctx.a.admin, id)).toMatchObject({
      ok: false,
      reason: 'OVER_LIMIT',
    });

    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.PAUSED);
    const proposal = await ctx.prisma.adProposal.findUniqueOrThrow({
      where: { id: proposalId },
    });
    expect(proposal.status).toBe(AdProposalStatus.WORKING);
    const [copy] = await ctx.prisma.adCopy.findMany({
      where: { id: { in: copyIds } },
    });
    expect(copy.deletedAt).toBeNull();
    expect((await ads.get(ctx.a.admin, id)).proposal).toMatchObject({
      id: proposalId,
    });

    // a resume refused before its decision keeps it too
    await expect(ads.resume(ctx.a.user, id)).rejects.toBeInstanceOf(
      NotFoundException
    );
    await expect(ads.end(ctx.b.admin, id)).rejects.toBeInstanceOf(
      NotFoundException
    );
    expect((await proposalOf(id)).status).toBe(AdProposalStatus.WORKING);
  });

  it('resume discards an open proposal', async () => {
    const id = await losing();
    const { id: proposalId } = await propose(id);
    const { copyIds } = await ctx.seedVersionRows(id, 2, {
      copies: ['Run further'],
      mediaIds: [image],
    });

    const resumed = await ads.resume(ctx.a.admin, id);

    expect(resumed.ok).toBe(true);
    // the answer shows it gone
    expect(resumed.ok && resumed.campaign.proposal).toBeNull();
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.APPROVED);
    const proposal = await ctx.prisma.adProposal.findUniqueOrThrow({
      where: { id: proposalId },
    });
    expect(proposal.status).toBe(AdProposalStatus.DISCARDED);
    const [copy] = await ctx.prisma.adCopy.findMany({
      where: { id: { in: copyIds } },
    });
    expect(copy.deletedAt).not.toBeNull();

    // and so does end
    await ads.pause(ctx.a.admin, id);
    await ctx.prisma.adAlert.updateMany({
      where: { adCampaignId: id },
      data: { choice: null, choiceById: null, choiceAt: null },
    });
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: { status: AdCampaignStatus.ACTIVE },
    });
    const second = await propose(id);
    expect((await ads.end(ctx.a.admin, id)).proposal).toBeNull();
    expect(
      (
        await ctx.prisma.adProposal.findUniqueOrThrow({
          where: { id: second.id },
        })
      ).status
    ).toBe(AdProposalStatus.DISCARDED);
  });

  it('a running edit is refused while a proposal is open', async () => {
    const id = await losing();
    await propose(id);
    const view = await ads.get(ctx.a.admin, id);

    await expect(
      ads.saveRunning(ctx.a.admin, id, {
        audience: view.audience,
        dailyBudgetCents: view.dailyBudgetCents,
        copies: view.copies.map(({ id: copyId, name, text, enabled }) => ({
          id: copyId,
          name,
          text,
          enabled,
        })),
        assets: view.assets.map(({ id: assetId, mediaId, enabled }) => ({
          id: assetId,
          mediaId,
          enabled,
        })),
      })
    ).rejects.toMatchObject({
      constructor: ConflictException,
      message: 'A V2 proposal is open. Discard it first.',
    });
  });

  it('a non-admin gets 404', async () => {
    const id = await losing();
    await propose(id);

    for (const userId of [ctx.a.user, ctx.b.admin, ctx.a.disabledAdmin]) {
      await expect(proposals.view(userId, id)).rejects.toBeInstanceOf(
        NotFoundException
      );
      await expect(proposals.cancel(userId, id)).rejects.toBeInstanceOf(
        NotFoundException
      );
      await expect(proposals.discard(userId, id)).rejects.toBeInstanceOf(
        NotFoundException
      );
      await expect(proposals.retry(userId, id)).rejects.toBeInstanceOf(
        NotFoundException
      );
      await expect(proposals.start(userId, id)).rejects.toBeInstanceOf(
        NotFoundException
      );
      await expect(
        proposals.rewrite(userId, id, 'Shorter.')
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(proposals.finish(userId, id)).rejects.toBeInstanceOf(
        NotFoundException
      );
      await expect(
        proposals.edit(userId, id, {
          expectedUpdatedAt: new Date().toISOString(),
          dailyBudgetCents: 4000,
          copies: [{ name: 'One', text: 'Run faster' }],
          assets: [{ mediaId: image }],
        })
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        proposals.approve(userId, id, {
          expectedUpdatedAt: new Date().toISOString(),
        })
      ).rejects.toBeInstanceOf(NotFoundException);
    }
    expect((await proposalOf(id)).status).toBe(AdProposalStatus.WORKING);
    expect(handle.terminate).not.toHaveBeenCalled();
    expect(handle.signal).not.toHaveBeenCalled();
  });

  it("the results are V1's whole run, confirmed purchases only", async () => {
    const id = await losing();
    const { id: proposalId, runId } = await off(id);
    const proposal = await proposalOf(id);
    const to = new Date(Math.floor(proposal.createdAt.getTime() / HOUR) * HOUR);
    const startedAt = new Date(to.getTime() - 5 * DAY);
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: { startedAt },
    });
    const at = (hours: number) => new Date(startedAt.getTime() + hours * HOUR);

    // before V1 started and in the hour of the proposal: not its run
    await ctx.seedMetricHour(id, {
      platform: AdPlatform.META,
      variantCode: 'v-01',
      hour: at(-2),
      spendCents: 9999,
    });
    await ctx.seedMetricHour(id, {
      platform: AdPlatform.META,
      variantCode: 'v-01',
      hour: to,
      spendCents: 7777,
    });
    // the run: a variant on both platforms, and spend on an ad Postiz does
    // not know, which counts in the totals only
    await ctx.seedMetricHour(id, {
      platform: AdPlatform.META,
      variantCode: 'v-01',
      hour: at(1),
      spendCents: 3000,
      impressions: 100,
      clicks: 10,
      claimedPurchases: 5,
    });
    await ctx.seedMetricHour(id, {
      platform: AdPlatform.GOOGLE_ADS,
      variantCode: 'v-01',
      hour: at(2),
      spendCents: 1000,
    });
    await ctx.seedMetricHour(id, {
      platform: AdPlatform.GOOGLE_ADS,
      variantCode: '',
      hour: at(3),
      spendCents: 500,
    });
    const order = (seed: Partial<OrderSeed>) =>
      ctx.seedOrder(source, {
        campaign: id,
        platform: AdPlatform.META,
        variantCode: 'v-01',
        paidAt: at(4),
        amountCents: 2500,
        ...seed,
      });
    // confirmed: one whole, one partly refunded
    await order({});
    await order({
      platform: AdPlatform.GOOGLE_ADS,
      amountCents: 2000,
      refundedCents: 500,
    });
    // not confirmed: refunded, not matched, before the run
    await order({ amountCents: 1000, refundedCents: 1000 });
    await order({ match: AdMatch.VARIANT_MISSING });
    await order({ paidAt: at(-1) });
    agent();

    // a step of another run reads nothing
    expect(await proposals.read(proposalId, 'another-run')).toBe('stopped');
    expect(await proposals.read(proposalId, runId)).toBe('done');

    const read = await proposalOf(id);
    expect(read.results).toEqual({
      from: startedAt.toISOString(),
      to: to.toISOString(),
      days: 5,
      variants: 1,
      platforms: 2,
      spentCents: 4500,
      revenueCents: 4000,
      purchases: 2,
      roas: 0.88,
    });
    expect(read.findings).toEqual([
      {
        title: 'Long copy loses',
        body: 'It spent the most and sold the least.',
        evidence: 'v-01: ROAS 0.5',
      },
    ]);
    expect(read.steps).toMatchObject([
      { key: 'OFF', state: 'DONE' },
      { key: 'OFF', state: 'DONE' },
      { key: 'READ', state: 'DONE' },
      { key: 'COPIES', state: 'NEXT' },
      // no cut until the render worker comes (Task 5)
      { key: 'CUT', state: 'SKIPPED' },
      { key: 'LIMITS', state: 'NEXT' },
    ]);

    // one call: the V1 table with the confirmed numbers, and the brand
    expect(calls('proposal')).toHaveLength(1);
    const [[, context, instruction]] = calls('proposal');
    expect(context).toContain('<brand_context>');
    expect(context).toContain('We make shoes.');
    expect(context).toContain(
      JSON.stringify({
        code: 'v-01',
        copy: 'One',
        text: 'Run faster',
        asset: 'Image A',
        kind: 'IMAGE',
        spent: '40.00',
        purchases: 2,
        revenue: '40.00',
        roas: 1,
      })
    );
    expect(context).toContain('USD');
    expect(context).not.toContain('99.99');
    expect(context).not.toContain('77.77');
    expect(instruction).toContain(
      'Read the results of this campaign and decide what V2 keeps, rewrites, replaces or drops. Use only numbers from the table in the findings. Purchases are the ones the store confirmed.'
    );
  });

  it('the plan never raises the budget and keeps one copy and one asset', async () => {
    const id = await losing(undefined, { mediaIds: [image, video] });
    const [[v1Copy], v1Assets] = await rowsOf(id, 1);
    expect(v1Assets.map(({ label }) => label)).toEqual(['Image A', 'Video B']);
    const { id: proposalId, runId } = await off(id);
    const long = (what: string, length: number) =>
      what.padEnd(length + 10, '.');
    agent({
      findings: [1, 2, 3, 4].map((n) => ({
        title: long(`Finding ${n}`, 60),
        body: long('Body', 160),
        evidence: long('Evidence', 80),
      })),
      // every asset dropped, and more than V1 spent
      assets: [
        { label: 'Image A', action: 'DROP' },
        { label: 'Video B', action: 'DROP' },
      ],
      dailyBudget: 1000,
    });

    expect(await proposals.read(proposalId, runId)).toBe('done');

    const read = await proposalOf(id);
    expect(read).toMatchObject({
      dailyBudgetCents: 4000,
      agentDailyBudgetCents: 4000,
    });
    expect(read.plan).toEqual({
      copies: [
        {
          fromId: v1Copy.id,
          name: 'One',
          action: 'KEEP',
          newName: null,
          reason: '',
        },
      ],
      assets: [
        { fromId: v1Assets[0].id, label: 'Image A', action: 'KEEP' },
        { fromId: v1Assets[1].id, label: 'Video B', action: 'DROP' },
      ],
      cut: null,
      dailyBudget: 40,
      rationale: 'Keep what sells.',
    });
    // at most 3 findings, each cut to its length
    const findings = read.findings as {
      title: string;
      body: string;
      evidence: string;
    }[];
    expect(findings).toHaveLength(3);
    expect(findings[0].title).toHaveLength(60);
    expect(findings[0].body).toHaveLength(160);
    expect(findings[0].evidence).toHaveLength(80);
    // the kept asset is written for V2, with its label and position
    const [, v2Assets] = await rowsOf(id, 2);
    expect(v2Assets).toMatchObject([
      { mediaId: image, label: 'Image A', position: 0 },
    ]);
    expect(read.parts).toEqual([
      {
        kind: 'ASSET',
        id: v2Assets[0].id,
        fromId: v1Assets[0].id,
        replaces: false,
      },
    ]);

    // lowered, never under the minimum of its platforms
    for (const [dailyBudget, cents] of [
      [15, 1500],
      [1, 1000],
    ]) {
      const other = await losing();
      const second = await off(other);
      agent({ dailyBudget });
      expect(await proposals.read(second.id, second.runId)).toBe('done');
      expect(await proposalOf(other)).toMatchObject({
        dailyBudgetCents: cents,
        agentDailyBudgetCents: cents,
        plan: { dailyBudget: cents / 100 },
      });
    }
  });

  it('unknown names in the plan are kept', async () => {
    const id = await losing(undefined, {
      copies: [
        { name: 'One', text: 'Run faster' },
        { name: 'Two', text: 'Run longer' },
      ],
    });
    const [[one, two], [asset]] = await rowsOf(id, 1);
    const { id: proposalId, runId } = await off(id);
    agent({
      copies: [
        {
          name: 'Three',
          action: 'REPLACE',
          newName: 'Proof',
          reason: 'Not a copy of V1.',
        },
        { name: 'Two', action: 'REWRITE', newName: null, reason: 'Vague.' },
      ],
      assets: [{ label: 'Video Z', action: 'DROP' }],
    });

    expect(await proposals.read(proposalId, runId)).toBe('done');

    expect((await proposalOf(id)).plan).toMatchObject({
      copies: [
        { fromId: one.id, name: 'One', action: 'KEEP', newName: null },
        {
          fromId: two.id,
          name: 'Two',
          action: 'REWRITE',
          newName: null,
          reason: 'Vague.',
        },
      ],
      assets: [{ fromId: asset.id, label: 'Image A', action: 'KEEP' }],
    });
    expect(await proposals.run(proposalId)).toMatchObject({ copies: 2 });
  });

  it('V1 rows an admin turned off are read but not carried into V2', async () => {
    const id = await losing(undefined, {
      copies: [
        { name: 'One', text: 'Run faster' },
        { name: 'Two', text: 'Run longer' },
      ],
      mediaIds: [image, video],
    });
    const [[one, two], [imageA, videoB]] = await rowsOf(id, 1);
    // the admin switched Two and Image A off while V1 ran
    await ctx.prisma.adCopy.update({
      where: { id: two.id },
      data: { enabled: false },
    });
    await ctx.prisma.adAsset.update({
      where: { id: imageA.id },
      data: { enabled: false },
    });
    const { id: proposalId, runId } = await off(id);
    // the model names nothing but Video B, which it drops
    agent({ assets: [{ label: 'Video B', action: 'DROP' }] }, copyText);

    await agentRun(proposalId, runId);

    // the agent still reads them: they are V1's history
    const [, context] = calls('proposal')[0];
    expect(context).toContain('"copy":"Two"');
    expect(context).toContain('"asset":"Image A"');
    // V2 starts from what V1 ran: the one asset left stays, not Image A
    expect((await proposalOf(id)).plan).toMatchObject({
      copies: [{ fromId: one.id, name: 'One', action: 'KEEP' }],
      assets: [{ fromId: videoB.id, label: 'Video B', action: 'KEEP' }],
    });
    const [v2Copies, v2Assets] = await rowsOf(id, 2);
    expect(v2Copies.map(({ name, enabled }) => ({ name, enabled }))).toEqual([
      { name: 'One', enabled: true },
    ]);
    expect(v2Assets.map(({ mediaId }) => mediaId)).toEqual([video]);
    const view = await viewOf(id);
    expect(view.copies.map(({ name, change }) => [name, change])).toEqual([
      ['One', 'KEPT'],
    ]);
    expect(view.assets.map(({ label, change }) => [label, change])).toEqual([
      ['Video B', 'KEPT'],
    ]);
  });

  it('copies are written one by one with the Brand Voice', async () => {
    const id = await losing(undefined, { copies: threeCopies });
    const [v1Copies] = await rowsOf(id, 1);
    const { id: proposalId, runId } = await off(id);
    agent(threeActions, copyText);
    expect(await proposals.read(proposalId, runId)).toBe('done');

    // KEEP is V1's copy as it is, without the model
    expect(await proposals.writeCopy(proposalId, runId, 0)).toBe('kept');
    expect(calls('copy')).toHaveLength(0);
    expect((await proposalOf(id)).steps).toMatchObject([
      {},
      {},
      { key: 'READ', state: 'DONE' },
      { key: 'COPIES', state: 'RUNNING', params: { written: 1, total: 3 } },
      {},
      {},
    ]);

    expect(await proposals.writeCopy(proposalId, runId, 1)).toBe('written');
    expect(calls('copy')).toHaveLength(1);
    const [, rewriteContext, rewriteInstruction] = calls('copy')[0];
    expect(rewriteContext).toContain('<brand_context>');
    expect(rewriteContext).toContain('We make shoes.');
    expect(rewriteContext).toContain('"code":"v-01"');
    expect(rewriteContext).toContain('"Run faster"');
    expect(rewriteInstruction).toBe(
      'Rewrite the copy named "Two" for V2, at most 90 characters. Too vague. It must say something different from the other copies of the campaign.'
    );

    expect(await proposals.writeCopy(proposalId, runId, 2)).toBe('written');
    const [, replaceContext, replaceInstruction] = calls('copy')[1];
    // the copies already written for V2
    expect(replaceContext).toContain('"Run longer, rest less."');
    expect(replaceInstruction).toBe(
      'Write a new copy named "Proof" that replaces "Three", at most 90 characters. Price does not sell. It must say something different from the other copies of the campaign.'
    );

    // a call made again writes nothing more
    expect(await proposals.writeCopy(proposalId, runId, 2)).toBe('kept');
    expect(calls('copy')).toHaveLength(2);

    const [v2Copies] = await rowsOf(id, 2);
    expect(v2Copies).toMatchObject([
      {
        name: 'One',
        text: 'Run faster',
        author: v1Copies[0].author,
        authorId: v1Copies[0].authorId,
        originalAiText: v1Copies[0].originalAiText,
      },
      {
        name: 'Two',
        text: 'Run longer, rest less.',
        author: AdAuthor.AI,
        authorId: null,
        originalAiText: 'Run longer, rest less.',
      },
      {
        name: 'Proof',
        text: '9 of 10 runners finish faster.',
        author: AdAuthor.AI,
        authorId: null,
        originalAiText: '9 of 10 runners finish faster.',
      },
    ]);
    const done = await proposalOf(id);
    expect(
      (done.parts as { kind: string }[]).filter(({ kind }) => kind === 'COPY')
    ).toEqual(
      v2Copies.map((copy, index) => ({
        kind: 'COPY',
        id: copy.id,
        fromId: v1Copies[index].id,
        replaces: index === 2,
      }))
    );
    expect((done.steps as unknown[])[3]).toMatchObject({
      key: 'COPIES',
      state: 'DONE',
      params: { written: 3, total: 3 },
    });
  });

  it('a copy finishing after cancel writes nothing', async () => {
    const id = await losing(undefined, { copies: threeCopies });
    const { id: proposalId, runId } = await off(id);
    agent(threeActions, copyText);
    expect(await proposals.read(proposalId, runId)).toBe('done');
    const { parts } = await proposalOf(id);

    // the admin cancels while the agent writes Two
    openai.draftAdLine.mockImplementation(async () => {
      await proposals.cancel(ctx.a.admin, id);
      return { text: 'Run longer, rest less.', rationale: '' };
    });
    expect(await proposals.writeCopy(proposalId, runId, 1)).toBe('stopped');

    const cancelled = await proposalOf(id);
    expect(cancelled.status).toBe(AdProposalStatus.DISCARDED);
    expect(cancelled.failure).toBeNull();
    expect(cancelled.parts).toEqual(parts);
    // the kept asset READ wrote is removed, and no copy was written
    expect(await rowsOf(id, 2)).toEqual([[], []]);
    expect(await proposals.writeCopy(proposalId, runId, 0)).toBe('stopped');
    expect(await proposals.limits(proposalId, runId)).toBe('stopped');
    expect(await proposals.finishRun(proposalId, runId)).toBe('stopped');
    expect(
      await ctx.prisma.adAlert.count({
        where: {
          adCampaignId: id,
          kind: {
            in: [AdAlertKind.PROPOSAL_FAILED, AdAlertKind.PROPOSAL_READY],
          },
        },
      })
    ).toBe(0);
  });

  // One rewritten after a first answer that was too long; Two (over 90
  // characters in V1, so up to 600) always too long
  const tooLong = async () => {
    const id = await losing(undefined, {
      copies: [
        { name: 'One', text: 'Run faster' },
        { name: 'Two', text: 'Run longer '.repeat(10).trim() },
      ],
    });
    const { id: proposalId, runId } = await off(id);
    let first = true;
    agent(
      {
        copies: ['One', 'Two'].map((name) => ({
          name,
          action: 'REWRITE',
          newName: null,
          reason: 'Old.',
        })),
      },
      (instruction) => {
        if (instruction.includes('"Two"')) {
          return { text: 'y'.repeat(601), rationale: '' };
        }
        const text = first ? 'x'.repeat(91) : 'Run further.';
        first = false;
        return { text, rationale: '' };
      }
    );
    expect(await proposals.read(proposalId, runId)).toBe('done');

    expect(await proposals.writeCopy(proposalId, runId, 0)).toBe('written');
    expect(calls('copy')).toHaveLength(2);
    expect(await proposals.writeCopy(proposalId, runId, 1)).toBe('failed');
    expect(calls('copy')).toHaveLength(4);
    expect(calls('copy')[2][2]).toContain('at most 600 characters');

    return { id, proposalId, runId };
  };

  it('a copy over its maximum is tried once more, then the proposal stops', async () => {
    const { id, proposalId } = await tooLong();

    const stopped = await proposalOf(id);
    expect(stopped.status).toBe(AdProposalStatus.STOPPED);
    expect(stopped.failure).toEqual({
      step: 4,
      key: 'COPIES',
      platform: null,
      reason: 'ERROR',
      at: expect.any(String),
    });
    expect((stopped.steps as unknown[])[3]).toMatchObject({
      key: 'COPIES',
      state: 'FAILED',
    });
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_FAILED)).toMatchObject([
      {
        data: {
          proposalId,
          state: 'STOPPED',
          step: 4,
          key: 'COPIES',
          reason: 'ERROR',
          notOff: [],
        },
      },
    ]);
    // the copy written stays, nothing is cut
    const [v2Copies] = await rowsOf(id, 2);
    expect(v2Copies.map(({ text }) => text)).toEqual(['Run further.']);
  });

  it('try again continues from the first copy not written', async () => {
    const { id, proposalId, runId } = await tooLong();
    // "Write V2 yourself" needs every copy written
    await expect(proposals.finish(ctx.a.admin, id)).rejects.toBeInstanceOf(
      ConflictException
    );

    expect(await proposals.retry(ctx.a.admin, id)).toMatchObject({
      status: AdProposalStatus.WORKING,
    });
    expect(started().at(-1)![1]).toMatchObject({
      args: [{ proposalId, from: 4 }],
    });
    const retried = await proposalOf(id);
    expect(await proposals.run(proposalId)).toEqual({
      runId: retried.runId,
      from: 4,
      copies: 2,
      steps: expect.any(Array),
    });
    agent({}, () => ({ text: 'Run longer, rest less.', rationale: '' }));
    openai.draftAdLine.mockClear();

    // the copy written stays as it is; the next one is written
    expect(await writeAll(proposalId, retried.runId)).toEqual([
      'kept',
      'written',
    ]);
    expect(calls('copy')).toHaveLength(1);
    expect(calls('copy')[0][2]).toContain('"Two"');
    const [v2Copies] = await rowsOf(id, 2);
    expect(v2Copies.map(({ text }) => text)).toEqual([
      'Run further.',
      'Run longer, rest less.',
    ]);
    // the old run writes nothing
    expect(await proposals.writeCopy(proposalId, runId, 1)).toBe('stopped');

    // stopped after the copies: "Write V2 yourself" makes it ready as it is
    expect(await proposals.stop(proposalId, retried.runId, 6, 'ERROR')).toBe(
      'done'
    );
    expect(await proposals.finish(ctx.a.admin, id)).toMatchObject({
      status: AdProposalStatus.READY,
      failure: null,
    });
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_READY)).toHaveLength(0);
  });

  it('copies over 90 characters are counted for Google', async () => {
    const id = await losing(undefined, {
      copies: [
        { name: 'One', text: 'Run faster' },
        { name: 'Two', text: 'Run longer '.repeat(11).trim() },
      ],
    });
    const { id: proposalId, runId } = await off(id);
    agent();
    expect(await proposals.read(proposalId, runId)).toBe('done');
    expect(await writeAll(proposalId, runId)).toEqual(['kept', 'kept']);

    expect(await proposals.limits(proposalId, 'another-run')).toBe('stopped');
    expect(await proposals.limits(proposalId, runId)).toBe('done');

    // never blocks: they are left out for Google
    const checked = await proposalOf(id);
    expect(checked.status).toBe(AdProposalStatus.WORKING);
    expect((checked.steps as unknown[])[5]).toMatchObject({
      key: 'LIMITS',
      state: 'DONE',
      params: { over: 1 },
    });

    // a campaign that is not on Google Ads has nothing to check
    const meta = await losing([AdPlatform.META]);
    const second = await off(meta);
    expect(await proposals.read(second.id, second.runId)).toBe('done');
    expect(await proposals.limits(second.id, second.runId)).toBe('done');
    expect(
      ((await proposalOf(meta)).steps as { key: string }[]).map(
        ({ key }) => key
      )
    ).toEqual(['OFF', 'READ', 'COPIES', 'CUT']);
  });

  it('rewrite keeps the copies a person edited', async () => {
    const id = await losing(undefined, { copies: threeCopies });
    const { id: proposalId, runId } = await off(id);
    agent(threeActions, copyText);
    await agentRun(proposalId, runId);
    const [ready] = await rowsOf(id, 2);
    // a person edits the rewritten copy
    await ctx.prisma.adCopy.update({
      where: { id: ready[1].id },
      data: {
        text: 'Edited by hand.',
        author: AdAuthor.HUMAN,
        authorId: ctx.a.admin,
      },
    });
    rawClient.workflow.start.mockClear();

    expect(
      await proposals.rewrite(ctx.a.admin, id, 'Talk about the price.')
    ).toMatchObject({ status: AdProposalStatus.WORKING });

    // from the copies, as a new run
    const working = await proposalOf(id);
    expect(working).toMatchObject({
      status: AdProposalStatus.WORKING,
      note: 'Talk about the price.',
    });
    expect(working.runId).not.toBe(runId);
    expect(working.steps).toMatchObject([
      { state: 'DONE' },
      { state: 'DONE' },
      { key: 'READ', state: 'DONE' },
      { key: 'COPIES', state: 'NEXT' },
      { key: 'CUT', state: 'SKIPPED' },
      { key: 'LIMITS', state: 'NEXT' },
    ]);
    expect(started()).toHaveLength(1);
    expect(started()[0][1]).toMatchObject({
      workflowId: `ad_proposal_${proposalId}`,
      args: [{ proposalId, from: 4 }],
    });
    // only a READY proposal is rewritten
    await expect(
      proposals.rewrite(ctx.a.admin, id, 'Again.')
    ).rejects.toBeInstanceOf(ConflictException);
    openai.draftAdLine.mockClear();

    // the kept copy is rewritten too, the edited one stays
    expect(await writeAll(proposalId, working.runId)).toEqual([
      'written',
      'kept',
      'written',
    ]);
    expect(calls('copy')).toHaveLength(2);
    const [, context, instruction] = calls('copy')[0];
    expect(instruction).toContain('Rewrite the copy named "One" for V2');
    expect(context).toContain('Talk about the price.');
    expect(await proposals.limits(proposalId, working.runId)).toBe('done');
    expect(await proposals.finishRun(proposalId, working.runId)).toBe('done');

    const [rewritten] = await rowsOf(id, 2);
    expect(rewritten.map(({ name, text }) => ({ name, text }))).toEqual([
      { name: 'One', text: 'Run longer, rest less.' },
      { name: 'Two', text: 'Edited by hand.' },
      { name: 'Proof', text: '9 of 10 runners finish faster.' },
    ]);
    expect(rewritten[1].id).toBe(ready[1].id);
    expect(rewritten[0]).toMatchObject({
      author: AdAuthor.AI,
      originalAiText: 'Run longer, rest less.',
    });
    // one part per copy of V2, in its place
    const final = await proposalOf(id);
    expect(final.status).toBe(AdProposalStatus.READY);
    expect(
      (final.parts as { kind: string; id: string }[])
        .filter(({ kind }) => kind === 'COPY')
        .map((part) => part.id)
    ).toEqual(rewritten.map((copy) => copy.id));
  });

  it('ready alert only the first time', async () => {
    const id = await losing(undefined, {
      copies: threeCopies,
      mediaIds: [image, video],
    });
    const { id: proposalId, runId } = await off(id);
    agent(
      {
        ...threeActions,
        assets: [{ label: 'Video B', action: 'DROP' }],
        dailyBudget: 30,
      },
      copyText
    );

    await agentRun(proposalId, runId);

    expect((await proposalOf(id)).status).toBe(AdProposalStatus.READY);
    expect(await proposals.run(proposalId)).toBeNull();
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_READY)).toEqual([
      {
        key: `proposal-ready:${proposalId}`,
        data: {
          proposalId,
          version: 2,
          // One and Image A kept, Two rewritten, Three replaced, Video B
          // removed
          summary: { kept: 2, rewritten: 1, replaced: 1, new: 0, removed: 1 },
          fromDailyCents: 4000,
          dailyCents: 3000,
          currency: AdCurrency.USD,
        },
      },
    ]);
    // the same step tried again writes nothing more
    expect(await proposals.finishRun(proposalId, runId)).toBe('done');
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_READY)).toHaveLength(1);

    // rewritten and ready again: no second alert
    await proposals.rewrite(ctx.a.admin, id, 'Shorter.');
    // a step of the run that ended changes nothing
    expect(await proposals.finishRun(proposalId, runId)).toBe('stopped');
    const again = await proposalOf(id);
    await writeAll(proposalId, again.runId);
    expect(await proposals.limits(proposalId, again.runId)).toBe('done');
    expect(await proposals.finishRun(proposalId, again.runId)).toBe('done');
    expect((await proposalOf(id)).status).toBe(AdProposalStatus.READY);
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_READY)).toHaveLength(1);
  });

  it('a ready alert that could not be written is written when the step is tried again', async () => {
    const id = await losing();
    const { id: proposalId, runId } = await off(id);
    agent();
    expect(await proposals.read(proposalId, runId)).toBe('done');
    expect(await writeAll(proposalId, runId)).toEqual(['kept']);
    expect(await proposals.limits(proposalId, runId)).toBe('done');

    // READY is written, then the alert fails: Temporal tries the call again
    vi.spyOn(ctx.repository, 'saveAlert').mockRejectedValueOnce(
      new Error('connection lost')
    );
    await expect(proposals.finishRun(proposalId, runId)).rejects.toThrow(
      'connection lost'
    );
    expect((await proposalOf(id)).status).toBe(AdProposalStatus.READY);
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_READY)).toHaveLength(0);

    expect(await proposals.finishRun(proposalId, runId)).toBe('done');
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_READY)).toMatchObject([
      {
        key: `proposal-ready:${proposalId}`,
        data: { proposalId, version: 2, dailyCents: 4000 },
      },
    ]);
  });

  it('a copy that times out stops the proposal at COPIES', async () => {
    const id = await losing(undefined, { copies: threeCopies });
    const { id: proposalId, runId } = await off(id);
    agent(threeActions, copyText);
    expect(await proposals.read(proposalId, runId)).toBe('done');
    expect(await proposals.writeCopy(proposalId, runId, 0)).toBe('kept');

    // what the workflow does when adProposalCopy times out: it stops the
    // proposal at the step it was doing
    expect(await proposals.stop(proposalId, runId, 4, 'TIMEOUT')).toBe('done');

    const stopped = await proposalOf(id);
    expect(stopped.status).toBe(AdProposalStatus.STOPPED);
    expect(stopped.failure).toMatchObject({
      step: 4,
      key: 'COPIES',
      platform: null,
      reason: 'TIMEOUT',
    });
    // V1 is off: its steps stay DONE, and the alert says nothing is spent
    expect(stopped.steps).toMatchObject([
      { key: 'OFF', state: 'DONE' },
      { key: 'OFF', state: 'DONE' },
      { key: 'READ', state: 'DONE' },
      { key: 'COPIES', state: 'FAILED' },
      { key: 'CUT', state: 'SKIPPED' },
      { key: 'LIMITS', state: 'NEXT' },
    ]);
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_FAILED)).toMatchObject([
      { data: { state: 'STOPPED', step: 4, key: 'COPIES', notOff: [] } },
    ]);

    // Try again goes on from the copies, never turns V1 off again
    await proposals.retry(ctx.a.admin, id);
    const retried = await proposalOf(id);
    expect(started().at(-1)![1]).toMatchObject({
      args: [{ proposalId, from: 4, runId: retried.runId }],
    });
    expect(
      (retried.steps as { key: string; state: string }[])
        .filter(({ key }) => key === 'OFF')
        .map(({ state }) => state)
    ).toEqual(['DONE', 'DONE']);
  });

  it('the agent is offered a cut only when the worker is online', async () => {
    const id = await losing(undefined, { mediaIds: [image, video] });
    const { id: proposalId, runId } = await off(id);
    agent({ cut: { from: 'Video B', seconds: 45, replaces: null } });

    // offline: the agent is told no video can be cut, and a cut it asks for
    // anyway is dropped
    expect(await proposals.read(proposalId, runId)).toBe('done');
    expect(calls('proposal')[0][2]).toContain('No video can be cut now');
    expect((await proposalOf(id)).plan).toMatchObject({ cut: null });
    expect(await cutStep(id)).toMatchObject({ state: 'SKIPPED' });
    expect(await proposals.requestCut(proposalId, runId)).toBe('skipped');

    // online: the cut of a video is kept, at most 30 seconds
    await campaigns.heartbeat(ctx.a.id);
    const other = await losing(undefined, { mediaIds: [image, video] });
    const second = await off(other);
    openai.draftAdLine.mockClear();
    expect(await proposals.read(second.id, second.runId)).toBe('done');
    expect(calls('proposal')[0][2]).toContain('You may ask for one cut');
    expect((await proposalOf(other)).plan).toMatchObject({
      cut: { from: 'Video B', seconds: 30, replaces: null },
    });
    expect(await cutStep(other)).toMatchObject({ state: 'NEXT' });

    // an image is never cut
    const third = await losing(undefined, { mediaIds: [image, video] });
    const thirdRun = await off(third);
    agent({ cut: { from: 'Image A', seconds: 10, replaces: null } });
    expect(await proposals.read(thirdRun.id, thirdRun.runId)).toBe('done');
    expect((await proposalOf(third)).plan).toMatchObject({ cut: null });
  });

  it("the worker lists only its organization's waiting cuts", async () => {
    const { id, proposalId, runId } = await toCut();
    const [, [, v1Video]] = await rowsOf(id, 1);
    // nothing before the step asks for it
    expect(await proposals.cutsFor(ctx.a.id)).toEqual([]);

    expect(await proposals.requestCut(proposalId, runId)).toBe('waiting');

    const { name } = await campaignRow(id);
    const source = await ctx.prisma.media.findUniqueOrThrow({
      where: { id: video },
    });
    // only what the worker needs to cut
    expect(await proposals.cutsFor(ctx.a.id)).toEqual([
      {
        id: proposalId,
        videoUrl: source.path,
        seconds: 15,
        name: `${name} Video C.mp4`,
      },
    ]);
    expect(await proposals.cutsFor(ctx.b.id)).toEqual([]);
    expect((await proposalOf(id)).cut).toEqual({
      fromAssetId: v1Video.id,
      label: 'Video C',
      seconds: 15,
      replaces: null,
      state: 'WAITING',
      requestedAt: expect.any(String),
      mediaId: null,
      tries: 1,
    });
    expect(await cutStep(id)).toMatchObject({ state: 'RUNNING', tries: 1 });

    // the public contract of the render worker
    const proto = PublicAdsController.prototype;
    const route = (name: keyof PublicAdsController) => [
      Reflect.getMetadata(METHOD_METADATA, proto[name]),
      Reflect.getMetadata(PATH_METADATA, proto[name]),
    ];
    expect(Reflect.getMetadata(PATH_METADATA, PublicAdsController)).toBe(
      '/public/v1/ads'
    );
    expect(route('renderCuts')).toEqual([RequestMethod.GET, '/render-cuts']);
    expect(route('cutDone')).toEqual([RequestMethod.POST, '/render-cuts/:id']);
    expect(route('cutFailed')).toEqual([
      RequestMethod.POST,
      '/render-cuts/:id/failed',
    ]);
    expect(Reflect.getMetadata(GUARDS_METADATA, PublicAdsController)).toEqual([
      ApiKeyOnlyGuard,
      ThrottlerOrgGuard,
    ]);
    const bindings: { middlewares: unknown[]; routes: unknown[] }[] = [];
    const consumer: any = {
      apply: (...middlewares: unknown[]) => ({
        forRoutes: (...routes: unknown[]) => {
          bindings.push({ middlewares, routes });
          return consumer;
        },
      }),
    };
    new PublicApiModule().configure(consumer);
    expect(
      bindings.find(({ routes }) => routes.includes(PublicAdsController))!
        .middlewares
    ).toEqual([RefuseTenantOverrideMiddleware, PublicAuthMiddleware]);
  });

  it('an uploaded cut becomes a V2 video', async () => {
    // the cut takes the place of the video the agent dropped
    const { id, proposalId, runId } = await toCut({
      assets: [{ label: 'Video B', action: 'DROP' }],
      cut: { from: 'Video B', seconds: 15, replaces: 'Video B' },
    });
    const [, v1Assets] = await rowsOf(id, 1);
    expect(await proposals.requestCut(proposalId, runId)).toBe('waiting');
    expect(await proposals.cutState(proposalId, runId)).toBe('waiting');
    const file = uploaded();

    await proposals.cutDone(ctx.a.id, proposalId, file);

    // saved in the Media library of the organization, and the workflow is
    // told
    const saved = await ctx.prisma.media.findFirstOrThrow({
      where: { organizationId: ctx.a.id, path: file.path },
    });
    expect(handle.signal).toHaveBeenCalledWith('adProposalCut');
    const done = await proposalOf(id);
    expect(done.cut).toMatchObject({
      state: 'DONE',
      mediaId: saved.id,
      label: 'Video C',
      replaces: v1Assets[1].id,
    });
    const [, v2Assets] = await rowsOf(id, 2);
    expect(v2Assets).toMatchObject([
      { mediaId: image, label: 'Image A', position: 0 },
      { mediaId: saved.id, label: 'Video C', kind: 'VIDEO', position: 2 },
    ]);
    expect(done.parts).toContainEqual({
      kind: 'ASSET',
      id: v2Assets[1].id,
      fromId: v1Assets[1].id,
      replaces: true,
    });
    expect(await proposals.cutsFor(ctx.a.id)).toEqual([]);

    // the step is done, once: no second video
    expect(await proposals.cutState(proposalId, runId)).toBe('done');
    expect(await proposals.cutState(proposalId, runId)).toBe('done');
    expect((await rowsOf(id, 2))[1]).toHaveLength(2);
    expect(await cutStep(id)).toMatchObject({ state: 'DONE' });
    expect(await proposals.requestCut(proposalId, runId)).toBe('skipped');

    // then the limits, and V2 is ready with the video replaced
    expect(await proposals.limits(proposalId, runId)).toBe('done');
    expect(await proposals.finishRun(proposalId, runId)).toBe('done');
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_READY)).toMatchObject([
      { data: { summary: { kept: 2, replaced: 1, removed: 0 } } },
    ]);
  });

  it('a non-video upload is refused', async () => {
    const { id, proposalId, runId } = await toCut();
    expect(await proposals.requestCut(proposalId, runId)).toBe('waiting');

    await expect(
      proposals.cutDone(ctx.a.id, proposalId, uploaded('png'))
    ).rejects.toBeInstanceOf(BadRequestException);
    // the job is an .mp4, as the public contract says: no other video
    await expect(
      proposals.cutDone(ctx.a.id, proposalId, uploaded('mov'))
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(media.saveFile).not.toHaveBeenCalled();
    expect((await proposalOf(id)).cut).toMatchObject({
      state: 'WAITING',
      mediaId: null,
    });
    expect(await proposals.cutState(proposalId, runId)).toBe('waiting');
  });

  it('a cut of another organization is not found', async () => {
    const { id, proposalId, runId } = await toCut();
    expect(await proposals.requestCut(proposalId, runId)).toBe('waiting');

    await expect(
      proposals.cutDone(ctx.b.id, proposalId, uploaded())
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      proposals.cutFailed(ctx.b.id, proposalId, 'No disk left.')
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      proposals.cutDone(ctx.a.id, 'not-a-proposal', uploaded())
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(media.saveFile).not.toHaveBeenCalled();
    expect((await proposalOf(id)).cut).toMatchObject({ state: 'WAITING' });

    // its own worker reports a failure: the step sees it at once
    await proposals.cutFailed(ctx.a.id, proposalId, 'ffmpeg exited with 1');
    expect(handle.signal).toHaveBeenCalledWith('adProposalCut');
    expect(await proposals.cutState(proposalId, runId)).toBe('failed');
    // and a cut that is not waiting any more is not found either
    await expect(
      proposals.cutDone(ctx.a.id, proposalId, uploaded())
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('propose without the cut continues from the limits', async () => {
    const { id, proposalId, runId } = await toCut();
    // the render worker went offline: each try fails at once
    await ctx.prisma.campaignRenderWorker.deleteMany({
      where: { organizationId: ctx.a.id },
    });
    expect(await proposals.requestCut(proposalId, runId)).toBe('offline');
    expect((await proposalOf(id)).cut).toMatchObject({
      label: 'Video C',
      state: 'FAILED',
      tries: 1,
    });
    expect(await proposals.cutsFor(ctx.a.id)).toEqual([]);
    expect(await proposals.requestCut(proposalId, runId)).toBe('offline');

    // tried twice: the workflow stops it at CUT, and the alert names the cut
    expect(await proposals.stop(proposalId, runId, 5, 'WORKER_OFFLINE')).toBe(
      'done'
    );
    const stopped = await proposalOf(id);
    expect(stopped.failure).toMatchObject({
      step: 5,
      key: 'CUT',
      reason: 'WORKER_OFFLINE',
    });
    expect(stopped.cut).toMatchObject({ tries: 2 });
    expect(await alertsOf(id, AdAlertKind.PROPOSAL_FAILED)).toMatchObject([
      {
        data: {
          state: 'STOPPED',
          step: 5,
          key: 'CUT',
          reason: 'WORKER_OFFLINE',
          label: 'Video C',
          notOff: [],
        },
      },
    ]);
    // what #34 says: the cut, why it stopped, and where V1 may still run
    expect(await viewOf(id)).toMatchObject({
      status: AdProposalStatus.STOPPED,
      failure: {
        step: 5,
        key: 'CUT',
        platform: null,
        reason: 'WORKER_OFFLINE',
      },
      cut: {
        fromLabel: 'Video B',
        label: 'Video C',
        seconds: 15,
        state: 'FAILED',
      },
      notOff: [],
    });

    // Try again resumes at the cut
    await proposals.retry(ctx.a.admin, id);
    const retried = await proposalOf(id);
    expect(started().at(-1)![1]).toMatchObject({
      args: [{ proposalId, from: 5, runId: retried.runId }],
    });
    expect(await proposals.requestCut(proposalId, retried.runId)).toBe(
      'offline'
    );
    expect(
      await proposals.stop(proposalId, retried.runId, 5, 'WORKER_OFFLINE')
    ).toBe('done');

    // "Propose without Video C": the cut is dropped, and the run goes on
    // from the limits
    expect(await proposals.skipCut(ctx.a.admin, id)).toMatchObject({
      status: AdProposalStatus.WORKING,
    });
    const skipped = await proposalOf(id);
    expect(started().at(-1)![1]).toMatchObject({
      args: [{ proposalId, from: 6, runId: skipped.runId }],
    });
    expect(skipped).toMatchObject({ cut: null, failure: null });
    expect(skipped.steps).toMatchObject([
      { key: 'OFF', state: 'DONE' },
      { key: 'OFF', state: 'DONE' },
      { key: 'READ', state: 'DONE' },
      { key: 'COPIES', state: 'DONE' },
      { key: 'CUT', state: 'SKIPPED' },
      { key: 'LIMITS', state: 'NEXT' },
    ]);
    expect(await proposals.run(proposalId)).toMatchObject({ from: 6 });
    // only a proposal stopped at its cut goes on without it
    await expect(proposals.skipCut(ctx.a.admin, id)).rejects.toBeInstanceOf(
      ConflictException
    );
    expect(await proposals.limits(proposalId, skipped.runId)).toBe('done');
    expect(await proposals.finishRun(proposalId, skipped.runId)).toBe('done');
    // V2 has V1's two files and no cut
    expect((await rowsOf(id, 2))[1].map(({ label }) => label)).toEqual([
      'Image A',
      'Video B',
    ]);
  });

  it('the view lists what V2 keeps, rewrites, replaces and removes', async () => {
    const { id } = await ready(
      { copies: threeCopies, mediaIds: [image, video] },
      {
        ...threeActions,
        assets: [{ label: 'Video B', action: 'DROP' }],
        dailyBudget: 30,
      }
    );
    const [v1Copies, v1Assets] = await rowsOf(id, 1);
    const [v2Copies, v2Assets] = await rowsOf(id, 2);

    const view = await viewOf(id);

    expect(view.status).toBe(AdProposalStatus.READY);
    expect(view.copies).toEqual([
      {
        id: v2Copies[0].id,
        name: 'One',
        text: 'Run faster',
        author: AdAuthor.HUMAN,
        authorName: 'Admin',
        originalAiText: null,
        change: 'KEPT',
        from: { id: v1Copies[0].id, name: 'One', text: 'Run faster' },
      },
      {
        id: v2Copies[1].id,
        name: 'Two',
        text: 'Run longer, rest less.',
        author: AdAuthor.AI,
        authorName: null,
        originalAiText: 'Run longer, rest less.',
        change: 'REWRITTEN',
        from: { id: v1Copies[1].id, name: 'Two', text: 'Run longer' },
      },
      {
        id: v2Copies[2].id,
        name: 'Proof',
        text: '9 of 10 runners finish faster.',
        author: AdAuthor.AI,
        authorName: null,
        originalAiText: '9 of 10 runners finish faster.',
        change: 'REPLACED',
        from: { id: v1Copies[2].id, name: 'Three', text: 'Run cheaper' },
      },
    ]);
    expect(view.assets).toMatchObject([
      {
        id: v2Assets[0].id,
        label: 'Image A',
        mediaId: image,
        kind: AdAssetKind.IMAGE,
        change: 'KEPT',
        from: { id: v1Assets[0].id, label: 'Image A' },
        cutSeconds: null,
      },
    ]);
    expect(view.assets[0].path).toEqual(expect.any(String));
    // Video B was dropped: no part points to it
    expect(view.removed).toEqual([
      { kind: 'ASSET', id: v1Assets[1].id, name: 'Video B' },
    ]);
    expect(view).toMatchObject({
      dailyBudgetCents: 3000,
      agentDailyBudgetCents: 3000,
      fromDailyBudgetCents: 4000,
      budgetChange: 'LOWERED',
      cut: null,
      notOff: [],
    });
    // the codes _variants will write, copy by asset
    expect(view.variants).toEqual([
      {
        code: 'v2-01',
        copyId: v2Copies[0].id,
        assetId: v2Assets[0].id,
        carried: true,
      },
      {
        code: 'v2-02',
        copyId: v2Copies[1].id,
        assetId: v2Assets[0].id,
        carried: false,
      },
      {
        code: 'v2-03',
        copyId: v2Copies[2].id,
        assetId: v2Assets[0].id,
        carried: false,
      },
    ]);
    expect(view.steps.at(-1)).toMatchObject({
      key: 'LIMITS',
      state: 'DONE',
      params: { over: 0 },
    });
  });

  it('carried over pairs keep both parts', async () => {
    const { id } = await ready(
      { copies: threeCopies.slice(0, 2), mediaIds: [image, video] },
      {
        copies: [
          { name: 'One', action: 'KEEP', newName: null, reason: 'It sells.' },
          {
            name: 'Two',
            action: 'REWRITE',
            newName: null,
            reason: 'Too vague.',
          },
        ],
      }
    );
    const view = await viewOf(id);
    const [one, two] = view.copies;
    const [imageA, videoB] = view.assets;
    expect(view.variants).toEqual([
      { code: 'v2-01', copyId: one.id, assetId: imageA.id, carried: true },
      { code: 'v2-02', copyId: one.id, assetId: videoB.id, carried: true },
      { code: 'v2-03', copyId: two.id, assetId: imageA.id, carried: false },
      { code: 'v2-04', copyId: two.id, assetId: videoB.id, carried: false },
    ]);

    // a file replaced by hand: the pairs with it are new
    const other = await ctx.seedMedia(ctx.a.id, 'image');
    const edited = (await proposals.edit(ctx.a.admin, id, {
      ...editOf(view),
      assets: [
        { id: imageA.id, mediaId: image },
        { id: videoB.id, mediaId: other },
      ],
    }))!;
    expect(edited.assets[1]).toMatchObject({
      mediaId: other,
      label: 'Image C',
      change: 'REPLACED',
      from: { id: videoB.from!.id, label: 'Video B' },
    });
    expect(edited.removed).toEqual([]);
    expect(
      edited.variants.map(({ code, carried }) => ({ code, carried }))
    ).toEqual([
      { code: 'v2-01', carried: true },
      { code: 'v2-02', carried: false },
      { code: 'v2-03', carried: false },
      { code: 'v2-04', carried: false },
    ]);

    // approving writes the codes the view showed; V1 keeps its own
    expect((await approveOf(id)).ok).toBe(true);
    const variants = await ctx.prisma.adVariant.findMany({
      where: { adCampaignId: id, version: 2 },
      orderBy: { code: 'asc' },
      select: { code: true, copyId: true, assetId: true },
    });
    expect(variants).toEqual(
      edited.variants.map(({ code, copyId, assetId }) => ({
        code,
        copyId,
        assetId,
      }))
    );
    expect(
      (
        await ctx.prisma.adVariant.findMany({
          where: { adCampaignId: id, version: 1 },
          orderBy: { code: 'asc' },
        })
      ).map(({ code }) => code)
    ).toEqual(['v-01', 'v-02', 'v-03', 'v-04']);
  });

  it("editing marks a person's lines and back to the agent's text is AI again", async () => {
    const { id } = await ready({ copies: threeCopies }, threeActions);
    const [v1Copies] = await rowsOf(id, 1);
    const view = await viewOf(id);
    const [one, two, proof] = view.copies;

    const edited = (await proposals.edit(ctx.a.admin, id, {
      ...editOf(view),
      copies: [
        { id: one.id, name: one.name, text: one.text },
        { id: two.id, name: two.name, text: 'Run longer, by hand.' },
        { name: 'Four', text: 'Run with us.' },
      ],
    }))!;

    expect(edited.copies).toMatchObject([
      { id: one.id, change: 'KEPT', author: AdAuthor.HUMAN },
      {
        id: two.id,
        text: 'Run longer, by hand.',
        author: AdAuthor.HUMAN,
        authorName: 'Admin',
        originalAiText: 'Run longer, rest less.',
        change: 'REWRITTEN',
      },
      {
        name: 'Four',
        text: 'Run with us.',
        author: AdAuthor.HUMAN,
        authorName: 'Admin',
        originalAiText: null,
        change: 'NEW',
        from: null,
      },
    ]);
    // the copy removed by hand: Three is removed in V2
    expect(edited.removed).toEqual([
      { kind: 'COPY', id: v1Copies[2].id, name: 'Three' },
    ]);
    expect(edited.editedBy).toEqual([{ id: ctx.a.admin, name: 'Admin' }]);
    expect(edited.updatedAt).not.toBe(view.updatedAt);
    const [v2] = await rowsOf(id, 2);
    expect(v2.map(({ id: copyId }) => copyId)).not.toContain(proof.id);
    expect(v2[1]).toMatchObject({
      author: AdAuthor.HUMAN,
      authorId: ctx.a.admin,
    });
    // its part goes with it; the new copy has one
    const parts = (await proposalOf(id)).parts as { id: string }[];
    expect(parts.map((part) => part.id)).not.toContain(proof.id);
    expect(parts).toContainEqual({
      kind: 'COPY',
      id: edited.copies[2].id,
      fromId: null,
      replaces: false,
    });

    // back to the agent's text: AI again
    const back = (await proposals.edit(ctx.a.admin, id, {
      ...editOf(edited),
      copies: edited.copies.map(({ id: copyId, name, text }) => ({
        id: copyId,
        name,
        text: copyId === two.id ? 'Run longer, rest less.' : text,
      })),
    }))!;
    expect(back.copies[1]).toMatchObject({
      author: AdAuthor.AI,
      authorName: null,
      originalAiText: 'Run longer, rest less.',
      change: 'REWRITTEN',
    });
    expect((await rowsOf(id, 2))[0][1]).toMatchObject({
      author: AdAuthor.AI,
      authorId: null,
    });
    // the editor is listed once
    expect(back.editedBy).toEqual([{ id: ctx.a.admin, name: 'Admin' }]);
  });

  it('a stale save is refused', async () => {
    const { id } = await ready({ copies: threeCopies }, threeActions);
    const view = await viewOf(id);
    const saved = (await proposals.edit(ctx.a.admin, id, {
      ...editOf(view),
      dailyBudgetCents: 3500,
    }))!;
    expect(saved).toMatchObject({
      dailyBudgetCents: 3500,
      budgetChange: 'LOWERED',
    });

    // opened before that save
    await expect(
      proposals.edit(ctx.a.admin, id, {
        ...editOf(view),
        copies: editOf(view).copies.slice(0, 1),
      })
    ).rejects.toMatchObject({
      constructor: ConflictException,
      message: 'The proposal changed, open it again.',
    });
    expect((await rowsOf(id, 2))[0]).toHaveLength(3);
    expect((await proposalOf(id)).dailyBudgetCents).toBe(3500);

    // only a READY proposal is edited
    await proposals.rewrite(ctx.a.admin, id, 'Shorter.');
    const working = await proposalOf(id);
    await expect(
      proposals.edit(ctx.a.admin, id, {
        ...editOf(saved),
        expectedUpdatedAt: working.updatedAt.toISOString(),
      })
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('an edit outside the limits changes nothing', async () => {
    const { id } = await ready({ copies: threeCopies }, threeActions);
    const view = await viewOf(id);
    const otherMedia = await ctx.seedMedia(ctx.b.id, 'image');

    // two platforms: at least twice the minimum a day
    await expect(
      proposals.edit(ctx.a.admin, id, { ...editOf(view), dailyBudgetCents: 1 })
    ).rejects.toBeInstanceOf(BadRequestException);
    // a file of another organization
    await expect(
      proposals.edit(ctx.a.admin, id, {
        ...editOf(view),
        assets: [{ mediaId: otherMedia }],
      })
    ).rejects.toBeInstanceOf(BadRequestException);

    expect((await viewOf(id)).updatedAt).toBe(view.updatedAt);
  });

  it('a copy removed by hand stays removed after a rewrite', async () => {
    const { id, proposalId } = await ready(
      { copies: threeCopies },
      threeActions
    );
    const view = await viewOf(id);
    await proposals.edit(ctx.a.admin, id, {
      ...editOf(view),
      copies: editOf(view).copies.slice(0, 2),
    });

    await proposals.rewrite(ctx.a.admin, id, 'Talk about the price.');
    const working = await proposalOf(id);
    openai.draftAdLine.mockClear();

    // One and Two are written again, Three is not brought back
    expect(await writeAll(proposalId, working.runId)).toEqual([
      'written',
      'written',
      'kept',
    ]);
    expect(calls('copy')).toHaveLength(2);
    expect(await proposals.limits(proposalId, working.runId)).toBe('done');
    expect(await proposals.finishRun(proposalId, working.runId)).toBe('done');
    expect((await rowsOf(id, 2))[0].map(({ name }) => name)).toEqual([
      'One',
      'Two',
    ]);
  });

  it('an edit made while a rewrite reads the copies is kept', async () => {
    const { id } = await ready({ copies: threeCopies }, threeActions);
    const view = await viewOf(id);
    const rows = ctx.proposals.rows.bind(ctx.proposals);
    vi.spyOn(ctx.proposals, 'rows').mockImplementationOnce(
      async (campaignId: string, version: number) => {
        const read = await rows(campaignId, version);
        // a person saves after the rewrite read the copies
        await proposals.edit(ctx.a.admin, id, {
          ...editOf(view),
          copies: editOf(view).copies.map((copy, index) =>
            index === 1 ? { ...copy, text: 'Edited meanwhile.' } : copy
          ),
        });

        return read;
      }
    );
    rawClient.workflow.start.mockClear();

    await expect(
      proposals.rewrite(ctx.a.admin, id, 'Shorter.')
    ).rejects.toBeInstanceOf(ConflictException);

    expect(await proposalOf(id)).toMatchObject({
      status: AdProposalStatus.READY,
      note: null,
    });
    const [v2] = await rowsOf(id, 2);
    expect(v2.map(({ text }) => text)).toEqual([
      'Run faster',
      'Edited meanwhile.',
      '9 of 10 runners finish faster.',
    ]);
    expect(started()).toHaveLength(0);
  });

  it('a V2 written by hand after a cut stop does not cut again on rewrite', async () => {
    const { id, proposalId, runId } = await toCut();
    expect(await proposals.requestCut(proposalId, runId)).toBe('waiting');
    // the cut arrives just as the workflow gave up on it
    await proposals.cutDone(ctx.a.id, proposalId, uploaded());
    expect((await rowsOf(id, 2))[1].map(({ label }) => label)).toEqual([
      'Image A',
      'Video B',
      'Video C',
    ]);
    expect(await proposals.stop(proposalId, runId, 5, 'TIMEOUT')).toBe('done');

    // "Write V2 yourself": the cut is left out, as without it
    await proposals.finish(ctx.a.admin, id);
    const finished = await proposalOf(id);
    expect(finished).toMatchObject({
      status: AdProposalStatus.READY,
      cut: null,
    });
    expect(await cutStep(id)).toMatchObject({ state: 'SKIPPED' });
    const [, v2Assets] = await rowsOf(id, 2);
    expect(v2Assets.map(({ label }) => label)).toEqual(['Image A', 'Video B']);
    expect(
      (finished.parts as { kind: string; id: string }[]).filter(
        ({ kind }) => kind === 'ASSET'
      )
    ).toEqual(
      v2Assets.map(({ id: assetId }) =>
        expect.objectContaining({ id: assetId })
      )
    );
    expect((await viewOf(id)).assets.map(({ label }) => label)).toEqual([
      'Image A',
      'Video B',
    ]);

    // "Rewrite proposal": the run goes through CUT without asking for it
    await proposals.rewrite(ctx.a.admin, id, 'Shorter, please.');
    const rewriting = await proposalOf(id);
    expect(await cutStep(id)).toMatchObject({ state: 'SKIPPED' });
    await writeAll(proposalId, rewriting.runId);
    expect(await proposals.requestCut(proposalId, rewriting.runId)).toBe(
      'skipped'
    );
    expect(await proposals.cutsFor(ctx.a.id)).toEqual([]);
    expect(await proposals.limits(proposalId, rewriting.runId)).toBe('done');
    expect(await proposals.finishRun(proposalId, rewriting.runId)).toBe('done');
    expect((await rowsOf(id, 2))[1].map(({ label }) => label)).toEqual([
      'Image A',
      'Video B',
    ]);
  });

  it('propose without the cut as the last step, with Temporal down, stops the proposal', async () => {
    // on Meta only: no LIMITS step, so CUT is the last one
    const id = await losing([AdPlatform.META], { mediaIds: [image, video] });
    const { id: proposalId, runId } = await off(id);
    await campaigns.heartbeat(ctx.a.id);
    agent({ cut: { from: 'Video B', seconds: 15, replaces: null } });
    expect(await proposals.read(proposalId, runId)).toBe('done');
    await writeAll(proposalId, runId);
    expect(await proposals.stop(proposalId, runId, 4, 'WORKER_OFFLINE')).toBe(
      'done'
    );
    rawClient.workflow.start.mockRejectedValue(new Error('connection refused'));

    await proposals.skipCut(ctx.a.admin, id);

    // never left WORKING with nothing to run it
    expect(await proposalOf(id)).toMatchObject({
      status: AdProposalStatus.STOPPED,
      failure: { step: 4, reason: 'UNAVAILABLE' },
    });
  });

  it('propose without the cut drops a video a late upload wrote', async () => {
    const { id, proposalId, runId } = await toCut();
    expect(await proposals.requestCut(proposalId, runId)).toBe('waiting');
    await proposals.cutDone(ctx.a.id, proposalId, uploaded());
    expect(await proposals.stop(proposalId, runId, 5, 'TIMEOUT')).toBe('done');

    await proposals.skipCut(ctx.a.admin, id);

    const skipped = await proposalOf(id);
    expect(skipped.cut).toBeNull();
    const [, v2Assets] = await rowsOf(id, 2);
    expect(v2Assets.map(({ label }) => label)).toEqual(['Image A', 'Video B']);
    expect(
      (skipped.parts as { kind: string }[]).filter(
        ({ kind }) => kind === 'ASSET'
      )
    ).toHaveLength(2);
  });

  it('a V2 finished by hand shows its limits counted', async () => {
    const id = await losing(undefined, {
      copies: [
        { name: 'One', text: 'Run faster' },
        { name: 'Two', text: 'Run longer '.repeat(11).trim() },
      ],
    });
    const { id: proposalId, runId } = await off(id);
    agent();
    expect(await proposals.read(proposalId, runId)).toBe('done');
    await writeAll(proposalId, runId);
    // stopped before LIMITS ran, then "Write V2 yourself"
    expect(await proposals.stop(proposalId, runId, 6, 'ERROR')).toBe('done');
    await proposals.finish(ctx.a.admin, id);

    // LIMITS never ran: the view counts the copies of now
    expect((await viewOf(id)).steps.at(-1)).toMatchObject({
      key: 'LIMITS',
      state: 'DONE',
      params: { over: 1 },
    });
  });

  it('approve over the limit changes nothing', async () => {
    const { id } = await ready({ copies: threeCopies }, threeActions);
    const deployments = await deploymentsOf(id);
    // the month has room for less than V2's daily budget
    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsMonthlyLimitCents: 100 },
    });
    const request = vi.spyOn(sync, 'request');

    expect(await approveOf(id)).toEqual({
      ok: false,
      reason: 'OVER_LIMIT',
      maxDailyCents: expect.any(Number),
    });

    await unchanged(id, deployments);
    expect(request).not.toHaveBeenCalled();
  });

  it('approve without a connected account changes nothing', async () => {
    const { id } = await ready({ copies: threeCopies }, threeActions);
    const deployments = await deploymentsOf(id);
    await ctx.prisma.adAccount.updateMany({
      where: { organizationId: ctx.a.id },
      data: { status: AdAccountStatus.EXPIRED },
    });
    const request = vi.spyOn(sync, 'request');

    expect(await approveOf(id)).toEqual({
      ok: false,
      reason: 'NO_ACCOUNT',
    });

    await unchanged(id, deployments);
    expect(request).not.toHaveBeenCalled();
  });

  it('approve switches the campaign to V2, turns V1 rows off and deploys', async () => {
    const { id } = await ready(
      { copies: threeCopies, mediaIds: [image, video] },
      {
        ...threeActions,
        assets: [{ label: 'Video B', action: 'DROP' }],
        dailyBudget: 30,
      }
    );
    const view = await viewOf(id);
    const request = vi.spyOn(sync, 'request');
    const before = Date.now();

    const decision = await approveOf(id);

    expect(decision.ok).toBe(true);
    // the campaign runs V2: its view is the rows of V2
    const { campaign } = decision as { campaign: AdCampaignView };
    expect(campaign).toMatchObject({
      version: 2,
      status: AdCampaignStatus.APPROVED,
      dailyBudgetCents: 3000,
      proposal: null,
    });
    expect(campaign.copies.map((copy) => copy.id)).toEqual(
      view.copies.map((copy) => copy.id)
    );
    expect(
      campaign.variants.map(({ code, copyId, assetId }) => ({
        code,
        copyId,
        assetId,
      }))
    ).toEqual(
      view.variants.map(({ code, copyId, assetId }) => ({
        code,
        copyId,
        assetId,
      }))
    );
    const row = await campaignRow(id);
    expect(row).toMatchObject({
      version: 2,
      approvedById: ctx.a.admin,
      pendingDailyBudgetCents: null,
    });
    expect(row.approvedAt!.getTime()).toBeGreaterThanOrEqual(before);
    expect(row.startedAt!.getTime()).toBeGreaterThanOrEqual(before);
    // the proposal is decided
    const approved = await proposalOf(id);
    expect(approved).toMatchObject({
      status: AdProposalStatus.APPROVED,
      decidedById: ctx.a.admin,
    });
    expect(approved.decidedAt!.getTime()).toBeGreaterThanOrEqual(before);
    // V1's rows are off
    const [v1Copies, v1Assets] = await rowsOf(id, 1);
    expect([...v1Copies, ...v1Assets].every(({ enabled }) => !enabled)).toBe(
      true
    );
    // deployed: each platform waits for the sync with its share of V2's budget
    const deployments = await ctx.prisma.adDeployment.findMany({
      where: { adCampaignId: id },
      orderBy: { platform: 'asc' },
    });
    expect(
      deployments.map(({ platform, syncStatus }) => ({ platform, syncStatus }))
    ).toEqual([
      { platform: AdPlatform.META, syncStatus: AdSyncStatus.PENDING },
      { platform: AdPlatform.GOOGLE_ADS, syncStatus: AdSyncStatus.PENDING },
    ]);
    expect(
      deployments.reduce((total, item) => total + item.dailyBudgetCents, 0)
    ).toBe(3000);
    expect(request).toHaveBeenCalledWith(id);
    // the sync sends V2
    await sync.syncPlatform(id, AdPlatform.META);
    expect(
      (
        providers[AdPlatform.META].sync.mock.calls.at(-1)![0] as AdsSyncInput
      ).variants.map(({ code }) => code)
    ).toEqual(['v2-01', 'v2-02', 'v2-03']);

    // no proposal is open now: a second press changes nothing
    expect(await proposals.view(ctx.a.admin, id)).toBeNull();
    await expect(
      proposals.approve(ctx.a.admin, id, { expectedUpdatedAt: view.updatedAt })
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('approve is refused when the proposal changed after it was opened', async () => {
    const { id } = await ready({ copies: threeCopies }, threeActions);
    const deployments = await deploymentsOf(id);
    // admin A opens #6; admin B raises the budget meanwhile
    const opened = await viewOf(id);
    await proposals.edit(ctx.a.admin, id, {
      ...editOf(opened),
      dailyBudgetCents: 3000,
    });
    const request = vi.spyOn(sync, 'request');

    await expect(
      proposals.approve(ctx.a.admin, id, {
        expectedUpdatedAt: opened.updatedAt,
      })
    ).rejects.toMatchObject({
      constructor: ConflictException,
      message: 'The proposal changed, open it again.',
    });

    expect(await campaignRow(id)).toMatchObject({
      version: 1,
      status: AdCampaignStatus.PAUSED,
    });
    expect(await proposalOf(id)).toMatchObject({
      status: AdProposalStatus.READY,
      decidedById: null,
    });
    expect(await deploymentsOf(id)).toEqual(deployments);
    expect(request).not.toHaveBeenCalled();
    // opened again, it is approved
    expect((await approveOf(id)).ok).toBe(true);
  });

  it('approve on a campaign that changed meanwhile leaves the proposal ready', async () => {
    const { id } = await ready({ copies: threeCopies }, threeActions);
    const deployments = await deploymentsOf(id);
    // V1 was turned back on after the proposal was read
    const approve = ctx.repository.approveProposal.bind(ctx.repository);
    vi.spyOn(ctx.repository, 'approveProposal').mockImplementationOnce(
      async (...args) => {
        await ctx.prisma.adCampaign.update({
          where: { id },
          data: { status: AdCampaignStatus.APPROVED },
        });
        const done = await approve(...args);
        await ctx.prisma.adCampaign.update({
          where: { id },
          data: { status: AdCampaignStatus.PAUSED },
        });

        return done;
      }
    );

    await expect(approveOf(id)).rejects.toMatchObject({
      constructor: ConflictException,
      message: 'The proposal changed, open it again.',
    });

    // the proposal claim was rolled back with the rest
    await unchanged(id, deployments);
  });

  it('V2 gets its own 48 hours before the loss check', async () => {
    const { id } = await ready();
    // V1 ran for 10 days
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: { startedAt: new Date(Date.now() - 10 * DAY) },
    });
    expect((await approveOf(id)).ok).toBe(true);
    for (const platform of [AdPlatform.META, AdPlatform.GOOGLE_ADS]) {
      await sync.syncPlatform(id, platform);
    }
    await sync.finish(id);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.ACTIVE);
    // V2 spends without selling; the V2 choice was made 3 days ago
    await ctx.prisma.adAlert.updateMany({
      where: { adCampaignId: id, kind: AdAlertKind.LOSING_MONEY },
      data: { choiceAt: new Date(Date.now() - 3 * DAY) },
    });
    await ctx.seedMetricHour(id, {
      platform: AdPlatform.META,
      variantCode: 'v2-01',
      hour: new Date(Math.floor(Date.now() / HOUR) * HOUR - 2 * HOUR),
      spendCents: 5000,
    });

    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [] });

    // 48 hours after V2 started, the same numbers raise the alert
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: { startedAt: new Date(Date.now() - 49 * HOUR) },
    });
    expect(await roas.check(ctx.a.id)).toEqual({ alerted: [id] });
  });
});
