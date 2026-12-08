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
import { HttpException, Logger } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { OAuthRepository } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.repository';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { ThrottlerOrgGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { PublicAuthMiddleware } from '@gitroom/backend/services/auth/public.auth.middleware';
import { RefuseTenantOverrideMiddleware } from '@gitroom/backend/services/auth/refuse.tenant.override.middleware';
import { PublicContextController } from '@gitroom/backend/public-api/routes/v1/public.context.controller';
import { PublicCampaignsController } from '@gitroom/backend/public-api/routes/v1/public.campaigns.controller';
import { PublicAdsController } from '@gitroom/backend/public-api/routes/v1/public.ads.controller';
import { PublicIntegrationsController } from '@gitroom/backend/public-api/routes/v1/public.integrations.controller';
import { PublicApiModule } from '@gitroom/backend/public-api/public.api.module';
import { BrandHubController } from '@gitroom/backend/api/routes/brand-hub.controller';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

// Collects what a middleware or the controller writes to the response
class FakeResponse {
  statusCode = 200;
  headers: Record<string, string> = {};
  body: unknown = undefined;

  status(code: number) {
    this.statusCode = code;
    return this;
  }

  json(body: unknown) {
    this.body = body;
    return this;
  }

  send(body: unknown) {
    this.body = body;
    return this;
  }

  setHeader(name: string, value: string) {
    this.headers[name.toLowerCase()] = String(value);
    return this;
  }

  header(name: string, value: string) {
    return this.setHeader(name, value);
  }
}

interface Call {
  authorization?: string;
  headers?: Record<string, string>;
  query?: Record<string, string>;
}

const A_VOICE = 'Alpha speaks in short sentences.';
const A_POSITIONING = 'Alpha is the first choice for bakeries.';
const B_VOICE = 'Bravo whispers secrets only Bravo knows.';
const B_POSITIONING = 'Bravo positioning must never leak.';

