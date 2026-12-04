import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import {
  AdAssetKind,
  AdAuthor,
  AdCampaignStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
  Prisma,
  Role,
} from '@prisma/client';
import { randomBytes } from 'crypto';

export type AdAudience = {
  ageMin: number | null;
  ageMax: number | null;
  interests: {
    label: string;
    platformIds?: Partial<Record<AdPlatform, string[]>>;
  }[];
};

export type AdDraftInput = {
  name: string;
  objective: AdObjective | null;
  landingUrl: string;
  platforms: AdPlatform[];
  audience: AdAudience;
  dailyBudgetCents: number;
  copies: {
    id?: string;
    name: string;
    text: string;
    author: AdAuthor;
    originalAiText?: string | null;
  }[];
  assets: { id?: string; mediaId: string }[];
};

const mediaSelect = {
  id: true,
  name: true,
  path: true,
  type: true,
  thumbnail: true,
} satisfies Prisma.MediaSelect;

// A campaign with its organization, people, live copies and assets, and variants
const rowInclude = {
  organization: { select: { id: true, name: true, adsCurrency: true } },
  createdBy: { select: { id: true, name: true } },
  approvedBy: { select: { id: true, name: true } },
  copies: {
    where: { deletedAt: null as null },
    orderBy: { position: 'asc' as const },
  },
  assets: {
    where: { deletedAt: null as null },
    orderBy: { position: 'asc' as const },
    include: { media: { select: mediaSelect } },
  },
  variants: { orderBy: { code: 'asc' as const } },
} satisfies Prisma.AdCampaignInclude;

// Everything a running edit writes: right away, in one transaction
export type AdRunningInput = {
  dailyBudgetCents: number;
  pendingDailyBudgetCents: number | null;
  audience: AdAudience;
  copies: { id: string; name: string; text: string; enabled: boolean }[];
  assets: { id: string; enabled: boolean }[];
  removedCopyIds: string[];
  removedAssetIds: string[];
  newCopies: { name: string; text: string; enabled: boolean }[];
  newAssets: { mediaId: string; enabled: boolean }[];
};

export type AdCampaignRow = Prisma.AdCampaignGetPayload<{
  include: typeof rowInclude;
}>;

const liveStatuses = [
  AdCampaignStatus.APPROVED,
  AdCampaignStatus.ACTIVE,
  AdCampaignStatus.PAUSED,
];

const newTrackingKey = () => `uc_${randomBytes(3).toString('hex')}`;

// "Image A", "Video B": the letter comes from the position
const assetLabel = (kind: AdAssetKind, position: number) =>
  `${kind === AdAssetKind.VIDEO ? 'Video' : 'Image'} ${String.fromCharCode(
    65 + (position % 26)
  )}`;

const campaignData = (data: AdDraftInput) => ({
  name: data.name,
  objective: data.objective,
  landingUrl: data.landingUrl,
  platforms: data.platforms,
  audience: data.audience as unknown as Prisma.InputJsonValue,
  dailyBudgetCents: data.dailyBudgetCents,
});

@Injectable()
export class AdsRepository {
  constructor(
    private _campaign: PrismaRepository<'adCampaign'>,
    private _userOrganization: PrismaRepository<'userOrganization'>,
    private _user: PrismaRepository<'user'>,
    private _organization: PrismaRepository<'organization'>,
    private _media: PrismaRepository<'media'>,
    private _transaction: PrismaTransaction
  ) {}

  // The organizations where this user may list and decide ad campaigns
  async adminOrgs(userId: string) {
    const memberships =
      await this._userOrganization.model.userOrganization.findMany({
        where: {
          userId,
          disabled: false,
          role: { in: [Role.ADMIN, Role.SUPERADMIN] },
          organization: { deletedAt: null },
        },
        select: {
          organization: {
            select: {
              id: true,
              name: true,
              adsCurrency: true,
              adsMonthlyLimitCents: true,
              adsWarnPercent: true,
            },
          },
        },
      });

    return memberships.map(({ organization }) => organization);
  }

