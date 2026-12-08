import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NotFoundException, RequestMethod } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { PublicCampaignsController } from '@gitroom/backend/public-api/routes/v1/public.campaigns.controller';
import { ApiKeyOnlyGuard } from '@gitroom/backend/services/auth/api.key.only.guard';
import { RefuseTenantOverrideMiddleware } from '@gitroom/backend/services/auth/refuse.tenant.override.middleware';
import { PublicApiModule } from '@gitroom/backend/public-api/public.api.module';
import { PublicAuthMiddleware } from '@gitroom/backend/services/auth/public.auth.middleware';
import { ThrottlerOrgGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { CampaignStatus } from '@prisma/client';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import {
  CampaignOrgs,
  createCampaignOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/campaigns/test/campaigns.fixture';

const MINUTE = 60 * 1000;

describe('Campaign render worker', () => {
  let ctx: CampaignOrgs;
  let service: CampaignsService;

  beforeAll(async () => {
    ctx = await createCampaignOrgs();
    service = new CampaignsService(ctx.repository, {} as any, ctx.ads);
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const seedQueued = (orgId: string, over = {}) =>
    ctx.seedCampaign(orgId, {
      status: CampaignStatus.APPROVED,
      decidedAt: new Date(),
      videoSeconds: 30,
      renderQueuedAt: new Date('2030-01-01T00:00:00Z'),
      ...over,
    });

  const lastSeen = (orgId: string) =>
    ctx.prisma.campaignRenderWorker.findUnique({
      where: { organizationId: orgId },
    });

  it('heartbeat creates then updates lastSeenAt', async () => {
    expect(await lastSeen(ctx.a.id)).toBeNull();

    await service.heartbeat(ctx.a.id);
    const created = await lastSeen(ctx.a.id);
    expect(created!.lastSeenAt.getTime()).toBeGreaterThan(Date.now() - 5000);

    await ctx.repository.touchWorker(
      ctx.a.id,
      new Date('2020-01-01T00:00:00Z')
    );
    await service.heartbeat(ctx.a.id);
    const updated = await lastSeen(ctx.a.id);
    expect(updated!.id).toBe(created!.id);
    expect(updated!.lastSeenAt.getTime()).toBeGreaterThan(Date.now() - 5000);
  });

  it('renderQueue returns boosted first and never returns copy-less extra fields', async () => {
    const first = await seedQueued(ctx.b.id, { imagePrompt: 'a prompt' });
    const boosted = await seedQueued(ctx.b.id, {
      renderQueuedAt: new Date('2030-01-01T00:10:00Z'),
      renderPriority: 1,
    });

    const queue = await service.renderQueue(ctx.b.id);

    expect(queue.map(({ id }) => id)).toEqual([boosted, first]);
    expect(queue[1]).toEqual({
      id: first,
      name: expect.any(String),
      imagePrompt: 'a prompt',
      imageUrl: null,
      videoSeconds: 30,
      priority: 0,
    });
    // no copy, budget, channels or organization
    expect(Object.keys(queue[0]).sort()).toEqual([
      'id',
      'imagePrompt',
      'imageUrl',
      'name',
      'priority',
      'videoSeconds',
    ]);
  });

  it('renderQueue of org A never contains org B campaigns', async () => {
    const inA = await seedQueued(ctx.a.id);
    const inB = await seedQueued(ctx.b.id);

    const ids = (await service.renderQueue(ctx.a.id)).map(({ id }) => id);

    expect(ids).toContain(inA);
    expect(ids).not.toContain(inB);
  });

  it("markRendered on another org's campaign is 404", async () => {
    const inB = await seedQueued(ctx.b.id);

    await expect(service.markRendered(ctx.a.id, inB)).rejects.toBeInstanceOf(
      NotFoundException
    );
    const row = await ctx.prisma.campaign.findUnique({ where: { id: inB } });
    expect(row!.renderedAt).toBeNull();
  });

  it('markRendered sets renderedAt once and takes the campaign out of the queue', async () => {
    const id = await seedQueued(ctx.a.id);

    await service.markRendered(ctx.a.id, id);

    const row = await ctx.prisma.campaign.findUnique({ where: { id } });
    expect(row!.renderedAt).not.toBeNull();
    const queue = await service.renderQueue(ctx.a.id);
    expect(queue.map((item) => item.id)).not.toContain(id);
    await expect(service.markRendered(ctx.a.id, id)).rejects.toBeInstanceOf(
      NotFoundException
    );
  });

  it('renderWaiting is true with no worker, false after a fresh heartbeat, true again after 11 minutes', async () => {
    const id = await seedQueued(ctx.b.id);
    const waiting = async () =>
      (await service.list(ctx.b.admin, [CampaignStatus.APPROVED])).find(
        (c) => c.id === id
      )!;

    const none = await waiting();
    expect(none.renderWaiting).toBe(true);
    expect(none.workerLastSeenAt).toBeNull();

    await service.heartbeat(ctx.b.id);
    const fresh = await waiting();
    expect(fresh.renderWaiting).toBe(false);
    expect(fresh.workerLastSeenAt).not.toBeNull();

    await ctx.repository.touchWorker(
      ctx.b.id,
      new Date(Date.now() - 11 * MINUTE)
    );
    expect((await waiting()).renderWaiting).toBe(true);
  });

  it('the renderWaiting list holds only decided campaigns with a waiting video', async () => {
    const waiting = await seedQueued(ctx.b.id, {
      status: CampaignStatus.BOOSTED,
    });
    const rendered = await seedQueued(ctx.b.id, { renderedAt: new Date() });
    const awaiting = await ctx.seedCampaign(ctx.b.id, { videoSeconds: 30 });
    await ctx.repository.touchWorker(
      ctx.b.id,
      new Date(Date.now() - 11 * MINUTE)
    );

    const list = await service.list(
      ctx.b.admin,
      [CampaignStatus.APPROVED, CampaignStatus.BOOSTED],
      undefined,
      true
    );
    const ids = list.map(({ id }) => id);

    expect(ids).toContain(waiting);
    expect(ids).not.toContain(rendered);
    expect(ids).not.toContain(awaiting);
    expect(list.every((c) => c.renderWaiting)).toBe(true);
    expect(
      await service.list(ctx.a.user, [CampaignStatus.APPROVED], undefined, true)
    ).toEqual([]);
  });

  it('the public routes match the worker contract and are throttled per organization', () => {
    const proto = PublicCampaignsController.prototype;
    const route = (name: keyof PublicCampaignsController) => [
      Reflect.getMetadata(METHOD_METADATA, proto[name]),
      Reflect.getMetadata(PATH_METADATA, proto[name]),
    ];

    expect(Reflect.getMetadata(PATH_METADATA, PublicCampaignsController)).toBe(
      '/public/v1/campaigns'
    );
    expect(route('heartbeat')).toEqual([
      RequestMethod.POST,
      '/render-worker/heartbeat',
    ]);
    expect(route('renderQueue')).toEqual([RequestMethod.GET, '/render-queue']);
    expect(route('rendered')).toEqual([RequestMethod.POST, '/:id/rendered']);
    expect(
      Reflect.getMetadata(GUARDS_METADATA, PublicCampaignsController)
    ).toEqual([ApiKeyOnlyGuard, ThrottlerOrgGuard]);
  });

  describe('credentials', () => {
    const contextOf = (request: object) =>
      ({ switchToHttp: () => ({ getRequest: () => request }) } as any);

    it('an OAuth app request is refused with 403', () => {
      const guard = new ApiKeyOnlyGuard();

      expect(() => guard.canActivate(contextOf({ isOAuthApp: true }))).toThrow(
        expect.objectContaining({ status: 403 })
      );
    });

    it('an API key request still works', () => {
      const guard = new ApiKeyOnlyGuard();

      expect(guard.canActivate(contextOf({ isOAuthApp: false }))).toBe(true);
    });

    it.each(['x-postiz-org', 'x-postiz-include-deleted'])(
      'a request carrying %s is refused before authentication',
      (header) => {
        const res: any = {
          status: (code: number) => ((res.code = code), res),
          json: (body: unknown) => ((res.body = body), res),
        };
        const next = vi.fn();

        new RefuseTenantOverrideMiddleware().use(
          { headers: { [header]: 'x' } } as any,
          res,
          next
        );

        expect(res.code).toBe(400);
        expect(next).not.toHaveBeenCalled();
      }
    );

    it('the module binds the override refusal before the API key middleware', () => {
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
        bindings.find(({ routes }) =>
          routes.includes(PublicCampaignsController)
        )!.middlewares
      ).toEqual([RefuseTenantOverrideMiddleware, PublicAuthMiddleware]);
    });
  });
});
