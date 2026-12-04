import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { CampaignStatus, Prisma, Role } from '@prisma/client';

export type CampaignChannel = {
  integrationId: string;
  kind: 'POST' | 'POST_AND_AD' | 'NEWSLETTER';
  time: string;
};

export type CampaignChange = { label: string; from: string; to: string };

export interface CampaignVersionInput {
  copy: string;
  imagePrompt?: string;
  imageUrl?: string;
  budgetCents: number;
  videoSeconds?: number;
  renderMinutes?: number;
  channels: CampaignChannel[];
  changes?: CampaignChange[];
}

// A campaign with its organization and its current version (the newest one)
const rowInclude = {
  organization: { select: { id: true, name: true } },
  versions: { orderBy: { version: 'desc' as const }, take: 1 },
} satisfies Prisma.CampaignInclude;

export type CampaignRow = Prisma.CampaignGetPayload<{
  include: typeof rowInclude;
}>;

// Everything the Campaign decisions need of an Integration, never the tokens
const integrationSelect = {
  id: true,
  name: true,
  picture: true,
  providerIdentifier: true,
  disabled: true,
  refreshNeeded: true,
  deletedAt: true,
} satisfies Prisma.IntegrationSelect;

const toVersionData = (
  data: CampaignVersionInput & { reworkNote?: string | null }
) => ({
  copy: data.copy,
  imagePrompt: data.imagePrompt,
  imageUrl: data.imageUrl,
  budgetCents: data.budgetCents,
  videoSeconds: data.videoSeconds,
  renderMinutes: data.renderMinutes,
  channels: data.channels,
  changes: data.changes,
  reworkNote: data.reworkNote,
});

@Injectable()
export class CampaignsRepository {
  constructor(
    private _campaign: PrismaRepository<'campaign'>,
    private _campaignVersion: PrismaRepository<'campaignVersion'>,
    private _campaignRenderWorker: PrismaRepository<'campaignRenderWorker'>,
    private _userOrganization: PrismaRepository<'userOrganization'>,
    private _integration: PrismaRepository<'integration'>,
    private _organization: PrismaRepository<'organization'>,
    private _transaction: PrismaTransaction
  ) {}

  // The organizations where this user may list and decide campaigns
  async deciderOrgIds(userId: string) {
    const memberships =
      await this._userOrganization.model.userOrganization.findMany({
        where: {
          userId,
          disabled: false,
          role: { in: [Role.ADMIN, Role.SUPERADMIN] },
          organization: { deletedAt: null },
        },
        select: { organization: { select: { id: true, name: true } } },
      });

    return memberships.map(({ organization }) => organization);
  }

  createCampaign(
    orgId: string,
    data: { name: string; publishDate: Date; version: CampaignVersionInput }
  ) {
    return this._campaign.model.campaign.create({
      data: {
        organizationId: orgId,
        name: data.name,
        publishDate: data.publishDate,
        versions: { create: { version: 1, ...toVersionData(data.version) } },
      },
      select: { id: true },
    });
  }

