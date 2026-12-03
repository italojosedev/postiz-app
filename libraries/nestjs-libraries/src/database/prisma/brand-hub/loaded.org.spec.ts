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
import { HttpException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Organization, User } from '@prisma/client';
import { BrandHubController } from '@gitroom/backend/api/routes/brand-hub.controller';
import {
  LOADED_ORG_MISMATCH_CODE,
  LOADED_ORG_MISMATCH_MESSAGE,
  LoadedOrgGuard,
} from '@gitroom/backend/services/auth/loaded.org.guard';
import {
  customFetch,
  getLoadedOrg,
  isLoadedOrgMismatch,
  isLoadedOrgMismatchError,
  setLoadedOrg,
} from '@gitroom/helpers/utils/custom.fetch.func';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

type Route =
  | 'getBrandDna'
  | 'getPermissions'
  | 'getExport'
  | 'saveBrandVoice'
  | 'savePositioning'
  | 'saveVisualIdentity';

describe('LoadedOrgGuard', () => {
  let ctx: TwoOrgs;

  const rows = (organizationId: string) =>
    ctx.prisma.brandDna.findMany({ where: { organizationId } });

  const controller = () => new BrandHubController(ctx.service, ctx.context);

  // What AuthMiddleware leaves on the request, plus the headers the tab sent
  const requestFor = (
    orgId: string,
    headers: Record<string, string> = {}
  ) => ({
    org: { id: orgId } as Organization,
    headers,
  });

  const contextFor = (req: ReturnType<typeof requestFor>, route: Route) =>
    ({
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: () => BrandHubController.prototype[route],
      getClass: () => BrandHubController,
    } as any);

  // Runs the guards the route declares, then the real controller, like Nest
  const call = async (
    route: Route,
    req: ReturnType<typeof requestFor>,
    userId: string,
    body?: { markdown: string }
  ) => {
    const guards: any[] =
      Reflect.getMetadata(GUARDS_METADATA, BrandHubController.prototype[route]) ||
      [];
    for (const Guard of guards) {
      await new Guard().canActivate(contextFor(req, route));
    }

    const org = req.org;
    const user = { id: userId } as User;
    const c = controller();
    switch (route) {
      case 'getBrandDna':
        return c.getBrandDna(org);
      case 'getPermissions':
        return c.getPermissions(org, user);
      case 'getExport':
        return c.getExport(org);
      case 'saveBrandVoice':
        return c.saveBrandVoice(org, user, body!);
      case 'savePositioning':
        return c.savePositioning(org, user, body!);
    }
  };

  const expectConflict = async (promise: Promise<unknown>) => {
    const err = await promise.catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(409);
    expect((err as HttpException).getResponse()).toEqual({
      message: LOADED_ORG_MISMATCH_MESSAGE,
      code: LOADED_ORG_MISMATCH_CODE,
    });
  };

  beforeAll(async () => {
    ctx = await createTwoOrgs();
  });

  afterAll(async () => {
    await ctx?.cleanup();
  });

  beforeEach(async () => {
    await ctx.prisma.brandDna.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
  });

  it('guards exactly the Brand Hub mutations and the export', () => {
    const guarded = (route: Route) =>
      Reflect.getMetadata(GUARDS_METADATA, BrandHubController.prototype[route]);

    expect(guarded('saveBrandVoice')).toEqual([LoadedOrgGuard]);
    expect(guarded('savePositioning')).toEqual([LoadedOrgGuard]);
    expect(guarded('saveVisualIdentity')).toEqual([LoadedOrgGuard]);
    expect(guarded('getExport')).toEqual([LoadedOrgGuard]);
    expect(guarded('getBrandDna')).toBeUndefined();
    expect(guarded('getPermissions')).toBeUndefined();
    expect(Reflect.getMetadata(GUARDS_METADATA, BrandHubController)).toBe(
      undefined
    );
  });

  it('refuses a save from a tab still showing A once the session is on B', async () => {
    await ctx.service.saveBrandVoice(ctx.b.id, ctx.b.admin, 'B voice');
    const [before] = await rows(ctx.b.id);

    await expectConflict(
      call(
        'saveBrandVoice',
        requestFor(ctx.b.id, { 'x-loaded-org': ctx.a.id }),
        ctx.b.admin,
        { markdown: 'stale A text' }
      )
    );

    const [after] = await rows(ctx.b.id);
    expect(after).toEqual(before);
    expect(await rows(ctx.a.id)).toHaveLength(0);
  });

  it('refuses a missing header on the Positioning and the export', async () => {
    await expectConflict(
      call('savePositioning', requestFor(ctx.a.id), ctx.a.admin, {
        markdown: 'We are X.',
      })
    );
    await expectConflict(call('getExport', requestFor(ctx.a.id), ctx.a.admin));

    expect(await rows(ctx.a.id)).toHaveLength(0);
  });

  it('lets a matching header through unchanged', async () => {
    const req = requestFor(ctx.a.id, { 'x-loaded-org': ctx.a.id });

    const saved = await call('saveBrandVoice', req, ctx.a.admin, {
      markdown: 'A voice',
    });
    expect(saved).toEqual(await ctx.service.getBrandDna(ctx.a.id));
    expect((saved as any).brandVoice.markdown).toBe('A voice');

    await call('savePositioning', req, ctx.a.admin, { markdown: 'A pos' });
    const exported: any = await call('getExport', req, ctx.a.admin);
    expect(exported.markdown).toContain('A voice');
    expect(exported.markdown).toContain('A pos');

    // the guard reads the header, it never moves the request to another org
    expect(req.org.id).toBe(ctx.a.id);
  });

  it('serves the unguarded reads without the header', async () => {
    const req = requestFor(ctx.a.id);

    expect(await call('getBrandDna', req, ctx.a.admin)).toEqual(
      await ctx.service.getBrandDna(ctx.a.id)
    );
    expect(await call('getPermissions', req, ctx.a.admin)).toEqual({
      canEdit: true,
      canManageEditors: true,
    });
  });

  it('keeps the last write when two editors save one after the other', async () => {
    const where = {
      userId_organizationId: {
        userId: ctx.a.disabledAdmin,
        organizationId: ctx.a.id,
      },
    };
    await ctx.prisma.userOrganization.update({
      where,
      data: { disabled: false },
    });

    try {
      const req = requestFor(ctx.a.id, { 'x-loaded-org': ctx.a.id });
      await call('saveBrandVoice', req, ctx.a.admin, { markdown: 'first' });
      await call('saveBrandVoice', req, ctx.a.disabledAdmin, {
        markdown: 'second',
      });

      const [row] = await rows(ctx.a.id);
      expect(row.brandVoiceMd).toBe('second');
      expect(row.brandVoiceUpdatedById).toBe(ctx.a.disabledAdmin);
    } finally {
      await ctx.prisma.userOrganization.update({
        where,
        data: { disabled: true },
      });
    }
  });
});

