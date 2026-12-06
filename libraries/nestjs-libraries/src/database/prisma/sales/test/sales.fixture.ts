import {
  Prisma,
  Provider,
  Role,
  SalesLostReason,
  SalesPipeline,
  SalesStage,
} from '@prisma/client';
import {
  PrismaRepository,
  PrismaService,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { ProspectRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.repository';
import { SalesRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.repository';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

export interface FixtureOrg {
  id: string;
  admin: string;
  user: string;
}

export interface SeedDealOverrides {
  companyId?: string;
  stage?: SalesStage;
  pipeline?: SalesPipeline;
  planId?: string;
  lostReason?: SalesLostReason;
  furthestStage?: SalesStage;
  createdAt?: Date;
  stageChangedAt?: Date;
  ownerId?: string;
}

export interface SalesOrgs {
  prisma: PrismaService;
  prospect: ProspectRepository;
  sales: SalesRepository;
  a: FixtureOrg;
  b: FixtureOrg;
  seedPlan: (orgId: string, createdById: string) => Promise<string>;
  seedCompany: (
    orgId: string,
    overrides?: Partial<Prisma.SalesCompanyUncheckedCreateInput>
  ) => Promise<string>;
  seedDeal: (orgId: string, overrides?: SeedDealOverrides) => Promise<string>;
  cleanup: () => Promise<void>;
}

// Built by hand, without Nest DI, against DATABASE_URL
export const buildSales = (prisma: PrismaService) => ({
  prospect: new ProspectRepository(
    new PrismaRepository<'prospectSourceAccount'>(prisma),
    new PrismaRepository<'prospectUsage'>(prisma),
    new PrismaRepository<'prospectSearch'>(prisma),
    new PrismaRepository<'prospectCandidate'>(prisma)
  ),
  sales: new SalesRepository(
    new PrismaRepository<'salesCompany'>(prisma),
    new PrismaRepository<'salesContact'>(prisma),
    new PrismaRepository<'salesDeal'>(prisma),
    new PrismaRepository<'salesActivity'>(prisma),
    new PrismaRepository<'salesSuppression'>(prisma),
    new PrismaRepository<'salesPlan'>(prisma),
    new PrismaRepository<'salesSettings'>(prisma),
    new PrismaRepository<'userOrganization'>(prisma)
  ),
});

const createMember = async (
  prisma: PrismaService,
  organizationId: string,
  tag: string,
  name: string,
  role: Role
) => {
  const { id } = await prisma.user.create({
    data: {
      email: `sales-${tag}-${makeId(8)}@fixture.test`,
      providerName: Provider.LOCAL,
      timezone: 0,
      name,
      lastName: 'Fixture',
      organizations: { create: { organizationId, role } },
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
    data: { name: `Sales fixture ${tag}` },
    select: { id: true },
  });
  orgIds.push(id);

  const admin = await createMember(prisma, id, tag, 'Admin', Role.ADMIN);
  userIds.push(admin);
  const user = await createMember(prisma, id, tag, 'User', Role.USER);
  userIds.push(user);

  return { id, admin, user };
};

// Organizations A and B, each with an ADMIN and a USER.
// Call cleanup from afterAll: it deletes everything created here, even when
// the creation stopped halfway
export const createSalesOrgs = async (): Promise<SalesOrgs> => {
  const prisma = new PrismaService();
  const orgIds: string[] = [];
  const userIds: string[] = [];

  const cleanup = async () => {
    const where = { organizationId: { in: orgIds } };
    await prisma.salesActivity.deleteMany({ where });
    // win-back deals point at the lost deal they came from
    await prisma.salesDeal.deleteMany({
      where: { ...where, winBackOfId: { not: null } },
    });
    await prisma.salesDeal.deleteMany({ where });
    await prisma.salesContact.deleteMany({ where });
    await prisma.salesCompany.deleteMany({ where });
    await prisma.salesPlan.deleteMany({ where });
    await prisma.salesSuppression.deleteMany({ where });
    await prisma.salesSettings.deleteMany({ where });
    // candidates go with their search (cascade)
    await prisma.prospectSearch.deleteMany({ where });
    await prisma.prospectCandidate.deleteMany({ where });
    await prisma.prospectUsage.deleteMany({ where });
    await prisma.prospectSourceAccount.deleteMany({ where });
    await prisma.userOrganization.deleteMany({
      where: {
        OR: [{ organizationId: { in: orgIds } }, { userId: { in: userIds } }],
      },
    });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.$disconnect();
  };

  const seedPlan = async (orgId: string, createdById: string) => {
    const { id } = await prisma.salesPlan.create({
      data: {
        organizationId: orgId,
        name: `Plan ${makeId(6)}`,
        period: 'MONTH',
        rates: { reply: 10, meeting: 30, proposal: 50, won: 30 },
        icp: { categories: [], exclude: [] },
        createdById,
      },
      select: { id: true },
    });

    return id;
  };

  const seedCompany = async (
    orgId: string,
    overrides: Partial<Prisma.SalesCompanyUncheckedCreateInput> = {}
  ) => {
    const { id } = await prisma.salesCompany.create({
      data: {
        name: `Company ${makeId(6)}`,
        source: 'manual',
        legalBasis: 'LEGITIMATE_INTEREST',
        ...overrides,
        organizationId: orgId,
      },
      select: { id: true },
    });

    return id;
  };

  const seedDeal = async (orgId: string, overrides: SeedDealOverrides = {}) => {
    const pipeline = overrides.pipeline ?? SalesPipeline.NEW_BUSINESS;
    const companyId = overrides.companyId ?? (await seedCompany(orgId));
    const { id } = await prisma.salesDeal.create({
      data: {
        organizationId: orgId,
        companyId,
        planId: overrides.planId,
        pipeline,
        stage:
          pipeline === SalesPipeline.NEW_BUSINESS
            ? overrides.stage ?? SalesStage.NEW
            : null,
        winBackStage: pipeline === SalesPipeline.WIN_BACK ? 'ELIGIBLE' : null,
        furthestStage: overrides.furthestStage,
        createdAt: overrides.createdAt,
        lostReason: overrides.lostReason,
        stageChangedAt: overrides.stageChangedAt,
        ownerId: overrides.ownerId ?? userIds[0] ?? 'fixture',
      } satisfies Prisma.SalesDealUncheckedCreateInput,
      select: { id: true },
    });

    return id;
  };

  try {
    const a = await createOrg(prisma, 'a', orgIds, userIds);
    const b = await createOrg(prisma, 'b', orgIds, userIds);

    return {
      prisma,
      ...buildSales(prisma),
      a,
      b,
      seedPlan,
      seedCompany,
      seedDeal,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
};
