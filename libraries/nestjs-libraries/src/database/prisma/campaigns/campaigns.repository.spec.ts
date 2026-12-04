import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CampaignPassReason, CampaignStatus } from '@prisma/client';
import {
  CampaignOrgs,
  createCampaignOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/campaigns/test/campaigns.fixture';

describe('CampaignsRepository', () => {
  let ctx: CampaignOrgs;

  beforeAll(async () => {
    ctx = await createCampaignOrgs();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const versionInput = () => ({
    copy: 'Hello',
    budgetCents: 2000,
    channels: [
      {
        integrationId: ctx.integrations.a.x,
        kind: 'POST' as const,
        time: '09:00',
      },
    ],
  });

  it('deciderOrgIds excludes USER and disabled memberships', async () => {
    expect(await ctx.repository.deciderOrgIds(ctx.a.admin)).toEqual([
      { id: ctx.a.id, name: expect.any(String) },
    ]);
    expect(await ctx.repository.deciderOrgIds(ctx.a.user)).toEqual([]);
    expect(await ctx.repository.deciderOrgIds(ctx.a.disabledAdmin)).toEqual([]);
  });

  it('createCampaign writes version 1 and AWAITING', async () => {
    const { id } = await ctx.repository.createCampaign(ctx.a.id, {
      name: 'Launch',
      publishDate: new Date('2030-02-01T10:00:00Z'),
      version: versionInput(),
    });

    const row = await ctx.repository.findOne([ctx.a.id], id);
    expect(row).toMatchObject({
      status: CampaignStatus.AWAITING,
      currentVersion: 1,
      organization: { id: ctx.a.id },
      versions: [{ version: 1, copy: 'Hello', budgetCents: 2000 }],
    });
  });

  it('addVersion bumps currentVersion to 2 and returns to AWAITING', async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      status: CampaignStatus.REWORKING,
    });
    await ctx.prisma.campaign.update({
      where: { id },
      data: { reworkNote: 'Shorter please' },
    });

    await ctx.repository.addVersion(id, 2, {
      ...versionInput(),
      reworkNote: 'Shorter please',
    });

    const row = await ctx.repository.findOne([ctx.a.id], id);
    expect(row).toMatchObject({
      status: CampaignStatus.AWAITING,
      currentVersion: 2,
      reworkNote: null,
      versions: [{ version: 2, reworkNote: 'Shorter please' }],
    });
  });

  it('transition returns false when the status already changed', async () => {
    const id = await ctx.seedCampaign(ctx.a.id);

    expect(
      await ctx.repository.transition(id, [CampaignStatus.AWAITING], {
        status: CampaignStatus.PASSED,
      })
    ).toBe(true);
    expect(
      await ctx.repository.transition(id, [CampaignStatus.AWAITING], {
        status: CampaignStatus.APPROVED,
      })
    ).toBe(false);

    const row = await ctx.repository.findOne([ctx.a.id], id);
    expect(row?.status).toBe(CampaignStatus.PASSED);
  });

  it('transition writes the decider, the decision time and the pass reason', async () => {
    const id = await ctx.seedCampaign(ctx.a.id);
    const decidedAt = new Date('2031-04-01T08:00:00Z');

    expect(
      await ctx.repository.transition(id, [CampaignStatus.AWAITING], {
        status: CampaignStatus.PASSED,
        decidedById: ctx.a.admin,
        decidedAt,
        passReason: CampaignPassReason.BUDGET_TOO_HIGH,
      })
    ).toBe(true);

    const row = await ctx.prisma.campaign.findUnique({ where: { id } });
    expect(row).toMatchObject({
      status: CampaignStatus.PASSED,
      decidedById: ctx.a.admin,
      decidedAt,
      passReason: CampaignPassReason.BUDGET_TOO_HIGH,
    });
  });

  it("findOne returns null for another org's campaign id", async () => {
    const id = await ctx.seedCampaign(ctx.a.id);

    expect(await ctx.repository.findOne([ctx.b.id], id)).toBeNull();
    expect(await ctx.repository.findOne([ctx.a.id], id)).not.toBeNull();
  });

  it('renderQueue orders boosted first, then by queue time', async () => {
    const first = await ctx.seedCampaign(ctx.b.id, {
      renderQueuedAt: new Date('2030-01-01T00:00:00Z'),
    });
    const second = await ctx.seedCampaign(ctx.b.id, {
      renderQueuedAt: new Date('2030-01-01T00:05:00Z'),
    });
    const boosted = await ctx.seedCampaign(ctx.b.id, {
      renderQueuedAt: new Date('2030-01-01T00:10:00Z'),
      renderPriority: 1,
    });
    // never queued, and already rendered: neither is in the queue
    await ctx.seedCampaign(ctx.b.id);
    await ctx.seedCampaign(ctx.b.id, {
      renderQueuedAt: new Date('2030-01-01T00:01:00Z'),
      renderedAt: new Date('2030-01-01T00:20:00Z'),
    });

    expect(await ctx.repository.renderQueue(ctx.b.id)).toEqual([
      { id: boosted },
      { id: first },
      { id: second },
    ]);
  });

  it('spentThisMonth doubles BOOSTED and ignores older or undecided campaigns', async () => {
    const monthStart = new Date('2031-03-01T00:00:00Z');
    const decidedAt = new Date('2031-03-05T00:00:00Z');
    await ctx.seedCampaign(ctx.a.id, {
      status: CampaignStatus.APPROVED,
      decidedAt,
      budgetCents: 1000,
    });
    await ctx.seedCampaign(ctx.a.id, {
      status: CampaignStatus.BOOSTED,
      decidedAt,
      budgetCents: 2500,
    });
    await ctx.seedCampaign(ctx.a.id, {
      status: CampaignStatus.APPROVED,
      decidedAt: new Date('2031-02-28T23:59:59Z'),
      budgetCents: 9999,
    });
    await ctx.seedCampaign(ctx.a.id, { budgetCents: 7777 });

    expect(
      await ctx.repository.spentThisMonth([ctx.a.id, ctx.b.id], monthStart)
    ).toEqual({ [ctx.a.id]: 6000, [ctx.b.id]: 0 });

    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsMonthlyLimitCents: 100000 },
    });
    expect(await ctx.repository.monthlyLimits([ctx.a.id, ctx.b.id])).toEqual({
      [ctx.a.id]: 100000,
      [ctx.b.id]: null,
    });
  });

  it('channelIntegrations never selects token', async () => {
    const rows = await ctx.repository.channelIntegrations(ctx.a.id, [
      ctx.integrations.a.x,
      ctx.integrations.a.meta,
    ]);

    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(
        [
          'deletedAt',
          'disabled',
          'id',
          'name',
          'picture',
          'providerIdentifier',
          'refreshNeeded',
        ].sort()
      );
    }
    expect(
      await ctx.repository.channelIntegrations(ctx.b.id, [ctx.integrations.a.x])
    ).toEqual([]);
  });
});
