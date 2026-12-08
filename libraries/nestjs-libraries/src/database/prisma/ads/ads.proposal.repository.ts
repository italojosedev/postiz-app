import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { AdAuthor, AdPlatform, AdProposalStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  AD_PROPOSAL_OPEN_STATUSES,
  assetKindOf,
  assetLabel,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AdSyncErrorReason } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

// C5-4: the steps of a proposal, set at start and never reordered
export type AdProposalStepKey = 'OFF' | 'READ' | 'COPIES' | 'CUT' | 'LIMITS';

// AdProposal.steps. at (ISO) is when the step last changed; params are what
// its line on screen says (nativeType, reason, tries, written, total, over)
export interface AdProposalStep {
  key: AdProposalStepKey;
  platform: AdPlatform | null;
  state: 'NEXT' | 'RUNNING' | 'DONE' | 'FAILED' | 'SKIPPED';
  at: string | null;
  tries: number;
  params: Record<string, string | number>;
}

export type AdProposalFailReason =
  | AdSyncErrorReason
  | 'WORKER_OFFLINE'
  | 'WORKER_FAILED'
  | 'TIMEOUT'
  | 'UNAVAILABLE';

// AdProposal.failure: step is 1-based, as people see it
export interface AdProposalFailure {
  step: number;
  key: AdProposalStepKey;
  platform: AdPlatform | null;
  reason: AdProposalFailReason;
  at: string;
}

// C5-7, AdProposal.parts: what each row of the proposed version comes from.
// id is the row of the proposed version, fromId the row of the version it
// replaces (null for a new one)
export interface AdProposalPart {
  kind: 'COPY' | 'ASSET';
  id: string;
  fromId: string | null;
  replaces: boolean;
}

// C5-8, AdProposal.cut: the video the local render worker cuts
export interface AdProposalCut {
  fromAssetId: string;
  label: string;
  seconds: number;
  replaces: string | null;
  state: 'WAITING' | 'DONE' | 'FAILED';
  requestedAt: string;
  mediaId: string | null;
  tries: number;
}

// C5-5, AdProposal.results: the whole run of the version it replaces, from
// and to ISO; money in minor units of the organization currency
export interface AdProposalResults {
  from: string;
  to: string;
  days: number;
  variants: number;
  platforms: number;
  spentCents: number;
  revenueCents: number;
  purchases: number;
  roas: number | null;
}

// C5-5, AdProposal.findings: what the agent read
export interface AdProposalFinding {
  title: string;
  body: string;
  evidence: string;
}

// C5-5, AdProposal.plan: what the agent decided, as the server allowed it:
// one entry per row of the version it replaces (fromId), in its order.
// dailyBudget is in major units
export interface AdProposalPlan {
  copies: {
    fromId: string;
    name: string;
    action: 'KEEP' | 'REWRITE' | 'REPLACE';
    newName: string | null;
    reason: string;
  }[];
  assets: { fromId: string; label: string; action: 'KEEP' | 'DROP' }[];
  cut: { from: string; seconds: number; replaces: string | null } | null;
  dailyBudget: number | null;
  rationale: string;
}

// What a new proposal starts with
export interface AdProposalInput {
  organizationId: string;
  adCampaignId: string;
  version: number;
  runId: string;
  steps: AdProposalStep[];
  dailyBudgetCents: number;
  agentDailyBudgetCents: number | null;
  startedById: string | null;
}

// A copy of the proposed version and the part it is
export interface AdProposalCopyInput {
  name: string;
  text: string;
  author: AdAuthor;
  authorId: string | null;
  originalAiText: string | null;
  fromId: string | null;
  replaces: boolean;
}

// An asset of the proposed version and the part it is. A kept one (fromId and
// not replaces) keeps the label and position of its row; any other comes
// after every asset of the campaign
export interface AdProposalAssetInput {
  mediaId: string;
  fromId: string | null;
  replaces: boolean;
}

// C5-10: what an edit of a READY proposal writes. copies are the rows of the
// proposed version it keeps (setAuthor: the save decided who wrote it again,
// like AdDraftInput); new copies are the editor's; a new asset comes after
// every asset of the campaign. parts and editedByIds replace the stored ones
export interface AdProposalEdit {
  dailyBudgetCents: number;
  editedByIds: string[];
  parts: AdProposalPart[];
  copies: {
    id: string;
    name: string;
    text: string;
    author: AdAuthor;
    authorId: string | null;
    setAuthor: boolean;
  }[];
  newCopies: { id: string; name: string; text: string; authorId: string }[];
  newAssets: { id: string; mediaId: string }[];
  removedCopyIds: string[];
  removedAssetIds: string[];
}

