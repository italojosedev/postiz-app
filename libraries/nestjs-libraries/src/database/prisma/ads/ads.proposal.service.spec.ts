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
import { TemporalService } from 'nestjs-temporal-core';
import { WorkflowNotFoundError } from '@temporalio/common';
import {
  AdAccountStatus,
  AdAlertKind,
  AdCampaignStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
  AdProposalStatus,
  AdSyncStatus,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { AdsAccountsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.repository';
import { AdsRoasService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.roas.service';
import { AdsProposalService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.service';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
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
  let image: string;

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
    platforms: AdPlatform[] = [AdPlatform.META, AdPlatform.GOOGLE_ADS]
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
      copies: [{ name: 'One', text: 'Run faster' }],
      assets: [{ mediaId: image }],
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
    proposals = new AdsProposalService(
      ads,
      ctx.repository,
      ctx.proposals,
      sync,
      temporal as unknown as TemporalService
    );
    roas = new AdsRoasService(
      ads,
      ctx.repository,
      ctx.metrics,
      ctx.sales,
      proposals
    );
    image = await ctx.seedMedia(ctx.a.id, 'image');
    // org A sells through a gateway, so its Sales campaigns can go out
    await ctx.seedSalesSource(ctx.a.id);
  });

  beforeEach(async () => {
    const orgs = { organizationId: { in: [ctx.a.id, ctx.b.id] } };
    await ctx.prisma.adCampaign.deleteMany({ where: orgs });
    await ctx.prisma.adAccount.deleteMany({ where: orgs });
    await ctx.prisma.adAlert.deleteMany({ where: orgs });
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
    for (const provider of Object.values(providers)) {
      provider.sync.mockReset();
    }
  });

  afterAll(async () => {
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
      args: [{ proposalId: proposal.id, from: 1 }],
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
    }
    expect((await proposalOf(id)).status).toBe(AdProposalStatus.WORKING);
    expect(handle.terminate).not.toHaveBeenCalled();
    expect(handle.signal).not.toHaveBeenCalled();
  });
});
