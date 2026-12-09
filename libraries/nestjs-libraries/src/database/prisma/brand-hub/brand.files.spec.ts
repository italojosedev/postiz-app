import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { HttpException } from '@nestjs/common';
import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { BrandFileSlot } from '@prisma/client';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { acceptSvg } from '@gitroom/helpers/utils/accept.svg';
import { BrandFilesController } from '@gitroom/backend/api/routes/brand-files.controller';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

// Collects what the controller writes to the response
class FakeResponse {
  statusCode = 200;
  headers: Record<string, string> = {};
  body: unknown = undefined;

  status(code: number) {
    this.statusCode = code;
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

const svgOf = (label: string) => {
  const result = acceptSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>${label}</title><path d="M0 0h10v10z"/></svg>`
  );
  if (!('svg' in result)) {
    throw new Error(result.error);
  }
  return result.svg;
};

const A_SVG = svgOf(`Alpha logo ${makeId(8)}`);
const B_SVG = svgOf(`Bravo logo ${makeId(8)}`);

describe('Brand files', () => {
  let ctx: TwoOrgs;
  let controller: BrandFilesController;
  let deletedOrgId: string;

  const create = (organizationId: string, svg: string, name = 'logo.svg') =>
    ctx.repository.withOrgWriteLock(organizationId, (tx) =>
      ctx.service.createSvgFile(
        organizationId,
        BrandFileSlot.LOGO_PRIMARY,
        name,
        svg,
        tx
      )
    );

  // Stands in for the exception filter Nest runs on a thrown HttpException
  const fetchSvg = async (token: string) => {
    const res = new FakeResponse();
    try {
      await controller.getSvg(token, res as any);
    } catch (err) {
      if (!(err instanceof HttpException)) {
        throw err;
      }
      res.status(err.getStatus()).send(err.getResponse());
    }
    return res;
  };

  const expectNotFound = (res: FakeResponse) => {
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toBeUndefined();
    const body = JSON.stringify(res.body ?? '');
    expect(body).not.toContain('<svg');
  };

  beforeAll(async () => {
    ctx = await createTwoOrgs();
    controller = new BrandFilesController(ctx.service);
  });

  afterAll(async () => {
    if (!ctx) {
      return;
    }

    if (deletedOrgId) {
      await ctx.prisma.brandFile.deleteMany({
        where: { organizationId: deletedOrgId },
      });
      await ctx.prisma.brandDna.deleteMany({
        where: { organizationId: deletedOrgId },
      });
      await ctx.prisma.organization.deleteMany({
        where: { id: deletedOrgId },
      });
    }
    await ctx.cleanup();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('svgToken', () => {
    it('is 43 base64url characters that decode to 32 bytes', async () => {
      const { id, svgToken } = await create(ctx.a.id, A_SVG);

      expect(svgToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(svgToken!, 'base64url')).toHaveLength(32);

      const row = await ctx.prisma.brandFile.findUnique({ where: { id } });
      expect(row).toMatchObject({
        organizationId: ctx.a.id,
        slot: BrandFileSlot.LOGO_PRIMARY,
        name: 'logo.svg',
        contentType: 'image/svg+xml',
        svgToken,
        svgContent: A_SVG,
        storagePath: null,
        publicUrl: null,
      });
    });

    it('is different for every file', async () => {
      const tokens = new Set<string>();
      for (let i = 0; i < 5; i++) {
        tokens.add((await create(ctx.b.id, B_SVG)).svgToken!);
      }
      expect(tokens.size).toBe(5);
    });

    it('createSvgFile returns only the id and the token', async () => {
      const created = await create(ctx.a.id, A_SVG);
      expect(Object.keys(created).sort()).toEqual(['id', 'svgToken']);
    });
  });

  describe('route', () => {
    it('is GET /public/brand-files/:token.svg', () => {
      expect(Reflect.getMetadata(PATH_METADATA, BrandFilesController)).toBe(
        '/public/brand-files'
      );
      expect(
        Reflect.getMetadata(
          PATH_METADATA,
          BrandFilesController.prototype.getSvg
        )
      ).toBe('/:token.svg');
    });
  });

  describe('serving', () => {
    it('serves A and B each their own file by their own token', async () => {
      const a = await create(ctx.a.id, A_SVG);
      const b = await create(ctx.b.id, B_SVG);

      const resA = await fetchSvg(a.svgToken!);
      const resB = await fetchSvg(b.svgToken!);

      expect(resA.statusCode).toBe(200);
      expect(resA.body).toBe(A_SVG);
      expect(resA.body).not.toBe(B_SVG);
      expect(resB.statusCode).toBe(200);
      expect(resB.body).toBe(B_SVG);
      expect(resB.body).not.toBe(A_SVG);
    });

    it('sends the headers that stop script', async () => {
      const { svgToken } = await create(ctx.a.id, A_SVG);
      const res = await fetchSvg(svgToken!);

      expect(res.headers).toEqual({
        'content-type': 'image/svg+xml',
        'x-content-type-options': 'nosniff',
        'content-security-policy':
          "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        'cache-control': 'public, max-age=300',
      });
    });

    it('findFileByToken selects only svgContent and contentType', async () => {
      const { svgToken } = await create(ctx.a.id, A_SVG);
      const found = await ctx.repository.findFileByToken(svgToken!);

      expect(found).toEqual({
        svgContent: A_SVG,
        contentType: 'image/svg+xml',
      });
    });

    it('returns 404 for an unknown 43-character token', async () => {
      const token = Buffer.from(makeId(32)).toString('base64url').slice(0, 43);
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

      expectNotFound(await fetchSvg(token));
    });

    it.each([
      ['a short token', 'abc'],
      ['a 44-character token', 'a'.repeat(44)],
      ['a token with a dot', `${'a'.repeat(42)}.`],
      ['an empty token', ''],
    ])('returns 404 for %s without reading the database', async (_, token) => {
      const find = vi.spyOn(ctx.repository, 'findFileByToken');

      expectNotFound(await fetchSvg(token));
      expect(find).not.toHaveBeenCalled();
    });

    it('returns 404 once the Organization is deleted', async () => {
      deletedOrgId = (
        await ctx.prisma.organization.create({
          data: { name: `Brand Hub fixture deleted ${makeId(8)}` },
          select: { id: true },
        })
      ).id;
      const { svgToken } = await create(deletedOrgId, A_SVG);
      expect((await fetchSvg(svgToken!)).statusCode).toBe(200);

      await ctx.prisma.organization.update({
        where: { id: deletedOrgId },
        data: { deletedAt: new Date() },
      });

      expectNotFound(await fetchSvg(svgToken!));
    });

    it('returns 404 for a row that is not an SVG', async () => {
      const { id, svgToken } = await create(ctx.a.id, A_SVG);
      await ctx.prisma.brandFile.update({
        where: { id },
        data: { contentType: 'image/png' },
      });

      expectNotFound(await fetchSvg(svgToken!));
    });

    it('returns 404 for a row without svgContent', async () => {
      const { id, svgToken } = await create(ctx.a.id, A_SVG);
      await ctx.prisma.brandFile.update({
        where: { id },
        data: { svgContent: null },
      });

      expectNotFound(await fetchSvg(svgToken!));
    });

    it('returns 404 once the row is deleted', async () => {
      const { id, svgToken } = await create(ctx.a.id, A_SVG);
      await ctx.prisma.brandFile.delete({ where: { id } });

      expectNotFound(await fetchSvg(svgToken!));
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
      const guard = new ThrottlerRealIpGuard(
        { throttlers: [{ ttl: 3600000, limit: 30 }] },
        storage,
        new Reflector()
      );
      await guard.onModuleInit();
      return guard;
    };

    const contextFor = (ip: string) => {
      const req = { headers: { 'x-forwarded-for': `${ip}, 10.0.0.1` }, ip };
      const res = new FakeResponse();
      return {
        switchToHttp: () => ({
          getRequest: () => req,
          getResponse: () => res,
        }),
        getHandler: () => BrandFilesController.prototype.getSvg,
        getClass: () => BrandFilesController,
      } as any;
    };

    it('guards the route with ThrottlerRealIpGuard', () => {
      expect(
        Reflect.getMetadata(
          GUARDS_METADATA,
          BrandFilesController.prototype.getSvg
        )
      ).toEqual([ThrottlerRealIpGuard]);
    });

    it('returns 429 on the 601st call within 60 s from one IP, not for another', async () => {
      const guard = await guardFor();

      for (let i = 0; i < 600; i++) {
        expect(await guard.canActivate(contextFor('203.0.113.1'))).toBe(true);
      }

      const err = await guard
        .canActivate(contextFor('203.0.113.1'))
        .catch((e) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(429);

      expect(await guard.canActivate(contextFor('203.0.113.2'))).toBe(true);
    });
  });

  describe('ApiModule', () => {
    const moduleWith = async (mcpOnly: string | undefined) => {
      const previous = process.env.MCP_ONLY;
      if (mcpOnly === undefined) {
        delete process.env.MCP_ONLY;
      } else {
        process.env.MCP_ONLY = mcpOnly;
      }

      try {
        vi.resetModules();
        const { ApiModule } = await import('@gitroom/backend/api/api.module');
        return ApiModule;
      } finally {
        if (previous === undefined) {
          delete process.env.MCP_ONLY;
        } else {
          process.env.MCP_ONLY = previous;
        }
        vi.resetModules();
      }
    };

    const controllerNames = (module: any) =>
      (Reflect.getMetadata('controllers', module) as any[]).map(
        (controller) => controller.name
      );

    it.each([
      ['unset', undefined],
      ['set', 'true'],
    ])('lists BrandFilesController when MCP_ONLY is %s', async (_, mcpOnly) => {
      expect(controllerNames(await moduleWith(mcpOnly))).toContain(
        'BrandFilesController'
      );
    });

    it('runs no session middleware on BrandFilesController', async () => {
      const ApiModule: any = await moduleWith(undefined);
      const routes: string[] = [];
      const consumer: any = {
        apply: () => ({
          forRoutes: (...controllers: any[]) => {
            routes.push(...controllers.map((controller) => controller.name));
            return consumer;
          },
        }),
      };

      new ApiModule().configure(consumer);

      expect(routes).toContain('BrandHubController');
      expect(routes).not.toContain('BrandFilesController');
    });
  });

  it('answers 404 without the token in the body', async () => {
    const token = 'x'.repeat(43);
    const err = await controller
      .getSvg(token, new FakeResponse() as any)
      .catch((e) => e);

    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(404);
    expect(JSON.stringify((err as HttpException).getResponse())).not.toContain(
      token
    );
  });
});