describe('x-loaded-org on the frontend fetch', () => {
  const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));

  beforeEach(() => {
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const sentHeaders = async () => {
    const newFetch = customFetch({ baseUrl: 'http://backend' });
    await newFetch('/brand-hub/brand-voice', { method: 'PUT' });
    return (fetchMock.mock.calls.at(-1) as any)[1].headers as Record<
      string,
      string
    >;
  };

  it('freezes the first Organization and sends it on every request', async () => {
    expect(await sentHeaders()).not.toHaveProperty('x-loaded-org');
    expect(getLoadedOrg()).toBeUndefined();

    setLoadedOrg(undefined);
    setLoadedOrg('');
    expect(await sentHeaders()).not.toHaveProperty('x-loaded-org');
    expect(getLoadedOrg()).toBeUndefined();

    setLoadedOrg('org-a');
    // a later /user/self (mutate) after another tab switched to B
    setLoadedOrg('org-b');

    expect((await sentHeaders())['x-loaded-org']).toBe('org-a');
    expect((await sentHeaders())['x-loaded-org']).toBe('org-a');
    // what the Agent chat sends, it does not go through customFetch
    expect(getLoadedOrg()).toBe('org-a');
  });

  it('hands a 409 without the mismatch code to the caller unchanged', async () => {
    const conflict = new Response(JSON.stringify({ message: 'other' }), {
      status: 409,
    });
    fetchMock.mockResolvedValueOnce(conflict);

    const newFetch = customFetch({
      baseUrl: 'http://backend',
      afterRequest: async (url, options, response) =>
        !(await isLoadedOrgMismatch(response)),
    });
    const response = await newFetch('/oauth/authorize', { method: 'POST' });

    expect(response).toBe(conflict);
    expect(await response.json()).toEqual({ message: 'other' });
  });

  it('recognizes only the stale-tab 409', async () => {
    const json = (body: unknown, status: number) =>
      new Response(JSON.stringify(body), { status });

    expect(
      await isLoadedOrgMismatch(
        json(
          { message: LOADED_ORG_MISMATCH_MESSAGE, code: LOADED_ORG_MISMATCH_CODE },
          409
        )
      )
    ).toBe(true);
    expect(await isLoadedOrgMismatch(json({ message: 'other' }, 409))).toBe(
      false
    );
    expect(await isLoadedOrgMismatch(new Response('not json', { status: 409 }))).toBe(
      false
    );
    expect(
      await isLoadedOrgMismatch(json({ code: LOADED_ORG_MISMATCH_CODE }, 400))
    ).toBe(false);
  });

  // the Agent chat gets the refusal as an Error with the HTTP status and the
  // parsed body
  it('recognizes only the stale-tab 409 error of the Agent chat', () => {
    const httpError = (status: number, payload: unknown) =>
      Object.assign(new Error(`HTTP ${status}`), { status, payload });

    expect(
      isLoadedOrgMismatchError(
        httpError(409, {
          message: LOADED_ORG_MISMATCH_MESSAGE,
          code: LOADED_ORG_MISMATCH_CODE,
        })
      )
    ).toBe(true);
    expect(isLoadedOrgMismatchError(httpError(409, { message: 'other' }))).toBe(
      false
    );
    expect(isLoadedOrgMismatchError(httpError(409, 'not json'))).toBe(false);
    expect(
      isLoadedOrgMismatchError(httpError(400, { code: LOADED_ORG_MISMATCH_CODE }))
    ).toBe(false);
    expect(isLoadedOrgMismatchError(new Error('network'))).toBe(false);
    expect(isLoadedOrgMismatchError(undefined)).toBe(false);
  });
});
