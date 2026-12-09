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
import { ModuleRef, Reflector } from '@nestjs/core';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { RequestContext } from '@mastra/core/request-context';
import { MCPServer } from '@mastra/mcp';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { toolList } from '@gitroom/nestjs-libraries/chat/tools/tool.list';
import { BrandContextTool } from '@gitroom/nestjs-libraries/chat/tools/brand.context.tool';
import { LoadToolsService } from '@gitroom/nestjs-libraries/chat/load.tools.service';
import { McpRelayService } from '@gitroom/nestjs-libraries/chat/mcp.relay.service';
import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { runWithContext } from '@gitroom/nestjs-libraries/chat/async.storage';
import {
  ORG_THROTTLE,
  orgThrottleKey,
  ThrottlerOrgGuard,
} from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { PublicContextController } from '@gitroom/backend/public-api/routes/v1/public.context.controller';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

// the relay checks the instance address before it connects
vi.mock('@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator', () => ({
  isSafePublicHttpsUrl: vi.fn(async () => true),
}));

// Collects what the export endpoint writes to the response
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

const A_VOICE = 'Alpha speaks in short sentences.';
const A_POSITIONING = 'Alpha is the first choice for bakeries.';
const B_VOICE = 'Bravo whispers secrets only Bravo knows.';
const B_POSITIONING = 'Bravo positioning must never leak.';

const withoutGenerated = (markdown: string) =>
  markdown.replace(/^Generated .*$/m, 'Generated');

// The other tools are only built here, never executed
const stub: any = new Proxy(() => [], { get: () => stub });

// the loader over every registered tool, as the ChatModule builds it
const loaderWithEveryTool = () => {
  const instances = new Map<any, AgentToolInterface>(
    toolList.map((p: any) => [p, new p(stub, stub, stub, stub, stub, stub)])
  );
  return new LoadToolsService(
    { get: (p: any) => instances.get(p) } as unknown as ModuleRef,
    {} as any,
    {} as any
  );
};

