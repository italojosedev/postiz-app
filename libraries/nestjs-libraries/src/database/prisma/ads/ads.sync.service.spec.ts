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
  AdCampaignStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
  AdSyncStatus,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import {
  AdsSyncService,
  budgetShares,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { AdsAccountsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.repository';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import {
  AdsAuthExpiredError,
  AdsSyncError,
  AdsSyncInput,
  AdsSyncState,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

// No real Temporal: the raw client and the workflow handle are stubs
const rawClient = { workflow: { signalWithStart: vi.fn() } };
const handle = { describe: vi.fn() };
const temporal = {
  client: { getRawClient: vi.fn(), getWorkflowHandle: vi.fn() },
};

// One stub provider per platform; each test says what its sync does
const providers = {
  [AdPlatform.META]: {
    platform: AdPlatform.META,
    name: 'Meta',
    sync: vi.fn(),
    insights: vi.fn().mockResolvedValue([]),
  },
  [AdPlatform.GOOGLE_ADS]: {
    platform: AdPlatform.GOOGLE_ADS,
    name: 'Google Ads',
    sync: vi.fn(),
    insights: vi.fn().mockResolvedValue([]),
  },
};
const manager = {
  get: (platform: AdPlatform) => providers[platform],
} as unknown as AdsProviderManager;

const syncedState = (input: AdsSyncInput): AdsSyncState => ({
  nativeType: 'NATIVE',
  externalIds: { campaign: `remote-${input.campaign.trackingKey}` },
  texts: [],
  interests: [],
});

describe('AdsSyncService', () => {
  let ctx: AdsOrgs;
  let ads: AdsService;
  let sync: AdsSyncService;
  let image: string;

  const campaignRow = (id: string) =>
    ctx.prisma.adCampaign.findUniqueOrThrow({ where: { id } });
  const deployments = (id: string) =>
    ctx.prisma.adDeployment.findMany({
      where: { adCampaignId: id },
      orderBy: { platform: 'asc' },
    });
  const deployment = (id: string, platform: AdPlatform) =>
    ctx.prisma.adDeployment.findUniqueOrThrow({
      where: { adCampaignId_platform: { adCampaignId: id, platform } },
    });
  const signals = () => rawClient.workflow.signalWithStart.mock.calls;
  const lastInput = (platform: AdPlatform): AdsSyncInput =>
    providers[platform].sync.mock.calls.at(-1)![0];

  // An APPROVED campaign: 2 copies x 1 image = v-01, v-02
  const approved = async (
    platforms: AdPlatform[] = [AdPlatform.META, AdPlatform.GOOGLE_ADS],
    dailyBudgetCents = 4001
  ) => {
    const { id } = await ads.create(ctx.a.admin, {
      organizationId: ctx.a.id,
      name: `Spring sale ${Math.random().toString(36).slice(2, 8)}`,
      objective: AdObjective.SALES,
      landingUrl: 'https://shop.example.com/offer',
      platforms,
      audience: { ageMin: 18, ageMax: 45, interests: [{ label: 'Running' }] },
      dailyBudgetCents,
      copies: [
        { name: 'One', text: 'Run faster' },
        { name: 'Two', text: 'Run longer' },
      ],
      assets: [{ mediaId: image }],
    });
    expect((await ads.send(ctx.a.admin, id)).ok).toBe(true);
    expect((await ads.approve(ctx.a.admin, id)).ok).toBe(true);

    return id;
  };

  const connect = (
    platform: AdPlatform,
    status?: 'CONNECTED' | 'EXPIRED',
    currency?: AdCurrency
  ) =>
    ctx.seedAccount(ctx.a.id, platform, {
      status,
      currency,
      pageId: platform === AdPlatform.META ? 'page-1' : null,
    });

  // Started and every platform synced as the stubs say
  const running = async (
    platforms: AdPlatform[] = [AdPlatform.META, AdPlatform.GOOGLE_ADS]
  ) => {
    const id = await approved(platforms);
    expect((await ads.start(ctx.a.admin, id)).ok).toBe(true);
    for (const platform of platforms) {
      await sync.syncPlatform(id, platform).catch(() => undefined);
    }
    await sync.finish(id);

    return id;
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
    image = await ctx.seedMedia(ctx.a.id, 'image');
    // org A sells through a gateway, so its Sales campaigns can go out
    await ctx.seedSalesSource(ctx.a.id);
  });

  beforeEach(async () => {
    await ctx.prisma.adCampaign.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
    await ctx.prisma.adAccount.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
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
    // no sync ran for the campaign yet
    handle.describe.mockRejectedValue(
      new WorkflowNotFoundError('not found', 'ad_sync_x', undefined)
    );
    rawClient.workflow.signalWithStart.mockResolvedValue({});
    for (const provider of Object.values(providers)) {
      provider.sync.mockImplementation(async (input: AdsSyncInput) =>
        syncedState(input)
      );
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    temporal.client.getRawClient.mockReset();
    temporal.client.getWorkflowHandle.mockReset();
    handle.describe.mockReset();
    rawClient.workflow.signalWithStart.mockReset();
    for (const provider of Object.values(providers)) {
      provider.sync.mockReset();
    }
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('start deploys to connected platforms only and stays APPROVED', async () => {
    const meta = await connect(AdPlatform.META);
    // an expired account is not a connected one
    await connect(AdPlatform.GOOGLE_ADS, AdAccountStatus.EXPIRED);
    const id = await approved();

    const result = await ads.start(ctx.a.admin, id);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.campaign.status).toBe(AdCampaignStatus.APPROVED);
    expect(await deployments(id)).toMatchObject([
      {
        platform: AdPlatform.META,
        adAccountId: meta,
        dailyBudgetCents: 4001,
        syncStatus: AdSyncStatus.PENDING,
      },
    ]);
    expect(signals()).toHaveLength(1);
    const [name, options] = signals()[0];
    expect(name).toBe('adSyncWorkflow');
    expect(options).toMatchObject({
      workflowId: `ad_sync_${id}`,
      taskQueue: 'main',
      signal: 'adSyncAgain',
      signalArgs: [],
      args: [{ campaignId: id }],
    });
    expect(options.typedSearchAttributes).toBeDefined();
    // nothing reaches a platform before the workflow runs
    expect(providers[AdPlatform.META].sync).not.toHaveBeenCalled();
  });

  it('start without any connected account is 409 NO_ACCOUNT', async () => {
    // an account of another organization does not count
    await ctx.seedAccount(ctx.b.id, AdPlatform.META);
    await connect(AdPlatform.META, AdAccountStatus.EXPIRED);
    const id = await approved();

    expect(await ads.start(ctx.a.admin, id)).toEqual({
      ok: false,
      reason: 'NO_ACCOUNT',
    });
    expect(await deployments(id)).toEqual([]);
    expect(signals()).toHaveLength(0);
  });

  it('start over the limit is 409 and sends nothing', async () => {
    await connect(AdPlatform.META);
    const id = await approved([AdPlatform.META], 2000);
    // the limit was lowered after the approval
    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsMonthlyLimitCents: 100 },
      select: { id: true },
    });

    const result = await ads.start(ctx.a.admin, id);

    expect(result).toMatchObject({ ok: false, reason: 'OVER_LIMIT' });
    expect(await deployments(id)).toEqual([]);
    expect(signals()).toHaveLength(0);
  });

  it('start answers the failed checks and of any status but APPROVED is 409', async () => {
    await connect(AdPlatform.META);
    const id = await approved([AdPlatform.META]);
    vi.spyOn(ads, 'checkLanding').mockResolvedValue({ ok: false, status: 404 });

    const result = await ads.start(ctx.a.admin, id);
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('checks');
    expect(await deployments(id)).toEqual([]);

    await ads.pause(ctx.a.admin, id);
    await expect(ads.start(ctx.a.admin, id)).rejects.toThrow(ConflictException);
  });

  it('syncPlatform sends the variants, the budget share and the decrypted account, and saves as it goes', async () => {
    await connect(AdPlatform.META);
    await connect(AdPlatform.GOOGLE_ADS);
    const id = await approved();
    await ads.start(ctx.a.admin, id);
    const media = await ctx.prisma.media.findUniqueOrThrow({
      where: { id: image },
    });
    let savedDuringSync: unknown;
    providers[AdPlatform.META].sync.mockImplementation(
      async (input: AdsSyncInput) => {
        await input.save({ ...syncedState(input), externalIds: { half: 1 } });
        savedDuringSync = (await deployment(id, AdPlatform.META)).externalIds;
        return syncedState(input);
      }
    );

    expect(await sync.syncPlatform(id, AdPlatform.META)).toBe('synced');

    expect(savedDuringSync).toEqual({ half: 1 });
    const input = lastInput(AdPlatform.META);
    const campaign = await campaignRow(id);
    expect(input).toMatchObject({
      account: { country: 'US', pageId: 'page-1' },
      campaign: {
        objective: AdObjective.SALES,
        trackingKey: campaign.trackingKey,
        landingUrl: 'https://shop.example.com/offer',
        ageMin: 18,
        ageMax: 45,
        interests: ['Running'],
        wanted: 'ACTIVE',
      },
      dailyBudgetCents: 2001,
      currency: AdCurrency.USD,
      state: { nativeType: '', externalIds: {}, texts: [], interests: [] },
    });
    expect(input.account.accessToken).toMatch(/^enc-/);
    expect(input.variants).toEqual([
      {
        code: 'v-01',
        copyName: 'One',
        copyText: 'Run faster',
        asset: { kind: 'IMAGE', url: media.path, name: media.name },
      },
      {
        code: 'v-02',
        copyName: 'Two',
        copyText: 'Run longer',
        asset: { kind: 'IMAGE', url: media.path, name: media.name },
      },
    ]);
    expect(await deployment(id, AdPlatform.META)).toMatchObject({
      syncStatus: AdSyncStatus.SYNCED,
      syncError: null,
      syncedAt: expect.any(Date),
      nativeType: 'NATIVE',
      externalIds: { campaign: `remote-${campaign.trackingKey}` },
      dailyBudgetCents: 2001,
    });
  });

  it('finish turns ACTIVE once a platform is SYNCED', async () => {
    await connect(AdPlatform.META);
    await connect(AdPlatform.GOOGLE_ADS);
    providers[AdPlatform.GOOGLE_ADS].sync.mockRejectedValue(
      new AdsSyncError('NOT_ENOUGH_TEXT', 'Not enough text')
    );
    const id = await approved();
    await ads.start(ctx.a.admin, id);

    expect(await sync.syncPlatform(id, AdPlatform.META)).toBe('synced');
    expect(await sync.syncPlatform(id, AdPlatform.GOOGLE_ADS)).toBe('failed');
    await sync.finish(id);

    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.ACTIVE);
    expect(await deployment(id, AdPlatform.GOOGLE_ADS)).toMatchObject({
      syncStatus: AdSyncStatus.FAILED,
      syncError: 'NOT_ENOUGH_TEXT',
    });
  });

  it('finish keeps APPROVED when every platform failed', async () => {
    await connect(AdPlatform.META);
    await connect(AdPlatform.GOOGLE_ADS);
    providers[AdPlatform.META].sync.mockRejectedValue(
      new AdsSyncError('REJECTED', 'Refused')
    );
    providers[AdPlatform.GOOGLE_ADS].sync.mockRejectedValue(
      new AdsSyncError('NOT_ENOUGH_TEXT', 'Not enough text')
    );
    const id = await approved();
    await ads.start(ctx.a.admin, id);

    expect(await sync.syncPlatform(id, AdPlatform.META)).toBe('failed');
    expect(await sync.syncPlatform(id, AdPlatform.GOOGLE_ADS)).toBe('failed');
    await sync.finish(id);

    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.APPROVED);
  });

  it('a rate limit or an unknown error marks FAILED and throws so Temporal retries', async () => {
    await connect(AdPlatform.META);
    await connect(AdPlatform.GOOGLE_ADS);
    providers[AdPlatform.META].sync.mockRejectedValue(
      new AdsSyncError('RATE_LIMITED', 'Slow down')
    );
    providers[AdPlatform.GOOGLE_ADS].sync.mockRejectedValue(new Error('boom'));
    const id = await approved();
    await ads.start(ctx.a.admin, id);

    await expect(sync.syncPlatform(id, AdPlatform.META)).rejects.toThrow(
      'Slow down'
    );
    await expect(sync.syncPlatform(id, AdPlatform.GOOGLE_ADS)).rejects.toThrow(
      'boom'
    );
    expect(await deployment(id, AdPlatform.META)).toMatchObject({
      syncStatus: AdSyncStatus.FAILED,
      syncError: 'RATE_LIMITED',
    });
    expect(await deployment(id, AdPlatform.GOOGLE_ADS)).toMatchObject({
      syncStatus: AdSyncStatus.FAILED,
      syncError: 'ERROR',
    });
  });

  it('an expired account stops its platform only', async () => {
    const meta = await connect(AdPlatform.META);
    await connect(AdPlatform.GOOGLE_ADS);
    providers[AdPlatform.META].sync.mockRejectedValue(
      new AdsAuthExpiredError('expired')
    );
    const id = await approved();
    await ads.start(ctx.a.admin, id);

    expect(await sync.syncPlatform(id, AdPlatform.META)).toBe('expired');
    expect(await sync.syncPlatform(id, AdPlatform.GOOGLE_ADS)).toBe('synced');
    await sync.finish(id);

    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.ACTIVE);
    expect(await deployment(id, AdPlatform.META)).toMatchObject({
      syncStatus: AdSyncStatus.FAILED,
      syncError: 'ACCOUNT_EXPIRED',
    });
    const account = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id: meta },
    });
    expect(account.status).toBe(AdAccountStatus.EXPIRED);

    // the expired account is not called again
    providers[AdPlatform.META].sync.mockClear();
    expect(await sync.syncPlatform(id, AdPlatform.META)).toBe('skipped');
    expect(providers[AdPlatform.META].sync).not.toHaveBeenCalled();
  });

  it('a disconnected account is skipped', async () => {
    const meta = await connect(AdPlatform.META);
    const id = await approved([AdPlatform.META]);
    await ads.start(ctx.a.admin, id);
    await ctx.prisma.adAccount.update({
      where: { id: meta },
      data: { deletedAt: new Date() },
      select: { id: true },
    });

    expect(await sync.syncPlatform(id, AdPlatform.META)).toBe('skipped');
    expect(providers[AdPlatform.META].sync).not.toHaveBeenCalled();
  });

  it('pause and end request a sync with wanted PAUSED', async () => {
    await connect(AdPlatform.META);
    await connect(AdPlatform.GOOGLE_ADS);
    const id = await running();
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.ACTIVE);
    rawClient.workflow.signalWithStart.mockClear();

    const paused = await ads.pause(ctx.a.admin, id);
    expect(paused.status).toBe(AdCampaignStatus.PAUSED);
    expect(signals()).toHaveLength(1);
    expect(signals()[0][1]).toMatchObject({
      workflowId: `ad_sync_${id}`,
      signal: 'adSyncAgain',
      args: [{ campaignId: id }],
    });
    // each pass of the workflow reads the platforms again
    expect(await sync.platforms(id)).toEqual([
      AdPlatform.META,
      AdPlatform.GOOGLE_ADS,
    ]);
    await sync.syncPlatform(id, AdPlatform.META);
    expect(lastInput(AdPlatform.META).campaign.wanted).toBe('PAUSED');

    const ended = await ads.end(ctx.a.admin, id);
    expect(ended.status).toBe(AdCampaignStatus.ENDED);
    expect(signals()).toHaveLength(2);
    await sync.syncPlatform(id, AdPlatform.GOOGLE_ADS);
    expect(lastInput(AdPlatform.GOOGLE_ADS).campaign.wanted).toBe('PAUSED');
    // a paused or ended campaign never turns ACTIVE
    await sync.finish(id);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.ENDED);
  });

  it('end works from ACTIVE', async () => {
    await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);

    expect((await ads.end(ctx.a.admin, id)).status).toBe(
      AdCampaignStatus.ENDED
    );
  });

  it('a pause still works when Temporal cannot be reached', async () => {
    await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    rawClient.workflow.signalWithStart.mockRejectedValue(new Error('down'));

    expect((await ads.pause(ctx.a.admin, id)).status).toBe(
      AdCampaignStatus.PAUSED
    );
  });

  it('pause of a campaign never started requests nothing', async () => {
    const id = await approved([AdPlatform.META]);

    await ads.pause(ctx.a.admin, id);

    expect(signals()).toHaveLength(0);
  });

  it('resume of a deployed campaign is APPROVED until a platform runs it again', async () => {
    await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    await ads.pause(ctx.a.admin, id);
    // the pause reached the platform
    await sync.syncPlatform(id, AdPlatform.META);
    rawClient.workflow.signalWithStart.mockClear();

    const result = await ads.resume(ctx.a.admin, id);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.campaign.status).toBe(AdCampaignStatus.APPROVED);
    expect(signals()).toHaveLength(1);
    // the paused platform is not taken for a running one
    expect((await deployment(id, AdPlatform.META)).syncStatus).toBe(
      AdSyncStatus.PENDING
    );
    await sync.finish(id);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.APPROVED);

    await sync.syncPlatform(id, AdPlatform.META);
    expect(lastInput(AdPlatform.META).campaign.wanted).toBe('ACTIVE');
    await sync.finish(id);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.ACTIVE);
  });

  it('resume of a started campaign whose platforms all failed stays APPROVED', async () => {
    await connect(AdPlatform.META);
    providers[AdPlatform.META].sync.mockRejectedValue(
      new AdsSyncError('REJECTED', 'Refused')
    );
    const id = await running([AdPlatform.META]);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.APPROVED);
    await ads.pause(ctx.a.admin, id);

    const result = await ads.resume(ctx.a.admin, id);
    await sync.syncPlatform(id, AdPlatform.META);
    await sync.finish(id);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.campaign.status).toBe(AdCampaignStatus.APPROVED);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.APPROVED);
  });

  it('finish ignores a platform SYNCED on an expired account', async () => {
    const meta = await connect(AdPlatform.META);
    const id = await approved([AdPlatform.META]);
    await ads.start(ctx.a.admin, id);
    await sync.syncPlatform(id, AdPlatform.META);
    await ctx.prisma.adAccount.update({
      where: { id: meta },
      data: { status: AdAccountStatus.EXPIRED },
      select: { id: true },
    });

    await sync.finish(id);

    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.APPROVED);
  });

  it('a campaign without an age runs for 18 to 65', async () => {
    await connect(AdPlatform.META);
    const id = await approved([AdPlatform.META]);
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: { audience: { ageMin: null, ageMax: null, interests: [] } },
      select: { id: true },
    });
    await ads.start(ctx.a.admin, id);

    await sync.syncPlatform(id, AdPlatform.META);

    expect(lastInput(AdPlatform.META).campaign).toMatchObject({
      ageMin: 18,
      ageMax: 65,
    });
  });

  it('resume of a campaign never started is APPROVED', async () => {
    const id = await approved([AdPlatform.META]);
    await ads.pause(ctx.a.admin, id);

    const result = await ads.resume(ctx.a.admin, id);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.campaign.status).toBe(AdCampaignStatus.APPROVED);
    expect(signals()).toHaveLength(0);
  });

  it('a running edit that applies and approved changes request a sync', async () => {
    await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    const campaign = await ads.get(ctx.a.admin, id);
    rawClient.workflow.signalWithStart.mockClear();
    const body = {
      dailyBudgetCents: campaign.dailyBudgetCents,
      audience: campaign.audience,
      copies: campaign.copies.map(({ id: copyId, name, text }, index) => ({
        id: copyId,
        name,
        text,
        enabled: index !== 0,
      })),
      assets: campaign.assets.map(({ id: assetId, mediaId, enabled }) => ({
        id: assetId,
        mediaId,
        enabled,
      })),
    };

    await ads.saveRunning(ctx.a.admin, id, body);
    expect(signals()).toHaveLength(1);
    await sync.syncPlatform(id, AdPlatform.META);
    // the copy switched off is not sent
    expect(lastInput(AdPlatform.META).variants.map(({ code }) => code)).toEqual(
      ['v-02']
    );

    await ads.saveRunning(ctx.a.admin, id, {
      ...body,
      dailyBudgetCents: 5000,
    });
    // a higher budget waits for the approval
    expect(signals()).toHaveLength(1);
    expect((await ads.approveChanges(ctx.a.admin, id)).ok).toBe(true);
    expect(signals()).toHaveLength(2);
    await sync.syncPlatform(id, AdPlatform.META);
    expect(lastInput(AdPlatform.META).dailyBudgetCents).toBe(5000);
    expect((await deployment(id, AdPlatform.META)).dailyBudgetCents).toBe(5000);
  });

  it('version scoping: sync sends only the current version', async () => {
    await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    const v2 = await ctx.seedVersionRows(id, 2, {
      copies: ['Run smarter'],
      mediaIds: [image],
    });
    await ctx.prisma.adVariant.create({
      data: {
        adCampaignId: id,
        version: 2,
        code: 'v2-01',
        copyId: v2.copyIds[0],
        assetId: v2.assetIds[0],
      },
    });

    await sync.syncPlatform(id, AdPlatform.META);
    expect(lastInput(AdPlatform.META).variants.map(({ code }) => code)).toEqual(
      ['v-01', 'v-02']
    );

    // once the campaign is on version 2, only its variants run
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: { version: 2 },
    });
    await sync.syncPlatform(id, AdPlatform.META);
    expect(lastInput(AdPlatform.META).variants).toMatchObject([
      { code: 'v2-01', copyText: 'Run smarter' },
    ]);
  });

  it('start deploys only the platforms the campaign chose', async () => {
    await connect(AdPlatform.META);
    await connect(AdPlatform.GOOGLE_ADS);
    const id = await approved([AdPlatform.META]);

    await ads.start(ctx.a.admin, id);

    expect((await deployments(id)).map(({ platform }) => platform)).toEqual([
      AdPlatform.META,
    ]);
  });

  it('the budget split gives the remainder to Meta', async () => {
    expect(
      budgetShares(4001, [AdPlatform.GOOGLE_ADS, AdPlatform.META])
    ).toEqual({ [AdPlatform.META]: 2001, [AdPlatform.GOOGLE_ADS]: 2000 });
    expect(budgetShares(4001, [AdPlatform.GOOGLE_ADS])).toEqual({
      [AdPlatform.GOOGLE_ADS]: 4001,
    });

    await connect(AdPlatform.META);
    await connect(AdPlatform.GOOGLE_ADS);
    const id = await approved();
    await ads.start(ctx.a.admin, id);
    expect(
      (await deployments(id)).map(({ platform, dailyBudgetCents }) => [
        platform,
        dailyBudgetCents,
      ])
    ).toEqual([
      [AdPlatform.META, 2001],
      [AdPlatform.GOOGLE_ADS, 2000],
    ]);
  });

  it('platform_connected is ok when the organization has a connected account', async () => {
    await connect(AdPlatform.META);
    await connect(AdPlatform.GOOGLE_ADS, AdAccountStatus.EXPIRED);
    const id = await approved();

    const checks = await ads.campaignChecks(ctx.a.admin, id);

    expect(
      checks
        .filter(({ key }) => key === 'platform_connected')
        .map(({ ok, blocking, params }) => [params?.platform, ok, blocking])
    ).toEqual([
      [AdPlatform.META, true, false],
      [AdPlatform.GOOGLE_ADS, false, false],
    ]);
  });

  it('disconnect pauses first and refuses when pausing fails', async () => {
    const meta = await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    const { name } = await campaignRow(id);
    providers[AdPlatform.META].sync.mockRejectedValue(
      new AdsSyncError('ERROR', 'Meta did not answer')
    );

    const err = await sync.disconnect(ctx.a.admin, meta).catch((e) => e);

    expect(err).toBeInstanceOf(ConflictException);
    expect(err.message).toBe(
      `Could not turn off ${name} on Meta: Meta did not answer. Try again.`
    );
    expect(lastInput(AdPlatform.META).campaign.wanted).toBe('PAUSED');
    const account = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id: meta },
    });
    expect(account.deletedAt).toBeNull();
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.ACTIVE);
  });

  it('disconnect of an account of another organization is 404 and pauses nothing', async () => {
    const meta = await connect(AdPlatform.META);
    await running([AdPlatform.META]);
    providers[AdPlatform.META].sync.mockClear();

    await expect(sync.disconnect(ctx.b.admin, meta)).rejects.toThrow(
      NotFoundException
    );
    expect(providers[AdPlatform.META].sync).not.toHaveBeenCalled();
  });

  it('disconnect pauses a campaign that ran only there', async () => {
    const meta = await connect(AdPlatform.META);
    await connect(AdPlatform.GOOGLE_ADS);
    const onlyMeta = await running([AdPlatform.META]);
    const both = await running();
    providers[AdPlatform.META].sync.mockClear();

    const list = await sync.disconnect(ctx.a.admin, meta);

    // every campaign on the account was turned off there first
    expect(
      providers[AdPlatform.META].sync.mock.calls.map(
        ([input]: [AdsSyncInput]) => input.campaign.wanted
      )
    ).toEqual(['PAUSED', 'PAUSED']);
    expect((await campaignRow(onlyMeta)).status).toBe(AdCampaignStatus.PAUSED);
    expect((await campaignRow(both)).status).toBe(AdCampaignStatus.ACTIVE);
    const account = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id: meta },
    });
    expect(account.deletedAt).not.toBeNull();
    expect(account.accessToken).toBe('');
    expect(account.refreshToken).toBe('');
    expect(list.map(({ id }) => id)).not.toContain(meta);
  });

  it('disconnect of an expired account asks to reconnect first', async () => {
    const meta = await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    const { name } = await campaignRow(id);
    providers[AdPlatform.META].sync.mockRejectedValue(
      new AdsAuthExpiredError('expired')
    );

    await expect(sync.disconnect(ctx.a.admin, meta)).rejects.toThrow(
      `Meta access expired, so Postiz cannot turn off ${name} there. Reconnect the account first, then disconnect it.`
    );
  });

  it('a deployment that created nothing does not block a disconnect', async () => {
    const meta = await connect(AdPlatform.META);
    providers[AdPlatform.META].sync.mockRejectedValue(
      new AdsSyncError('NOT_ENOUGH_TEXT', 'Not enough text')
    );
    const id = await running([AdPlatform.META]);
    expect(await deployment(id, AdPlatform.META)).toMatchObject({
      syncStatus: AdSyncStatus.FAILED,
      externalIds: {},
    });
    providers[AdPlatform.META].sync.mockClear();

    await sync.disconnect(ctx.a.admin, meta);

    expect(providers[AdPlatform.META].sync).not.toHaveBeenCalled();
    const account = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id: meta },
    });
    expect(account.deletedAt).not.toBeNull();
    // it ran nowhere, so it waits paused
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.PAUSED);
  });

  it('disconnect waits for a sync that is running', async () => {
    const meta = await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    const { name } = await campaignRow(id);
    providers[AdPlatform.META].sync.mockClear();
    handle.describe.mockResolvedValue({ status: { name: 'RUNNING' } });

    await expect(sync.disconnect(ctx.a.admin, meta)).rejects.toThrow(
      `A sync is running for ${name}, try again in a minute.`
    );
    expect(temporal.client.getWorkflowHandle).toHaveBeenCalledWith(
      `ad_sync_${id}`
    );
    expect(providers[AdPlatform.META].sync).not.toHaveBeenCalled();
    const account = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id: meta },
    });
    expect(account.deletedAt).toBeNull();

    // a sync that is done does not block it
    handle.describe.mockResolvedValue({ status: { name: 'COMPLETED' } });
    await sync.disconnect(ctx.a.admin, meta);
    expect(providers[AdPlatform.META].sync).toHaveBeenCalledTimes(1);
  });

  it('disconnect pauses nothing when Temporal cannot say whether a sync runs', async () => {
    const meta = await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    const { name } = await campaignRow(id);
    providers[AdPlatform.META].sync.mockClear();
    handle.describe.mockRejectedValue(new Error('unreachable'));

    await expect(sync.disconnect(ctx.a.admin, meta)).rejects.toThrow(
      `Postiz could not check the sync of ${name}, try again in a minute.`
    );
    expect(providers[AdPlatform.META].sync).not.toHaveBeenCalled();
    const account = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id: meta },
    });
    expect(account.deletedAt).toBeNull();
  });

  it('a campaign paused by a disconnect starts again on a new account, from nothing', async () => {
    const old = await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    await sync.disconnect(ctx.a.admin, old);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.PAUSED);
    expect((await deployment(id, AdPlatform.META)).externalIds).not.toEqual({});

    const result = await ads.resume(ctx.a.admin, id);
    expect(result.ok).toBe(true);
    // the old account is gone, so it runs nowhere
    await sync.syncPlatform(id, AdPlatform.META);
    await sync.finish(id);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.APPROVED);

    const fresh = await connect(AdPlatform.META);
    expect((await ads.start(ctx.a.admin, id)).ok).toBe(true);
    expect(await deployment(id, AdPlatform.META)).toMatchObject({
      adAccountId: fresh,
      syncStatus: AdSyncStatus.PENDING,
      nativeType: '',
      externalIds: {},
      texts: [],
      interests: [],
      syncedAt: null,
    });

    await sync.syncPlatform(id, AdPlatform.META);
    expect(lastInput(AdPlatform.META).state.externalIds).toEqual({});
    await sync.finish(id);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.ACTIVE);
  });

  it('ACTIVE counts in the running count and committed budget', async () => {
    await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.ACTIVE,
      dailyBudgetCents: 1500,
    });
    await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.APPROVED,
      dailyBudgetCents: 1000,
    });
    await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.PAUSED,
      dailyBudgetCents: 9000,
    });

    const [limit] = await ads.limits(ctx.a.admin, [ctx.a.id]);

    expect(limit.runningCount).toBe(2);
    expect(limit.committedDailyCents).toBe(2500);
  });

  it('an ACTIVE campaign lists right after the APPROVED ones', async () => {
    const paused = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.PAUSED,
    });
    const active = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.ACTIVE,
    });
    const approvedId = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.APPROVED,
    });

    const list = await ads.list(ctx.a.admin, { orgs: ctx.a.id });

    expect(list.map(({ id }) => id)).toEqual([approvedId, active, paused]);
  });

  it('the view shows each deployment of an account still there, and the connected platforms', async () => {
    const meta = await connect(AdPlatform.META);
    const google = await connect(AdPlatform.GOOGLE_ADS);
    const id = await approved();
    await ads.start(ctx.a.admin, id);
    providers[AdPlatform.GOOGLE_ADS].sync.mockImplementation(async () => ({
      nativeType: 'SEARCH',
      externalIds: {},
      texts: [
        {
          kind: 'HEADLINE',
          text: 'Run faster',
          max: 30,
          sent: true,
          reason: null,
        },
      ],
      interests: [],
    }));
    await sync.syncPlatform(id, AdPlatform.GOOGLE_ADS);

    const view = await ads.get(ctx.a.admin, id);

    expect(view.connectedPlatforms).toEqual([
      AdPlatform.META,
      AdPlatform.GOOGLE_ADS,
    ]);
    const account = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id: google },
    });
    expect(view.deployments).toEqual([
      {
        platform: AdPlatform.META,
        account: {
          id: meta,
          name: expect.any(String),
          status: AdAccountStatus.CONNECTED,
        },
        dailyBudgetCents: 2001,
        nativeType: '',
        texts: [],
        interests: [],
        syncStatus: AdSyncStatus.PENDING,
        syncError: null,
        syncedAt: null,
      },
      {
        platform: AdPlatform.GOOGLE_ADS,
        account: {
          id: google,
          name: account.name,
          status: AdAccountStatus.CONNECTED,
        },
        dailyBudgetCents: 2000,
        nativeType: 'SEARCH',
        texts: [
          {
            kind: 'HEADLINE',
            text: 'Run faster',
            max: 30,
            sent: true,
            reason: null,
          },
        ],
        interests: [],
        syncStatus: AdSyncStatus.SYNCED,
        syncError: null,
        syncedAt: expect.any(Date),
      },
    ]);
    // never a token
    expect(JSON.stringify(view)).not.toContain(account.accessToken);

    // a disconnected account leaves the view, an expired one stays
    await ctx.prisma.adAccount.update({
      where: { id: meta },
      data: { deletedAt: new Date() },
      select: { id: true },
    });
    await ctx.prisma.adAccount.update({
      where: { id: google },
      data: { status: AdAccountStatus.EXPIRED },
      select: { id: true },
    });

    const after = await ads.get(ctx.a.admin, id);

    expect(after.connectedPlatforms).toEqual([]);
    expect(
      after.deployments.map(({ platform, account }) => [
        platform,
        account.status,
      ])
    ).toEqual([[AdPlatform.GOOGLE_ADS, AdAccountStatus.EXPIRED]]);
  });

  it('an account in another currency is not a connected one', async () => {
    await connect(AdPlatform.META, undefined, AdCurrency.BRL);
    const id = await approved([AdPlatform.META]);

    expect(await ads.start(ctx.a.admin, id)).toEqual({
      ok: false,
      reason: 'NO_ACCOUNT',
    });
    expect(await deployments(id)).toEqual([]);
    const checks = await ads.campaignChecks(ctx.a.admin, id);
    expect(
      checks.find(({ key }) => key === 'platform_connected')
    ).toMatchObject({ ok: false, params: { platform: AdPlatform.META } });
    expect((await ads.get(ctx.a.admin, id)).connectedPlatforms).toEqual([]);
  });

  it('a platform whose account uses another currency fails without a call', async () => {
    const meta = await connect(AdPlatform.META);
    const id = await approved([AdPlatform.META]);
    await ads.start(ctx.a.admin, id);
    // the account and the organization no longer agree on the money
    await ctx.prisma.adAccount.update({
      where: { id: meta },
      data: { currency: AdCurrency.BRL },
      select: { id: true },
    });

    // returned, not thrown: Temporal does not try it again
    expect(await sync.syncPlatform(id, AdPlatform.META)).toBe('failed');

    expect(providers[AdPlatform.META].sync).not.toHaveBeenCalled();
    expect(await deployment(id, AdPlatform.META)).toMatchObject({
      syncStatus: AdSyncStatus.FAILED,
      syncError: 'ERROR',
    });
  });

  it('pause and end wait for the sync to turn the platforms off', async () => {
    await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    expect((await deployment(id, AdPlatform.META)).syncStatus).toBe(
      AdSyncStatus.SYNCED
    );

    await ads.pause(ctx.a.admin, id);
    expect(await deployment(id, AdPlatform.META)).toMatchObject({
      syncStatus: AdSyncStatus.PENDING,
      syncError: null,
    });
    await sync.syncPlatform(id, AdPlatform.META);
    expect((await deployment(id, AdPlatform.META)).syncStatus).toBe(
      AdSyncStatus.SYNCED
    );

    await ads.end(ctx.a.admin, id);
    expect((await deployment(id, AdPlatform.META)).syncStatus).toBe(
      AdSyncStatus.PENDING
    );
    // an ended campaign is never promoted, whatever its platforms say
    await sync.syncPlatform(id, AdPlatform.META);
    await sync.finish(id);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.ENDED);
  });

  it('start answers SYNC_UNAVAILABLE and leaves the platforms FAILED when the sync cannot be asked for', async () => {
    await connect(AdPlatform.META);
    const id = await approved([AdPlatform.META]);
    rawClient.workflow.signalWithStart.mockRejectedValue(new Error('down'));

    expect(await ads.start(ctx.a.admin, id)).toEqual({
      ok: false,
      reason: 'SYNC_UNAVAILABLE',
    });
    expect(await deployment(id, AdPlatform.META)).toMatchObject({
      syncStatus: AdSyncStatus.FAILED,
      syncError: 'ERROR',
    });
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.APPROVED);

    // once Temporal answers, Start works again
    rawClient.workflow.signalWithStart.mockResolvedValue({});
    expect((await ads.start(ctx.a.admin, id)).ok).toBe(true);
    expect((await deployment(id, AdPlatform.META)).syncStatus).toBe(
      AdSyncStatus.PENDING
    );
  });

  it('request says whether the sync was asked for', async () => {
    await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);

    expect(await sync.request(id)).toBe(true);
    rawClient.workflow.signalWithStart.mockRejectedValue(new Error('down'));
    expect(await sync.request(id)).toBe(false);
  });

  it('a resume that cannot ask for the sync leaves the platforms FAILED, so Start shows again', async () => {
    await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    await ads.pause(ctx.a.admin, id);
    await sync.syncPlatform(id, AdPlatform.META);
    rawClient.workflow.signalWithStart.mockRejectedValue(new Error('down'));

    const result = await ads.resume(ctx.a.admin, id);

    expect(result.ok).toBe(true);
    expect((await campaignRow(id)).status).toBe(AdCampaignStatus.APPROVED);
    expect(await deployment(id, AdPlatform.META)).toMatchObject({
      syncStatus: AdSyncStatus.FAILED,
      syncError: 'ERROR',
    });
  });

  it('a pass that starts during a disconnect skips the account', async () => {
    const meta = await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    let during: { result: string; deletedAt: Date | null; token: string } =
      undefined as never;
    providers[AdPlatform.META].sync.mockImplementation(
      async (input: AdsSyncInput) => {
        if (input.campaign.wanted === 'PAUSED' && !during) {
          const account = await ctx.prisma.adAccount.findUniqueOrThrow({
            where: { id: meta },
          });
          during = {
            result: await sync.syncPlatform(id, AdPlatform.META),
            deletedAt: account.deletedAt,
            token: account.accessToken,
          };
        }
        return syncedState(input);
      }
    );

    await sync.disconnect(ctx.a.admin, meta);

    // the account was gone for the sync, its tokens still there for the pause
    expect(during.result).toBe('skipped');
    expect(during.deletedAt).not.toBeNull();
    expect(during.token).not.toBe('');
    expect(lastInput(AdPlatform.META).campaign.wanted).toBe('PAUSED');
    expect(lastInput(AdPlatform.META).account.accessToken).toMatch(/^enc-/);
    const account = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id: meta },
    });
    expect(account.deletedAt).not.toBeNull();
    expect(account.accessToken).toBe('');
  });

  it('a pause that fails during a disconnect gives the account back', async () => {
    const meta = await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    let deletedDuring: Date | null = null;
    providers[AdPlatform.META].sync.mockImplementation(async () => {
      deletedDuring = (
        await ctx.prisma.adAccount.findUniqueOrThrow({ where: { id: meta } })
      ).deletedAt;
      throw new AdsSyncError('ERROR', 'Meta did not answer');
    });

    await expect(sync.disconnect(ctx.a.admin, meta)).rejects.toThrow(
      ConflictException
    );

    expect(deletedDuring).not.toBeNull();
    const account = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id: meta },
    });
    expect(account.deletedAt).toBeNull();
    expect(account.accessToken).not.toBe('');
    // the next pass reaches the platform again
    providers[AdPlatform.META].sync.mockImplementation(
      async (input: AdsSyncInput) => syncedState(input)
    );
    expect(await sync.syncPlatform(id, AdPlatform.META)).toBe('synced');
  });
});
