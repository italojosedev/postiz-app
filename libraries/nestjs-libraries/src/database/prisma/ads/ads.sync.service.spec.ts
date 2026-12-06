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
import { ConflictException } from '@nestjs/common';
import { TemporalService } from 'nestjs-temporal-core';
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

// No real Temporal: the raw client is a stub
const rawClient = { workflow: { signalWithStart: vi.fn() } };
const temporal = { client: { getRawClient: vi.fn() } };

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

  const connect = (platform: AdPlatform, status?: 'CONNECTED' | 'EXPIRED') =>
    ctx.seedAccount(ctx.a.id, platform, {
      status,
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
    ads = new AdsService(ctx.repository, {} as MediaService, sync);
    image = await ctx.seedMedia(ctx.a.id, 'image');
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
    temporal.client.getRawClient.mockReturnValue(rawClient);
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
      args: [{ campaignId: id, platforms: [AdPlatform.META] }],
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
      args: [
        { campaignId: id, platforms: [AdPlatform.META, AdPlatform.GOOGLE_ADS] },
      ],
    });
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

  it('resume of a deployed campaign is ACTIVE', async () => {
    await connect(AdPlatform.META);
    const id = await running([AdPlatform.META]);
    await ads.pause(ctx.a.admin, id);
    rawClient.workflow.signalWithStart.mockClear();

    const result = await ads.resume(ctx.a.admin, id);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.campaign.status).toBe(AdCampaignStatus.ACTIVE);
    expect(signals()).toHaveLength(1);
    await sync.syncPlatform(id, AdPlatform.META);
    expect(lastInput(AdPlatform.META).campaign.wanted).toBe('ACTIVE');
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

    await expect(sync.disconnect(ctx.b.admin, meta)).rejects.toThrow();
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
});
