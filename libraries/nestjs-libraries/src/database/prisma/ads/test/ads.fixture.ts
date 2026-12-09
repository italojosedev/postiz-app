import {
  AdAssetKind,
  AdAuthor,
  AdCampaignStatus,
  AdCurrency,
  AdMatch,
  AdObjective,
  AdPlatform,
  AdSalesGateway,
  Prisma,
  Provider,
  Role,
} from '@prisma/client';
import {
  PrismaRepository,
  PrismaService,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AdsMetricsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.repository';
import { AdsSalesRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sales.repository';
import { AdsProposalRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.repository';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

export interface FixtureOrg {
  id: string;
  admin: string;
  user: string;
  disabledAdmin: string;
}

export interface SeedOverrides {
  name?: string;
  status?: AdCampaignStatus;
  dailyBudgetCents?: number;
  createdByAi?: boolean;
  createdById?: string;
  deletedAt?: Date | null;
  brief?: string | null;
  objective?: AdObjective | null;
}

export interface AccountOverrides {
  externalId?: string;
  name?: string;
  currency?: AdCurrency;
  country?: string;
  pageId?: string | null;
  pageName?: string | null;
  fundingOk?: boolean | null;
  status?: 'CONNECTED' | 'EXPIRED';
  connectedById?: string;
  deletedAt?: Date | null;
}

export interface MetricHourSeed {
  platform: AdPlatform;
  variantCode: string;
  hour: Date;
  spendCents: number;
  impressions?: number;
  clicks?: number;
  claimedPurchases?: number;
}

export interface SalesSourceOverrides {
  gateway?: AdSalesGateway;
  deleted?: boolean;
}

export interface OrderSeed {
  campaign?: string;
  match?: AdMatch;
  paidAt: Date;
  amountCents: number;
  refundedCents?: number;
  platform?: AdPlatform;
  variantCode?: string;
}

export interface LeadSeed {
  campaign?: string;
  match?: AdMatch;
  createdAt: Date;
  platform?: AdPlatform;
  variantCode?: string;
}

export interface AdsOrgs {
  prisma: PrismaService;
  repository: AdsRepository;
  metrics: AdsMetricsRepository;
  sales: AdsSalesRepository;
  proposals: AdsProposalRepository;
  a: FixtureOrg;
  b: FixtureOrg;
  seedMedia: (orgId: string, type: 'image' | 'video') => Promise<string>;
  seedCampaign: (orgId: string, overrides?: SeedOverrides) => Promise<string>;
  seedAccount: (
    orgId: string,
    platform: AdPlatform,
    overrides?: AccountOverrides
  ) => Promise<string>;
  seedMetricHour: (campaignId: string, seed: MetricHourSeed) => Promise<void>;
  seedSalesSource: (
    orgId: string,
    overrides?: SalesSourceOverrides
  ) => Promise<string>;
  seedOrder: (sourceId: string, seed: OrderSeed) => Promise<string>;
  seedLeadSource: (
    orgId: string,
    overrides?: { deleted?: boolean }
  ) => Promise<string>;
  seedLead: (sourceId: string, seed: LeadSeed) => Promise<string>;
  seedVersionRows: (
    campaignId: string,
    version: number,
    rows: { copies: string[]; mediaIds: string[] }
  ) => Promise<{ copyIds: string[]; assetIds: string[] }>;
  cleanup: () => Promise<void>;
}

// Built by hand, without Nest DI, against DATABASE_URL
export const buildAds = (prisma: PrismaService) =>
  new AdsRepository(
    new PrismaRepository<'adCampaign'>(prisma),
    new PrismaRepository<'userOrganization'>(prisma),
    new PrismaRepository<'user'>(prisma),
    new PrismaRepository<'organization'>(prisma),
    new PrismaRepository<'media'>(prisma),
    new PrismaRepository<'brandDna'>(prisma),
    new PrismaRepository<'product'>(prisma),
    new PrismaRepository<'adAccount'>(prisma),
    new PrismaRepository<'adDeployment'>(prisma),
    new PrismaRepository<'adAlert'>(prisma),
    new PrismaRepository<'adProposal'>(prisma),
    new PrismaTransaction(prisma)
  );

export const buildAdsMetrics = (prisma: PrismaService) =>
  new AdsMetricsRepository(
    new PrismaRepository<'adMetricHour'>(prisma),
    new PrismaRepository<'adDeployment'>(prisma),
    new PrismaTransaction(prisma)
  );

export const buildAdsProposals = (prisma: PrismaService) =>
  new AdsProposalRepository(
    new PrismaRepository<'adProposal'>(prisma),
    new PrismaRepository<'adAsset'>(prisma),
    new PrismaTransaction(prisma),
    new PrismaRepository<'adCopy'>(prisma)
  );

export const buildAdsSales = (prisma: PrismaService) =>
  new AdsSalesRepository(
    new PrismaRepository<'adSalesSource'>(prisma),
    new PrismaRepository<'adOrder'>(prisma),
    new PrismaRepository<'adLeadSource'>(prisma),
    new PrismaRepository<'adLead'>(prisma)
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
      email: `ads-${tag}-${makeId(8)}@fixture.test`,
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
    data: { name: `Ads fixture ${tag}` },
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
export const createAdsOrgs = async (): Promise<AdsOrgs> => {
  const prisma = new PrismaService();
  const orgIds: string[] = [];
  const userIds: string[] = [];
  const orgAdmins: Record<string, string> = {};

  const cleanup = async () => {
    // orders and leads point at their source
    await prisma.adOrder.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.adLead.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.adSalesSource.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.adLeadSource.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    // deployments point at both a campaign and an account
    await prisma.adDeployment.deleteMany({
      where: { adAccount: { organizationId: { in: orgIds } } },
    });
    await prisma.adAccount.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    // alerts belong to the organization only
    await prisma.adAlert.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    // copies, assets, variants and metric hours go with their campaign
    // (cascade)
    await prisma.adCampaign.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.media.deleteMany({
      where: { organizationId: { in: orgIds } },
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

  const seedMedia = async (orgId: string, type: 'image' | 'video') => {
    const { id } = await prisma.media.create({
      data: {
        organizationId: orgId,
        name: `ads-${makeId(8)}`,
        path: `https://fixture.test/${makeId(8)}.${
          type === 'image' ? 'png' : 'mp4'
        }`,
      },
      select: { id: true },
    });

    return id;
  };

  const seedCampaign = async (orgId: string, overrides: SeedOverrides = {}) => {
    const { id } = await prisma.adCampaign.create({
      data: {
        organizationId: orgId,
        name: overrides.name ?? `Ad campaign ${makeId(6)}`,
        status: overrides.status,
        trackingKey: `uc_${makeId(6).toLowerCase()}`,
        audience: { ageMin: null, ageMax: null, interests: [] },
        dailyBudgetCents: overrides.dailyBudgetCents ?? 1000,
        createdByAi: overrides.createdByAi,
        createdById: overrides.createdById,
        deletedAt: overrides.deletedAt,
        brief: overrides.brief,
        objective: overrides.objective,
      } satisfies Prisma.AdCampaignUncheckedCreateInput,
      select: { id: true },
    });

    return id;
  };

  const seedMetricHour = async (campaignId: string, seed: MetricHourSeed) => {
    const { organizationId } = await prisma.adCampaign.findUniqueOrThrow({
      where: { id: campaignId },
      select: { organizationId: true },
    });
    await prisma.adMetricHour.create({
      data: {
        organizationId,
        adCampaignId: campaignId,
        platform: seed.platform,
        variantCode: seed.variantCode,
        hour: seed.hour,
        spendCents: seed.spendCents,
        impressions: seed.impressions ?? 0,
        clicks: seed.clicks ?? 0,
        claimedPurchases: seed.claimedPurchases ?? 0,
      },
    });
  };

  const seedAccount = async (
    orgId: string,
    platform: AdPlatform,
    overrides: AccountOverrides = {}
  ) => {
    const { id } = await prisma.adAccount.create({
      data: {
        organizationId: orgId,
        platform,
        externalId: overrides.externalId ?? `act_${makeId(8)}`,
        name: overrides.name ?? `Ad account ${makeId(6)}`,
        currency: overrides.currency ?? AdCurrency.USD,
        country: overrides.country ?? 'US',
        pageId: overrides.pageId,
        pageName: overrides.pageName,
        fundingOk: overrides.fundingOk,
        userName: 'Fixture User',
        accessToken: `enc-${makeId(10)}`,
        status: overrides.status,
        connectedById: overrides.connectedById ?? orgAdmins[orgId],
        deletedAt: overrides.deletedAt,
      } satisfies Prisma.AdAccountUncheckedCreateInput,
      select: { id: true },
    });

    return id;
  };

  const seedSalesSource = async (
    orgId: string,
    overrides: SalesSourceOverrides = {}
  ) => {
    const { id } = await prisma.adSalesSource.create({
      data: {
        organizationId: orgId,
        gateway: overrides.gateway ?? AdSalesGateway.STRIPE,
        name: `Sales source ${makeId(6)}`,
        externalId: `acct_${makeId(8)}`,
        hookToken: makeId(32),
        apiKey: `enc-${makeId(10)}`,
        hookSecret: `enc-${makeId(10)}`,
        connectedById: orgAdmins[orgId],
        deletedAt: overrides.deleted ? new Date() : undefined,
      } satisfies Prisma.AdSalesSourceUncheckedCreateInput,
      select: { id: true },
    });

    return id;
  };

  const seedOrder = async (sourceId: string, seed: OrderSeed) => {
    const { organizationId } = await prisma.adSalesSource.findUniqueOrThrow({
      where: { id: sourceId },
      select: { organizationId: true },
    });
    const { id } = await prisma.adOrder.create({
      data: {
        organizationId,
        salesSourceId: sourceId,
        externalId: `order_${makeId(10)}`,
        paidAt: seed.paidAt,
        amountCents: seed.amountCents,
        currency: 'USD',
        refundedCents: seed.refundedCents,
        match: seed.match ?? AdMatch.MATCHED,
        adCampaignId: seed.campaign,
        platform: seed.platform,
        variantCode: seed.variantCode,
      } satisfies Prisma.AdOrderUncheckedCreateInput,
      select: { id: true },
    });

    return id;
  };

  const seedLeadSource = async (
    orgId: string,
    overrides: { deleted?: boolean } = {}
  ) => {
    const { id } = await prisma.adLeadSource.create({
      data: {
        organizationId: orgId,
        name: `Lead source ${makeId(6)}`,
        hookToken: makeId(32),
        connectedById: orgAdmins[orgId],
        deletedAt: overrides.deleted ? new Date() : undefined,
      } satisfies Prisma.AdLeadSourceUncheckedCreateInput,
      select: { id: true },
    });

    return id;
  };

  const seedLead = async (sourceId: string, seed: LeadSeed) => {
    const { organizationId } = await prisma.adLeadSource.findUniqueOrThrow({
      where: { id: sourceId },
      select: { organizationId: true },
    });
    const { id } = await prisma.adLead.create({
      data: {
        organizationId,
        leadSourceId: sourceId,
        leadId: `lead_${makeId(10)}`,
        createdAt: seed.createdAt,
        match: seed.match ?? AdMatch.MATCHED,
        adCampaignId: seed.campaign,
        platform: seed.platform,
        variantCode: seed.variantCode,
      } satisfies Prisma.AdLeadUncheckedCreateInput,
      select: { id: true },
    });

    return id;
  };

  // Copies and assets of another version of a campaign, as a proposal writes
  // them: enabled and not pending
  const seedVersionRows = async (
    campaignId: string,
    version: number,
    rows: { copies: string[]; mediaIds: string[] }
  ) => {
    const copyIds: string[] = [];
    for (const [position, text] of rows.copies.entries()) {
      const { id } = await prisma.adCopy.create({
        data: {
          adCampaignId: campaignId,
          version,
          position,
          name: `V${version} ${text}`,
          text,
          author: AdAuthor.AI,
          originalAiText: text,
        },
        select: { id: true },
      });
      copyIds.push(id);
    }
    const assetIds: string[] = [];
    for (const [position, mediaId] of rows.mediaIds.entries()) {
      const { id } = await prisma.adAsset.create({
        data: {
          adCampaignId: campaignId,
          version,
          position,
          label: `V${version} asset ${position}`,
          mediaId,
          kind: AdAssetKind.IMAGE,
        },
        select: { id: true },
      });
      assetIds.push(id);
    }

    return { copyIds, assetIds };
  };

  try {
    const a = await createOrg(prisma, 'a', orgIds, userIds);
    const b = await createOrg(prisma, 'b', orgIds, userIds);
    orgAdmins[a.id] = a.admin;
    orgAdmins[b.id] = b.admin;

    return {
      prisma,
      repository: buildAds(prisma),
      metrics: buildAdsMetrics(prisma),
      sales: buildAdsSales(prisma),
      proposals: buildAdsProposals(prisma),
      a,
      b,
      seedMedia,
      seedCampaign,
      seedAccount,
      seedMetricHour,
      seedSalesSource,
      seedOrder,
      seedLeadSource,
      seedLead,
      seedVersionRows,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
};