describe('brandContextTool', () => {
  let ctx: TwoOrgs;
  let storage: ThrottlerStorageService;
  let instance: BrandContextTool;
  let tool: any;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let emptyOrgId: string;
  let deletedOrgId: string;

  // the brand context log lines, the other loggers (Mastra) are left out
  const brandLogs = () =>
    logSpy.mock.calls
      .map((call) => String(call[0]))
      .filter((line) => line.startsWith('Brand context export'));

  // what an API key or OAuth MCP connection hands the tool
  const callAs = (authInfo: unknown) =>
    tool.execute(
      {},
      {
        requestContext: new RequestContext(),
        mcp: { extra: { authInfo } },
      }
    );

  const organization = (id: string) =>
    ctx.prisma.organization.findUniqueOrThrow({ where: { id } });

  // the endpoint body for the same Organization (the controller of
  // GET /public/v1/context/export)
  const endpointBody = async (id: string) => {
    const res = new FakeResponse();
    await new PublicContextController(ctx.context).exportContext(
      { id, deletedAt: null } as any,
      res as any
    );
    return res.body as string;
  };

  beforeAll(async () => {
    ctx = await createTwoOrgs();

    emptyOrgId = (
      await ctx.prisma.organization.create({
        data: { name: `Brand Hub fixture empty ${makeId(8)}` },
        select: { id: true },
      })
    ).id;
    deletedOrgId = (
      await ctx.prisma.organization.create({
        data: {
          name: `Brand Hub fixture deleted ${makeId(8)}`,
          deletedAt: new Date(),
        },
        select: { id: true },
      })
    ).id;

    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, A_VOICE);
    await ctx.service.savePositioning(ctx.a.id, ctx.a.admin, A_POSITIONING);
    await ctx.service.saveBrandVoice(ctx.b.id, ctx.b.admin, B_VOICE);
    await ctx.service.savePositioning(ctx.b.id, ctx.b.admin, B_POSITIONING);
  });

  afterAll(async () => {
    if (!ctx) {
      return;
    }
    await ctx.prisma.organization.deleteMany({
      where: { id: { in: [emptyOrgId, deletedOrgId].filter(Boolean) } },
    });
    await ctx.cleanup();
  });

  beforeEach(() => {
    storage = new ThrottlerStorageService();
    instance = new BrandContextTool(ctx.context, storage);
    tool = instance.run();
    logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    // Clears the expiry timers the in-memory storage keeps
    storage.onApplicationShutdown();
    vi.restoreAllMocks();
  });

  describe('the tool', () => {
    it('is registered next to the other tools', () => {
      expect(toolList).toContain(BrandContextTool);
    });

    it('is optional on self-hosted, read-only and takes no argument', () => {
      expect(instance.name).toBe('brandContextTool');
      expect(instance.optionalOnSelfHosted).toBe(true);
      expect(instance.destructive).toBeFalsy();
      expect(instance.mcpOnly).toBeFalsy();
      expect(tool.id).toBe('brandContextTool');
      expect(Object.keys(tool.inputSchema.shape)).toEqual([]);
      expect(tool.outputSchema).toBeUndefined();
      expect(tool.mcp.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
    });

    it('is not a core tool, so older self-hosted instances still connect', () => {
      const loader = loaderWithEveryTool();

      expect(loader.coreToolNames()).not.toContain('brandContextTool');
      expect(loader.coreToolNames()).toContain('postsListTool');
    });
  });

  describe('API key / OAuth call', () => {
    it('returns the export of A as text, the endpoint body apart from Generated', async () => {
      const markdown = await callAs(await organization(ctx.a.id));

      expect(typeof markdown).toBe('string');
      expect(withoutGenerated(markdown)).toBe(
        withoutGenerated(await endpointBody(ctx.a.id))
      );
      expect(withoutGenerated(markdown)).toBe(
        withoutGenerated(await ctx.context.build(ctx.a.id))
      );
      expect(markdown).toContain(A_VOICE);
    });

    it('runs through the MCP server with the Organization of the key', async () => {
      const server = new MCPServer({
        name: 'brand-context-spec',
        version: '1.0.0',
        tools: { brandContextTool: tool },
      });

      const markdown = await runWithContext(
        { requestId: 'r-a', auth: await organization(ctx.a.id) },
        () =>
          server.executeTool(
            'brandContextTool',
            {},
            { requestContext: new RequestContext() }
          )
      );

      expect(withoutGenerated(markdown as string)).toBe(
        withoutGenerated(await ctx.context.build(ctx.a.id))
      );
    });

    it('returns the empty export of an empty Brand Hub, like the endpoint', async () => {
      const markdown = await callAs(await organization(emptyOrgId));

      expect(withoutGenerated(markdown)).toBe(
        withoutGenerated(await endpointBody(emptyOrgId))
      );
      expect(markdown).not.toContain('## Brand Voice');
    });
  });

  describe('isolation', () => {
    it('never returns B text to a client of A', async () => {
      const markdown = await callAs(await organization(ctx.a.id));

      expect(markdown).toContain(A_POSITIONING);
      expect(markdown).not.toContain(B_VOICE);
      expect(markdown).not.toContain(B_POSITIONING);
    });

    it('keeps A and B apart when they call at the same time', async () => {
      const [a, b] = await Promise.all([
        runWithContext(
          { requestId: 'r-a', auth: { id: ctx.a.id } },
          () => tool.execute({}, { requestContext: new RequestContext() })
        ),
        runWithContext(
          { requestId: 'r-b', auth: { id: ctx.b.id } },
          () => tool.execute({}, { requestContext: new RequestContext() })
        ),
      ]);

      expect(a).toContain(A_VOICE);
      expect(a).not.toContain(B_VOICE);
      expect(b).toContain(B_VOICE);
      expect(b).not.toContain(A_VOICE);
    });
  });

  describe('no Organization', () => {
    it('fails without a DB call or a log line', async () => {
      const build = vi.spyOn(ctx.context, 'build');

      const err = await tool
        .execute({}, { requestContext: new RequestContext() })
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toBe(
        'No organization is connected to this MCP session'
      );
      expect(build).not.toHaveBeenCalled();
      expect(brandLogs()).toEqual([]);
    });

    it('fails on an organization it cannot read', async () => {
      const build = vi.spyOn(ctx.context, 'build');
      const requestContext = new RequestContext();
      requestContext.set('organization', 'not json');

      const err = await tool
        .execute({}, { requestContext })
        .catch((e: unknown) => e);

      expect((err as Error).message).toBe(
        'No organization is connected to this MCP session'
      );
      expect(build).not.toHaveBeenCalled();
    });
  });

  describe('deleted Organization', () => {
    it('refuses it without content and logs a 401', async () => {
      const build = vi.spyOn(ctx.context, 'build');

      const err = await callAs(await organization(deletedOrgId)).catch(
        (e: unknown) => e
      );

      expect((err as Error).message).toBe('Organization not found');
      expect(build).not.toHaveBeenCalled();
      expect(brandLogs()).toEqual([
        `Brand context export org=${deletedOrgId} channel=mcp status=401 bytes=0`,
      ]);
    });
  });

  describe('throttle', () => {
    const guard = async () => {
      const orgGuard = new ThrottlerOrgGuard(
        { throttlers: [{ ttl: 3600000, limit: 90 }] },
        storage,
        new Reflector()
      );
      await orgGuard.onModuleInit();
      return orgGuard;
    };

    const endpointContext = (orgId: string) =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({
            org: { id: orgId },
            headers: {},
            ip: '127.0.0.1',
          }),
          getResponse: () => new FakeResponse(),
        }),
        getHandler: () => PublicContextController.prototype.exportContext,
        getClass: () => PublicContextController,
      } as any);

    it('keys the guard by the Organization only, whatever the route', async () => {
      const orgGuard = await guard();
      const key = (orgGuard as any).generateKey(
        endpointContext(ctx.a.id),
        'org_x',
        'default'
      );

      expect(key).toBe(orgThrottleKey('org_x', 'default'));
      expect(orgThrottleKey('org_x', 'default')).not.toBe(
        orgThrottleKey('org_y', 'default')
      );
      expect(ORG_THROTTLE).toEqual({ limit: 60, ttl: 60000 });
    });

    it('counts the calls of a deleted Organization before refusing them', async () => {
      const deleted = await organization(deletedOrgId);

      for (let i = 0; i < 60; i++) {
        const err = await callAs(deleted).catch((e: unknown) => e);
        expect((err as Error).message).toBe('Organization not found');
      }

      logSpy.mockClear();
      const err = await callAs(deleted).catch((e: unknown) => e);
      expect((err as Error).message).toBe(
        'Too many requests, try again in a minute'
      );
      expect(brandLogs()).toEqual([
        `Brand context export org=${deletedOrgId} channel=mcp status=429 bytes=0`,
      ]);
    });

    it('refuses the 61st call within 60 s across the endpoint and the tool, not for B', async () => {
      const orgGuard = await guard();
      const a = await organization(ctx.a.id);

      for (let i = 0; i < 30; i++) {
        expect(await orgGuard.canActivate(endpointContext(ctx.a.id))).toBe(true);
        await callAs(a);
      }

      const build = vi.spyOn(ctx.context, 'build');
      logSpy.mockClear();
      const err = await callAs(a).catch((e: unknown) => e);
      expect((err as Error).message).toBe(
        'Too many requests, try again in a minute'
      );
      expect(build).not.toHaveBeenCalled();
      expect(brandLogs()).toEqual([
        `Brand context export org=${ctx.a.id} channel=mcp status=429 bytes=0`,
      ]);

      const endpointErr = await orgGuard
        .canActivate(endpointContext(ctx.a.id))
        .catch((e: unknown) => e);
      expect(endpointErr).toBeInstanceOf(HttpException);
      expect((endpointErr as HttpException).getStatus()).toBe(429);

      build.mockRestore();
      expect(await callAs(await organization(ctx.b.id))).toContain(B_VOICE);
      expect(await orgGuard.canActivate(endpointContext(ctx.b.id))).toBe(true);
    });
  });

  describe('logging', () => {
    it('logs channel=agent for a call from the in-app Agent chat', async () => {
      const requestContext = new RequestContext();
      requestContext.set('organization', JSON.stringify({ id: ctx.a.id }));
      requestContext.set('ui', 'true');

      const markdown = await tool.execute({}, { requestContext });

      expect(brandLogs()).toEqual([
        `Brand context export org=${ctx.a.id} channel=agent status=200 bytes=${Buffer.byteLength(
          markdown,
          'utf8'
        )}`,
      ]);
    });

    it('logs a 500 when the throttle storage fails, then rethrows', async () => {
      const failure = new Error('redis down');
      vi.spyOn(storage, 'increment').mockRejectedValueOnce(failure);
      const build = vi.spyOn(ctx.context, 'build');

      const err = await callAs(await organization(ctx.a.id)).catch(
        (e: unknown) => e
      );

      expect(err).toBe(failure);
      expect(build).not.toHaveBeenCalled();
      expect(brandLogs()).toEqual([
        `Brand context export org=${ctx.a.id} channel=mcp status=500 bytes=0`,
      ]);
    });

    it('logs the Organization, channel, status and size, never the content', async () => {
      const markdown = await callAs(await organization(ctx.a.id));

      expect(brandLogs()).toEqual([
        `Brand context export org=${ctx.a.id} channel=mcp status=200 bytes=${Buffer.byteLength(
          markdown,
          'utf8'
        )}`,
      ]);
      for (const call of logSpy.mock.calls) {
        expect(String(call[0])).not.toContain(A_VOICE);
      }
    });

    it('logs a 500 when the export cannot be built, then rethrows', async () => {
      const failure = new Error('database down');
      vi.spyOn(ctx.context, 'build').mockRejectedValueOnce(failure);

      const err = await callAs(await organization(ctx.a.id)).catch(
        (e: unknown) => e
      );

      expect(err).toBe(failure);
      expect(brandLogs()).toEqual([
        `Brand context export org=${ctx.a.id} channel=mcp status=500 bytes=0`,
      ]);
    });
  });

  describe('self-hosted relay', () => {
    it('connects an older instance that does not have the tool', async () => {
      const loader = loaderWithEveryTool();
      const relay = new McpRelayService({} as any, loader);
      const listed = loader.coreToolNames();
      expect(listed).not.toContain('brandContextTool');

      const withClient = vi
        .spyOn(relay as any, 'withClient')
        .mockImplementation(async (_: any, run: any) =>
          run({ listTools: async () => ({ tools: listed.map((name) => ({ name })) }) })
        );

      await expect(
        relay.connect('https://postiz.example.com', 'instance-key')
      ).resolves.toEqual({
        mcpUrl: 'https://postiz.example.com/api/mcp',
        apiKey: 'instance-key',
      });
      expect(withClient).toHaveBeenCalled();
    });

    it('relays the call to the instance and never builds the local export', async () => {
      const relay = new McpRelayService({} as any, loaderWithEveryTool());
      const relayed = relay.tools({ brandContextTool: tool }).brandContextTool;
      const build = vi.spyOn(ctx.context, 'build');
      const callTool = vi.spyOn(relay, 'callTool').mockResolvedValue({
        content: [{ type: 'text', text: '# Instance: brand context\n' }],
      } as any);
      const instanceConnection = {
        id: 'relay-1',
        mcpUrl: 'https://postiz.example.com/api/mcp',
        apiKey: 'instance-key',
      };

      const result = await runWithContext(
        { requestId: 'r-relay', auth: undefined, relay: instanceConnection },
        () =>
          relayed.execute({}, { requestContext: new RequestContext() } as any)
      );

      expect(result).toBe('# Instance: brand context');
      expect(callTool).toHaveBeenCalledWith(
        instanceConnection,
        'brandContextTool',
        {},
        undefined
      );
      expect(build).not.toHaveBeenCalled();
    });
  });
});
