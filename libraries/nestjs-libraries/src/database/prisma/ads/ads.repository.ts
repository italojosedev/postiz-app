import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import {
  AdAccountStatus,
  AdAlertKind,
  AdAssetKind,
  AdAuthor,
  AdCampaignStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
  AdProposalStatus,
  AdSyncStatus,
  Prisma,
  Role,
} from '@prisma/client';
import { randomBytes, randomUUID } from 'crypto';
import { extname } from 'path';
import { PRODUCT_ASSET_SLOTS } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.snapshot';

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
    // an existing copy keeps its author unless the save decided it again
    setAuthor?: boolean;
    // the id a new copy is created with, when a line of the agent draft
    // points at it
    newId?: string;
  }[];
  assets: { id?: string; mediaId: string }[];
};

// The lines the agent writes
export type AdDraftLineKey =
  | 'name'
  | 'objective'
  | 'dailyBudget'
  | 'landingUrl'
  | 'audience'
  | 'platforms'
  | 'copyShort'
  | 'copyLong'
  | 'copyAggressive'
  | 'assets';

// Why a line the agent did not reason about has its value: the screen
// translates the code
export type AdDraftNote =
  | 'BRIEF_URL'
  | 'PRODUCT_URL'
  | 'PLATFORMS_ALL'
  | 'ASSETS_PRODUCT'
  | 'ASSETS_NEWEST'
  | 'BUDGET_MINIMUM'
  | 'BUDGET_LOWERED';

// value: name string, objective AdObjective, dailyBudget cents, landingUrl
// string, audience AdAudience, platforms AdPlatform[], a copy its text (the
// row in copyId), assets mediaId[]. writtenAt (ISO) is when the agent, or the
// person who filled a line it never wrote, wrote it
export interface AdDraftLine {
  key: AdDraftLineKey;
  author: 'AI' | 'HUMAN';
  value: unknown;
  originalAi: unknown;
  rationale: string;
  note: AdDraftNote | null;
  editedById: string | null;
  writtenAt: string;
  copyId?: string;
}

// What the agent read: the "The agent read" chips
export interface AdDraftSources {
  brandVoice: boolean;
  positioning: boolean;
  productId: string | null;
  productName: string | null;
  mediaCount: number | null;
}

// AdCampaign.draftLines. Every run of the agent (a new draft, Try again,
// Draft again) has its own runId and startedAt, and starts at the 1-based
// line from; sources is null until the agent read the Brand Hub
export interface AdDraftState {
  runId: string;
  startedAt: string;
  from: number;
  sources: AdDraftSources | null;
  lines: AdDraftLine[];
}

export type AdDraftFailureReason =
  | 'NO_AUDIENCE'
  | 'NO_LANDING'
  | 'NO_MEDIA'
  | 'LIMIT_FULL'
  | 'TIMEOUT'
  | 'ERROR';

// AdCampaign.draftFailure: line is 1-based, as people see it
export interface AdDraftFailure {
  line: number;
  key: AdDraftLineKey;
  reason: AdDraftFailureReason;
}

// What a save decided about who wrote the lines of an agent draft (Ruling
// B-8), written with the campaign. clearFailure: a person wrote the line the
// agent stopped at
export interface AdDraftProvenance {
  draftLines: AdDraftState;
  editedByIds: string[];
  clearFailure: boolean;
}

// The campaign columns a line of the agent writes
export type AdDraftColumns = Partial<
  Pick<
    AdDraftInput,
    | 'name'
    | 'objective'
    | 'landingUrl'
    | 'platforms'
    | 'audience'
    | 'dailyBudgetCents'
  >
>;

const mediaSelect = {
  id: true,
  name: true,
  path: true,
  thumbnail: true,
} satisfies Prisma.MediaSelect;

// Media.type is not reliable (uploads keep the default), the extension is
export const assetKindOf = (path: string) =>
  ['.mp4', '.mov'].includes(extname(path.split('?')[0]).toLowerCase())
    ? AdAssetKind.VIDEO
    : AdAssetKind.IMAGE;