describe('GET /public/v1/context/export', () => {
  let ctx: TwoOrgs;
  let refuse: RefuseTenantOverrideMiddleware;
  let auth: PublicAuthMiddleware;
  let controller: PublicContextController;
  let authUse: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;

  const stripeKey = process.env.STRIPE_SECRET_KEY;
  const keyA = `brand-hub-key-a-${makeId(16)}`;
  const keyB = `brand-hub-key-b-${makeId(16)}`;
  const keyDeleted = `brand-hub-key-d-${makeId(16)}`;
  const tokenA = `pos_brandhub_a_${makeId(24)}`;
  const tokenRevoked = `pos_brandhub_r_${makeId(24)}`;
  const tokenDeleted = `pos_brandhub_d_${makeId(24)}`;
  let deletedOrgId: string;
  let appId: string;

  // Runs the chain the module wires: RefuseTenantOverrideMiddleware, then
  // PublicAuthMiddleware, then the controller
  const call = async ({ authorization, headers = {}, query = {} }: Call) => {
    const req: any = {
      method: 'GET',
      path: '/public/v1/context/export',
      url: '/public/v1/context/export',
      headers: {
        ...(authorization !== undefined ? { authorization } : {}),
        ...headers,
      },
      query,
    };
    const res = new FakeResponse();

    let reachedAuth = false;
    await refuse.use(req, res as any, () => {
      reachedAuth = true;
    });
    if (!reachedAuth) {
      return { req, res };
    }

    let reachedController = false;
    await auth.use(req, res as any, () => {
      reachedController = true;
    });
    if (!reachedController) {
      return { req, res };
    }

    // Stands in for the exception filter Nest runs on a thrown HttpException
    try {
      await controller.exportContext(req.org, res as any, query.download);
    } catch (err) {
      if (!(err instanceof HttpException)) {
        throw err;
      }
      res.status(err.getStatus()).json(err.getResponse());
    }
    return { req, res };
  };

  beforeAll(async () => {
    delete process.env.STRIPE_SECRET_KEY;
    ctx = await createTwoOrgs();

    const organizationService = new OrganizationService(
      new OrganizationRepository(
        new PrismaRepository<'organization'>(ctx.prisma),
        new PrismaRepository<'userOrganization'>(ctx.prisma),
        new PrismaRepository<'user'>(ctx.prisma),
        new PrismaRepository<'brandEditorGrant'>(ctx.prisma)
      ),
      null as any
    );
    const oauthService = new OAuthService(
      new OAuthRepository(
        new PrismaRepository<'oAuthApp'>(ctx.prisma),
        new PrismaRepository<'oAuthAuthorization'>(ctx.prisma),
        new PrismaRepository<'oAuthSelfHostedAuthorization'>(ctx.prisma)
      )
    );

    refuse = new RefuseTenantOverrideMiddleware();
    auth = new PublicAuthMiddleware(organizationService, oauthService);
    controller = new PublicContextController(ctx.context);

    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { apiKey: keyA },
    });
    await ctx.prisma.organization.update({
      where: { id: ctx.b.id },
      data: { apiKey: keyB },
    });
    deletedOrgId = (
      await ctx.prisma.organization.create({
        data: {
          name: `Brand Hub fixture deleted ${makeId(8)}`,
          apiKey: keyDeleted,
          deletedAt: new Date(),
        },
        select: { id: true },
      })
    ).id;

    appId = (
      await ctx.prisma.oAuthApp.create({
        data: {
          name: 'Brand Hub fixture app',
          redirectUrl: 'https://fixture.test/callback',
          clientId: `brand-hub-${makeId(16)}`,
        },
        select: { id: true },
      })
    ).id;
    await ctx.prisma.oAuthAuthorization.createMany({
      data: [
        {
          oauthAppId: appId,
          userId: ctx.a.admin,
          organizationId: ctx.a.id,
          accessToken: AuthService.fixedEncryption(tokenA),
        },
        {
          oauthAppId: appId,
          userId: ctx.b.admin,
          organizationId: ctx.b.id,
          accessToken: AuthService.fixedEncryption(tokenRevoked),
          revokedAt: new Date(),
        },
        {
          oauthAppId: appId,
          userId: ctx.a.user,
          organizationId: deletedOrgId,
          accessToken: AuthService.fixedEncryption(tokenDeleted),
        },
      ],
    });

    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, A_VOICE);
    await ctx.service.savePositioning(ctx.a.id, ctx.a.admin, A_POSITIONING);
    await ctx.service.saveBrandVoice(ctx.b.id, ctx.b.admin, B_VOICE);
    await ctx.service.savePositioning(ctx.b.id, ctx.b.admin, B_POSITIONING);
  });

  afterAll(async () => {
    if (stripeKey === undefined) {
      delete process.env.STRIPE_SECRET_KEY;
    } else {
      process.env.STRIPE_SECRET_KEY = stripeKey;
    }

    if (!ctx) {
      return;
    }

    if (appId) {
      await ctx.prisma.oAuthAuthorization.deleteMany({
        where: { oauthAppId: appId },
      });
      await ctx.prisma.oAuthApp.deleteMany({ where: { id: appId } });
    }
    if (deletedOrgId) {
      await ctx.prisma.organization.deleteMany({
        where: { id: deletedOrgId },
      });
    }
    await ctx.cleanup();
  });

  beforeEach(() => {
    authUse = vi.spyOn(auth, 'use');
    logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const expectMarkdownOf = async (res: FakeResponse, orgId: string) => {
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/markdown; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['vary']).toBe('Authorization');

    const expected = await ctx.context.build(orgId);
    const withoutGenerated = (markdown: string) =>
      markdown.replace(/^Generated .*$/m, 'Generated');
    expect(withoutGenerated(res.body as string)).toBe(
      withoutGenerated(expected)
    );
  };

  const expectRefusedWithoutContent = (res: FakeResponse, status: number) => {
    expect(res.statusCode).toBe(status);
    const body = JSON.stringify(res.body ?? '');
    for (const text of [A_VOICE, A_POSITIONING, B_VOICE, B_POSITIONING]) {
      expect(body).not.toContain(text);
    }
    expect(res.headers['content-type']).toBeUndefined();
  };

  describe('API key', () => {
    it.each([
      ['bare', keyA],
      ['Bearer', `Bearer ${keyA}`],
      ['lowercase bearer', `bearer ${keyA}`],
      ['uppercase BEARER with extra spaces', `BEARER   ${keyA}  `],
    ])('returns the markdown of A for a %s key', async (_, authorization) => {
      const { res } = await call({ authorization });

      await expectMarkdownOf(res, ctx.a.id);
      expect(res.headers['content-disposition']).toBeUndefined();
    });
  });

  describe('OAuth token', () => {
    it.each([
      ['bare', tokenA],
      ['Bearer', `Bearer ${tokenA}`],
    ])('returns the markdown of A for a %s pos_ token', async (_, authorization) => {
      const { res } = await call({ authorization });

      await expectMarkdownOf(res, ctx.a.id);
      expect(res.body as string).toContain(A_VOICE);
    });
  });

  describe('bad credential', () => {
    it.each([
      ['missing', undefined],
      ['empty Bearer', 'Bearer '],
      ['wrong key', `wrong-${makeId(16)}`],
      ['wrong Bearer key', `Bearer wrong-${makeId(16)}`],
      ['revoked token', tokenRevoked],
      ['unknown token', `pos_${makeId(24)}`],
    ])('returns 401 for a %s credential', async (_, authorization) => {
      const { res } = await call({ authorization });

      expectRefusedWithoutContent(res, 401);
    });

    it('returns 401 for a rotated key', async () => {
      const rotated = `brand-hub-key-a2-${makeId(16)}`;
      await ctx.prisma.organization.update({
        where: { id: ctx.a.id },
        data: { apiKey: rotated },
      });

      try {
        expectRefusedWithoutContent((await call({ authorization: keyA })).res, 401);
        await expectMarkdownOf(
          (await call({ authorization: `Bearer ${rotated}` })).res,
          ctx.a.id
        );
      } finally {
        await ctx.prisma.organization.update({
          where: { id: ctx.a.id },
          data: { apiKey: keyA },
        });
      }
    });
  });

  describe('deleted Organization', () => {
    it('returns 401 for the API key of a deleted Organization', async () => {
      expectRefusedWithoutContent(
        (await call({ authorization: `Bearer ${keyDeleted}` })).res,
        401
      );
    });

    it('returns 401 for a pos_ token of a deleted Organization', async () => {
      const { req, res } = await call({ authorization: tokenDeleted });

      // The middleware lets it through, the controller refuses it
      expect(req.org?.id).toBe(deletedOrgId);
      expectRefusedWithoutContent(res, 401);
    });
  });

  describe('no subscription', () => {
    it('returns 401 like the other public routes when billing is on', async () => {
      process.env.STRIPE_SECRET_KEY = 'sk_test_brand_hub_fixture';
      try {
        const { res } = await call({ authorization: `Bearer ${keyA}` });

        expectRefusedWithoutContent(res, 401);
        expect(res.body).toEqual({ msg: 'No subscription found' });
      } finally {
        delete process.env.STRIPE_SECRET_KEY;
      }
    });
  });

  describe('override header', () => {
    it.each([
      ['x-postiz-org', ctx => ({ 'x-postiz-org': ctx.b.id })],
      ['x-postiz-org empty', () => ({ 'x-postiz-org': '' })],
      ['x-postiz-include-deleted', () => ({ 'x-postiz-include-deleted': 'true' })],
      ['x-postiz-include-deleted false', () => ({ 'x-postiz-include-deleted': 'false' })],
    ] as [string, (ctx: TwoOrgs) => Record<string, string>][])(
      'returns 400 with %s and never runs PublicAuthMiddleware',
      async (_, headers) => {
        const { res } = await call({
          authorization: `Bearer ${keyA}`,
          headers: headers(ctx),
        });

        expectRefusedWithoutContent(res, 400);
        expect(res.body).toEqual({
          msg: 'This endpoint does not accept organization overrides.',
        });
        expect(authUse).not.toHaveBeenCalled();
      }
    );

    it('returns 400 even for a super-admin key', async () => {
      const superAdmin = await ctx.prisma.user.create({
        data: {
          email: `brand-hub-super-${makeId(8)}@fixture.test`,
          providerName: 'LOCAL',
          timezone: 0,
          organizations: {
            create: { organizationId: ctx.a.id, role: 'SUPERADMIN' },
          },
        },
        select: { id: true },
      });

      try {
        const { res } = await call({
          authorization: keyA,
          headers: { 'x-postiz-org': ctx.b.id },
        });

        expectRefusedWithoutContent(res, 400);
        expect(authUse).not.toHaveBeenCalled();
      } finally {
        await ctx.prisma.userOrganization.deleteMany({
          where: { userId: superAdmin.id },
        });
        await ctx.prisma.user.delete({ where: { id: superAdmin.id } });
      }
    });
  });

  describe('download', () => {
    it('adds the attachment header and still returns the key owner export', async () => {
      const { res } = await call({
        authorization: `Bearer ${keyA}`,
        query: { download: '1', workspaceId: ctx.b.id },
      });

      await expectMarkdownOf(res, ctx.a.id);
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="brand-context.md"'
      );
      expect(res.body as string).not.toContain(B_VOICE);
    });

    it('ignores any other download value', async () => {
      const { res } = await call({
        authorization: `Bearer ${keyA}`,
        query: { download: 'true' },
      });

      await expectMarkdownOf(res, ctx.a.id);
      expect(res.headers['content-disposition']).toBeUndefined();
    });
  });

  describe('throttle', () => {
    let storage: ThrottlerStorageService;

    // Clears the expiry timers the in-memory storage keeps
    afterEach(() => {
      storage?.onApplicationShutdown();
    });

    const guardFor = async () => {
      storage = new ThrottlerStorageService();
      const guard = new ThrottlerOrgGuard(
        { throttlers: [{ ttl: 3600000, limit: 90 }] },
        storage,
        new Reflector()
      );
      await guard.onModuleInit();
      return guard;
    };

    const contextFor = (orgId: string) => {
      const req = { org: { id: orgId }, headers: {}, ip: '127.0.0.1' };
      const res = new FakeResponse();
      return {
        switchToHttp: () => ({
          getRequest: () => req,
          getResponse: () => res,
        }),
        getHandler: () => PublicContextController.prototype.exportContext,
        getClass: () => PublicContextController,
      } as any;
    };

    it('guards the route with ThrottlerOrgGuard', () => {
      expect(
        Reflect.getMetadata(
          GUARDS_METADATA,
          PublicContextController.prototype.exportContext
        )
      ).toEqual([ThrottlerOrgGuard]);
    });

    it('returns 429 on the 61st call within 60 s for one Organization, not for another', async () => {
      const guard = await guardFor();

      for (let i = 0; i < 60; i++) {
        expect(await guard.canActivate(contextFor(ctx.a.id))).toBe(true);
      }

      const err = await guard
        .canActivate(contextFor(ctx.a.id))
        .catch((e) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(429);

      expect(await guard.canActivate(contextFor(ctx.b.id))).toBe(true);
    });

    it('keys the tracker by the Organization', async () => {
      const guard = await guardFor();
      // @ts-ignore protected
      expect(await guard.getTracker({ org: { id: ctx.a.id } })).toBe(
        `org_${ctx.a.id}`
      );
    });
  });

  describe('logging', () => {
    it('logs the Organization, channel, status and size, never the content or the key', async () => {
      const { res } = await call({ authorization: `Bearer ${keyA}` });

      expect(logSpy).toHaveBeenCalledTimes(1);
      const line = String(logSpy.mock.calls[0][0]);
      expect(line).toContain(ctx.a.id);
      expect(line).toContain('channel=endpoint');
      expect(line).toContain('status=200');
      expect(line).toContain(
        `bytes=${Buffer.byteLength(res.body as string, 'utf8')}`
      );
      expect(line).not.toContain(A_VOICE);
      expect(line).not.toContain(keyA);
    });

    it('logs a 500 when the export cannot be built, then rethrows', async () => {
      const failure = new Error('database down');
      vi.spyOn(ctx.context, 'build').mockRejectedValueOnce(failure);

      const err = await controller
        .exportContext(
          { id: ctx.a.id, deletedAt: null } as any,
          new FakeResponse() as any
        )
        .catch((e) => e);

      expect(err).toBe(failure);
      expect(logSpy).toHaveBeenCalledTimes(1);
      const line = String(logSpy.mock.calls[0][0]);
      expect(line).toContain(ctx.a.id);
      expect(line).toContain('status=500');
      expect(line).toContain('bytes=0');
    });

    it('logs the 401 of a deleted Organization', async () => {
      await call({ authorization: tokenDeleted });

      expect(logSpy).toHaveBeenCalledTimes(1);
      expect(String(logSpy.mock.calls[0][0])).toContain('status=401');
      expect(String(logSpy.mock.calls[0][0])).not.toContain(tokenDeleted);
    });
  });

  describe('regression on /public/v1/is-connected', () => {
    // The middleware chain of the existing routes is PublicAuthMiddleware alone
    const isConnected = async (authorization: string) => {
      const req: any = {
        method: 'GET',
        path: '/public/v1/is-connected',
        headers: { authorization },
      };
      const res = new FakeResponse();
      let passed = false;
      await auth.use(req, res as any, () => {
        passed = true;
      });
      return { req, res, passed };
    };

    it.each([
      ['bare key', () => keyA],
      ['bare pos_ token', () => tokenA],
    ])('authenticates a %s as before', async (_, authorization) => {
      const { req, passed } = await isConnected(authorization());

      expect(passed).toBe(true);
      expect(req.org.id).toBe(ctx.a.id);
    });

    it('keeps the 401 of a wrong bare key', async () => {
      const { res, passed } = await isConnected(`wrong-${makeId(16)}`);

      expect(passed).toBe(false);
      expect(res.statusCode).toBe(401);
      expect(res.body).toEqual({ msg: 'Invalid API key' });
    });

    it('still accepts the organization override on the existing routes', async () => {
      const req: any = {
        method: 'GET',
        path: '/public/v1/is-connected',
        headers: { authorization: keyA, 'x-postiz-org': ctx.b.id },
      };
      const res = new FakeResponse();
      let passed = false;
      await auth.use(req, res as any, () => {
        passed = true;
      });

      // A has no lone SUPERADMIN, so the existing middleware answers 403
      // itself instead of the 400 of the export route
      expect(passed).toBe(false);
      expect(res.statusCode).toBe(403);
    });
  });

  describe('isolation', () => {
    it.each([
      ['key', () => keyA],
      ['pos_ token', () => tokenA],
    ])('never returns B text for the %s of A', async (_, authorization) => {
      const { res } = await call({ authorization: authorization() });

      expect(res.body as string).toContain(A_VOICE);
      expect(res.body as string).toContain(A_POSITIONING);
      expect(res.body as string).not.toContain(B_VOICE);
      expect(res.body as string).not.toContain(B_POSITIONING);
    });
  });

  describe('Context Export screen', () => {
    const withoutGenerated = (markdown: string) =>
      markdown.replace(/^Generated .*$/m, 'Generated');

    it.each([
      ['A', () => ({ id: ctx.a.id, key: keyA })],
      ['B', () => ({ id: ctx.b.id, key: keyB })],
    ])(
      'shows %s the markdown the public endpoint returns, except Generated',
      async (_, org) => {
        const { id, key } = org();
        const screenPayload = await new BrandHubController(
          ctx.service,
          ctx.context
        ).getExport({ id } as any);
        const { res } = await call({ authorization: `Bearer ${key}` });

        expect(res.statusCode).toBe(200);
        expect(withoutGenerated(screenPayload.markdown)).toBe(
          withoutGenerated(res.body as string)
        );
      }
    );

    it('never puts B text in the screen payload of A', async () => {
      const screenPayload = await new BrandHubController(
        ctx.service,
        ctx.context
      ).getExport({ id: ctx.a.id } as any);
      const body = JSON.stringify(screenPayload);

      expect(body).toContain(A_VOICE);
      expect(body).not.toContain(B_VOICE);
      expect(body).not.toContain(B_POSITIONING);
    });
  });

  describe('module middleware wiring', () => {
    it('puts RefuseTenantOverrideMiddleware before PublicAuthMiddleware on the export controller only', () => {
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

      expect(bindings).toEqual([
        {
          middlewares: [PublicAuthMiddleware],
          routes: [PublicIntegrationsController],
        },
        {
          middlewares: [RefuseTenantOverrideMiddleware, PublicAuthMiddleware],
          routes: [PublicCampaignsController, PublicAdsController],
        },
        {
          middlewares: [RefuseTenantOverrideMiddleware, PublicAuthMiddleware],
          routes: [PublicContextController],
        },
      ]);
    });
  });

  describe('MCP_ONLY', () => {
    const controllersWith = async (mcpOnly: string | undefined) => {
      const previous = process.env.MCP_ONLY;
      if (mcpOnly === undefined) {
        delete process.env.MCP_ONLY;
      } else {
        process.env.MCP_ONLY = mcpOnly;
      }

      try {
        vi.resetModules();
        const { PublicApiModule } = await import(
          '@gitroom/backend/public-api/public.api.module'
        );
        return (Reflect.getMetadata('controllers', PublicApiModule) as any[])
          .map((controller) => controller.name);
      } finally {
        if (previous === undefined) {
          delete process.env.MCP_ONLY;
        } else {
          process.env.MCP_ONLY = previous;
        }
        vi.resetModules();
      }
    };

    it('registers the export controller next to the existing one', async () => {
      expect(await controllersWith(undefined)).toEqual([
        'PublicIntegrationsController',
        'PublicCampaignsController',
        'PublicAdsController',
        'PublicContextController',
      ]);
    });

    it('registers no controller when MCP_ONLY is set', async () => {
      expect(await controllersWith('true')).toEqual([]);
    });
  });
});