  // Campaign, copies and assets in one transaction. A tracking key that is
  // already taken aborts the transaction, so the whole write is tried again
  async create(orgId: string, userId: string, data: AdDraftInput) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this._transaction.model.$transaction(async (tx) => {
          const media = await this.mediaKinds(tx, orgId, data.assets);
          const { id } = await tx.adCampaign.create({
            data: {
              organizationId: orgId,
              createdById: userId,
              trackingKey: newTrackingKey(),
              ...campaignData(data),
              copies: {
                create: data.copies.map((copy, position) => ({
                  position,
                  name: copy.name,
                  text: copy.text,
                  author: copy.author,
                  authorId: copy.author === AdAuthor.HUMAN ? userId : null,
                  originalAiText: copy.originalAiText,
                })),
              },
              assets: {
                create: data.assets.map((asset, position) => ({
                  position,
                  mediaId: asset.mediaId,
                  kind: media[asset.mediaId],
                  label: assetLabel(media[asset.mediaId], position),
                })),
              },
            },
            select: { id: true },
          });

          return { id };
        });
      } catch (err) {
        const taken =
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002';
        if (!taken || attempt >= 4) {
          throw err;
        }
      }
    }
  }

  // Rows that are not in the input are soft-deleted, the others are updated by
  // id (an id of another campaign is created new), and positions are renumbered
  // With a guard, the status and organization change in the same transaction,
  // only while the status is one of guard.from: false means somebody changed it
  // first and nothing was written
  replaceDraft(
    id: string,
    userId: string,
    data: AdDraftInput,
    guard?: {
      from: AdCampaignStatus[];
      status: AdCampaignStatus;
      organizationId: string;
    }
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      let organizationId: string;
      if (guard) {
        const { count } = await tx.adCampaign.updateMany({
          where: { id, status: { in: guard.from }, deletedAt: null },
          data: {
            ...campaignData(data),
            status: guard.status,
            organizationId: guard.organizationId,
          },
        });
        if (count === 0) {
          return false;
        }
        organizationId = guard.organizationId;
      } else {
        ({ organizationId } = await tx.adCampaign.update({
          where: { id },
          data: campaignData(data),
          select: { organizationId: true },
        }));
      }

      const media = await this.mediaKinds(tx, organizationId, data.assets);

      const copies = await tx.adCopy.findMany({
        where: { adCampaignId: id, deletedAt: null },
        select: { id: true },
      });
      const copyIds = new Set(copies.map((copy) => copy.id));
      const keptCopies = data.copies.flatMap((copy) =>
        copy.id && copyIds.has(copy.id) ? [copy.id] : []
      );
      await tx.adCopy.updateMany({
        where: { adCampaignId: id, deletedAt: null, id: { notIn: keptCopies } },
        data: { deletedAt: new Date() },
      });
      for (const [position, copy] of data.copies.entries()) {
        const fields = { position, name: copy.name, text: copy.text };
        if (copy.id && copyIds.has(copy.id)) {
          // an existing copy keeps its author, authorId and originalAiText
          await tx.adCopy.update({
            where: { id: copy.id },
            data: fields,
            select: { id: true },
          });
        } else {
          await tx.adCopy.create({
            data: {
              adCampaignId: id,
              ...fields,
              author: copy.author,
              authorId: copy.author === AdAuthor.HUMAN ? userId : null,
              originalAiText: copy.originalAiText,
            },
            select: { id: true },
          });
        }
      }

      const assets = await tx.adAsset.findMany({
        where: { adCampaignId: id, deletedAt: null },
        select: { id: true },
      });
      const assetIds = new Set(assets.map((asset) => asset.id));
      const keptAssets = data.assets.flatMap((asset) =>
        asset.id && assetIds.has(asset.id) ? [asset.id] : []
      );
      await tx.adAsset.updateMany({
        where: { adCampaignId: id, deletedAt: null, id: { notIn: keptAssets } },
        data: { deletedAt: new Date() },
      });
      for (const [position, asset] of data.assets.entries()) {
        const fields = {
          position,
          mediaId: asset.mediaId,
          kind: media[asset.mediaId],
          label: assetLabel(media[asset.mediaId], position),
        };
        if (asset.id && assetIds.has(asset.id)) {
          await tx.adAsset.update({
            where: { id: asset.id },
            data: fields,
            select: { id: true },
          });
        } else {
          await tx.adAsset.create({
            data: { adCampaignId: id, ...fields },
            select: { id: true },
          });
        }
      }

      return true;
    });
  }

  findMany(
    orgIds: string[],
    filter: { statuses?: AdCampaignStatus[]; madeBy?: 'AI' | 'HUMAN' }
  ) {
    return this._campaign.model.adCampaign.findMany({
      where: {
        organizationId: { in: orgIds },
        deletedAt: null,
        ...(filter.statuses ? { status: { in: filter.statuses } } : {}),
        ...(filter.madeBy ? { createdByAi: filter.madeBy === 'AI' } : {}),
      },
      include: rowInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  findOne(orgIds: string[], id: string) {
    return this._campaign.model.adCampaign.findFirst({
      where: { id, organizationId: { in: orgIds }, deletedAt: null },
      include: rowInclude,
    });
  }

  async countByStatus(orgIds: string[], madeBy?: 'AI' | 'HUMAN') {
    const counts = Object.fromEntries(
      Object.values(AdCampaignStatus).map((status) => [status, 0])
    ) as Record<AdCampaignStatus, number>;

    const groups = await this._campaign.model.adCampaign.groupBy({
      by: ['status'],
      where: {
        organizationId: { in: orgIds },
        deletedAt: null,
        ...(madeBy ? { createdByAi: madeBy === 'AI' } : {}),
      },
      _count: { _all: true },
    });
    for (const group of groups) {
      counts[group.status] = group._count._all;
    }

    return counts;
  }

  async countByAuthor(orgIds: string[]) {
    const counts = { AI: 0, HUMAN: 0 };

    const groups = await this._campaign.model.adCampaign.groupBy({
      by: ['createdByAi'],
      where: { organizationId: { in: orgIds }, deletedAt: null },
      _count: { _all: true },
    });
    for (const group of groups) {
      counts[group.createdByAi ? 'AI' : 'HUMAN'] = group._count._all;
    }

    return counts;
  }

  // Conditional on the current status (and on updatedAt when given): false means
  // somebody changed it first
  async transition(
    id: string,
    from: AdCampaignStatus[],
    data: Prisma.AdCampaignUncheckedUpdateManyInput,
    expectedUpdatedAt?: Date
  ) {
    const { count } = await this._campaign.model.adCampaign.updateMany({
      where: {
        id,
        status: { in: from },
        deletedAt: null,
        ...(expectedUpdatedAt ? { updatedAt: expectedUpdatedAt } : {}),
      },
      data,
    });

    return count > 0;
  }

  // Conditional claim and the variants of the version in one transaction, so a
  // failure cannot leave an approved campaign without variants. false means
  // somebody changed it first
  approve(
    id: string,
    from: AdCampaignStatus[],
    data: Prisma.AdCampaignUncheckedUpdateManyInput,
    version: number,
    expectedUpdatedAt?: Date
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.adCampaign.updateMany({
        where: {
          id,
          status: { in: from },
          deletedAt: null,
          ...(expectedUpdatedAt ? { updatedAt: expectedUpdatedAt } : {}),
        },
        data,
      });
      if (count === 0) {
        return false;
      }

      await this._variants(tx, id, version);

      return true;
    });
  }

  // One variant per enabled, non-pending copy x asset that has none yet. Codes
  // continue the sequence of the version: v-07 after v-06, v2-01 for version 2
  createVariants(id: string, version: number) {
    return this._transaction.model.$transaction((tx) =>
      this._variants(tx, id, version)
    );
  }

  private async _variants(
    tx: Prisma.TransactionClient,
    id: string,
    version: number
  ) {
    const [copies, assets, variants] = await Promise.all([
      tx.adCopy.findMany({
        where: {
          adCampaignId: id,
          enabled: true,
          pending: false,
          deletedAt: null,
        },
        orderBy: { position: 'asc' },
        select: { id: true },
      }),
      tx.adAsset.findMany({
        where: {
          adCampaignId: id,
          enabled: true,
          pending: false,
          deletedAt: null,
        },
        orderBy: { position: 'asc' },
        select: { id: true },
      }),
      tx.adVariant.findMany({
        where: { adCampaignId: id },
        select: { code: true, copyId: true, assetId: true, version: true },
      }),
    ]);

    const prefix = version === 1 ? 'v-' : `v${version}-`;
    const taken = new Set(
      variants.map(({ copyId, assetId }) => `${copyId}:${assetId}`)
    );
    let last = variants
      .filter(({ code }) => code.startsWith(prefix))
      .reduce(
        (max, { code }) => Math.max(max, Number(code.slice(prefix.length))),
        0
      );

    const data: Prisma.AdVariantCreateManyInput[] = [];
    for (const copy of copies) {
      for (const asset of assets) {
        if (taken.has(`${copy.id}:${asset.id}`)) {
          continue;
        }
        last += 1;
        data.push({
          adCampaignId: id,
          version,
          code: `${prefix}${String(last).padStart(2, '0')}`,
          copyId: copy.id,
          assetId: asset.id,
        });
      }
    }

    await tx.adVariant.createMany({ data });
  }

  // The running edit was approved: what waited becomes part of the campaign
  applyPending(id: string) {
    return this._transaction.model.$transaction(async (tx) => {
      const campaign = await tx.adCampaign.findUnique({
        where: { id },
        select: { pendingDailyBudgetCents: true },
      });
      await this._promote(tx, id);
      await tx.adCampaign.update({
        where: { id },
        data: {
          ...(campaign?.pendingDailyBudgetCents != null
            ? { dailyBudgetCents: campaign.pendingDailyBudgetCents }
            : {}),
          pendingDailyBudgetCents: null,
        },
        select: { id: true },
      });
    });
  }

  // The claim (on the snapshot whose limit was checked), what waited, and the
  // variants of the new copies and assets in one transaction. false means
  // somebody changed the campaign first
  approveChanges(
    id: string,
    from: AdCampaignStatus[],
    dailyBudgetCents: number,
    version: number,
    expectedUpdatedAt: Date
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.adCampaign.updateMany({
        where: {
          id,
          status: { in: from },
          deletedAt: null,
          updatedAt: expectedUpdatedAt,
        },
        data: { dailyBudgetCents, pendingDailyBudgetCents: null },
      });
      if (count === 0) {
        return false;
      }

      await this._promote(tx, id);
      await this._variants(tx, id, version);

      return true;
    });
  }

  private async _promote(tx: Prisma.TransactionClient, id: string) {
    await tx.adCopy.updateMany({
      where: { adCampaignId: id, pending: true, deletedAt: null },
      data: { pending: false },
    });
    await tx.adAsset.updateMany({
      where: { adCampaignId: id, pending: true, deletedAt: null },
      data: { pending: false },
    });
  }

  // The edit of a running campaign: toggles, texts, budget, audience, removed
  // pending items and new pending items, all or nothing. Guarded on the status
  // and on the snapshot that was validated: false means somebody changed it
  // first and nothing was written, otherwise the ids of the new rows
  saveRunning(
    id: string,
    userId: string,
    from: AdCampaignStatus[],
    expectedUpdatedAt: Date,
    data: AdRunningInput
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.adCampaign.updateMany({
        where: {
          id,
          status: { in: from },
          deletedAt: null,
          updatedAt: expectedUpdatedAt,
        },
        data: {
          dailyBudgetCents: data.dailyBudgetCents,
          pendingDailyBudgetCents: data.pendingDailyBudgetCents,
          audience: data.audience as unknown as Prisma.InputJsonValue,
        },
      });
      if (count === 0) {
        return false;
      }

      for (const copy of data.copies) {
        await tx.adCopy.updateMany({
          where: { id: copy.id, adCampaignId: id },
          data: { name: copy.name, text: copy.text, enabled: copy.enabled },
        });
      }
      for (const asset of data.assets) {
        await tx.adAsset.updateMany({
          where: { id: asset.id, adCampaignId: id },
          data: { enabled: asset.enabled },
        });
      }

      // only what still waits can be removed
      await tx.adCopy.updateMany({
        where: {
          id: { in: data.removedCopyIds },
          adCampaignId: id,
          pending: true,
        },
        data: { deletedAt: new Date() },
      });
      await tx.adAsset.updateMany({
        where: {
          id: { in: data.removedAssetIds },
          adCampaignId: id,
          pending: true,
        },
        data: { deletedAt: new Date() },
      });

      const { organizationId } = await tx.adCampaign.findUniqueOrThrow({
        where: { id },
        select: { organizationId: true },
      });
      const media = await this.mediaKinds(tx, organizationId, data.newAssets);

      const lastCopy = await tx.adCopy.aggregate({
        where: { adCampaignId: id, deletedAt: null },
        _max: { position: true },
      });
      const copyIds: string[] = [];
      for (const [index, copy] of data.newCopies.entries()) {
        const { id: copyId } = await tx.adCopy.create({
          data: {
            adCampaignId: id,
            position: (lastCopy._max.position ?? -1) + 1 + index,
            name: copy.name,
            text: copy.text,
            enabled: copy.enabled,
            pending: true,
            author: AdAuthor.HUMAN,
            authorId: userId,
          },
          select: { id: true },
        });
        copyIds.push(copyId);
      }

      const lastAsset = await tx.adAsset.aggregate({
        where: { adCampaignId: id, deletedAt: null },
        _max: { position: true },
      });
      const assetIds: string[] = [];
      for (const [index, asset] of data.newAssets.entries()) {
        const position = (lastAsset._max.position ?? -1) + 1 + index;
        const { id: assetId } = await tx.adAsset.create({
          data: {
            adCampaignId: id,
            position,
            mediaId: asset.mediaId,
            kind: media[asset.mediaId],
            label: assetLabel(media[asset.mediaId], position),
            enabled: asset.enabled,
            pending: true,
          },
          select: { id: true },
        });
        assetIds.push(assetId);
      }

      return { copyIds, assetIds };
    });
  }

  // The running edit was discarded: what waited is dropped. With a guard, only
  // while the status is one of guard.from and the campaign is as it was read:
  // false means somebody changed it first and nothing was written
  discardPending(
    id: string,
    guard?: { from: AdCampaignStatus[]; expectedUpdatedAt: Date }
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.adCampaign.updateMany({
        where: {
          id,
          deletedAt: null,
          ...(guard
            ? {
                status: { in: guard.from },
                updatedAt: guard.expectedUpdatedAt,
              }
            : {}),
        },
        data: { pendingDailyBudgetCents: null },
      });
      if (count === 0) {
        return false;
      }

      await tx.adCopy.updateMany({
        where: { adCampaignId: id, pending: true, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      await tx.adAsset.updateMany({
        where: { adCampaignId: id, pending: true, deletedAt: null },
        data: { deletedAt: new Date() },
      });

      return true;
    });
  }

  // Only rows of this campaign are touched
  setToggles(
    id: string,
    copies: { id: string; enabled: boolean }[],
    assets: { id: string; enabled: boolean }[]
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      for (const copy of copies) {
        await tx.adCopy.updateMany({
          where: { id: copy.id, adCampaignId: id },
          data: { enabled: copy.enabled },
        });
      }
      for (const asset of assets) {
        await tx.adAsset.updateMany({
          where: { id: asset.id, adCampaignId: id },
          data: { enabled: asset.enabled },
        });
      }
    });
  }

  // What the APPROVED campaigns of each organization commit per day
  async committedDailyCents(orgIds: string[], excludeId?: string) {
    const committed: Record<string, number> = Object.fromEntries(
      orgIds.map((id) => [id, 0])
    );

    const groups = await this._campaign.model.adCampaign.groupBy({
      by: ['organizationId'],
      where: {
        organizationId: { in: orgIds },
        status: AdCampaignStatus.APPROVED,
        deletedAt: null,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      _sum: { dailyBudgetCents: true },
    });
    for (const group of groups) {
      committed[group.organizationId] = group._sum.dailyBudgetCents ?? 0;
    }

    return committed;
  }

  saveLimits(
    rows: {
      orgId: string;
      limitCents: number | null;
      warnPercent: number;
      currency: AdCurrency;
    }[]
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      for (const row of rows) {
        await tx.organization.update({
          where: { id: row.orgId },
          data: {
            adsMonthlyLimitCents: row.limitCents,
            adsWarnPercent: row.warnPercent,
            adsCurrency: row.currency,
          },
          select: { id: true },
        });
      }
    });
  }

  async hasLiveCampaign(orgId: string) {
    const count = await this._campaign.model.adCampaign.count({
      where: {
        organizationId: orgId,
        status: { in: liveStatuses },
        deletedAt: null,
      },
    });

    return count > 0;
  }

  // The names behind authorId and editedByIds
  userNames(ids: string[]) {
    return this._user.model.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
  }

  orgMedia(orgId: string, ids: string[]) {
    return this._media.model.media.findMany({
      where: { organizationId: orgId, id: { in: ids }, deletedAt: null },
      select: mediaSelect,
    });
  }

  // The kind of each asset comes from its Media row, of this organization
  private async mediaKinds(
    tx: Prisma.TransactionClient,
    orgId: string,
    assets: { mediaId: string }[]
  ) {
    const rows = await tx.media.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        id: { in: assets.map(({ mediaId }) => mediaId) },
      },
      select: { id: true, type: true },
    });
    const kinds = Object.fromEntries(
      rows.map(({ id, type }) => [
        id,
        type.startsWith('video') ? AdAssetKind.VIDEO : AdAssetKind.IMAGE,
      ])
    ) as Record<string, AdAssetKind>;
    if (assets.some(({ mediaId }) => !kinds[mediaId])) {
      throw new Error('Media not found');
    }

    return kinds;
  }
}
