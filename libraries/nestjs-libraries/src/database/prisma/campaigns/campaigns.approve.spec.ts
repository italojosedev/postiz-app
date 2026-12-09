import 'reflect-metadata';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { CampaignStatus } from '@prisma/client';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import {
  CampaignOrgs,
  createCampaignOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/campaigns/test/campaigns.fixture';

describe('CampaignsService approve', () => {
  let ctx: CampaignOrgs;
  let service: CampaignsService;
  const posts = {
    validatePosts: vi.fn(),
    createPost: vi.fn(),
    deletePost: vi.fn(),
  };

  beforeAll(async () => {
    ctx = await createCampaignOrgs();
    service = new CampaignsService(ctx.repository, posts as any, ctx.ads);
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  beforeEach(() => {
    posts.validatePosts.mockReset();
    posts.createPost.mockReset();
    posts.deletePost.mockReset();
    posts.validatePosts.mockImplementation(async (_org, list) =>
      list.map((post: any) => ({
        id: post.integration.id,
        valid: true,
        errors: true,
        emptyContent: false,
        tooLong: false,
        settingsError: '',
      }))
    );
    posts.createPost.mockImplementation(async (_org, body) =>
      body.posts.map(() => ({ postId: 'p', integration: 'i' }))
    );
  });

  const seed = (overrides: Parameters<CampaignOrgs['seedCampaign']>[1] = {}) =>
    ctx.seedCampaign(ctx.a.id, {
      publishDate: new Date('2030-05-06T10:30:45Z'),
      channels: [
        { integrationId: ctx.integrations.a.x, kind: 'POST', time: '09:15' },
        { integrationId: ctx.integrations.a.meta, kind: 'POST', time: '18:00' },
      ],
      ...overrides,
    });

  const state = (id: string) =>
    ctx.prisma.campaign.findUniqueOrThrow({ where: { id } });

  it('approve schedules one post per channel with one shared group', async () => {
    const id = await seed();

    const view = await service.approve(ctx.a.admin, id, {}, false);

    expect(view.status).toBe(CampaignStatus.APPROVED);
    expect(view.channels.map(({ scheduledAt }) => scheduledAt)).toEqual([
      '2030-05-06T09:15:00.000Z',
      '2030-05-06T18:00:00.000Z',
    ]);
    expect(posts.createPost).toHaveBeenCalledTimes(1);
    const [orgId, body, method] = posts.createPost.mock.calls[0];
    expect(orgId).toBe(ctx.a.id);
    expect(method).toBe('WEB');
    expect(body.type).toBe('schedule');
    expect(body.posts).toHaveLength(2);
    expect(body.posts.map((post: any) => post.date)).toEqual([
      '2030-05-06T09:15:00.000Z',
      '2030-05-06T18:00:00.000Z',
    ]);
    expect(body.posts[0].settings).toEqual({ __type: 'x' });
    expect(body.posts[1].settings).toEqual({ __type: 'instagram' });
    expect(body.posts[0].value[0].image).toEqual([]);
    expect(new Set(body.posts.map((post: any) => post.group)).size).toBe(1);

    const row = await state(id);
    expect(row.postGroup).toBe(body.posts[0].group);
    expect(row.decidedById).toBe(ctx.a.admin);
    expect(row.decidedAt).not.toBeNull();
  });

  it('approve builds escaped paragraphs and attaches the image', async () => {
    const id = await seed();
    await ctx.prisma.campaignVersion.updateMany({
      where: { campaignId: id },
      data: {
        copy: 'Hello <b>&\nsecond line\n\nNew "paragraph"',
        imageUrl: 'https://example.com/a.png',
      },
    });

    await service.approve(ctx.a.admin, id, {}, false);

    const value = posts.createPost.mock.calls[0][1].posts[0].value[0];
    expect(value.content).toBe(
      '<p>Hello &lt;b&gt;&amp;<br>second line</p><p>New &quot;paragraph&quot;</p>'
    );
    expect(value.image).toEqual([
      { id: expect.any(String), path: 'https://example.com/a.png' },
    ]);
  });

  it('approve with a disabled X fails with X DISCONNECTED, others HELD_BACK, and createPost not called', async () => {
    const id = await seed();
    await ctx.prisma.integration.update({
      where: { id: ctx.integrations.a.x },
      data: { disabled: true },
    });

    try {
      const view = await service.approve(ctx.a.admin, id, {}, false);

      expect(view.status).toBe(CampaignStatus.FAILED);
      expect(view.failure?.channels).toEqual([
        { integrationId: ctx.integrations.a.x, problem: 'DISCONNECTED' },
        { integrationId: ctx.integrations.a.meta, problem: 'HELD_BACK' },
      ]);
      expect(posts.createPost).not.toHaveBeenCalled();
    } finally {
      await ctx.prisma.integration.update({
        where: { id: ctx.integrations.a.x },
        data: { disabled: false },
      });
    }
  });

  it('approve with refreshNeeded counts as DISCONNECTED', async () => {
    const id = await seed();
    await ctx.prisma.integration.update({
      where: { id: ctx.integrations.a.meta },
      data: { refreshNeeded: true },
    });

    try {
      const view = await service.approve(ctx.a.admin, id, {}, false);

      expect(view.failure?.channels).toEqual([
        { integrationId: ctx.integrations.a.x, problem: 'HELD_BACK' },
        { integrationId: ctx.integrations.a.meta, problem: 'DISCONNECTED' },
      ]);
    } finally {
      await ctx.prisma.integration.update({
        where: { id: ctx.integrations.a.meta },
        data: { refreshNeeded: false },
      });
    }
  });

  it('invalid post from validatePosts fails as INVALID_POST', async () => {
    const id = await seed();
    posts.validatePosts.mockImplementation(async (_org, list) =>
      list.map((post: any) => ({
        id: post.integration.id,
        valid: true,
        errors:
          post.integration.id === ctx.integrations.a.meta ? 'Too big' : true,
        emptyContent: false,
        tooLong: false,
        settingsError: '',
      }))
    );

    const view = await service.approve(ctx.a.admin, id, {}, false);

    expect(view.status).toBe(CampaignStatus.FAILED);
    expect(view.failure?.channels).toEqual([
      { integrationId: ctx.integrations.a.x, problem: 'HELD_BACK' },
      { integrationId: ctx.integrations.a.meta, problem: 'INVALID_POST' },
    ]);
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('excludeIntegrationIds skips X and approves the rest', async () => {
    const id = await seed();

    const view = await service.approve(
      ctx.a.admin,
      id,
      { excludeIntegrationIds: [ctx.integrations.a.x] },
      false
    );

    expect(view.status).toBe(CampaignStatus.APPROVED);
    const body = posts.createPost.mock.calls[0][1];
    expect(body.posts.map((post: any) => post.integration.id)).toEqual([
      ctx.integrations.a.meta,
    ]);
  });

  it('excluding every channel is 400', async () => {
    const id = await seed();

    await expect(
      service.approve(
        ctx.a.admin,
        id,
        {
          excludeIntegrationIds: [
            ctx.integrations.a.x,
            ctx.integrations.a.meta,
          ],
        },
        false
      )
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((await state(id)).status).toBe(CampaignStatus.AWAITING);
  });

  it('boost sets BOOSTED and renderPriority 1', async () => {
    const id = await seed();
    await ctx.prisma.campaignVersion.updateMany({
      where: { campaignId: id },
      data: { videoSeconds: 30, renderMinutes: 5 },
    });

    const view = await service.approve(ctx.a.admin, id, {}, true);

    expect(view.status).toBe(CampaignStatus.BOOSTED);
    const row = await state(id);
    expect(row.renderPriority).toBe(1);
    expect(row.renderQueuedAt).not.toBeNull();
  });

  it('approve without video does not queue a render', async () => {
    const id = await seed();

    await service.approve(ctx.a.admin, id, {}, false);

    const row = await state(id);
    expect(row.renderQueuedAt).toBeNull();
    expect(row.renderPriority).toBe(0);
  });

  it('second approve on the same campaign is 409 and createPost runs once', async () => {
    const id = await seed();

    await service.approve(ctx.a.admin, id, {}, false);
    await expect(
      service.approve(ctx.a.admin, id, {}, false)
    ).rejects.toBeInstanceOf(ConflictException);
    expect(posts.createPost).toHaveBeenCalledTimes(1);
  });

  it('approve from FAILED retries and clears failure', async () => {
    const id = await seed({ status: CampaignStatus.FAILED });
    await ctx.prisma.campaign.update({
      where: { id },
      data: {
        failure: {
          at: new Date().toISOString(),
          channels: [
            { integrationId: ctx.integrations.a.x, problem: 'HELD_BACK' },
          ],
        },
      },
    });

    const view = await service.approve(ctx.a.admin, id, {}, false);

    expect(view.status).toBe(CampaignStatus.APPROVED);
    expect(view.failure).toBeNull();
  });

  it('createPost throwing leaves FAILED with all HELD_BACK', async () => {
    const id = await seed();
    posts.createPost.mockRejectedValue(new Error('boom'));
    const logged = vi
      .spyOn((service as any)._logger, 'error')
      .mockImplementation(() => undefined);

    await expect(
      service.approve(ctx.a.admin, id, {}, false)
    ).rejects.toBeInstanceOf(BadGatewayException);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();

    const row = await state(id);
    expect(row.status).toBe(CampaignStatus.FAILED);
    expect(row.postGroup).toBeNull();
    expect((row.failure as any).channels).toEqual([
      { integrationId: ctx.integrations.a.x, problem: 'HELD_BACK' },
      { integrationId: ctx.integrations.a.meta, problem: 'HELD_BACK' },
    ]);
  });

  describe('rollback', () => {
    const rolledBack = async (id: string) => {
      const logged = vi
        .spyOn((service as any)._logger, 'error')
        .mockImplementation(() => undefined);
      await expect(
        service.approve(ctx.a.admin, id, {}, false)
      ).rejects.toBeInstanceOf(BadGatewayException);
      logged.mockRestore();

      const row = await state(id);
      expect(row.status).toBe(CampaignStatus.FAILED);
      expect(row.postGroup).toBeNull();
      expect((row.failure as any).channels).toEqual([
        { integrationId: ctx.integrations.a.x, problem: 'HELD_BACK' },
        { integrationId: ctx.integrations.a.meta, problem: 'HELD_BACK' },
      ]);
    };

    it('a partial createPost failure deletes the posts of the group', async () => {
      const id = await seed();
      let group = '';
      posts.createPost.mockImplementation(async (_org, body) => {
        group = body.posts[0].group;
        throw new Error('second channel failed');
      });

      await rolledBack(id);

      expect(posts.deletePost).toHaveBeenCalledWith(ctx.a.id, group);
    });

    it('a short createPost result is a failure', async () => {
      const id = await seed();
      posts.createPost.mockResolvedValue([]);

      await rolledBack(id);

      expect(posts.deletePost).toHaveBeenCalledTimes(1);
    });

    it('a failing cleanup still ends FAILED with 502', async () => {
      const id = await seed();
      posts.createPost.mockRejectedValue(new Error('boom'));
      posts.deletePost.mockRejectedValue(new Error('cleanup failed'));

      await rolledBack(id);
    });
  });

  it('a USER of the org gets 404', async () => {
    const id = await seed();

    await expect(
      service.approve(ctx.a.user, id, {}, false)
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(posts.createPost).not.toHaveBeenCalled();
  });
});