  // Conditional on REWORKING: false means somebody else versioned it first
  addVersion(
    id: string,
    version: number,
    data: CampaignVersionInput & { reworkNote: string | null }
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.campaign.updateMany({
        where: { id, status: CampaignStatus.REWORKING },
        data: {
          currentVersion: version,
          status: CampaignStatus.AWAITING,
          reworkNote: null,
        },
      });
      if (!count) {
        return false;
      }

      await tx.campaignVersion.create({
        data: { campaignId: id, version, ...toVersionData(data) },
      });

      return true;
    });
  }

  findMany(orgIds: string[], statuses: CampaignStatus[]) {
    return this._campaign.model.campaign.findMany({
      where: {
        organizationId: { in: orgIds },
        status: { in: statuses },
        deletedAt: null,
      },
      include: rowInclude,
      orderBy: { publishDate: 'asc' },
    });
  }

  findOne(orgIds: string[], id: string) {
    return this._campaign.model.campaign.findFirst({
      where: { id, organizationId: { in: orgIds }, deletedAt: null },
      include: rowInclude,
    });
  }

  findDecided(orgIds: string[], from: Date, to: Date) {
    return this._campaign.model.campaign.findMany({
      where: {
        organizationId: { in: orgIds },
        deletedAt: null,
        decidedAt: { gte: from, lt: to },
      },
      include: rowInclude,
      orderBy: { decidedAt: 'desc' },
    });
  }

  async countByStatus(orgIds: string[]) {
    const counts = Object.fromEntries(
      Object.values(CampaignStatus).map((status) => [status, 0])
    ) as Record<CampaignStatus, number>;

    const groups = await this._campaign.model.campaign.groupBy({
      by: ['status'],
      where: { organizationId: { in: orgIds }, deletedAt: null },
      _count: { _all: true },
    });
    for (const group of groups) {
      counts[group.status] = group._count._all;
    }

    return counts;
  }

  // Conditional on the current status: false means somebody decided first
  async transition(
    id: string,
    from: CampaignStatus[],
    data: Prisma.CampaignUncheckedUpdateManyInput
  ) {
    const { count } = await this._campaign.model.campaign.updateMany({
      where: { id, status: { in: from } },
      data,
    });

    return count > 0;
  }

  channelIntegrations(orgId: string, ids: string[]) {
    return this._integration.model.integration.findMany({
      where: { organizationId: orgId, id: { in: ids } },
      select: integrationSelect,
    });
  }

  // The Meta Ads budget of the current version, doubled when BOOSTED
  async spentThisMonth(orgIds: string[], monthStart: Date) {
    const campaigns = await this._campaign.model.campaign.findMany({
      where: {
        organizationId: { in: orgIds },
        status: { in: [CampaignStatus.APPROVED, CampaignStatus.BOOSTED] },
        decidedAt: { gte: monthStart },
        deletedAt: null,
      },
      select: {
        organizationId: true,
        status: true,
        currentVersion: true,
        versions: { select: { version: true, budgetCents: true } },
      },
    });

    const spent: Record<string, number> = Object.fromEntries(
      orgIds.map((id) => [id, 0])
    );
    for (const campaign of campaigns) {
      const current = campaign.versions.find(
        ({ version }) => version === campaign.currentVersion
      );
      const multiplier = campaign.status === CampaignStatus.BOOSTED ? 2 : 1;
      spent[campaign.organizationId] +=
        (current?.budgetCents ?? 0) * multiplier;
    }

    return spent;
  }

  async monthlyLimits(orgIds: string[]) {
    const organizations = await this._organization.model.organization.findMany({
      where: { id: { in: orgIds } },
      select: { id: true, adsMonthlyLimitCents: true },
    });

    return Object.fromEntries(
      organizations.map(({ id, adsMonthlyLimitCents }) => [
        id,
        adsMonthlyLimitCents,
      ])
    ) as Record<string, number | null>;
  }

  // The queue of Spec §4 rule 6, with what the render worker needs of each campaign
  renderQueue(orgId: string) {
    return this._campaign.model.campaign.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        renderQueuedAt: { not: null },
        renderedAt: null,
      },
      select: {
        id: true,
        name: true,
        renderPriority: true,
        versions: {
          select: { imagePrompt: true, imageUrl: true, videoSeconds: true },
          orderBy: { version: 'desc' },
          take: 1,
        },
      },
      orderBy: [{ renderPriority: 'desc' }, { renderQueuedAt: 'asc' }],
    });
  }

  // Conditional on the campaign being in the queue of this organization
  async markRendered(orgId: string, id: string, renderedAt: Date) {
    const { count } = await this._campaign.model.campaign.updateMany({
      where: {
        id,
        organizationId: orgId,
        deletedAt: null,
        renderQueuedAt: { not: null },
        renderedAt: null,
      },
      data: { renderedAt },
    });

    return count > 0;
  }

  // Approved or boosted campaigns whose video is queued and not rendered yet
  findRenderPending(orgIds: string[]) {
    return this._campaign.model.campaign.findMany({
      where: {
        organizationId: { in: orgIds },
        status: { in: [CampaignStatus.APPROVED, CampaignStatus.BOOSTED] },
        renderQueuedAt: { not: null },
        renderedAt: null,
        deletedAt: null,
      },
      include: rowInclude,
      orderBy: { publishDate: 'asc' },
    });
  }

  touchWorker(orgId: string, lastSeenAt: Date) {
    return this._campaignRenderWorker.model.campaignRenderWorker.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId, lastSeenAt },
      update: { lastSeenAt },
      select: { id: true },
    });
  }

  async workersLastSeen(orgIds: string[]) {
    const workers =
      await this._campaignRenderWorker.model.campaignRenderWorker.findMany({
        where: { organizationId: { in: orgIds } },
        select: { organizationId: true, lastSeenAt: true },
      });

    return Object.fromEntries(
      workers.map(({ organizationId, lastSeenAt }) => [
        organizationId,
        lastSeenAt,
      ])
    ) as Record<string, Date>;
  }
}
