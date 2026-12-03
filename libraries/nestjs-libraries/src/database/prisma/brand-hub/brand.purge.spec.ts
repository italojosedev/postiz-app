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
import { Logger } from '@nestjs/common';
import { BrandFileSlot, Role } from '@prisma/client';
import { randomUUID } from 'crypto';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

const UPLOADS = 'https://uploads.example.com';

// An upload provider that only records the removals
const fakeStorage = () => {
  const storage = {
    removed: [] as string[],
    failFirst: false,
    removeFile: vi.fn(async (path: string) => {
      if (storage.failFirst && storage.removeFile.mock.calls.length === 1) {
        throw new Error('provider down');
      }
      storage.removed.push(path);
    }),
  };
  return storage;
};

describe('Brand Hub purge on account deletion', () => {
  let ctx: TwoOrgs;
  let storage: ReturnType<typeof fakeStorage>;
  let logs: ReturnType<typeof vi.spyOn>;
  let errors: ReturnType<typeof vi.spyOn>;
  let consoleErrors: ReturnType<typeof vi.spyOn>;

  const counts = async (organizationId: string) => ({
    dna: await ctx.prisma.brandDna.count({ where: { organizationId } }),
    files: await ctx.prisma.brandFile.count({ where: { organizationId } }),
    products: await ctx.prisma.product.count({ where: { organizationId } }),
    grants: await ctx.prisma.brandEditorGrant.count({
      where: { organizationId },
    }),
  });

  // Brand DNA, a Logo SVG, a Product with an SVG and a raster asset (or two),
  // a soft-deleted Product, and a role and a member grant
  const seed = async (organizationId: string, userId: string, rasters = 1) => {
    await ctx.prisma.brandDna.create({
      data: { organizationId, brandVoiceMd: 'Calm and direct.' },
    });
    const logoToken = randomUUID();
    await ctx.prisma.brandFile.create({
      data: {
        organizationId,
        slot: BrandFileSlot.LOGO_PRIMARY,
        name: 'logo.svg',
        contentType: 'image/svg+xml',
        svgToken: logoToken,
        svgContent: '<svg xmlns="http://www.w3.org/2000/svg"/>',
      },
    });
    const product = await ctx.prisma.product.create({
      data: { organizationId, name: 'Scheduler', valuePropositionMd: 'VP' },
      select: { id: true },
    });
    await ctx.prisma.product.create({
      data: {
        organizationId,
        name: 'Old',
        valuePropositionMd: 'VP',
        deletedAt: new Date(),
      },
    });
    await ctx.prisma.brandFile.create({
      data: {
        organizationId,
        productId: product.id,
        slot: BrandFileSlot.PRODUCT_CUTOUT,
        name: 'cutout.svg',
        contentType: 'image/svg+xml',
        svgToken: randomUUID(),
        svgContent: '<svg xmlns="http://www.w3.org/2000/svg"/>',
      },
    });
    const paths: string[] = [];
    for (let i = 0; i < rasters; i++) {
      const path = `${UPLOADS}/${organizationId}-${i}.png`;
      paths.push(path);
      await ctx.prisma.brandFile.create({
        data: {
          organizationId,
          productId: product.id,
          slot: BrandFileSlot.PRODUCT_REFERENCE,
          name: `photo-${i}.png`,
          contentType: 'image/png',
          storagePath: path,
          publicUrl: path,
        },
      });
    }
    await ctx.prisma.brandEditorGrant.createMany({
      data: [
        { organizationId, role: Role.USER },
        { organizationId, userId },
      ],
    });

    return { logoToken, paths };
  };

  const clear = async () => {
    const where = { organizationId: { in: [ctx.a.id, ctx.b.id] } };
    await ctx.prisma.brandEditorGrant.deleteMany({ where });
    await ctx.prisma.brandFile.deleteMany({ where });
    await ctx.prisma.product.deleteMany({ where });
    await ctx.prisma.brandDna.deleteMany({ where });
    await ctx.prisma.organization.updateMany({
      where: { id: { in: [ctx.a.id, ctx.b.id] } },
      data: { deletedAt: null },
    });
  };

  // A UsersService whose organization calls are stubs recording their order;
  // the purge is the real BrandHubService
  const usersService = (role: Role, calls: string[]) => {
    const organizationRepository = {
      getOrgsByUserId: vi.fn(async () => [{ id: ctx.a.id, users: [{ role }] }]),
      getTeam: vi.fn(async () => ({
        users: [{ role, user: { id: ctx.a.admin } }],
      })),
      deleteTeamMember: vi.fn(async (orgId: string) => {
        calls.push(`deleteTeamMember:${orgId}`);
      }),
      deleteOrganization: vi.fn(async (orgId: string) => {
        calls.push(`deleteOrganization:${orgId}`);
        await ctx.prisma.organization.update({
          where: { id: orgId },
          data: { deletedAt: new Date() },
        });
      }),
    };
    const usersRepository = {
      deleteAccount: vi.fn(async () => {
        calls.push('deleteAccount');
      }),
    };
    const purge = ctx.service.purgeOrganization.bind(ctx.service);
    const purgeSpy = vi
      .spyOn(ctx.service, 'purgeOrganization')
      .mockImplementation(async (orgId: string) => {
        calls.push(`purgeOrganization:${orgId}`);
        return purge(orgId);
      });

    return {
      service: new UsersService(
        usersRepository as any,
        organizationRepository as any,
        { deleteIntegrationsForAccount: vi.fn() } as any,
        null as any,
        { deleteSettings: vi.fn() } as any,
        ctx.service
      ),
      organizationRepository,
      usersRepository,
      purgeSpy,
    };
  };

  beforeAll(async () => {
    ctx = await createTwoOrgs();
  });

  afterAll(async () => {
    await clear();
    await ctx?.cleanup();
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    logs = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    consoleErrors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await clear();
    storage = fakeStorage();
    (ctx.service as any).storage = storage;
  });

  const loggedText = () =>
    [...logs.mock.calls, ...errors.mock.calls, ...consoleErrors.mock.calls]
      .flat()
      .join(' ');

  it('hard-deletes every Brand Hub row of the Organization and removes its raster', async () => {
    const { paths } = await seed(ctx.a.id, ctx.a.user);

    await ctx.service.purgeOrganization(ctx.a.id);

    expect(await counts(ctx.a.id)).toEqual({
      dna: 0,
      files: 0,
      products: 0,
      grants: 0,
    });
    expect(storage.removeFile).toHaveBeenCalledTimes(1);
    expect(storage.removeFile).toHaveBeenCalledWith(paths[0]);
    expect(loggedText()).toContain(ctx.a.id);
    expect(loggedText()).not.toContain(paths[0]);
    expect(loggedText()).not.toContain('logo.svg');
  });

  it("leaves the other Organization's rows and rasters untouched", async () => {
    await seed(ctx.a.id, ctx.a.user);
    const b = await seed(ctx.b.id, ctx.b.user);
    const before = await counts(ctx.b.id);

    await ctx.service.purgeOrganization(ctx.a.id);

    expect(await counts(ctx.b.id)).toEqual(before);
    expect(before).toEqual({ dna: 1, files: 3, products: 2, grants: 2 });
    expect(storage.removeFile).not.toHaveBeenCalledWith(b.paths[0]);
    expect(await ctx.service.getSvgFile(b.logoToken)).not.toBeNull();
  });

  it('resolves for an Organization without Brand Hub data and creates nothing', async () => {
    await expect(ctx.service.purgeOrganization(ctx.a.id)).resolves.toBe(
      undefined
    );

    expect(await counts(ctx.a.id)).toEqual({
      dna: 0,
      files: 0,
      products: 0,
      grants: 0,
    });
    expect(storage.removeFile).not.toHaveBeenCalled();
  });

  it('tries every raster when the provider fails, and still deletes the rows', async () => {
    const { paths } = await seed(ctx.a.id, ctx.a.user, 2);
    storage.failFirst = true;

    await expect(ctx.service.purgeOrganization(ctx.a.id)).resolves.toBe(
      undefined
    );

    expect(storage.removeFile).toHaveBeenCalledTimes(2);
    expect(storage.removeFile.mock.calls.map(([path]) => path).sort()).toEqual(
      [...paths].sort()
    );
    expect(consoleErrors).toHaveBeenCalledTimes(1);
    expect(loggedText()).toContain(ctx.a.id);
    expect(loggedText()).not.toContain(paths[0]);
    expect((await counts(ctx.a.id)).files).toBe(0);
  });

  it('logs a database failure, resolves and removes nothing', async () => {
    await seed(ctx.a.id, ctx.a.user);
    vi.spyOn(ctx.repository, 'purgeOrganization').mockRejectedValue(
      new Error('db down')
    );

    await expect(ctx.service.purgeOrganization(ctx.a.id)).resolves.toBe(
      undefined
    );

    expect(storage.removeFile).not.toHaveBeenCalled();
    expect(consoleErrors).toHaveBeenCalledTimes(1);
    expect(consoleErrors.mock.calls[0].join(' ')).toContain(ctx.a.id);
    expect(consoleErrors.mock.calls[0].join(' ')).toContain('db down');
    expect((await counts(ctx.a.id)).files).toBe(3);
  });

  it('serves nothing for the SVG of a deleted Organization even when its rows were not purged', async () => {
    const { logoToken } = await seed(ctx.a.id, ctx.a.user);
    expect(await ctx.service.getSvgFile(logoToken)).not.toBeNull();

    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { deletedAt: new Date() },
    });

    expect((await counts(ctx.a.id)).files).toBe(3);
    expect(await ctx.service.getSvgFile(logoToken)).toBeNull();
  });

  describe('deleteAccount', () => {
    it('purges an owned Organization before deleting it, and its SVG URL serves nothing', async () => {
      const { logoToken, paths } = await seed(ctx.a.id, ctx.a.user);
      const calls: string[] = [];
      const { service } = usersService(Role.SUPERADMIN, calls);

      const result = await service.deleteAccount(ctx.a.admin);

      expect(result).toEqual({
        deletedOrgs: [{ id: ctx.a.id, users: [{ role: Role.SUPERADMIN }] }],
      });
      expect(calls).toEqual([
        `purgeOrganization:${ctx.a.id}`,
        `deleteOrganization:${ctx.a.id}`,
        'deleteAccount',
      ]);
      expect(await counts(ctx.a.id)).toEqual({
        dna: 0,
        files: 0,
        products: 0,
        grants: 0,
      });
      expect(storage.removeFile).toHaveBeenCalledWith(paths[0]);
      expect(await ctx.service.getSvgFile(logoToken)).toBeNull();
    });

    it('still deletes the Organization and the account when the purge fails', async () => {
      await seed(ctx.a.id, ctx.a.user);
      vi.spyOn(ctx.repository, 'purgeOrganization').mockRejectedValue(
        new Error('db down')
      );
      const calls: string[] = [];
      const { service, organizationRepository, usersRepository } = usersService(
        Role.SUPERADMIN,
        calls
      );

      await expect(service.deleteAccount(ctx.a.admin)).resolves.toEqual({
        deletedOrgs: [{ id: ctx.a.id, users: [{ role: Role.SUPERADMIN }] }],
      });

      expect(organizationRepository.deleteOrganization).toHaveBeenCalledWith(
        ctx.a.id
      );
      expect(usersRepository.deleteAccount).toHaveBeenCalledWith(ctx.a.admin);
      expect(storage.removeFile).not.toHaveBeenCalled();
      expect(consoleErrors).toHaveBeenCalled();
    });

    it('keeps the Brand Hub data of an Organization the user only leaves', async () => {
      await seed(ctx.a.id, ctx.a.user);
      const before = await counts(ctx.a.id);
      const calls: string[] = [];
      const { service, purgeSpy } = usersService(Role.USER, calls);

      await service.deleteAccount(ctx.a.user);

      expect(purgeSpy).not.toHaveBeenCalled();
      expect(calls).toEqual([`deleteTeamMember:${ctx.a.id}`, 'deleteAccount']);
      expect(await counts(ctx.a.id)).toEqual(before);
      expect(storage.removeFile).not.toHaveBeenCalled();
    });
  });
});
