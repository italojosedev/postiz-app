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
  BadRequestException,
  RequestMethod,
  HttpException,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { Organization, Provider, Role, User } from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { LoadedOrgGuard } from '@gitroom/backend/services/auth/loaded.org.guard';
import { BrandHubController } from '@gitroom/backend/api/routes/brand-hub.controller';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { EditorGrantDto } from '@gitroom/nestjs-libraries/dtos/brand-hub/editor.grant.dto';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

const MEMBER_KEYS = [
  'id',
  'name',
  'email',
  'role',
  'permanent',
  'granted',
  'editor',
];

describe('Brand Editors', () => {
  let ctx: TwoOrgs;
  let organizationRepository: OrganizationRepository;

  const org = (id: string) => ({ id } as Organization);
  const user = (id: string) => ({ id } as User);
  const controller = () => new BrandHubController(ctx.service, ctx.context);

  const grants = (organizationId: string) =>
    ctx.prisma.brandEditorGrant.findMany({
      where: { organizationId },
      select: { role: true, userId: true },
    });

  const brandDnaRows = (organizationId: string) =>
    ctx.prisma.brandDna.findMany({ where: { organizationId } });

  const expectStatus = async (
    promise: Promise<unknown>,
    status: number,
    message?: string
  ) => {
    const err = await promise.catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(status);
    if (message) {
      expect((err as HttpException).message).toBe(message);
    }
  };

  const grant = (body: EditorGrantDto, organizationId = ctx.a.id) =>
    ctx.service.setEditorGrant(organizationId, ctx.a.admin, body);

  const setRole = (userId: string, organizationId: string, role: Role) =>
    ctx.prisma.userOrganization.update({
      where: { userId_organizationId: { userId, organizationId } },
      data: { role },
    });

  // Puts back a membership a removal test deleted, as a re-invite would
  const reinvite = (userId: string, organizationId: string) =>
    ctx.prisma.userOrganization.upsert({
      where: { userId_organizationId: { userId, organizationId } },
      create: { userId, organizationId, role: Role.USER },
      update: {},
    });

  // The DTO the global ValidationPipe validates is the one the compiled
  // controller declares
  const validateBody = (value: unknown) => {
    const metatype = Reflect.getMetadata(
      'design:paramtypes',
      BrandHubController.prototype,
      'setEditorGrant'
    )[2];
    return new ValidationPipe({ transform: true }).transform(value, {
      type: 'body',
      metatype,
    });
  };

  beforeAll(async () => {
    ctx = await createTwoOrgs();
    organizationRepository = new OrganizationRepository(
      new PrismaRepository<'organization'>(ctx.prisma),
      new PrismaRepository<'userOrganization'>(ctx.prisma),
      new PrismaRepository<'user'>(ctx.prisma),
      new PrismaRepository<'brandEditorGrant'>(ctx.prisma)
    );
  });

  afterAll(async () => {
    await ctx?.cleanup();
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    await ctx.prisma.brandEditorGrant.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
    await ctx.prisma.brandDna.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
  });

  it('by default refuses a USER with 403 and changes nothing', async () => {
    await expectStatus(
      ctx.service.saveBrandVoice(ctx.a.id, ctx.a.user, 'voice'),
      403
    );
    expect(await brandDnaRows(ctx.a.id)).toEqual([]);
    expect(await ctx.service.getPermissions(ctx.a.id, ctx.a.user)).toEqual({
      canEdit: false,
      canManageEditors: false,
    });
  });

  it('a USER Role grant lets the USER members of that Organization edit', async () => {
    await grant({ role: 'USER', granted: true });

    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.user, 'voice');
    expect((await brandDnaRows(ctx.a.id))[0].brandVoiceMd).toBe('voice');
    expect(await ctx.service.getPermissions(ctx.a.id, ctx.a.user)).toEqual({
      canEdit: true,
      canManageEditors: false,
    });

    await expectStatus(
      ctx.service.saveBrandVoice(ctx.b.id, ctx.b.user, 'voice'),
      403
    );
    expect(await brandDnaRows(ctx.b.id)).toEqual([]);
  });

  it('a member grant gives edit until it is revoked', async () => {
    await grant({ userId: ctx.a.user, granted: true });
    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.user, 'first');

    await grant({ userId: ctx.a.user, granted: false });
    await expectStatus(
      ctx.service.saveBrandVoice(ctx.a.id, ctx.a.user, 'second'),
      403
    );
    expect((await brandDnaRows(ctx.a.id))[0].brandVoiceMd).toBe('first');
  });

  it('is idempotent: the same grant twice is one row, a missing revoke is a no-op', async () => {
    await grant({ userId: ctx.a.user, granted: true });
    const payload = await grant({ userId: ctx.a.user, granted: true });
    expect(await grants(ctx.a.id)).toEqual([
      { role: null, userId: ctx.a.user },
    ]);
    expect(payload.members.find((m) => m.id === ctx.a.user)?.granted).toBe(
      true
    );

    await grant({ role: 'USER', granted: true });
    await grant({ role: 'USER', granted: true });
    expect(
      (await grants(ctx.a.id)).filter((g) => g.role === Role.USER)
    ).toHaveLength(1);

    await grant({ role: 'USER', granted: false });
    await grant({ userId: ctx.a.user, granted: false });
    const revoked = await grant({ userId: ctx.a.user, granted: false });
    expect(await grants(ctx.a.id)).toEqual([]);
    expect(revoked.userRole).toBe(false);
  });

  it('refuses a member of another Organization or an unknown id with 404', async () => {
    await expectStatus(
      grant({ userId: ctx.b.user, granted: true }),
      404,
      'Member not found'
    );
    await expectStatus(
      grant({ userId: randomUUID(), granted: true }),
      404,
      'Member not found'
    );
    expect(await grants(ctx.a.id)).toEqual([]);
    expect(await grants(ctx.b.id)).toEqual([]);
  });

  it('refuses a disabled member, and a grant of a disabled member gives nothing', async () => {
    await expectStatus(
      grant({ userId: ctx.a.disabledAdmin, granted: true }),
      404,
      'Member not found'
    );
    expect(await grants(ctx.a.id)).toEqual([]);

    await ctx.prisma.brandEditorGrant.create({
      data: { organizationId: ctx.a.id, userId: ctx.a.disabledAdmin },
    });
    expect(
      await ctx.service.getPermissions(ctx.a.id, ctx.a.disabledAdmin)
    ).toEqual({ canEdit: false, canManageEditors: false });
    await expectStatus(
      ctx.service.saveBrandVoice(ctx.a.id, ctx.a.disabledAdmin, 'voice'),
      403
    );
  });

  it('refuses a deleted user with 404, and their grants give nothing', async () => {
    await ctx.prisma.user.update({
      where: { id: ctx.a.user },
      data: { deletedAt: new Date() },
    });
    try {
      await expectStatus(
        grant({ userId: ctx.a.user, granted: true }),
        404,
        'Member not found'
      );
      expect(await grants(ctx.a.id)).toEqual([]);

      // a grant of a deleted user gives nothing either
      await grant({ role: 'USER', granted: true });
      expect(
        await ctx.service.getPermissions(ctx.a.id, ctx.a.user)
      ).toEqual({ canEdit: false, canManageEditors: false });
      await grant({ role: 'USER', granted: false });
    } finally {
      await ctx.prisma.user.update({
        where: { id: ctx.a.user },
        data: { deletedAt: null },
      });
    }
  });

  it('refuses both or neither of role and userId with 400', async () => {
    await expectStatus(
      grant({ role: 'USER', userId: ctx.a.user, granted: true }),
      400,
      'Send either role or userId.'
    );
    await expectStatus(
      grant({ granted: true }),
      400,
      'Send either role or userId.'
    );
    expect(await grants(ctx.a.id)).toEqual([]);
  });

  it('declares EditorGrantDto, which refuses another role or a missing granted', async () => {
    expect(
      Reflect.getMetadata(
        'design:paramtypes',
        BrandHubController.prototype,
        'setEditorGrant'
      )[2]
    ).toBe(EditorGrantDto);

    for (const body of [
      { role: 'ADMIN', granted: true },
      { role: 'SUPERADMIN', granted: true },
      { role: 'USER' },
      { role: 'USER', userId: '', granted: true },
      { userId: '', granted: true },
    ]) {
      const err = await validateBody(body).catch((e) => e);
      expect(err).toBeInstanceOf(BadRequestException);
    }

    const body = await validateBody({ role: 'USER', granted: true });
    await controller().setEditorGrant(org(ctx.a.id), user(ctx.a.admin), body);
    expect(await grants(ctx.a.id)).toEqual([{ role: Role.USER, userId: null }]);
  });

  it('declares both editors routes with the guard on the PUT only', () => {
    const routes: [keyof BrandHubController, RequestMethod][] = [
      ['getEditors', RequestMethod.GET],
      ['setEditorGrant', RequestMethod.PUT],
    ];
    for (const [method, verb] of routes) {
      const handler = BrandHubController.prototype[method];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(verb);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('/editors');
      expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual(
        method === 'getEditors' ? undefined : [LoadedOrgGuard]
      );
    }
  });

  it('refuses a plain USER on both editors routes with 403', async () => {
    await expectStatus(
      controller().getEditors(org(ctx.a.id), user(ctx.a.user)),
      403
    );
    await expectStatus(
      controller().setEditorGrant(org(ctx.a.id), user(ctx.a.user), {
        role: 'USER',
        granted: true,
      }),
      403
    );
    expect(await grants(ctx.a.id)).toEqual([]);
  });

  it('refuses a granted non-manager on both editors routes with 403', async () => {
    await grant({ role: 'USER', granted: true });
    await grant({ userId: ctx.a.user, granted: true });

    await expectStatus(
      controller().getEditors(org(ctx.a.id), user(ctx.a.user)),
      403
    );
    await expectStatus(
      controller().setEditorGrant(org(ctx.a.id), user(ctx.a.user), {
        role: 'USER',
        granted: false,
      }),
      403
    );
    await expectStatus(
      controller().getEditors(org(ctx.a.id), user(ctx.a.disabledAdmin)),
      403
    );
    expect(await grants(ctx.a.id)).toHaveLength(2);
  });

  it('keeps a member grant through a role change to ADMIN and back', async () => {
    await grant({ userId: ctx.a.user, granted: true });

    try {
      await setRole(ctx.a.user, ctx.a.id, Role.ADMIN);
      expect(await ctx.service.getPermissions(ctx.a.id, ctx.a.user)).toEqual({
        canEdit: true,
        canManageEditors: true,
      });

      await setRole(ctx.a.user, ctx.a.id, Role.USER);
      expect(await ctx.service.getPermissions(ctx.a.id, ctx.a.user)).toEqual({
        canEdit: true,
        canManageEditors: false,
      });
      expect(await grants(ctx.a.id)).toEqual([
        { role: null, userId: ctx.a.user },
      ]);
    } finally {
      await setRole(ctx.a.user, ctx.a.id, Role.USER);
    }
  });

  describe('member removal', () => {
    it('deletes the grants of a member removed in the team settings', async () => {
      await grant({ userId: ctx.a.user, granted: true });
      const organizationService = new OrganizationService(
        organizationRepository,
        null as any
      );

      try {
        await organizationService.deleteTeamMember(
          { id: ctx.a.id, users: [{ role: Role.ADMIN }] } as any,
          ctx.a.user
        );
        expect(await grants(ctx.a.id)).toEqual([]);

        await reinvite(ctx.a.user, ctx.a.id);
        expect(await ctx.service.getPermissions(ctx.a.id, ctx.a.user)).toEqual({
          canEdit: false,
          canManageEditors: false,
        });
      } finally {
        await reinvite(ctx.a.user, ctx.a.id);
      }
    });

    it('deletes the grants of a member who deletes their own account', async () => {
      await grant({ userId: ctx.a.user, granted: true });
      const usersRepository = { deleteAccount: vi.fn() };
      const usersService = new UsersService(
        usersRepository as any,
        organizationRepository,
        null as any,
        null as any,
        null as any,
        ctx.service
      );

      try {
        await usersService.deleteAccount(ctx.a.user);
        expect(usersRepository.deleteAccount).toHaveBeenCalledWith(ctx.a.user);
        expect(await grants(ctx.a.id)).toEqual([]);

        await reinvite(ctx.a.user, ctx.a.id);
        expect(await ctx.service.getPermissions(ctx.a.id, ctx.a.user)).toEqual({
          canEdit: false,
          canManageEditors: false,
        });
      } finally {
        await reinvite(ctx.a.user, ctx.a.id);
      }
    });

    it('deletes the grants of the members an owner removes by deleting the account', async () => {
      const tag = makeId(8);
      const { id: orgId } = await ctx.prisma.organization.create({
        data: { name: `Brand Hub editors ${tag}` },
        select: { id: true },
      });
      const member = (name: string, role: Role) =>
        ctx.prisma.user.create({
          data: {
            email: `brand-hub-editors-${name}-${tag}@fixture.test`,
            providerName: Provider.LOCAL,
            timezone: 0,
            name,
            organizations: { create: { organizationId: orgId, role } },
          },
          select: { id: true },
        });

      const userIds: string[] = [];
      try {
        const owner = await member('owner', Role.SUPERADMIN);
        userIds.push(owner.id);
        const granted = await member('granted', Role.USER);
        userIds.push(granted.id);
        await ctx.service.setEditorGrant(orgId, owner.id, {
          userId: granted.id,
          granted: true,
        });

        const usersService = new UsersService(
          { deleteAccount: vi.fn() } as any,
          organizationRepository,
          { deleteIntegrationsForAccount: vi.fn() } as any,
          null as any,
          { deleteSettings: vi.fn() } as any,
          ctx.service
        );
        await usersService.deleteAccount(owner.id);

        expect(await grants(orgId)).toEqual([]);
        expect(
          await ctx.prisma.userOrganization.findMany({
            where: { organizationId: orgId, userId: granted.id },
          })
        ).toEqual([]);
      } finally {
        await ctx.prisma.brandEditorGrant.deleteMany({
          where: { organizationId: orgId },
        });
        await ctx.prisma.userOrganization.deleteMany({
          where: { organizationId: orgId },
        });
        await ctx.prisma.user.deleteMany({ where: { id: { in: userIds } } });
        await ctx.prisma.organization.delete({ where: { id: orgId } });
      }
    });
  });

  it('keeps the grants of A away from B', async () => {
    await grant({ role: 'USER', granted: true });
    await grant({ userId: ctx.a.user, granted: true });

    expect(await ctx.service.getPermissions(ctx.b.id, ctx.b.user)).toEqual({
      canEdit: false,
      canManageEditors: false,
    });
    // a member of A has no membership in B, a grant of A gives nothing there
    expect(await ctx.service.getPermissions(ctx.b.id, ctx.a.user)).toEqual({
      canEdit: false,
      canManageEditors: false,
    });

    const editors = await ctx.service.getEditors(ctx.b.id, ctx.b.admin);
    expect(editors.userRole).toBe(false);
    expect(editors.members.map((m) => m.id).sort()).toEqual(
      [ctx.b.admin, ctx.b.user].sort()
    );
    expect(editors.members.every((m) => !m.granted)).toBe(true);
    expect(await grants(ctx.b.id)).toEqual([]);
  });

  it('GET /editors lists only the active members, with the Design Notes fields', async () => {
    await grant({ userId: ctx.a.user, granted: true });

    const editors = await controller().getEditors(
      org(ctx.a.id),
      user(ctx.a.admin)
    );

    expect(Object.keys(editors).sort()).toEqual(['members', 'userRole']);
    expect(editors.userRole).toBe(false);
    for (const member of editors.members) {
      expect(Object.keys(member).sort()).toEqual([...MEMBER_KEYS].sort());
    }

    const admin = editors.members.find((m) => m.id === ctx.a.admin);
    expect(admin).toMatchObject({
      name: 'Admin Fixture',
      role: Role.ADMIN,
      permanent: true,
      granted: false,
      editor: true,
    });
    expect(admin?.email).toContain('@fixture.test');

    expect(editors.members.find((m) => m.id === ctx.a.user)).toMatchObject({
      role: Role.USER,
      permanent: false,
      granted: true,
      editor: true,
    });
    expect(
      editors.members.find((m) => m.id === ctx.a.disabledAdmin)
    ).toBeUndefined();
    expect(editors.members).toHaveLength(2);

    // a USER is an editor through the role grant without a member grant
    await grant({ userId: ctx.a.user, granted: false });
    const viaRole = await grant({ role: 'USER', granted: true });
    expect(viaRole.members.find((m) => m.id === ctx.a.user)).toMatchObject({
      granted: false,
      editor: true,
    });
  });
});