// The JSON columns are read as stored: cast them to the types above
const proposalSelect = {
  id: true,
  organizationId: true,
  adCampaignId: true,
  version: true,
  status: true,
  runId: true,
  steps: true,
  failure: true,
  results: true,
  findings: true,
  plan: true,
  parts: true,
  cut: true,
  note: true,
  dailyBudgetCents: true,
  agentDailyBudgetCents: true,
  startedById: true,
  editedByIds: true,
  decidedById: true,
  decidedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AdProposalSelect;

export type AdProposalRow = Prisma.AdProposalGetPayload<{
  select: typeof proposalSelect;
}>;

@Injectable()
export class AdsProposalRepository {
  constructor(
    private _proposal: PrismaRepository<'adProposal'>,
    private _asset: PrismaRepository<'adAsset'>,
    private _transaction: PrismaTransaction,
    private _copy: PrismaRepository<'adCopy'>
  ) {}

  // null when the campaign already has an open proposal
  create(data: AdProposalInput) {
    return this._transaction.model.$transaction(async (tx) => {
      const open = await tx.adProposal.findFirst({
        where: {
          adCampaignId: data.adCampaignId,
          status: { in: AD_PROPOSAL_OPEN_STATUSES },
        },
        select: { id: true },
      });
      if (open) {
        return null;
      }

      return tx.adProposal.create({
        data: {
          ...data,
          steps: data.steps as unknown as Prisma.InputJsonValue,
        },
        select: proposalSelect,
      });
    });
  }

  open(campaignId: string) {
    return this._proposal.model.adProposal.findFirst({
      where: {
        adCampaignId: campaignId,
        status: { in: AD_PROPOSAL_OPEN_STATUSES },
      },
      select: proposalSelect,
    });
  }

  byId(id: string) {
    return this._proposal.model.adProposal.findUnique({
      where: { id },
      select: proposalSelect,
    });
  }

  // Conditional on the current status: false means somebody changed it first
  async transition(
    id: string,
    from: AdProposalStatus[],
    data: Prisma.AdProposalUncheckedUpdateManyInput
  ) {
    const { count } = await this._proposal.model.adProposal.updateMany({
      where: { id, status: { in: from } },
      data,
    });

    return count > 0;
  }

  // One step in place of the one at index (0-based), only while the proposal
  // is WORKING in this run and as it was read: false means nothing was written
  saveStep(id: string, runId: string, index: number, step: AdProposalStep) {
    return this._transaction.model.$transaction(async (tx) => {
      const proposal = await tx.adProposal.findFirst({
        where: { id, runId, status: AdProposalStatus.WORKING },
        select: { steps: true, updatedAt: true },
      });
      const steps = proposal?.steps as unknown as AdProposalStep[] | undefined;
      if (!proposal || !steps?.[index]) {
        return false;
      }

      const { count } = await tx.adProposal.updateMany({
        where: {
          id,
          runId,
          status: AdProposalStatus.WORKING,
          updatedAt: proposal.updatedAt,
        },
        data: {
          steps: steps.map((item, at) =>
            at === index ? step : item
          ) as unknown as Prisma.InputJsonValue,
        },
      });

      return count > 0;
    });
  }

  // Only while the proposal is WORKING in this run: false means nothing was
  // written
  async update(
    id: string,
    runId: string,
    data: Prisma.AdProposalUncheckedUpdateManyInput
  ) {
    const { count } = await this._proposal.model.adProposal.updateMany({
      where: { id, runId, status: AdProposalStatus.WORKING },
      data,
    });

    return count > 0;
  }

  // Only while the proposal is in one of these statuses in this run, and as
  // it was read (updatedAt): false means nothing was written
  async change(
    id: string,
    runId: string,
    from: AdProposalStatus[],
    updatedAt: Date,
    data: Prisma.AdProposalUncheckedUpdateManyInput
  ) {
    const { count } = await this._proposal.model.adProposal.updateMany({
      where: { id, runId, status: { in: from }, updatedAt },
      data,
    });

    return count > 0;
  }

  // Like change, and these assets of the proposed version are removed in
  // the same transaction; never the rows of the version the campaign runs.
  // false means nothing was written
  changeRemoving(
    id: string,
    runId: string,
    from: AdProposalStatus[],
    updatedAt: Date,
    data: Prisma.AdProposalUncheckedUpdateManyInput,
    assetIds: string[]
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const where = { id, runId, status: { in: from }, updatedAt };
      const proposal = await tx.adProposal.findFirst({
        where,
        select: { adCampaignId: true, version: true },
      });
      if (!proposal) {
        return false;
      }

      const { count } = await tx.adProposal.updateMany({ where, data });
      if (!count) {
        return false;
      }
      await tx.adAsset.updateMany({
        where: {
          id: { in: assetIds },
          adCampaignId: proposal.adCampaignId,
          version: proposal.version,
          deletedAt: null,
          adCampaign: { version: { lt: proposal.version } },
        },
        data: { deletedAt: new Date() },
      });

      return true;
    });
  }

  // A copy of the proposed version (after its other copies) and its part, in
  // one transaction, only while the proposal is WORKING in this run. The id
  // of the new row, null when nothing was written. instead is a row of the
  // proposed version a rewrite removed (C5-6): the new one takes its
  // position and its part
  writeCopy(
    id: string,
    runId: string,
    campaignId: string,
    version: number,
    row: AdProposalCopyInput,
    instead?: string
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const copyId = randomUUID();
      const claimed = await this._addPart(
        tx,
        id,
        runId,
        campaignId,
        version,
        {
          kind: 'COPY',
          id: copyId,
          fromId: row.fromId,
          replaces: row.replaces,
        },
        instead
      );
      if (!claimed) {
        return null;
      }

      const removed = instead
        ? await tx.adCopy.findFirst({
            where: { id: instead, adCampaignId: campaignId, version },
            select: { position: true },
          })
        : null;
      const last = removed
        ? null
        : await tx.adCopy.aggregate({
            where: { adCampaignId: campaignId, version, deletedAt: null },
            _max: { position: true },
          });
      await tx.adCopy.create({
        data: {
          id: copyId,
          adCampaignId: campaignId,
          version,
          position: removed
            ? removed.position
            : (last?._max.position ?? -1) + 1,
          name: row.name,
          text: row.text,
          author: row.author,
          authorId: row.authorId,
          originalAiText: row.originalAiText,
        },
        select: { id: true },
      });

      return copyId;
    });
  }

  // An asset of the proposed version and its part, like writeCopy. The file
  // must be one of the organization's
  writeAsset(
    id: string,
    runId: string,
    campaignId: string,
    version: number,
    row: AdProposalAssetInput
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const assetId = randomUUID();
      const claimed = await this._addPart(tx, id, runId, campaignId, version, {
        kind: 'ASSET',
        id: assetId,
        fromId: row.fromId,
        replaces: row.replaces,
      });
      if (!claimed) {
        return null;
      }

      const media = await tx.media.findFirst({
        where: {
          id: row.mediaId,
          organizationId: claimed.organizationId,
          deletedAt: null,
        },
        select: { path: true },
      });
      if (!media) {
        throw new Error('Media not found');
      }
      const kind = assetKindOf(media.path);

      const kept =
        row.fromId && !row.replaces
          ? await tx.adAsset.findFirst({
              where: { id: row.fromId, adCampaignId: campaignId },
              select: { position: true, label: true },
            })
          : null;
      let place = kept;
      if (!place) {
        const last = await tx.adAsset.aggregate({
          where: { adCampaignId: campaignId, deletedAt: null },
          _max: { position: true },
        });
        const position = (last._max.position ?? -1) + 1;
        place = { position, label: assetLabel(kind, position) };
      }

      await tx.adAsset.create({
        data: {
          id: assetId,
          adCampaignId: campaignId,
          version,
          position: place.position,
          label: place.label,
          mediaId: row.mediaId,
          kind,
        },
        select: { id: true },
      });

      return assetId;
    });
  }

  // The rows of a proposed version are soft-deleted; never the ones of the
  // version the campaign runs, or an older one
  async removeRows(campaignId: string, version: number) {
    const where = {
      adCampaignId: campaignId,
      version,
      deletedAt: null as null,
      adCampaign: { version: { lt: version } },
    };
    await this._transaction.model.$transaction(async (tx) => {
      await tx.adCopy.updateMany({ where, data: { deletedAt: new Date() } });
      await tx.adAsset.updateMany({ where, data: { deletedAt: new Date() } });
    });
  }

  // The live copies and assets of a version, in their order
  async rows(campaignId: string, version: number) {
    const where = {
      adCampaignId: campaignId,
      version,
      deletedAt: null as null,
    };
    const [copies, assets] = await Promise.all([
      this._copy.model.adCopy.findMany({
        where,
        orderBy: { position: 'asc' },
        select: {
          id: true,
          name: true,
          text: true,
          author: true,
          authorId: true,
          originalAiText: true,
        },
      }),
      this._asset.model.adAsset.findMany({
        where,
        orderBy: { position: 'asc' },
        select: { id: true, label: true, mediaId: true, kind: true },
      }),
    ]);

    return { copies, assets };
  }

  // C5-6 Rewrite: a READY proposal, as it was read, works again with data,
  // and these copies of the proposed version are removed so the agent writes
  // them again in their place. false when nothing was written
  rewrite(
    id: string,
    updatedAt: Date,
    data: Prisma.AdProposalUncheckedUpdateManyInput,
    copyIds: string[]
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const where = { id, status: AdProposalStatus.READY, updatedAt };
      const proposal = await tx.adProposal.findFirst({
        where,
        select: { adCampaignId: true, version: true },
      });
      if (!proposal) {
        return false;
      }

      const { count } = await tx.adProposal.updateMany({ where, data });
      if (!count) {
        return false;
      }
      await tx.adCopy.updateMany({
        where: {
          id: { in: copyIds },
          adCampaignId: proposal.adCampaignId,
          version: proposal.version,
          deletedAt: null,
          adCampaign: { version: { lt: proposal.version } },
        },
        data: { deletedAt: new Date() },
      });

      return true;
    });
  }

  // C5-10: the edit of a READY proposal, as it was read, in one transaction:
  // the proposal (budget, parts, editors) and the rows of the proposed
  // version kept, removed and added; never the rows of the version the
  // campaign runs. false when nothing was written
  edit(id: string, updatedAt: Date, data: AdProposalEdit) {
    return this._transaction.model.$transaction(async (tx) => {
      const where = { id, status: AdProposalStatus.READY, updatedAt };
      const proposal = await tx.adProposal.findFirst({
        where,
        select: { organizationId: true, adCampaignId: true, version: true },
      });
      if (!proposal) {
        return false;
      }

      const { count } = await tx.adProposal.updateMany({
        where,
        data: {
          dailyBudgetCents: data.dailyBudgetCents,
          editedByIds: data.editedByIds,
          parts: data.parts as unknown as Prisma.InputJsonValue,
        },
      });
      if (!count) {
        return false;
      }

      const rows = {
        adCampaignId: proposal.adCampaignId,
        version: proposal.version,
        deletedAt: null as null,
        adCampaign: { version: { lt: proposal.version } },
      };
      await tx.adCopy.updateMany({
        where: { ...rows, id: { in: data.removedCopyIds } },
        data: { deletedAt: new Date() },
      });
      await tx.adAsset.updateMany({
        where: { ...rows, id: { in: data.removedAssetIds } },
        data: { deletedAt: new Date() },
      });
      for (const copy of data.copies) {
        const fields = { name: copy.name, text: copy.text };
        // a copy keeps its author unless the save decided it again
        await tx.adCopy.updateMany({
          where: { ...rows, id: copy.id },
          data: copy.setAuthor
            ? { ...fields, author: copy.author, authorId: copy.authorId }
            : fields,
        });
      }

      const lastCopy = await tx.adCopy.aggregate({
        where: {
          adCampaignId: proposal.adCampaignId,
          version: proposal.version,
          deletedAt: null,
        },
        _max: { position: true },
      });
      for (const [index, copy] of data.newCopies.entries()) {
        await tx.adCopy.create({
          data: {
            id: copy.id,
            adCampaignId: proposal.adCampaignId,
            version: proposal.version,
            position: (lastCopy._max.position ?? -1) + 1 + index,
            name: copy.name,
            text: copy.text,
            author: AdAuthor.HUMAN,
            authorId: copy.authorId,
          },
          select: { id: true },
        });
      }

      if (!data.newAssets.length) {
        return true;
      }
      const media = await tx.media.findMany({
        where: {
          id: { in: data.newAssets.map(({ mediaId }) => mediaId) },
          organizationId: proposal.organizationId,
          deletedAt: null,
        },
        select: { id: true, path: true },
      });
      // like writeAsset: after every asset of the campaign
      const lastAsset = await tx.adAsset.aggregate({
        where: { adCampaignId: proposal.adCampaignId, deletedAt: null },
        _max: { position: true },
      });
      for (const [index, asset] of data.newAssets.entries()) {
        const file = media.find(({ id: mediaId }) => mediaId === asset.mediaId);
        if (!file) {
          throw new Error('Media not found');
        }
        const kind = assetKindOf(file.path);
        const position = (lastAsset._max.position ?? -1) + 1 + index;
        await tx.adAsset.create({
          data: {
            id: asset.id,
            adCampaignId: proposal.adCampaignId,
            version: proposal.version,
            position,
            label: assetLabel(kind, position),
            mediaId: asset.mediaId,
            kind,
          },
          select: { id: true },
        });
      }

      return true;
    });
  }

  // C5-8: the cuts the render worker of the organization has to do, with the
  // path of the video each one is cut from
  async cutsWaiting(orgId: string) {
    const proposals = await this._proposal.model.adProposal.findMany({
      where: {
        organizationId: orgId,
        status: AdProposalStatus.WORKING,
        cut: { not: Prisma.DbNull },
      },
      select: {
        id: true,
        cut: true,
        adCampaign: { select: { name: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const waiting = proposals.flatMap(({ id, cut, adCampaign }) => {
      const stored = cut as unknown as AdProposalCut;

      return stored.state === 'WAITING'
        ? [{ id, campaignName: adCampaign.name, cut: stored }]
        : [];
    });
    if (!waiting.length) {
      return [];
    }

    const assets = await this._asset.model.adAsset.findMany({
      where: {
        id: { in: waiting.map(({ cut }) => cut.fromAssetId) },
        adCampaign: { organizationId: orgId },
      },
      select: { id: true, media: { select: { path: true } } },
    });
    const paths = new Map(assets.map(({ id, media }) => [id, media.path]));

    return waiting.flatMap((item) => {
      const videoPath = paths.get(item.cut.fromAssetId);

      return videoPath ? [{ ...item, videoPath }] : [];
    });
  }

  // The worker uploaded the cut. false when it is not WAITING for this
  // organization
  finishCut(orgId: string, proposalId: string, mediaId: string) {
    return this._endCut(orgId, proposalId, { state: 'DONE', mediaId });
  }

  failCut(orgId: string, proposalId: string) {
    return this._endCut(orgId, proposalId, { state: 'FAILED' });
  }

  private _endCut(
    orgId: string,
    proposalId: string,
    data: Pick<AdProposalCut, 'state'> & Partial<AdProposalCut>
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      const proposal = await tx.adProposal.findFirst({
        where: {
          id: proposalId,
          organizationId: orgId,
          status: AdProposalStatus.WORKING,
        },
        select: { cut: true, updatedAt: true },
      });
      const cut = proposal?.cut as unknown as AdProposalCut | null | undefined;
      if (!proposal || cut?.state !== 'WAITING') {
        return false;
      }

      const { count } = await tx.adProposal.updateMany({
        where: {
          id: proposalId,
          organizationId: orgId,
          status: AdProposalStatus.WORKING,
          updatedAt: proposal.updatedAt,
        },
        data: { cut: { ...cut, ...data } as unknown as Prisma.InputJsonValue },
      });

      return count > 0;
    });
  }

  // The claim of a row write: the part is added (or takes the place of the
  // part of the row instead) only while the proposal is WORKING in this
  // run, for this campaign and version, and as it was read. null means
  // nothing was written
  private async _addPart(
    tx: Prisma.TransactionClient,
    id: string,
    runId: string,
    campaignId: string,
    version: number,
    part: AdProposalPart,
    instead?: string
  ) {
    const proposal = await tx.adProposal.findFirst({
      where: {
        id,
        runId,
        status: AdProposalStatus.WORKING,
        adCampaignId: campaignId,
        version,
      },
      select: { organizationId: true, parts: true, updatedAt: true },
    });
    if (!proposal) {
      return null;
    }
    const parts = proposal.parts as unknown as AdProposalPart[];

    const { count } = await tx.adProposal.updateMany({
      where: {
        id,
        runId,
        status: AdProposalStatus.WORKING,
        updatedAt: proposal.updatedAt,
      },
      data: {
        parts: (instead && parts.some((item) => item.id === instead)
          ? parts.map((item) => (item.id === instead ? part : item))
          : [...parts, part]) as unknown as Prisma.InputJsonValue,
      },
    });

    return count > 0 ? { organizationId: proposal.organizationId } : null;
  }
}
