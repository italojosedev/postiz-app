import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AdCampaignStatus,
  AdCurrency,
  AdPlatform,
  CampaignPassReason,
  CampaignStatus,
} from '@prisma/client';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import {
  CampaignOrgs,
  createCampaignOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/campaigns/test/campaigns.fixture';
import {
  CampaignVersionDto,
  ReworkCampaignDto,
} from '@gitroom/nestjs-libraries/dtos/campaigns/campaign.dto';

describe('CampaignsService', () => {
  let ctx: CampaignOrgs;
  let service: CampaignsService;

  beforeAll(async () => {
    ctx = await createCampaignOrgs();
    service = new CampaignsService(ctx.repository, {} as any, ctx.ads);

    // org B runs one ad campaign at 5.00 a day and has spent 30.00 this month
    const { id } = await ctx.prisma.adCampaign.create({
      data: {
        organizationId: ctx.b.id,
        name: 'Running ad',
        status: AdCampaignStatus.ACTIVE,
        trackingKey: `uc_${makeId(6).toLowerCase()}`,
        audience: { ageMin: null, ageMax: null, interests: [] },
        dailyBudgetCents: 500,
      },
      select: { id: true },
    });
    await ctx.prisma.adMetricHour.create({
      data: {
        organizationId: ctx.b.id,
        adCampaignId: id,
        platform: AdPlatform.META,
        variantCode: '',
        hour: new Date(),
        spendCents: 3000,
        impressions: 0,
        clicks: 0,
        claimedPurchases: 0,
      },
    });
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const version = () => ({
    copy: 'Second take',
    budgetCents: 1000,
    channels: [
      {
        integrationId: ctx.integrations.a.x,
        kind: 'POST' as const,
        time: '09:00',
      },
    ],
  });

  it('list hides org B campaigns from a USER of B', async () => {
    await ctx.seedCampaign(ctx.b.id);

    expect(await service.list(ctx.b.user, [CampaignStatus.AWAITING])).toEqual(
      []
    );
    expect(
      (await service.list(ctx.b.admin, [CampaignStatus.AWAITING])).length
    ).toBeGreaterThan(0);
  });

  it('list orders FAILED before AWAITING, then by publishDate', async () => {
    const early = await ctx.seedCampaign(ctx.a.id, {
      name: 'order-early',
      publishDate: new Date('2031-01-01T10:00:00Z'),
    });
    const late = await ctx.seedCampaign(ctx.a.id, {
      name: 'order-late',
      publishDate: new Date('2031-03-01T10:00:00Z'),
    });
    const failed = await ctx.seedCampaign(ctx.a.id, {
      name: 'order-failed',
      status: CampaignStatus.FAILED,
      publishDate: new Date('2031-06-01T10:00:00Z'),
    });

    const ids = (
      await service.list(ctx.a.admin, [
        CampaignStatus.AWAITING,
        CampaignStatus.FAILED,
      ])
    )
      .map(({ id }) => id)
      .filter((id) => [early, late, failed].includes(id));

    expect(ids).toEqual([failed, early, late]);
  });

  it('pass requires AWAITING or FAILED (409 on PASSED)', async () => {
    const id = await ctx.seedCampaign(ctx.a.id);
    const body = { reason: CampaignPassReason.COPY_NOT_GOOD };

    const passed = await service.pass(ctx.a.admin, id, body);
    expect(passed.status).toBe(CampaignStatus.PASSED);
    expect(passed.passReason).toBe(CampaignPassReason.COPY_NOT_GOOD);
    expect(passed.decidedAt).not.toBeNull();

    await expect(service.pass(ctx.a.admin, id, body)).rejects.toThrow(
      ConflictException
    );
    await expect(service.pass(ctx.a.admin, id, body)).rejects.toThrow(/PASSED/);
  });

  it('rework stores the note and moves to REWORKING', async () => {
    const id = await ctx.seedCampaign(ctx.a.id);

    const view = await service.rework(ctx.a.admin, id, { note: 'Shorter' });

    expect(view.status).toBe(CampaignStatus.REWORKING);
    expect(view.reworkNote).toBe('Shorter');
    const row = await ctx.prisma.campaign.findUnique({ where: { id } });
    expect(row?.decidedById).toBe(ctx.a.admin);
  });

  it('addVersion writes v2 with the previous note and returns AWAITING', async () => {
    const id = await ctx.seedCampaign(ctx.a.id);
    await service.rework(ctx.a.admin, id, { note: 'Cheaper' });

    const view = await service.addVersion(ctx.a.id, id, version());

    expect(view.status).toBe(CampaignStatus.AWAITING);
    expect(view.version).toBe(2);
    expect(view.copy).toBe('Second take');
    const stored = await ctx.prisma.campaignVersion.findUnique({
      where: { campaignId_version: { campaignId: id, version: 2 } },
    });
    expect(stored?.reworkNote).toBe('Cheaper');
    expect(view.reworkNote).toBe('Cheaper');
  });

  it('addVersion on AWAITING is 409', async () => {
    const id = await ctx.seedCampaign(ctx.a.id);

    await expect(service.addVersion(ctx.a.id, id, version())).rejects.toThrow(
      ConflictException
    );
  });

  const setLimit = (orgId: string, adsMonthlyLimitCents: number | null) =>
    ctx.prisma.organization.update({
      where: { id: orgId },
      data: { adsMonthlyLimitCents },
    });

  it('remainingCents is the ads available amount', async () => {
    await setLimit(ctx.b.id, 20000);
    const { daysLeft } = await ctx.ads.limitView(ctx.b.id);
    await ctx.seedCampaign(ctx.b.id, {
      status: CampaignStatus.APPROVED,
      decidedAt: new Date(),
      budgetCents: 5000,
    });

    const [view] = await service.list(ctx.b.admin, [CampaignStatus.APPROVED]);

    expect(view.remainingCents).toBe(20000 - 3000 - 500 * daysLeft);
  });

  it('approved post campaigns no longer count', async () => {
    await ctx.seedCampaign(ctx.b.id, {
      status: CampaignStatus.BOOSTED,
      decidedAt: new Date(),
      budgetCents: 3000,
    });
    const { daysLeft } = await ctx.ads.limitView(ctx.b.id);

    const views = await service.list(ctx.b.admin, [
      CampaignStatus.APPROVED,
      CampaignStatus.BOOSTED,
    ]);

    expect(views.length).toBeGreaterThan(1);
    expect(
      views.every(
        ({ remainingCents }) => remainingCents === 20000 - 3000 - 500 * daysLeft
      )
    ).toBe(true);
  });

  it("the limit line carries the organization's ads currency", async () => {
    await ctx.prisma.organization.update({
      where: { id: ctx.b.id },
      data: { adsCurrency: AdCurrency.BRL },
    });

    const [viewB] = await service.list(ctx.b.admin, [CampaignStatus.APPROVED]);
    const [viewA] = await service.list(ctx.a.admin, [CampaignStatus.AWAITING]);

    expect(viewB.currency).toBe(AdCurrency.BRL);
    expect(viewA.currency).toBe(AdCurrency.USD);
  });

  it('remainingCents is null without a limit', async () => {
    await ctx.seedCampaign(ctx.a.id, { name: 'no-limit' });

    const views = await service.list(ctx.a.admin, [CampaignStatus.AWAITING]);

    expect(views.length).toBeGreaterThan(0);
    expect(views.every(({ remainingCents }) => remainingCents === null)).toBe(
      true
    );
  });

  it('a campaign without video has renderPosition null', async () => {
    const id = await ctx.seedCampaign(ctx.a.id);

    const views = await service.list(ctx.a.admin, [CampaignStatus.AWAITING]);

    expect(views.find((view) => view.id === id)?.renderPosition).toBeNull();
  });

  it('summary returns only campaigns decided between from and to', async () => {
    const inside = await ctx.seedCampaign(ctx.a.id, {
      status: CampaignStatus.PASSED,
      decidedAt: new Date('2032-05-10T12:00:00Z'),
    });
    await ctx.seedCampaign(ctx.a.id, {
      status: CampaignStatus.PASSED,
      decidedAt: new Date('2032-05-12T00:00:00Z'),
    });
    await ctx.seedCampaign(ctx.a.id, {
      status: CampaignStatus.PASSED,
      decidedAt: new Date('2032-05-09T23:59:59Z'),
    });

    const views = await service.summary(
      ctx.a.admin,
      new Date('2032-05-10T00:00:00Z'),
      new Date('2032-05-12T00:00:00Z')
    );

    expect(views.map(({ id }) => id)).toEqual([inside]);
  });

  it('renderPosition ranks the render queue per organization by priority then age', async () => {
    const approved = {
      status: CampaignStatus.APPROVED,
      decidedAt: new Date(),
    };
    const normal = await ctx.seedCampaign(ctx.a.id, {
      ...approved,
      renderQueuedAt: new Date('2032-01-01T10:00:00Z'),
    });
    const boosted = await ctx.seedCampaign(ctx.a.id, {
      ...approved,
      renderQueuedAt: new Date('2032-01-01T11:00:00Z'),
      renderPriority: 1,
    });
    const other = await ctx.seedCampaign(ctx.b.id, {
      ...approved,
      renderQueuedAt: new Date('2032-01-01T09:00:00Z'),
    });

    const views = await service.list(ctx.a.admin, [CampaignStatus.APPROVED]);
    const position = (id: string) =>
      views.find((view) => view.id === id)?.renderPosition;

    expect(position(boosted)).toBe(1);
    expect(position(normal)).toBe(2);
    const bViews = await service.list(ctx.b.admin, [CampaignStatus.APPROVED]);
    expect(bViews.find(({ id }) => id === other)?.renderPosition).toBe(1);
  });

  it('remainingCents goes negative without clamping', async () => {
    await setLimit(ctx.b.id, 1000);
    const { daysLeft } = await ctx.ads.limitView(ctx.b.id);

    const [view] = await service.list(ctx.b.admin, [CampaignStatus.BOOSTED]);

    expect(view.remainingCents).toBe(1000 - 3000 - 500 * daysLeft);
    expect(view.remainingCents).toBeLessThan(0);
  });

  it('pass, rework and addVersion give 404 for a foreign or unknown id', async () => {
    const foreign = await ctx.seedCampaign(ctx.b.id, {
      status: CampaignStatus.REWORKING,
    });
    const reason = { reason: CampaignPassReason.COPY_NOT_GOOD };

    await expect(service.pass(ctx.a.admin, foreign, reason)).rejects.toThrow(
      NotFoundException
    );
    await expect(
      service.rework(ctx.a.admin, foreign, { note: 'x' })
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.addVersion(ctx.a.id, foreign, version())
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.pass(ctx.a.admin, 'unknown-id', reason)
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.pass(ctx.a.user, await ctx.seedCampaign(ctx.a.id), reason)
    ).rejects.toThrow(NotFoundException);
  });

  it('orgs filter is intersected with the decider orgs', async () => {
    const mine = await ctx.seedCampaign(ctx.a.id, { name: 'filter-mine' });
    const theirs = await ctx.seedCampaign(ctx.b.id, { name: 'filter-theirs' });
    const statuses = [CampaignStatus.AWAITING];

    const ids = (
      await service.list(ctx.a.admin, statuses, [ctx.a.id, ctx.b.id])
    ).map(({ id }) => id);
    expect(ids).toContain(mine);
    expect(ids).not.toContain(theirs);
    expect(await service.list(ctx.a.admin, statuses, [ctx.b.id])).toEqual([]);
  });

  it('a deleted channel is returned as Disconnected channel', async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      channels: [
        { integrationId: ctx.integrations.a.x, kind: 'POST', time: '09:00' },
        { integrationId: 'gone-integration', kind: 'POST', time: '10:00' },
      ],
    });

    const view = (
      await service.list(ctx.a.admin, [CampaignStatus.AWAITING])
    ).find((item) => item.id === id);

    expect(view?.channels).toEqual([
      {
        integrationId: ctx.integrations.a.x,
        kind: 'POST',
        time: '09:00',
        name: 'X',
        picture: null,
        providerIdentifier: 'x',
        scheduledAt: '2030-01-01T09:00:00.000Z',
      },
      {
        integrationId: 'gone-integration',
        kind: 'POST',
        time: '10:00',
        name: 'Disconnected channel',
        picture: null,
        providerIdentifier: '',
        scheduledAt: '2030-01-01T10:00:00.000Z',
      },
    ]);
  });

  it('pass and rework work from FAILED', async () => {
    const failure = { at: new Date().toISOString(), channels: [] };
    const failedPass = await ctx.seedCampaign(ctx.a.id, {
      status: CampaignStatus.FAILED,
    });
    const failedRework = await ctx.seedCampaign(ctx.a.id, {
      status: CampaignStatus.FAILED,
    });
    await ctx.prisma.campaign.updateMany({
      where: { id: { in: [failedPass, failedRework] } },
      data: { failure },
    });

    expect(
      (
        await service.pass(ctx.a.admin, failedPass, {
          reason: CampaignPassReason.BUDGET_TOO_HIGH,
        })
      ).status
    ).toBe(CampaignStatus.PASSED);
    expect(
      (await service.rework(ctx.a.admin, failedRework, { note: 'Retry' }))
        .status
    ).toBe(CampaignStatus.REWORKING);
    for (const id of [failedPass, failedRework]) {
      const row = await ctx.prisma.campaign.findUnique({ where: { id } });
      expect(row?.failure).toBeNull();
    }
  });

  it('addVersion is 409 when the campaign is versioned meanwhile', async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      status: CampaignStatus.REWORKING,
    });

    const results = await Promise.allSettled([
      service.addVersion(ctx.a.id, id, version()),
      service.addVersion(ctx.a.id, id, version()),
    ]);

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(
      1
    );
    const failure = results.find(
      (result): result is PromiseRejectedResult => result.status === 'rejected'
    );
    expect(failure?.reason).toBeInstanceOf(ConflictException);
  });

  it('counts returns the number per status for the decider orgs', async () => {
    const before = await service.counts(ctx.a.admin);
    await ctx.seedCampaign(ctx.a.id, { status: CampaignStatus.PASSED });

    const after = await service.counts(ctx.a.admin);

    expect(after.PASSED).toBe(before.PASSED + 1);
    expect(after.AWAITING).toBe(before.AWAITING);
    expect(await service.counts(ctx.a.admin, [ctx.b.id])).toMatchObject({
      PASSED: 0,
      AWAITING: 0,
    });
  });

  describe('DTOs', () => {
    it('ReworkCampaignDto rejects whitespace-only note', async () => {
      const errors = await validate(
        plainToInstance(ReworkCampaignDto, { note: '   ' })
      );

      expect(errors).toHaveLength(1);
    });

    it('CampaignVersionDto rejects 0 channels', async () => {
      const errors = await validate(
        plainToInstance(CampaignVersionDto, { ...version(), channels: [] })
      );

      expect(errors.map(({ property }) => property)).toEqual(['channels']);
    });

    it('CampaignVersionDto rejects duplicate integrationIds', async () => {
      const [channel] = version().channels;
      const errors = await validate(
        plainToInstance(CampaignVersionDto, {
          ...version(),
          channels: [channel, { ...channel, time: '10:00' }],
        })
      );

      expect(errors.map(({ property }) => property)).toEqual(['channels']);
    });

    it('CampaignVersionDto rejects an image url with a bad extension', async () => {
      const errors = await validate(
        plainToInstance(CampaignVersionDto, {
          ...version(),
          imageUrl: 'https://example.com/file.exe',
        })
      );

      expect(errors.map(({ property }) => property)).toEqual(['imageUrl']);
    });

    it('CampaignVersionDto rejects an image url outside RESTRICT_UPLOAD_DOMAINS', async () => {
      process.env.RESTRICT_UPLOAD_DOMAINS = 'cdn.postiz.test';
      try {
        const errors = await validate(
          plainToInstance(CampaignVersionDto, {
            ...version(),
            imageUrl: 'https://example.com/pic.png',
          })
        );
        const ok = await validate(
          plainToInstance(CampaignVersionDto, {
            ...version(),
            imageUrl: 'https://cdn.postiz.test/pic.png',
          })
        );

        expect(errors.map(({ property }) => property)).toEqual(['imageUrl']);
        expect(ok).toEqual([]);
      } finally {
        delete process.env.RESTRICT_UPLOAD_DOMAINS;
      }
    });
  });
});