// A campaign with its organization (and the platforms it has a connected
// account on), people, live copies and assets, variants and deployments, each
// with the state of its account (never the tokens)
const rowInclude = {
  organization: {
    select: {
      id: true,
      name: true,
      adsCurrency: true,
      adAccounts: {
        where: { status: AdAccountStatus.CONNECTED, deletedAt: null as null },
        select: { platform: true, currency: true },
        orderBy: { platform: 'asc' as const },
      },
    },
  },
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
  deployments: {
    select: {
      platform: true,
      dailyBudgetCents: true,
      nativeType: true,
      texts: true,
      interests: true,
      syncStatus: true,
      syncError: true,
      syncedAt: true,
      metricsPulledAt: true,
      adAccount: {
        select: { id: true, name: true, status: true, deletedAt: true },
      },
    },
    orderBy: { platform: 'asc' as const },
  },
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

// A campaign as the sync reads it: the row and its deployments, each with the
// state of its account (never the tokens)
const syncInclude = {
  ...rowInclude,
  deployments: {
    select: {
      id: true,
      platform: true,
      adAccountId: true,
      nativeType: true,
      externalIds: true,
      texts: true,
      interests: true,
      syncStatus: true,
      adAccount: { select: { status: true, deletedAt: true, currency: true } },
    },
  },
} satisfies Prisma.AdCampaignInclude;

export type AdSyncCampaign = Prisma.AdCampaignGetPayload<{
  include: typeof syncInclude;
}>;

// What a sync writes on a deployment
export type AdDeploymentWrite = Partial<{
  nativeType: string;
  externalIds: Prisma.InputJsonValue;
  texts: Prisma.InputJsonValue;
  interests: Prisma.InputJsonValue;
  dailyBudgetCents: number;
  syncStatus: AdSyncStatus;
  syncError: string | null;
  syncedAt: Date;
}>;

const orgLimitSelect = {
  id: true,
  name: true,
  adsCurrency: true,
  adsMonthlyLimitCents: true,
  adsWarnPercent: true,
} satisfies Prisma.OrganizationSelect;

// C6-1: a campaign as an Approvals card reads it: its live copies and assets
// of every version, in order, and its READY proposal
const waitingSelect = {
  id: true,
  status: true,
  name: true,
  objective: true,
  platforms: true,
  createdByAi: true,
  version: true,
  dailyBudgetCents: true,
  pendingDailyBudgetCents: true,
  updatedAt: true,
  organization: { select: { id: true, name: true, adsCurrency: true } },
  copies: {
    where: { deletedAt: null as null },
    orderBy: { position: 'asc' as const },
    select: { version: true, text: true, enabled: true, pending: true },
  },
  assets: {
    where: { deletedAt: null as null },
    orderBy: { position: 'asc' as const },
    select: {
      version: true,
      enabled: true,
      pending: true,
      kind: true,
      media: { select: { path: true, thumbnail: true } },
    },
  },
  proposals: {
    where: { status: AdProposalStatus.READY },
    select: { version: true, dailyBudgetCents: true, updatedAt: true },
  },
} satisfies Prisma.AdCampaignSelect;

export type AdWaitingCampaign = Prisma.AdCampaignGetPayload<{
  select: typeof waitingSelect;
}>;

// The files the media library shows: not deleted, not still being normalized
const readyMedia = (orgId: string) => ({
  organizationId: orgId,
  deletedAt: null as null,
  status: { not: 'processing' },
});

const liveStatuses = [
  AdCampaignStatus.APPROVED,
  AdCampaignStatus.ACTIVE,
  AdCampaignStatus.PAUSED,
  AdCampaignStatus.OFF_LIMIT,
];

// The statuses a campaign runs in on its platforms: its budget is committed
// and it can be paused
export const AD_SPENDING_STATUSES: AdCampaignStatus[] = [
  AdCampaignStatus.APPROVED,
  AdCampaignStatus.ACTIVE,
];

// C5-1: the statuses of a proposal that is still open; a campaign has at most
// one
export const AD_PROPOSAL_OPEN_STATUSES: AdProposalStatus[] = [
  AdProposalStatus.WORKING,
  AdProposalStatus.ON_HOLD,
  AdProposalStatus.STOPPED,
  AdProposalStatus.READY,
];

// C2-9: the statuses a campaign is turned off in on its platforms
const OFF_STATUSES: AdCampaignStatus[] = [
  AdCampaignStatus.PAUSED,
  AdCampaignStatus.OFF_LIMIT,
  AdCampaignStatus.ENDED,
];

export interface AdAlertInput {
  organizationId: string;
  adCampaignId?: string;
  kind: AdAlertKind;
  key: string;
  data: Prisma.InputJsonValue;
}

const newTrackingKey = () => `uc_${randomBytes(3).toString('hex')}`;

// Thrown inside a transaction to roll back what it already wrote
class CampaignChanged extends Error {}

// A tracking key that is already taken aborts the write, so it is tried again
// with a new key
const withTrackingKey = async <T>(
  write: (trackingKey: string) => Promise<T>
) => {
  for (let attempt = 0; ; attempt++) {
    try {
      return await write(newTrackingKey());
    } catch (err) {
      const taken =
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002';
      if (!taken || attempt >= 4) {
        throw err;
      }
    }
  }
};

// The Draft tab shows the drafts the agent is still writing
const withDrafting = (statuses: AdCampaignStatus[]) =>
  statuses.includes(AdCampaignStatus.DRAFT)
    ? [...statuses, AdCampaignStatus.DRAFTING]
    : statuses;

// "Image A", "Video B": the letter comes from the position
export const assetLabel = (kind: AdAssetKind, position: number) =>
  `${kind === AdAssetKind.VIDEO ? 'Video' : 'Image'} ${String.fromCharCode(
    65 + (position % 26)
  )}`;

// Who wrote a copy: a person is its author, a copy of the agent has none
const copyAuthor = (copy: AdDraftInput['copies'][number], userId: string) => ({
  author: copy.author,
  authorId: copy.author === AdAuthor.HUMAN ? userId : null,
  originalAiText: copy.originalAiText,
});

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
    private _brandDna: PrismaRepository<'brandDna'>,
    private _product: PrismaRepository<'product'>,
    private _account: PrismaRepository<'adAccount'>,
    private _deployment: PrismaRepository<'adDeployment'>,
    private _alert: PrismaRepository<'adAlert'>,
    private _proposal: PrismaRepository<'adProposal'>,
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
        select: { organization: { select: orgLimitSelect } },
      });

    return memberships.map(({ organization }) => organization);
  }

  // The limit settings of one organization, whoever asks
  orgLimit(orgId: string) {
    return this._organization.model.organization.findFirst({
      where: { id: orgId, deletedAt: null },
      select: orgLimitSelect,
    });
  }

  // Campaign, copies and assets in one transaction. A tracking key that is
  // already taken aborts the transaction, so the whole write is tried again
  create(orgId: string, userId: string, data: AdDraftInput) {
    return withTrackingKey((trackingKey) =>
      this._transaction.model.$transaction(async (tx) => {
        const media = await this.mediaKinds(tx, orgId, data.assets);
        const { id } = await tx.adCampaign.create({
          data: {
            organizationId: orgId,
            createdById: userId,
            trackingKey,
            ...campaignData(data),
            copies: {
              create: data.copies.map((copy, position) => ({
                position,
                name: copy.name,
                text: copy.text,
                ...copyAuthor(copy, userId),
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
      })
    );
  }

  // An empty campaign the agent drafts from the brief: nobody created it.
  // Its first run starts with it
  createDrafting(orgId: string, brief: string) {
    const draftLines: AdDraftState = {
      runId: randomUUID(),
      startedAt: new Date().toISOString(),
      from: 1,
      sources: null,
      lines: [],
    };

    return withTrackingKey((trackingKey) =>
      this._campaign.model.adCampaign.create({
        data: {
          organizationId: orgId,
          status: AdCampaignStatus.DRAFTING,
          createdByAi: true,
          brief,
          trackingKey,
          audience: { ageMin: null, ageMax: null, interests: [] },
          draftLines: draftLines as unknown as Prisma.InputJsonValue,
        },
        select: { id: true },
      })
    );
  }

  // Rows that are not in the input are soft-deleted, the others are updated by
  // id (an id of another campaign is created new), and positions are renumbered
  // With a guard, the status and organization change in the same transaction,
  // only while the status is one of guard.from (and the campaign is as it was
  // read, when expectedUpdatedAt is given): false means somebody changed it
  // first and nothing was written. The lines of an agent draft and who edited
  // them are written with it
  replaceDraft(
    id: string,
    userId: string,
    data: AdDraftInput,
    guard?: {
      from: AdCampaignStatus[];
      status: AdCampaignStatus;
      organizationId: string;
      expectedUpdatedAt?: Date;
    },
    provenance?: AdDraftProvenance
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const lines = provenance
        ? {
            draftLines:
              provenance.draftLines as unknown as Prisma.InputJsonValue,
            editedByIds: provenance.editedByIds,
            ...(provenance.clearFailure ? { draftFailure: Prisma.DbNull } : {}),
          }
        : {};
      let organizationId: string;
      if (guard) {
        const { count } = await tx.adCampaign.updateMany({
          where: {
            id,
            status: { in: guard.from },
            deletedAt: null,
            ...(guard.expectedUpdatedAt
              ? { updatedAt: guard.expectedUpdatedAt }
              : {}),
          },
          data: {
            ...campaignData(data),
            ...lines,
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
          data: { ...campaignData(data), ...lines },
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
          // an existing copy keeps its author, authorId and originalAiText,
          // unless the save decided them again
          await tx.adCopy.update({
            where: { id: copy.id },
            data: copy.setAuthor
              ? { ...fields, ...copyAuthor(copy, userId) }
              : fields,
            select: { id: true },
          });
        } else {
          await tx.adCopy.create({
            data: {
              ...(copy.newId ? { id: copy.newId } : {}),
              adCampaignId: id,
              ...fields,
              ...copyAuthor(copy, userId),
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
        ...(filter.statuses
          ? { status: { in: withDrafting(filter.statuses) } }
          : {}),
        ...(filter.madeBy ? { createdByAi: filter.madeBy === 'AI' } : {}),
      },
      include: rowInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  // C6-1: the campaigns with something waiting for an admin, in one read:
  // AWAITING_APPROVAL, a READY proposal, or running with changes waiting. A
  // pending row of another version matches too, the caller keeps the ones of
  // the campaign's version
  waitingDecision(orgIds: string[]) {
    return this._campaign.model.adCampaign.findMany({
      where: {
        organizationId: { in: orgIds },
        deletedAt: null,
        OR: [
          { status: AdCampaignStatus.AWAITING_APPROVAL },
          { proposals: { some: { status: AdProposalStatus.READY } } },
          {
            status: { in: liveStatuses },
            OR: [
              { pendingDailyBudgetCents: { not: null } },
              { copies: { some: { pending: true, deletedAt: null } } },
              { assets: { some: { pending: true, deletedAt: null } } },
            ],
          },
        ],
      },
      select: waitingSelect,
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
    // counted once, in the Draft tab
    counts[AdCampaignStatus.DRAFT] += counts[AdCampaignStatus.DRAFTING];
    counts[AdCampaignStatus.DRAFTING] = 0;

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

  // One variant per enabled, non-pending copy x asset of the version that has
  // none yet (C5-2: the rows of another version are never paired). Codes
  // continue the sequence of the version: v-07 after v-06, v2-01 for version 2
  private async _variants(
    tx: Prisma.TransactionClient,
    id: string,
    version: number
  ) {
    const [copies, assets, variants] = await Promise.all([
      tx.adCopy.findMany({
        where: {
          adCampaignId: id,
          version,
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
          version,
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

      await this._promote(tx, id, version);
      await this._variants(tx, id, version);

      return true;
    });
  }

  private async _promote(
    tx: Prisma.TransactionClient,
    id: string,
    version: number
  ) {
    await tx.adCopy.updateMany({
      where: { adCampaignId: id, version, pending: true, deletedAt: null },
      data: { pending: false },
    });
    await tx.adAsset.updateMany({
      where: { adCampaignId: id, version, pending: true, deletedAt: null },
      data: { pending: false },
    });
  }

  // The edit of a running campaign: toggles, texts, budget, audience, removed
  // pending items and new pending items, and the variants of what was switched
  // on, all or nothing. Only the rows of the campaign's version (C5-2): the
  // ones of a proposal are never touched. Guarded on the status
  // and on the snapshot that was validated: false means somebody changed it
  // first and nothing was written, otherwise the ids of the new rows
  saveRunning(
    id: string,
    userId: string,
    from: AdCampaignStatus[],
    expectedUpdatedAt: Date,
    data: AdRunningInput,
    version: number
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
          where: { id: copy.id, adCampaignId: id, version },
          data: { name: copy.name, text: copy.text, enabled: copy.enabled },
        });
      }
      for (const asset of data.assets) {
        await tx.adAsset.updateMany({
          where: { id: asset.id, adCampaignId: id, version },
          data: { enabled: asset.enabled },
        });
      }

      // only what still waits can be removed
      await tx.adCopy.updateMany({
        where: {
          id: { in: data.removedCopyIds },
          adCampaignId: id,
          version,
          pending: true,
        },
        data: { deletedAt: new Date() },
      });
      await tx.adAsset.updateMany({
        where: {
          id: { in: data.removedAssetIds },
          adCampaignId: id,
          version,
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
        where: { adCampaignId: id, version, deletedAt: null },
        _max: { position: true },
      });
      const copyIds: string[] = [];
      for (const [index, copy] of data.newCopies.entries()) {
        const { id: copyId } = await tx.adCopy.create({
          data: {
            adCampaignId: id,
            version,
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
        where: { adCampaignId: id, version, deletedAt: null },
        _max: { position: true },
      });
      const assetIds: string[] = [];
      for (const [index, asset] of data.newAssets.entries()) {
        const position = (lastAsset._max.position ?? -1) + 1 + index;
        const { id: assetId } = await tx.adAsset.create({
          data: {
            adCampaignId: id,
            version,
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

      // a copy or asset switched on that never had variants gets them now
      await this._variants(tx, id, version);

      return { copyIds, assetIds };
    });
  }

  // The running edit was discarded: what waited in the campaign's version is
  // dropped, only while the status is one of guard.from and the campaign is as
  // it was read: false means somebody changed it first and nothing was written
  discardPending(
    id: string,
    guard: { from: AdCampaignStatus[]; expectedUpdatedAt: Date }
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.adCampaign.updateMany({
        where: {
          id,
          deletedAt: null,
          status: { in: guard.from },
          updatedAt: guard.expectedUpdatedAt,
        },
        data: { pendingDailyBudgetCents: null },
      });
      if (count === 0) {
        return false;
      }

      const { version } = await tx.adCampaign.findUniqueOrThrow({
        where: { id },
        select: { version: true },
      });
      await tx.adCopy.updateMany({
        where: { adCampaignId: id, version, pending: true, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      await tx.adAsset.updateMany({
        where: { adCampaignId: id, version, pending: true, deletedAt: null },
        data: { deletedAt: new Date() },
      });

      return true;
    });
  }

  // C5-1: the proposal of the next version while it is open
  openProposal(campaignId: string) {
    return this._proposal.model.adProposal.findFirst({
      where: {
        adCampaignId: campaignId,
        status: { in: AD_PROPOSAL_OPEN_STATUSES },
      },
      select: { id: true, status: true, version: true },
    });
  }

  // C5-10: the open proposal of each campaign, for the campaign view
  async openProposals(campaignIds: string[]) {
    const rows = await this._proposal.model.adProposal.findMany({
      where: {
        adCampaignId: { in: campaignIds },
        status: { in: AD_PROPOSAL_OPEN_STATUSES },
      },
      select: { id: true, adCampaignId: true, status: true, version: true },
    });

    const open: Record<
      string,
      { id: string; status: AdProposalStatus; version: number }
    > = {};
    for (const { adCampaignId, ...proposal } of rows) {
      open[adCampaignId] = proposal;
    }

    return open;
  }

  // C5-10: the open proposal is DISCARDED and the rows it wrote are
  // soft-deleted, in one transaction. false when none was open in one of
  // these statuses (or somebody closed it first). Ending its workflow is the
  // caller's
  discardOpenProposal(
    campaignId: string,
    from: AdProposalStatus[] = AD_PROPOSAL_OPEN_STATUSES
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const proposal = await tx.adProposal.findFirst({
        where: {
          adCampaignId: campaignId,
          status: { in: from },
        },
        select: { id: true, version: true },
      });
      if (!proposal) {
        return false;
      }

      const { count } = await tx.adProposal.updateMany({
        where: { id: proposal.id, status: { in: from } },
        data: { status: AdProposalStatus.DISCARDED },
      });
      if (count === 0) {
        return false;
      }

      await tx.adCopy.updateMany({
        where: {
          adCampaignId: campaignId,
          version: proposal.version,
          deletedAt: null,
        },
        data: { deletedAt: new Date() },
      });
      await tx.adAsset.updateMany({
        where: {
          adCampaignId: campaignId,
          version: proposal.version,
          deletedAt: null,
        },
        data: { deletedAt: new Date() },
      });

      return true;
    });
  }

  // C5-10: the campaign runs the version of its READY proposal (as it was
  // read), in one transaction: the proposal is APPROVED, the PAUSED campaign
  // takes its version and budget and is APPROVED again, started now (so the
  // loss check gives the version its own 48 hours), the rows of the older
  // versions are off and the variants of the version are written. false
  // means somebody changed the proposal or the campaign first, and nothing
  // was written
  async approveProposal(
    campaignId: string,
    proposal: {
      id: string;
      version: number;
      dailyBudgetCents: number;
      updatedAt: Date;
    },
    userId: string
  ) {
    try {
      return await this._transaction.model.$transaction(async (tx) => {
        const now = new Date();
        const { count } = await tx.adProposal.updateMany({
          where: {
            id: proposal.id,
            adCampaignId: campaignId,
            status: AdProposalStatus.READY,
            updatedAt: proposal.updatedAt,
          },
          data: {
            status: AdProposalStatus.APPROVED,
            decidedById: userId,
            decidedAt: now,
          },
        });
        if (count === 0) {
          return false;
        }

        const { count: moved } = await tx.adCampaign.updateMany({
          where: {
            id: campaignId,
            status: AdCampaignStatus.PAUSED,
            version: proposal.version - 1,
            deletedAt: null,
          },
          data: {
            version: proposal.version,
            dailyBudgetCents: proposal.dailyBudgetCents,
            pendingDailyBudgetCents: null,
            status: AdCampaignStatus.APPROVED,
            approvedAt: now,
            approvedById: userId,
            startedAt: now,
          },
        });
        // the proposal stays READY
        if (moved === 0) {
          throw new CampaignChanged();
        }

        const older = {
          adCampaignId: campaignId,
          version: { lt: proposal.version },
        };
        await tx.adCopy.updateMany({ where: older, data: { enabled: false } });
        await tx.adAsset.updateMany({ where: older, data: { enabled: false } });
        await this._variants(tx, campaignId, proposal.version);

        return true;
      });
    } catch (err) {
      if (err instanceof CampaignChanged) {
        return false;
      }
      throw err;
    }
  }

  // What the APPROVED and ACTIVE campaigns of each organization commit per day
  committedDailyCents(orgIds: string[], excludeId?: string) {
    return this._dailyCents(orgIds, AD_SPENDING_STATUSES, excludeId);
  }

  // What the ACTIVE campaigns of each organization spend per day
  activeDailyCents(orgIds: string[]) {
    return this._dailyCents(orgIds, [AdCampaignStatus.ACTIVE]);
  }

  private async _dailyCents(
    orgIds: string[],
    statuses: AdCampaignStatus[],
    excludeId?: string
  ) {
    const daily: Record<string, number> = Object.fromEntries(
      orgIds.map((id) => [id, 0])
    );

    const groups = await this._campaign.model.adCampaign.groupBy({
      by: ['organizationId'],
      where: {
        organizationId: { in: orgIds },
        status: { in: statuses },
        deletedAt: null,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      _sum: { dailyBudgetCents: true },
    });
    for (const group of groups) {
      daily[group.organizationId] = group._sum.dailyBudgetCents ?? 0;
    }

    return daily;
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

  // An account still there, connected or expired, spends in the currency it
  // was connected with
  async hasAdAccount(orgId: string) {
    const count = await this._account.model.adAccount.count({
      where: { organizationId: orgId, deletedAt: null },
    });

    return count > 0;
  }

  // C3-7: the campaign an order or a lead names in utm_campaign, only in this
  // organization
  campaignByTrackingKey(orgId: string, trackingKey: string) {
    return this._campaign.model.adCampaign.findFirst({
      where: { organizationId: orgId, trackingKey, deletedAt: null },
      select: { id: true, variants: { select: { code: true } } },
    });
  }

  // The names of the campaigns an order or a lead was credited to
  campaignNames(ids: string[]) {
    return this._campaign.model.adCampaign.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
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

  // What the agent reads of a campaign it drafts
  draftCampaign(id: string) {
    return this._campaign.model.adCampaign.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        organizationId: true,
        status: true,
        brief: true,
        draftLines: true,
        updatedAt: true,
        organization: { select: { adsCurrency: true } },
        copies: {
          where: { deletedAt: null },
          orderBy: { position: 'asc' },
          select: { id: true, text: true, author: true },
        },
      },
    });
  }

  // What the agent reads of the Brand Hub: which texts exist (the brand
  // context has the texts), the audience and the Active Products
  async draftSources(orgId: string) {
    const [brandDna, products] = await Promise.all([
      this._brandDna.model.brandDna.findUnique({
        where: { organizationId: orgId },
        select: {
          brandVoiceMd: true,
          positioningMd: true,
          audienceAgeMin: true,
          audienceAgeMax: true,
          audienceInterests: true,
        },
      }),
      this._product.model.product.findMany({
        where: { organizationId: orgId, active: true, deletedAt: null },
        select: {
          id: true,
          name: true,
          valuePropositionMd: true,
          landingUrl: true,
          files: {
            where: {
              organizationId: orgId,
              slot: { in: PRODUCT_ASSET_SLOTS },
              publicUrl: { not: null },
            },
            select: { publicUrl: true },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);

    return {
      brandVoice: !!brandDna?.brandVoiceMd?.trim(),
      positioning: !!brandDna?.positioningMd?.trim(),
      audience: {
        ageMin: brandDna?.audienceAgeMin ?? null,
        ageMax: brandDna?.audienceAgeMax ?? null,
        interests: brandDna?.audienceInterests ?? [],
      },
      products,
    };
  }

  // The Media rows behind these addresses (the files of a Product)
  mediaByPaths(orgId: string, paths: string[]) {
    return this._media.model.media.findMany({
      where: { ...readyMedia(orgId), path: { in: paths } },
      select: { id: true, path: true },
    });
  }

  newestMedia(orgId: string, take: number) {
    return this._media.model.media.findMany({
      where: readyMedia(orgId),
      orderBy: { createdAt: 'desc' },
      take,
      select: { id: true, path: true },
    });
  }

  // One line of the agent: the line in draftLines (in place of the one with
  // the same key), its columns, and the copy or the assets it wrote, in one
  // transaction. Only while the campaign is DRAFTING in the run that wrote
  // it, as it was read, and the line (or its copy) is not written by a
  // person: false means nothing was written
  writeDraftLine(
    id: string,
    runId: string | undefined,
    line: AdDraftLine,
    columns: AdDraftColumns,
    rows: { copy?: { name: string; text: string }; mediaIds?: string[] } = {}
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const campaign = await tx.adCampaign.findFirst({
        where: { id, status: AdCampaignStatus.DRAFTING, deletedAt: null },
        select: { organizationId: true, updatedAt: true, draftLines: true },
      });
      const state = campaign?.draftLines as unknown as AdDraftState | null;
      if (!campaign || !state || state.runId !== runId) {
        return false;
      }

      // a person may have written the line since the agent read it (a run
      // that was ended can still have a call in flight)
      const stored = state.lines.find(({ key }) => key === line.key);
      const copy =
        rows.copy && line.copyId
          ? await tx.adCopy.findFirst({
              where: { id: line.copyId, adCampaignId: id, deletedAt: null },
              select: { id: true, author: true },
            })
          : null;
      if (stored?.author === 'HUMAN' || copy?.author === AdAuthor.HUMAN) {
        return false;
      }

      // the AI copy of this line is rewritten, a missing one gets a new row
      const entry = rows.copy
        ? { ...line, copyId: copy?.id ?? randomUUID() }
        : line;
      const lines = state.lines.some(({ key }) => key === line.key)
        ? state.lines.map((item) => (item.key === line.key ? entry : item))
        : [...state.lines, entry];
      const draftLines: AdDraftState = {
        ...state,
        sources:
          rows.mediaIds && state.sources
            ? { ...state.sources, mediaCount: rows.mediaIds.length }
            : state.sources,
        lines,
      };

      const { count } = await tx.adCampaign.updateMany({
        where: {
          id,
          status: AdCampaignStatus.DRAFTING,
          deletedAt: null,
          updatedAt: campaign.updatedAt,
        },
        data: {
          ...columns,
          audience: columns.audience as unknown as Prisma.InputJsonValue,
          draftLines: draftLines as unknown as Prisma.InputJsonValue,
        },
      });
      if (count === 0) {
        return false;
      }

      if (rows.copy) {
        const fields = {
          name: rows.copy.name,
          text: rows.copy.text,
          originalAiText: rows.copy.text,
        };
        if (copy) {
          await tx.adCopy.update({
            where: { id: copy.id },
            data: fields,
            select: { id: true },
          });
        } else {
          const last = await tx.adCopy.aggregate({
            where: { adCampaignId: id, deletedAt: null },
            _max: { position: true },
          });
          await tx.adCopy.create({
            data: {
              id: entry.copyId,
              adCampaignId: id,
              position: (last._max.position ?? -1) + 1,
              ...fields,
              author: AdAuthor.AI,
            },
            select: { id: true },
          });
        }
      }

      // the assets line picks all the files: they replace the ones there
      if (rows.mediaIds) {
        const assets = rows.mediaIds.map((mediaId) => ({ mediaId }));
        const media = await this.mediaKinds(
          tx,
          campaign.organizationId,
          assets
        );
        await tx.adAsset.updateMany({
          where: { adCampaignId: id, deletedAt: null },
          data: { deletedAt: new Date() },
        });
        for (const [position, { mediaId }] of assets.entries()) {
          await tx.adAsset.create({
            data: {
              adCampaignId: id,
              position,
              mediaId,
              kind: media[mediaId],
              label: assetLabel(media[mediaId], position),
            },
            select: { id: true },
          });
        }
      }

      return true;
    });
  }

  // The failure of a line, only while the campaign is DRAFTING in the run
  // that failed: a run that was ended cannot fail the next one. false means
  // nothing was written
  failDraft(id: string, runId: string | undefined, failure: AdDraftFailure) {
    return this._transaction.model.$transaction(async (tx) => {
      const campaign = await tx.adCampaign.findFirst({
        where: { id, status: AdCampaignStatus.DRAFTING, deletedAt: null },
        select: { updatedAt: true, draftLines: true },
      });
      const state = campaign?.draftLines as unknown as AdDraftState | null;
      if (!campaign || state?.runId !== runId) {
        return false;
      }

      const { count } = await tx.adCampaign.updateMany({
        where: {
          id,
          status: AdCampaignStatus.DRAFTING,
          deletedAt: null,
          updatedAt: campaign.updatedAt,
        },
        data: {
          status: AdCampaignStatus.DRAFT,
          draftFailure: failure as unknown as Prisma.InputJsonValue,
        },
      });

      return count > 0;
    });
  }

  // The ad accounts a campaign of this organization can run on, with the
  // currency each one spends in
  connectedAccounts(orgId: string) {
    return this._account.model.adAccount.findMany({
      where: {
        organizationId: orgId,
        status: AdAccountStatus.CONNECTED,
        deletedAt: null,
      },
      select: { id: true, platform: true, currency: true },
    });
  }

  // One deployment per platform: a Start again points it at the account and
  // budget of now and waits for the sync. What the platform has stays, unless
  // the deployment moves to another account: the ids of one account are never
  // sent with another
  deploy(
    id: string,
    rows: {
      platform: AdPlatform;
      adAccountId: string;
      dailyBudgetCents: number;
    }[]
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      for (const row of rows) {
        const current = await tx.adDeployment.findUnique({
          where: {
            adCampaignId_platform: { adCampaignId: id, platform: row.platform },
          },
          select: { adAccountId: true },
        });
        const data = {
          adAccountId: row.adAccountId,
          dailyBudgetCents: row.dailyBudgetCents,
          syncStatus: AdSyncStatus.PENDING,
          syncError: null as string | null,
          ...(current && current.adAccountId !== row.adAccountId
            ? {
                nativeType: '',
                externalIds: {},
                texts: [],
                interests: [],
                syncedAt: null,
              }
            : {}),
        };
        await tx.adDeployment.upsert({
          where: {
            adCampaignId_platform: { adCampaignId: id, platform: row.platform },
          },
          create: { adCampaignId: id, platform: row.platform, ...data },
          update: data,
          select: { id: true },
        });
      }
    });
  }

  // Where a campaign was started, null for a campaign that does not exist
  deploymentPlatforms(id: string) {
    return this._campaign.model.adCampaign.findFirst({
      where: { id },
      select: {
        organizationId: true,
        deployments: {
          select: { platform: true },
          orderBy: { platform: 'asc' },
        },
      },
    });
  }

  // Resume, guarded like transition: the campaign is APPROVED again and its
  // deployments wait for the sync, so it is ACTIVE only once a platform runs
  // it again. false means somebody changed it first
  resume(id: string, from: AdCampaignStatus[], expectedUpdatedAt: Date) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.adCampaign.updateMany({
        where: {
          id,
          status: { in: from },
          deletedAt: null,
          updatedAt: expectedUpdatedAt,
        },
        data: { status: AdCampaignStatus.APPROVED },
      });
      if (count === 0) {
        return false;
      }

      await tx.adDeployment.updateMany({
        where: { adCampaignId: id },
        data: { syncStatus: AdSyncStatus.PENDING, syncError: null },
      });

      return true;
    });
  }

  // Pause and End, guarded like transition: the deployments wait for the sync
  // that turns them off, so none reads as running meanwhile. false means
  // somebody changed it first
  turnOff(
    id: string,
    from: AdCampaignStatus[],
    data: Prisma.AdCampaignUncheckedUpdateManyInput
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.adCampaign.updateMany({
        where: { id, status: { in: from }, deletedAt: null },
        data,
      });
      if (count === 0) {
        return false;
      }

      await tx.adDeployment.updateMany({
        where: { adCampaignId: id },
        data: { syncStatus: AdSyncStatus.PENDING, syncError: null },
      });

      return true;
    });
  }

  // The deployments left waiting for a sync that could not be asked for:
  // FAILED, so Start shows again. Only these platforms when given
  failPending(id: string, platforms?: AdPlatform[]) {
    return this._deployment.model.adDeployment.updateMany({
      where: {
        adCampaignId: id,
        syncStatus: AdSyncStatus.PENDING,
        ...(platforms ? { platform: { in: platforms } } : {}),
      },
      data: { syncStatus: AdSyncStatus.FAILED, syncError: 'ERROR' },
    });
  }

  // Not filtered on deletedAt: a campaign removed while it runs still has to
  // be turned off
  syncCampaign(id: string) {
    return this._campaign.model.adCampaign.findFirst({
      where: { id },
      include: syncInclude,
    });
  }

  updateDeployment(id: string, data: AdDeploymentWrite) {
    return this._deployment.model.adDeployment.updateMany({
      where: { id },
      data,
    });
  }

  // The deployments on one ad account, with their campaign
  accountDeployments(accountId: string) {
    return this._deployment.model.adDeployment.findMany({
      where: { adAccountId: accountId },
      orderBy: { createdAt: 'asc' },
      select: {
        platform: true,
        adCampaign: { select: { id: true, name: true, status: true } },
      },
    });
  }

  // Of these campaigns, the ones that still run on another account: synced
  // on one that is connected
  async syncedElsewhere(campaignIds: string[], accountId: string) {
    const rows = await this._deployment.model.adDeployment.findMany({
      where: {
        adCampaignId: { in: campaignIds },
        adAccountId: { not: accountId },
        syncStatus: AdSyncStatus.SYNCED,
        adAccount: { deletedAt: null, status: AdAccountStatus.CONNECTED },
      },
      select: { adCampaignId: true },
    });

    return new Set(rows.map(({ adCampaignId }) => adCampaignId));
  }

  // C2-10: the deployments the hourly pull reads, of a campaign that has not
  // ended or ended since endedSince, on an account that is still connected
  async metricsTargets(endedSince: Date) {
    const rows = await this._deployment.model.adDeployment.findMany({
      where: {
        adCampaign: {
          deletedAt: null,
          OR: [
            { status: { not: AdCampaignStatus.ENDED } },
            { endedAt: { gte: endedSince } },
          ],
        },
        adAccount: { deletedAt: null, status: AdAccountStatus.CONNECTED },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });

    return rows.map(({ id }) => id);
  }

  // One deployment as the hourly pull reads it, with the state of its
  // account (never the tokens)
  metricsDeployment(id: string) {
    return this._deployment.model.adDeployment.findFirst({
      where: { id },
      select: {
        id: true,
        adCampaignId: true,
        adAccountId: true,
        platform: true,
        nativeType: true,
        externalIds: true,
        texts: true,
        interests: true,
        adCampaign: { select: { organizationId: true } },
        adAccount: { select: { status: true, deletedAt: true } },
      },
    });
  }

  // C2-4: every ACTIVE campaign and every APPROVED one that was started goes
  // OFF_LIMIT, and its deployments wait for the sync that turns them off.
  // The ids of the campaigns cut
  cutForLimit(orgId: string, at: Date) {
    return this._transaction.model.$transaction(async (tx) => {
      await tx.adCampaign.updateMany({
        where: {
          organizationId: orgId,
          deletedAt: null,
          OR: [
            { status: AdCampaignStatus.ACTIVE },
            {
              status: AdCampaignStatus.APPROVED,
              deployments: { some: {} },
            },
          ],
        },
        data: { status: AdCampaignStatus.OFF_LIMIT, offLimitAt: at },
      });
      const cut = await tx.adCampaign.findMany({
        where: {
          organizationId: orgId,
          status: AdCampaignStatus.OFF_LIMIT,
          offLimitAt: at,
          deletedAt: null,
        },
        select: { id: true },
      });
      const ids = cut.map(({ id }) => id);
      await tx.adDeployment.updateMany({
        where: { adCampaignId: { in: ids } },
        data: { syncStatus: AdSyncStatus.PENDING, syncError: null },
      });

      return ids;
    });
  }

  // The OFF_LIMIT campaigns of an organization, the oldest started first
  offLimit(orgId: string) {
    return this._campaign.model.adCampaign.findMany({
      where: {
        organizationId: orgId,
        status: AdCampaignStatus.OFF_LIMIT,
        deletedAt: null,
      },
      orderBy: [{ startedAt: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        dailyBudgetCents: true,
        startedAt: true,
        offLimitAt: true,
      },
    });
  }

  // C2-6: back like a Resume, APPROVED with its deployments waiting for the
  // sync. false means somebody changed it first
  release(id: string) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.adCampaign.updateMany({
        where: { id, status: AdCampaignStatus.OFF_LIMIT, deletedAt: null },
        data: { status: AdCampaignStatus.APPROVED, offLimitAt: null },
      });
      if (count === 0) {
        return false;
      }

      await tx.adDeployment.updateMany({
        where: { adCampaignId: id },
        data: { syncStatus: AdSyncStatus.PENDING, syncError: null },
      });

      return true;
    });
  }

  // C2-8: an alert is written once, its key says when. false when it was
  // already there
  async saveAlert(alert: AdAlertInput) {
    try {
      await this._alert.model.adAlert.create({
        data: {
          organizationId: alert.organizationId,
          adCampaignId: alert.adCampaignId,
          kind: alert.kind,
          key: alert.key,
          data: alert.data,
        },
        select: { id: true },
      });

      return true;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return false;
      }
      throw err;
    }
  }

  // The newest LIMIT_REACHED alert of each organization since a date
  async reachedAlerts(orgIds: string[], since: Date) {
    const rows = await this._alert.model.adAlert.findMany({
      where: {
        organizationId: { in: orgIds },
        kind: AdAlertKind.LIMIT_REACHED,
        createdAt: { gte: since },
      },
      orderBy: { createdAt: 'desc' },
      select: { organizationId: true, createdAt: true, data: true },
    });
    const newest: Record<string, (typeof rows)[number]> = {};
    for (const row of rows) {
      if (!newest[row.organizationId]) {
        newest[row.organizationId] = row;
      }
    }

    return newest;
  }

  // The newest LOSING_MONEY alert of each campaign
  async losingMoneyAlerts(campaignIds: string[]) {
    const rows = await this._alert.model.adAlert.findMany({
      where: {
        adCampaignId: { in: campaignIds },
        kind: AdAlertKind.LOSING_MONEY,
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        adCampaignId: true,
        createdAt: true,
        data: true,
        choice: true,
        choiceAt: true,
      },
    });
    const newest: Record<string, (typeof rows)[number]> = {};
    for (const row of rows) {
      if (!newest[row.adCampaignId!]) {
        newest[row.adCampaignId!] = row;
      }
    }

    return newest;
  }

  // C3-12: a choice is written once. false when somebody chose first
  async chooseAlert(id: string, choice: string, userId: string) {
    const { count } = await this._alert.model.adAlert.updateMany({
      where: { id, choice: null },
      data: { choice, choiceById: userId, choiceAt: new Date() },
    });

    return count > 0;
  }

  // C4-7: what a button of a Telegram alert needs, with the name of whoever
  // chose about it (null when nobody did, or the system closed it)
  async alertForButton(id: string) {
    const alert = await this._alert.model.adAlert.findUnique({
      where: { id },
      select: {
        id: true,
        kind: true,
        adCampaignId: true,
        data: true,
        choice: true,
        choiceById: true,
      },
    });
    if (!alert) {
      return null;
    }

    const { choiceById, ...rest } = alert;
    const chooser = choiceById
      ? await this._user.model.user.findUnique({
          where: { id: choiceById },
          select: { name: true },
        })
      : null;

    return { ...rest, chooser };
  }

  // C4-9: the LOSING_MONEY alerts of an organization nobody chose about yet,
  // with the status of their campaign (null once it was deleted)
  async openLosingMoney(orgId: string) {
    const alerts = await this._alert.model.adAlert.findMany({
      where: {
        organizationId: orgId,
        kind: AdAlertKind.LOSING_MONEY,
        choice: null,
      },
      select: { id: true, adCampaignId: true },
    });
    const campaigns = await this._campaign.model.adCampaign.findMany({
      where: {
        id: { in: alerts.map(({ adCampaignId }) => adCampaignId!) },
        deletedAt: null,
      },
      select: { id: true, status: true },
    });
    const statuses = new Map(campaigns.map(({ id, status }) => [id, status]));

    return alerts.map(({ id, adCampaignId }) => ({
      id,
      adCampaignId: adCampaignId!,
      campaignStatus: statuses.get(adCampaignId!) ?? null,
    }));
  }

  // C4-9: an open alert takes the numbers of the last check. false once
  // somebody chose about it
  async refreshAlert(id: string, data: Prisma.InputJsonValue) {
    const { count } = await this._alert.model.adAlert.updateMany({
      where: { id, choice: null },
      data: { data },
    });

    return count > 0;
  }

  // C4-9: the system closes an open alert, with nobody as the chooser.
  // false once somebody chose about it
  async closeAlert(id: string, choice: 'RECOVERED' | 'OFF') {
    const { count } = await this._alert.model.adAlert.updateMany({
      where: { id, choice: null },
      data: { choice, choiceById: null, choiceAt: new Date() },
    });

    return count > 0;
  }

  // C4-5: the alerts still to send, created since a date and not chosen or
  // closed, oldest first, with what their message names (C4-6). An alert of
  // a deleted organization is left out
  async undeliveredAlerts(since: Date) {
    const alerts = await this._alert.model.adAlert.findMany({
      where: { deliveredAt: null, choice: null, createdAt: { gte: since } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        organizationId: true,
        adCampaignId: true,
        kind: true,
        data: true,
        createdAt: true,
      },
    });
    const orgs = await this._organization.model.organization.findMany({
      where: {
        id: { in: [...new Set(alerts.map((a) => a.organizationId))] },
        deletedAt: null,
      },
      select: { id: true, name: true, adsCurrency: true },
    });
    const campaigns = await this._campaign.model.adCampaign.findMany({
      where: {
        id: {
          in: alerts.flatMap(({ adCampaignId }) =>
            adCampaignId ? [adCampaignId] : []
          ),
        },
      },
      select: {
        id: true,
        name: true,
        version: true,
        createdByAi: true,
        createdBy: { select: { name: true } },
        deployments: {
          select: { platform: true },
          orderBy: { platform: 'asc' },
        },
      },
    });
    const orgById = new Map(
      orgs.map(({ id, name, adsCurrency }) => [id, { name, adsCurrency }])
    );
    const campaignById = new Map(
      campaigns.map((campaign) => [
        campaign.id,
        {
          name: campaign.name,
          version: campaign.version,
          createdByAi: campaign.createdByAi,
          creatorName: campaign.createdBy?.name ?? null,
          platforms: campaign.deployments.map(({ platform }) => platform),
        },
      ])
    );

    return alerts.flatMap((alert) => {
      const organization = orgById.get(alert.organizationId);
      if (!organization) {
        return [];
      }

      return [
        {
          ...alert,
          organization,
          campaign: alert.adCampaignId
            ? campaignById.get(alert.adCampaignId) ?? null
            : null,
        },
      ];
    });
  }

  // C4-5: an alert is sent by whoever marks it first. false when it was
  // already sent, or chosen meanwhile
  async claimAlert(id: string) {
    const { count } = await this._alert.model.adAlert.updateMany({
      where: { id, deliveredAt: null, choice: null },
      data: { deliveredAt: new Date() },
    });

    return count > 0;
  }

  // C4-5: alerts never sent by a date are marked without sending, so a
  // deploy never floods the chats. The number marked
  async staleAlerts(before: Date) {
    const { count } = await this._alert.model.adAlert.updateMany({
      where: { deliveredAt: null, createdAt: { lt: before } },
      data: { deliveredAt: new Date() },
    });

    return count;
  }

  // C4-3: the admins of an organization who linked a Telegram chat, by the
  // rule of adminOrgs
  async linkedAdmins(orgId: string) {
    const memberships =
      await this._userOrganization.model.userOrganization.findMany({
        where: {
          organizationId: orgId,
          disabled: false,
          role: { in: [Role.ADMIN, Role.SUPERADMIN] },
          organization: { deletedAt: null },
          user: { adTelegramLink: { is: { chatId: { not: null } } } },
        },
        select: {
          userId: true,
          user: { select: { adTelegramLink: { select: { chatId: true } } } },
        },
      });

    return memberships.flatMap(({ userId, user }) =>
      user.adTelegramLink?.chatId
        ? [{ userId, chatId: user.adTelegramLink.chatId }]
        : []
    );
  }

  // C3-11: the organizations the hourly loss check reads: an ACTIVE Sales
  // campaign and a connected sales source, or an open LOSING_MONEY alert
  // the check still has to close (C4-9)
  async salesOrgs() {
    const open = await this._alert.model.adAlert.findMany({
      where: { kind: AdAlertKind.LOSING_MONEY, choice: null },
      distinct: ['organizationId'],
      select: { organizationId: true },
    });
    const rows = await this._organization.model.organization.findMany({
      where: {
        deletedAt: null,
        OR: [
          {
            adCampaigns: {
              some: {
                deletedAt: null,
                status: AdCampaignStatus.ACTIVE,
                objective: AdObjective.SALES,
              },
            },
            adSalesSources: { some: { deletedAt: null } },
          },
          { id: { in: open.map(({ organizationId }) => organizationId) } },
        ],
      },
      select: { id: true },
    });

    return rows.map(({ id }) => id);
  }

  // C3-11: the ACTIVE Sales campaigns of an organization started by a date
  salesCampaigns(orgId: string, startedBy: Date) {
    return this._campaign.model.adCampaign.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        status: AdCampaignStatus.ACTIVE,
        objective: AdObjective.SALES,
        startedAt: { lte: startedBy },
      },
      orderBy: { startedAt: 'asc' },
      select: { id: true, organization: { select: { adsCurrency: true } } },
    });
  }

  // The organizations the hourly limit check reads: a limit and a campaign
  // that was started, or a campaign off for the limit
  async limitOrgs() {
    const rows = await this._organization.model.organization.findMany({
      where: {
        deletedAt: null,
        OR: [
          {
            adsMonthlyLimitCents: { not: null },
            adCampaigns: {
              some: { deletedAt: null, deployments: { some: {} } },
            },
          },
          {
            adCampaigns: {
              some: { deletedAt: null, status: AdCampaignStatus.OFF_LIMIT },
            },
          },
        ],
      },
      select: { id: true },
    });

    return rows.map(({ id }) => id);
  }

  // C2-9: the campaigns whose sync is asked for again, on accounts that are
  // still connected: one that should be off with a FAILED deployment, or any
  // with a deployment PENDING since before pendingBefore. The deployment's own
  // updatedAt moves with every hourly pull, so the wait is counted from the
  // campaign's last change, the one that asked for the sync. An ended
  // campaign only until endedSince
  async toReconcile(pendingBefore: Date, endedSince: Date) {
    const connected: Prisma.AdDeploymentWhereInput = {
      adAccount: { deletedAt: null, status: AdAccountStatus.CONNECTED },
    };
    const rows = await this._campaign.model.adCampaign.findMany({
      where: {
        AND: [
          {
            OR: [
              { status: { not: AdCampaignStatus.ENDED } },
              { endedAt: { gte: endedSince } },
            ],
          },
          {
            OR: [
              {
                status: { in: OFF_STATUSES },
                deployments: {
                  some: { syncStatus: AdSyncStatus.FAILED, ...connected },
                },
              },
              {
                updatedAt: { lt: pendingBefore },
                deployments: {
                  some: { syncStatus: AdSyncStatus.PENDING, ...connected },
                },
              },
            ],
          },
        ],
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });

    return rows.map(({ id }) => id);
  }

  // The FAILED deployments of the OFF_LIMIT campaigns of an organization:
  // the platform may still run them
  async failedWhileOff(orgId: string) {
    const rows = await this._deployment.model.adDeployment.findMany({
      where: {
        syncStatus: AdSyncStatus.FAILED,
        adCampaign: {
          organizationId: orgId,
          status: AdCampaignStatus.OFF_LIMIT,
          deletedAt: null,
          offLimitAt: { not: null },
        },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        adCampaignId: true,
        platform: true,
        adCampaign: { select: { offLimitAt: true } },
      },
    });

    return rows.map(({ id, adCampaignId, platform, adCampaign }) => ({
      deploymentId: id,
      campaignId: adCampaignId,
      platform,
      offLimitAt: adCampaign.offLimitAt!,
    }));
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
      select: { id: true, path: true },
    });
    const kinds = Object.fromEntries(
      rows.map(({ id, path }) => [id, assetKindOf(path)])
    ) as Record<string, AdAssetKind>;
    if (assets.some(({ mediaId }) => !kinds[mediaId])) {
      throw new Error('Media not found');
    }

    return kinds;
  }
}
