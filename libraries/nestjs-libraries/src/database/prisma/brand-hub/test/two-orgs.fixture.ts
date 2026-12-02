import { Provider, Role } from '@prisma/client';
import {
  PrismaRepository,
  PrismaService,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { BrandHubRepository } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.repository';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { BrandContextService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

export interface FixtureOrg {
  id: string;
  admin: string;
  user: string;
  disabledAdmin: string;
}

export interface TwoOrgs {
  prisma: PrismaService;
  repository: BrandHubRepository;
  service: BrandHubService;
  context: BrandContextService;
  a: FixtureOrg;
  b: FixtureOrg;
  cleanup: () => Promise<void>;
}

// Built by hand, without Nest DI, against DATABASE_URL
export const buildBrandHub = (prisma: PrismaService) => {
  const repository = new BrandHubRepository(
    new PrismaRepository<'brandDna'>(prisma),
    new PrismaRepository<'brandEditorGrant'>(prisma),
    new PrismaRepository<'brandFile'>(prisma),
    new PrismaRepository<'organization'>(prisma),
    new PrismaRepository<'product'>(prisma),
    new PrismaRepository<'userOrganization'>(prisma),
    new PrismaTransaction(prisma)
  );

  const context = new BrandContextService(repository);

  return {
    repository,
    context,
    service: new BrandHubService(repository, context),
  };
};

const createMember = async (
  prisma: PrismaService,
  organizationId: string,
  tag: string,
  name: string,
  role: Role,
  disabled: boolean
) => {
  const { id } = await prisma.user.create({
    data: {
      email: `brand-hub-${tag}-${makeId(8)}@fixture.test`,
      providerName: Provider.LOCAL,
      timezone: 0,
      name,
      lastName: 'Fixture',
      organizations: {
        create: { organizationId, role, disabled },
      },
    },
    select: { id: true },
  });

  return id;
};

const createOrg = async (
  prisma: PrismaService,
  label: string,
  orgIds: string[],
  userIds: string[]
): Promise<FixtureOrg> => {
  const tag = `${label}-${makeId(8)}`;
  const { id } = await prisma.organization.create({
    data: { name: `Brand Hub fixture ${tag}` },
    select: { id: true },
  });
  orgIds.push(id);

  const admin = await createMember(prisma, id, tag, 'Admin', Role.ADMIN, false);
  userIds.push(admin);
  const user = await createMember(prisma, id, tag, 'User', Role.USER, false);
  userIds.push(user);
  const disabledAdmin = await createMember(
    prisma,
    id,
    tag,
    'Disabled',
    Role.ADMIN,
    true
  );
  userIds.push(disabledAdmin);

  return { id, admin, user, disabledAdmin };
};

// Organizations A and B, each with an ADMIN, a USER and a disabled ADMIN.
// Call cleanup from afterAll: it deletes everything created here, even when
// the creation stopped halfway
export const createTwoOrgs = async (): Promise<TwoOrgs> => {
  const prisma = new PrismaService();
  const orgIds: string[] = [];
  const userIds: string[] = [];

  const cleanup = async () => {
    // grants first: they hold the users and Organizations
    await prisma.brandEditorGrant.deleteMany({
      where: {
        OR: [{ organizationId: { in: orgIds } }, { userId: { in: userIds } }],
      },
    });
    // files first: a file restricts the delete of its Product
    await prisma.brandFile.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.product.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.brandDna.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.userOrganization.deleteMany({
      where: {
        OR: [{ organizationId: { in: orgIds } }, { userId: { in: userIds } }],
      },
    });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.$disconnect();
  };

  try {
    const a = await createOrg(prisma, 'a', orgIds, userIds);
    const b = await createOrg(prisma, 'b', orgIds, userIds);

    return { prisma, ...buildBrandHub(prisma), a, b, cleanup };
  } catch (err) {
    await cleanup();
    throw err;
  }
};
