import { CampaignStatus, Prisma, Provider, Role } from '@prisma/client';
import {
  PrismaRepository,
  PrismaService,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { CampaignsRepository } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.repository';
import {
  buildAds,
  buildAdsMetrics,
  buildAdsSales,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

export interface FixtureOrg {
  id: string;
  admin: string;
  user: string;
  disabledAdmin: string;
}

export interface SeedOverrides {
  name?: string;
  status?: CampaignStatus;
  publishDate?: Date;
  decidedAt?: Date | null;
  renderQueuedAt?: Date | null;
  renderPriority?: number;
  renderedAt?: Date | null;
  budgetCents?: number;
  videoSeconds?: number;
  imagePrompt?: string;
  channels?: Prisma.InputJsonValue;
}

export interface CampaignOrgs {
  prisma: PrismaService;
  repository: CampaignsRepository;
  ads: AdsService;
  a: FixtureOrg;
  b: FixtureOrg;
  integrations: { a: { x: string; meta: string; mail: string } };
  seedCampaign: (orgId: string, overrides?: SeedOverrides) => Promise<string>;
  cleanup: () => Promise<void>;
}

// Built by hand, without Nest DI, against DATABASE_URL
export const buildCampaigns = (prisma: PrismaService) =>
  new CampaignsRepository(
    new PrismaRepository<'campaign'>(prisma),
    new PrismaRepository<'campaignVersion'>(prisma),
    new PrismaRepository<'campaignRenderWorker'>(prisma),
    new PrismaRepository<'userOrganization'>(prisma),
    new PrismaRepository<'integration'>(prisma),
    new PrismaTransaction(prisma)
  );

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
      email: `campaigns-${tag}-${makeId(8)}@fixture.test`,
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
    data: { name: `Campaigns fixture ${tag}` },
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

const createIntegration = async (
  prisma: PrismaService,
  organizationId: string,
  providerIdentifier: string,
  name: string,
  integrationIds: string[]
) => {
  const { id } = await prisma.integration.create({
    data: {
      organizationId,
      internalId: `campaigns-${makeId(10)}`,
      name,
      providerIdentifier,
      type: 'social',
      token: `fake-token-${makeId(10)}`,
      refreshToken: `fake-refresh-${makeId(10)}`,
    },
    select: { id: true },
  });
  integrationIds.push(id);

  return id;
};

// Organizations A and B, each with an ADMIN, a USER and a disabled ADMIN, and
// three integrations in A. Call cleanup from afterAll: it deletes everything
// created here, even when the creation stopped halfway
export const createCampaignOrgs = async (): Promise<CampaignOrgs> => {
  const prisma = new PrismaService();
  const orgIds: string[] = [];
  const userIds: string[] = [];
  const integrationIds: string[] = [];

  const cleanup = async () => {
    await prisma.adMetricHour.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.adCampaign.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    // versions go with their campaign (cascade)
    await prisma.campaign.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.campaignRenderWorker.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.integration.deleteMany({
      where: { id: { in: integrationIds } },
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

  const seedCampaign = async (orgId: string, overrides: SeedOverrides = {}) => {
    const { id } = await prisma.campaign.create({
      data: {
        organizationId: orgId,
        name: overrides.name ?? `Campaign ${makeId(6)}`,
        status: overrides.status,
        publishDate: overrides.publishDate ?? new Date('2030-01-01T10:00:00Z'),
        decidedAt: overrides.decidedAt,
        renderQueuedAt: overrides.renderQueuedAt,
        renderPriority: overrides.renderPriority,
        renderedAt: overrides.renderedAt,
        versions: {
          create: {
            version: 1,
            copy: 'Fixture copy',
            budgetCents: overrides.budgetCents ?? 5000,
            videoSeconds: overrides.videoSeconds,
            imagePrompt: overrides.imagePrompt,
            channels: overrides.channels ?? [],
          },
        },
      },
      select: { id: true },
    });

    return id;
  };

  try {
    const a = await createOrg(prisma, 'a', orgIds, userIds);
    const b = await createOrg(prisma, 'b', orgIds, userIds);
    const integrations = {
      a: {
        x: await createIntegration(prisma, a.id, 'x', 'X', integrationIds),
        meta: await createIntegration(
          prisma,
          a.id,
          'instagram',
          'Meta',
          integrationIds
        ),
        mail: await createIntegration(
          prisma,
          a.id,
          'newsletter',
          'Mail',
          integrationIds
        ),
      },
    };

    return {
      prisma,
      repository: buildCampaigns(prisma),
      ads: new AdsService(
        buildAds(prisma),
        {} as MediaService,
        { request: async () => undefined } as unknown as AdsSyncService,
        buildAdsMetrics(prisma),
        buildAdsSales(prisma)
      ),
      a,
      b,
      integrations,
      seedCampaign,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
};
