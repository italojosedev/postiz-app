import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  AdAccountStatus,
  AdAssetKind,
  AdAuthor,
  AdCampaignStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
  AdProposalStatus,
  AdSyncStatus,
  Prisma,
} from '@prisma/client';
import {
  AdAudience,
  AD_SPENDING_STATUSES,
  AdCampaignRow,
  AdDraftFailure,
  AdDraftInput,
  AdDraftLine,
  AdDraftLineKey,
  AdDraftProvenance,
  AdDraftSources,
  AdDraftState,
  AdsRepository,
  AdRunningInput,
  AdWaitingCampaign,
  assetKindOf,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AD_DRAFT_LINES } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.draft.lines';
import { AdsMetricsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.repository';
import { AdsSalesRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sales.repository';
import {
  AdDraftDto,
  AdDraftStartDto,
  AdLandingDto,
  AdLimitsDto,
  AdListQueryDto,
  AdRunningEditDto,
} from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';
import {
  AdMetricsNumbers,
  adMetricsNumbers,
  adRange,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import {
  AdsSyncService,
  budgetShares,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import {
  AdDeployedInterest,
  AdDeployedText,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

// One minimum for every currency: 5.00 a day per platform
export const MIN_DAILY_PER_PLATFORM_CENTS = 500;
export const GOOGLE_DESCRIPTION_MAX = 90;
export const LANDING_TIMEOUT_MS = 5000;

// A line of the agent with the name of the person who edited it
export type AdDraftLineView = AdDraftLine & {
  editedBy: { id: string; name: string } | null;
};

// How the campaign was translated for one platform, as its last sync left it
export interface AdDeploymentView {
  platform: AdPlatform;
  account: { id: string; name: string; status: AdAccountStatus };
  dailyBudgetCents: number;
  nativeType: string;
  texts: AdDeployedText[];
  interests: AdDeployedInterest[];
  syncStatus: AdSyncStatus;
  // an AdSyncErrorReason
  syncError: string | null;
  syncedAt: Date | null;
}

export interface AdCampaignView {
  id: string;
  organization: { id: string; name: string };
  currency: AdCurrency;
  name: string;
  objective: AdObjective | null;
  status: AdCampaignStatus;
  trackingKey: string;
  landingUrl: string;
  platforms: AdPlatform[];
  audience: AdAudience;
  dailyBudgetCents: number;
  pendingDailyBudgetCents: number | null;
  version: number;
  createdByAi: boolean;
  createdBy: { id: string; name: string } | null;
  editedBy: { id: string; name: string }[];
  approvedBy: { id: string; name: string } | null;
  approvedAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  createdAt: Date;
  copies: {
    id: string;
    name: string;
    text: string;
    author: AdAuthor;
    authorName: string | null;
    originalAiText: string | null;
    enabled: boolean;
    pending: boolean;
    locked: boolean;
  }[];
  assets: {
    id: string;
    label: string;
    mediaId: string;
    name: string;
    path: string;
    thumbnail: string | null;
    kind: AdAssetKind;
    enabled: boolean;
    pending: boolean;
  }[];
  variants: { id: string; code: string; copyId: string; assetId: string }[];
  hasPendingChanges: boolean;
  // The results of the range, in the list only; null without a deployment
  metrics: AdMetricsNumbers | null;
  brief: string | null;
  // Every campaign of the agent has one. startedAt and from are the run that
  // wrote last (or writes now); sources is null until the agent read the
  // Brand Hub
  draft: {
    startedAt: string | null;
    from: number;
    sources: AdDraftSources | null;
    lines: AdDraftLineView[];
    failure: AdDraftFailure | null;
  } | null;
  // On accounts still there (connected or expired): the deployment of a
  // disconnected account leaves the view
  deployments: AdDeploymentView[];
  // The platforms the organization has a CONNECTED account on
  connectedPlatforms: AdPlatform[];
  // C3-12: the newest LOSING_MONEY alert while it waits for a choice and the
  // campaign is ACTIVE
  losingMoney: AdLosingMoneyView | null;
  // C5-10: the proposal of the next version while it is open
  proposal: { id: string; status: AdProposalStatus; version: number } | null;
}

export interface AdLosingMoneyView {
  at: string;
  roas: number;
  spentCents: number;
  revenueCents: number;
}

export interface AdCheck {
  key:
    | 'name'
    | 'objective'
    | 'platforms'
    | 'budget'
    | 'landing'
    | 'variants'
    | 'google_length'
    | 'platform_connected'
    | 'sales_source'
    | 'lead_source';
  ok: boolean;
  blocking: boolean;
  params?: Record<string, string | number>;
}

// C2-14: the cut of this month, while campaigns are still off for it
export interface AdLimitReached {
  at: string;
  limitCents: number;
  offCount: number;
}

export interface AdLimitView {
  organization: { id: string; name: string };
  currency: AdCurrency;
  limitCents: number | null;
  warnPercent: number;
  spentCents: number;
  committedDailyCents: number;
  activeDailyCents: number;
  runningCount: number;
  daysLeft: number;
  resetsOn: string;
  currencyLocked: boolean;
  reached: AdLimitReached | null;
}

export type AdDecision =
  | { ok: true; campaign: AdCampaignView }
  | { ok: false; checks: AdCheck[]; campaign: AdCampaignView }
  | { ok: false; reason: 'OVER_LIMIT'; maxDailyCents: number | null }
  | { ok: false; reason: 'NO_ACCOUNT' }
  | { ok: false; reason: 'SYNC_UNAVAILABLE' };

// C6-2: one decision waiting in Approvals. id is the campaign, for every Ads
// endpoint; version, the budget, the copy, the image and the counts are what
// approving commits (the proposal's version for PROPOSAL)
export interface AdApprovalItem {
  kind: 'CAMPAIGN' | 'PROPOSAL' | 'CHANGES';
  key: string;
  id: string;
  organization: { id: string; name: string };
  name: string;
  currency: AdCurrency;
  objective: AdObjective | null;
  platforms: AdPlatform[];
  createdByAi: boolean;
  version: number;
  dailyBudgetCents: number;
  copy: string | null;
  image: { path: string; thumbnail: string | null; kind: AdAssetKind } | null;
  copies: number;
  assets: number;
  changes: { key: 'budget' | 'copies' | 'assets'; from: number; to: number }[];
  // C6-4, null without a limit
  remainingCents: number | null;
  waitingSince: string;
  expectedUpdatedAt: string;
}

// What a running edit changed, as short keys the screen translates:
//   copy_off:<id> copy_on:<id> asset_off:<id> asset_on:<id>
//   copy_edit:<id> budget_down audience   (applied right away)
//   budget_up copy_new:<id> asset_new:<id>
//   copy_removed:<id> asset_removed:<id>   (wait for approveChanges)
export interface AdRunningResult {
  campaign: AdCampaignView;
  applied: string[];
  pending: string[];
}

// C2-7: an OFF_LIMIT campaign is off like a PAUSED one; it can be paused,
// ended and edited, never resumed
const RUNNING: AdCampaignStatus[] = [
  AdCampaignStatus.APPROVED,
  AdCampaignStatus.ACTIVE,
  AdCampaignStatus.PAUSED,
  AdCampaignStatus.OFF_LIMIT,
];

const EDITABLE: AdCampaignStatus[] = [
  AdCampaignStatus.DRAFT,
  AdCampaignStatus.AWAITING_APPROVAL,
];

// The list order of the Ads screen. A draft the agent writes ranks with DRAFT
const STATUS_RANK: AdCampaignStatus[] = [
  AdCampaignStatus.AWAITING_APPROVAL,
  AdCampaignStatus.APPROVED,
  AdCampaignStatus.ACTIVE,
  AdCampaignStatus.OFF_LIMIT,
  AdCampaignStatus.PAUSED,
  AdCampaignStatus.DRAFT,
  AdCampaignStatus.ENDED,
];

// The value a save gives to a line of the agent, from the form. A copy line
// takes the text of its copy row
const LINE_VALUES: Partial<
  Record<AdDraftLineKey, (input: AdDraftInput) => unknown>
> = {
  name: (input) => input.name,
  objective: (input) => input.objective,
  dailyBudget: (input) => input.dailyBudgetCents,
  landingUrl: (input) => input.landingUrl,
  audience: (input) => input.audience,
  platforms: (input) => input.platforms,
  assets: (input) => input.assets.map(({ mediaId }) => mediaId),
};

// A line value as it is compared: jsonb does not keep the order of the keys,
// and the platforms are a set
const comparable = (key: AdDraftLineKey, value: unknown) => {
  if (key === 'audience' && value) {
    const { ageMin, ageMax, interests } = value as AdAudience;
    return JSON.stringify([
      ageMin ?? null,
      ageMax ?? null,
      interests.map(({ label }) => label),
    ]);
  }
  if (key === 'platforms' && Array.isArray(value)) {
    return JSON.stringify([...value].sort());
  }

  return JSON.stringify(value ?? null);
};

// A value a person wrote in a line the agent never wrote: the empty column
// is not one
const filled = (key: AdDraftLineKey, value: unknown) => {
  if (key === 'audience') {
    const { ageMin, ageMax, interests } = value as AdAudience;
    return ageMin !== null || ageMax !== null || interests.length > 0;
  }
  if (key === 'dailyBudget') {
    return Number(value) > 0;
  }

  return Array.isArray(value) ? value.length > 0 : !!value;
};

const rankOf = (status: AdCampaignStatus) => {
  const rank = STATUS_RANK.indexOf(
    status === AdCampaignStatus.DRAFTING ? AdCampaignStatus.DRAFT : status
  );

  return rank === -1 ? STATUS_RANK.length : rank;
};

@Injectable()
export class AdsService {
  constructor(
    private _adsRepository: AdsRepository,
    private _mediaService: MediaService,
    private _adsSyncService: AdsSyncService,
    private _adsMetricsRepository: AdsMetricsRepository,
    private _adsSalesRepository: AdsSalesRepository
  ) {}

  organizations(userId: string) {
    return this._adsRepository.adminOrgs(userId);
  }

  async list(userId: string, query: AdListQueryDto) {
    const allowed = await this._allowedOrgIds(
      userId,
      query.orgs ? query.orgs.split(',') : undefined
    );
    const rows = await this._adsRepository.findMany(allowed, {
      statuses: query.status
        ? (query.status.split(',') as AdCampaignStatus[])
        : undefined,
      madeBy: query.madeBy,
    });

    const { from, to } = adRange(query.range ?? '7d');
    const ids = rows.map(({ id }) => id);
    const totals = await this._adsMetricsRepository.campaignTotals(
      ids,
      from,
      to
    );
    // C3-10: confirmed numbers where the objective has them and the
    // organization ever had a source to confirm them
    const selling = await this._adsSalesRepository.everHadSource(allowed);
    const collecting = await this._adsSalesRepository.everHadLeadSource(
      allowed
    );
    const confirmed = await this._adsSalesRepository.confirmed(ids, from, to);
    const leads = await this._adsSalesRepository.leads(ids, from, to);
    const views = await this._toViews(
      [...rows].sort(
        (a, b) =>
          rankOf(a.status) - rankOf(b.status) ||
          b.updatedAt.getTime() - a.updatedAt.getTime()
      )
    );

    return views.map((view) => ({
      ...view,
      metrics: view.deployments.length
        ? adMetricsNumbers(
            totals[view.id] ?? { spendCents: 0, impressions: 0, clicks: 0 },
            view.objective === AdObjective.SALES &&
              selling.has(view.organization.id)
              ? confirmed[view.id] ?? { purchases: 0, revenueCents: 0 }
              : null,
            view.objective === AdObjective.LEAD_GENERATION &&
              collecting.has(view.organization.id)
              ? leads[view.id] ?? 0
              : null
          )
        : null,
    }));
  }

  async counts(userId: string, orgIds?: string[], madeBy?: 'AI' | 'HUMAN') {
    const allowed = await this._allowedOrgIds(userId, orgIds);
    const [status, byAuthor] = await Promise.all([
      this._adsRepository.countByStatus(allowed, madeBy),
      this._adsRepository.countByAuthor(allowed),
    ]);

    return { status, madeBy: byAuthor };
  }

  async get(userId: string, id: string) {
    return this._view(await this._allowedOrgIds(userId), id);
  }

  // C6-1: what waits for a decision of an admin, oldest first: campaigns
  // awaiting approval, READY proposals and running campaigns with changes
  // waiting (the "Changes waiting for approval" chip of Ads)
  async approvals(
    userId: string,
    orgIds?: string[]
  ): Promise<AdApprovalItem[]> {
    const allowed = await this._allowedOrgIds(userId, orgIds);
    const rows = await this._adsRepository.waitingDecision(allowed);
    if (!rows.length) {
      return [];
    }

    const limits = await this.limits(userId, [
      ...new Set(rows.map(({ organization }) => organization.id)),
    ]);
    const remaining = new Map(
      limits.map((limit) => [limit.organization.id, this.available(limit)])
    );

    return rows
      .flatMap((row) =>
        this._approvalItems(row, remaining.get(row.organization.id) ?? null)
      )
      .sort(
        (a, b) =>
          new Date(a.waitingSince).getTime() -
          new Date(b.waitingSince).getTime()
      );
  }

  // The files an administrator can pick for the campaigns of an organization
  async media(userId: string, orgId: string, page: number) {
    await this._adminOrg(userId, orgId);
    const { pages, results } = await this._mediaService.getMedia(orgId, page);

    return {
      pages,
      results: results.map(({ id, name, path, thumbnail }) => ({
        id,
        name,
        path,
        thumbnail,
        kind: assetKindOf(path),
      })),
    };
  }

  async campaignChecks(userId: string, id: string): Promise<AdCheck[]> {
    const view = await this._view(await this._allowedOrgIds(userId), id);

    return this.checks(view, true);
  }

  async create(userId: string, body: AdDraftDto) {
    await this._adminOrg(userId, body.organizationId);
    await this._checkMedia(body.organizationId, body.assets);

    const { id } = await this._adsRepository.create(
      body.organizationId,
      userId,
      this._input(body)
    );

    return this._view([body.organizationId], id);
  }

  // The empty campaign the agent drafts; AdsDraftService starts the agent
  async createDrafting(userId: string, body: AdDraftStartDto) {
    await this._adminOrg(userId, body.organizationId);

    const { id } = await this._adsRepository.createDrafting(
      body.organizationId,
      body.brief
    );

    return this._view([body.organizationId], id);
  }

  async update(userId: string, id: string, body: AdDraftDto) {
    const orgIds = await this._allowedOrgIds(userId);
    const campaign = await this._find(orgIds, id);
    if (!EDITABLE.includes(campaign.status)) {
      throw new ConflictException(
        `The campaign is ${campaign.status}, only a draft can be edited.`
      );
    }
    await this._adminOrg(userId, body.organizationId);
    await this._checkMedia(body.organizationId, body.assets);

    // Editing a campaign that waits for approval returns it to a draft. The
    // status guard and the rewrite are one transaction, so a campaign that was
    // approved meanwhile is left alone. Who wrote each line is decided against
    // the campaign as it was read, so the write is guarded on it too
    const { input, provenance } = this._provenance(
      campaign,
      this._input(body),
      userId
    );
    const done = await this._adsRepository.replaceDraft(
      id,
      userId,
      input,
      {
        from: EDITABLE,
        status: AdCampaignStatus.DRAFT,
        organizationId: body.organizationId,
        expectedUpdatedAt: campaign.updatedAt,
      },
      provenance
    );
    if (!done) {
      throw new ConflictException('The campaign changed, open it again.');
    }

    return this._view([body.organizationId], id);
  }

  async send(userId: string, id: string) {
    const orgIds = await this._allowedOrgIds(userId);
    const campaign = await this._find(orgIds, id);
    if (campaign.status !== AdCampaignStatus.DRAFT) {
      throw new ConflictException(
        `The campaign is ${campaign.status}, only a draft can be sent for approval.`
      );
    }

    const [view] = await this._toViews([campaign]);
    const checks = await this.checks(view, true);
    if (checks.some(({ ok, blocking }) => !ok && blocking)) {
      return { ok: false as const, checks, campaign: view };
    }

    const done = await this._adsRepository.transition(
      id,
      [AdCampaignStatus.DRAFT],
      { status: AdCampaignStatus.AWAITING_APPROVAL },
      campaign.updatedAt
    );
    if (!done) {
      throw new ConflictException('The campaign changed, open it again.');
    }

    return { ok: true as const, campaign: await this._view(orgIds, id) };
  }

  // Approve and resume are decided against the checks and the limit of now.
  // Approvals sends the updatedAt its card showed, since an awaiting campaign
  // can be edited and sent again after it loaded
  async approve(userId: string, id: string, expectedUpdatedAt?: string) {
    return this._decide(
      userId,
      id,
      [AdCampaignStatus.AWAITING_APPROVAL],
      'approve',
      expectedUpdatedAt
    );
  }

  // Resumed is APPROVED: a campaign that was started is ACTIVE again only
  // once its sync reports a platform runs it (C1-11). When the sync cannot be
  // asked for, its platforms are FAILED again, so Start shows. C5-10: once
  // V1 is back on, its open proposal is discarded, like Cancel without
  // ending the workflow: its next step sees DISCARDED and stops
  async resume(userId: string, id: string) {
    const decision = await this._decide(
      userId,
      id,
      [AdCampaignStatus.PAUSED],
      'resume'
    );
    if (!decision.ok) {
      return decision;
    }

    const discarded = await this._adsRepository.discardOpenProposal(id);
    if (!(await this._adsSyncService.request(id))) {
      await this._adsRepository.failPending(id);

      return { ok: true as const, campaign: await this.get(userId, id) };
    }

    return discarded
      ? { ok: true as const, campaign: await this.get(userId, id) }
      : decision;
  }

  // C1-11: the campaign goes out to the platforms it has a connected account
  // for, and stays APPROVED until one of them runs it. Decided like approve,
  // against the checks and the limit of now; the campaign is already in the
  // committed budget
  async start(userId: string, id: string): Promise<AdDecision> {
    const orgIds = await this._allowedOrgIds(userId);
    const campaign = await this._find(orgIds, id);
    if (campaign.status !== AdCampaignStatus.APPROVED) {
      throw new ConflictException(
        `The campaign is ${campaign.status}, it cannot be started.`
      );
    }

    const [view] = await this._toViews([campaign]);
    const checks = await this.checks(view, true);
    if (checks.some(({ ok, blocking }) => !ok && blocking)) {
      return { ok: false, checks, campaign: view };
    }

    const [limit] = await this.limits(userId, [campaign.organizationId]);
    const { fits, maxDailyCents } = this.fits(
      limit,
      view.dailyBudgetCents,
      view.dailyBudgetCents
    );
    if (!fits) {
      return { ok: false, reason: 'OVER_LIMIT', maxDailyCents };
    }

    const accounts = await this._connectedAccounts(view);
    const targets = accounts.filter(({ platform }) =>
      view.platforms.includes(platform)
    );
    if (!targets.length) {
      return { ok: false, reason: 'NO_ACCOUNT' };
    }

    const platforms = targets.map(({ platform }) => platform);
    const shares = budgetShares(view.dailyBudgetCents, platforms);
    await this._adsRepository.deploy(
      id,
      targets.map(({ id: adAccountId, platform }) => ({
        platform,
        adAccountId,
        dailyBudgetCents: shares[platform]!,
      }))
    );
    // nothing would ever pick them up: they fail, and Start shows again
    if (!(await this._adsSyncService.request(id))) {
      await this._adsRepository.failPending(id, platforms);

      return { ok: false, reason: 'SYNC_UNAVAILABLE' };
    }

    return { ok: true, campaign: await this._view(orgIds, id) };
  }

  backToDraft(userId: string, id: string) {
    return this._move(
      userId,
      id,
      [AdCampaignStatus.AWAITING_APPROVAL],
      { status: AdCampaignStatus.DRAFT },
      'back to a draft'
    );
  }

  // The status is written at once; the sync turns the platforms off, and
  // they wait for it meanwhile. An OFF_LIMIT campaign paused stays off when
  // the limit lets the others back
  async pause(userId: string, id: string) {
    const view = await this._move(
      userId,
      id,
      [...AD_SPENDING_STATUSES, AdCampaignStatus.OFF_LIMIT],
      { status: AdCampaignStatus.PAUSED },
      'paused',
      true
    );
    await this._adsSyncService.request(id);

    return view;
  }

  // Ended is paused on the platforms: nothing is deleted, the results stay.
  // C5-10: once it ended, its open proposal is discarded
  async end(userId: string, id: string) {
    const view = await this._move(
      userId,
      id,
      RUNNING,
      { status: AdCampaignStatus.ENDED, endedAt: new Date() },
      'ended',
      true
    );
    const discarded = await this._adsRepository.discardOpenProposal(id);
    await this._adsSyncService.request(id);

    return discarded ? this.get(userId, id) : view;
  }

  // Toggles, the audience and a lower budget apply right away. A higher budget
  // and new copies or assets wait for approveChanges
  async saveRunning(
    userId: string,
    id: string,
    body: AdRunningEditDto
  ): Promise<AdRunningResult> {
    const orgIds = await this._allowedOrgIds(userId);
    const campaign = await this._find(orgIds, id);
    this._assertRunning(campaign.status, 'edited');
    // C5-10: V1 is not edited under its proposal
    const proposal = await this._adsRepository.openProposal(id);
    if (proposal) {
      throw new ConflictException(
        `A V${proposal.version} proposal is open. Discard it first.`
      );
    }

    const [view] = await this._toViews([campaign]);
    const minimum =
      MIN_DAILY_PER_PLATFORM_CENTS * Math.max(view.platforms.length, 1);
    if (body.dailyBudgetCents < minimum) {
      throw new BadRequestException(
        `The daily budget cannot be below ${minimum} cents.`
      );
    }
    await this._checkMedia(campaign.organizationId, body.assets);

    const applied: string[] = [];
    const pending: string[] = [];
    const copyIds = new Set(view.copies.map((copy) => copy.id));
    const assetIds = new Set(view.assets.map((asset) => asset.id));
    // an id of another campaign is a new row, like in a draft
    const oldCopies = body.copies.filter(
      ({ id: copy }) => copy && copyIds.has(copy)
    );
    const oldAssets = body.assets.filter(
      ({ id: asset }) => asset && assetIds.has(asset)
    );
    const sentCopies = new Set(oldCopies.map((copy) => copy.id));
    const sentAssets = new Set(oldAssets.map((asset) => asset.id));

    // pending ones can be removed, the ones that ran can only be switched off
    if (
      view.copies.some(
        ({ id: copy, pending }) => !pending && !sentCopies.has(copy)
      ) ||
      view.assets.some(
        ({ id: asset, pending }) => !pending && !sentAssets.has(asset)
      )
    ) {
      throw new BadRequestException('Switch it off instead.');
    }

    const copies = oldCopies.map((copy) => {
      const current = view.copies.find(({ id: copyId }) => copyId === copy.id)!;
      if (current.locked && copy.text !== current.text) {
        throw new BadRequestException(
          'Text that already ran cannot be rewritten; add a new copy instead.'
        );
      }
      if (!current.pending) {
        if (current.enabled !== copy.enabled) {
          applied.push(
            `${copy.enabled ? 'copy_on' : 'copy_off'}:${current.id}`
          );
        } else if (current.name !== copy.name || current.text !== copy.text) {
          applied.push(`copy_edit:${current.id}`);
        }
      }

      return {
        id: current.id,
        name: copy.name,
        text: copy.text,
        enabled: copy.enabled,
      };
    });
    const assets = oldAssets.map((asset) => {
      const current = view.assets.find(
        ({ id: assetId }) => assetId === asset.id
      )!;
      if (current.mediaId !== asset.mediaId) {
        throw new BadRequestException(
          'A file cannot be swapped; add a new asset instead.'
        );
      }
      if (!current.pending && current.enabled !== asset.enabled) {
        applied.push(
          `${asset.enabled ? 'asset_on' : 'asset_off'}:${current.id}`
        );
      }

      return { id: current.id, enabled: asset.enabled };
    });

    // what is waiting does not run yet, so it does not count
    const running = (
      rows: { id: string; enabled: boolean }[],
      pendingIds: Set<string>
    ) =>
      rows.some(({ id: rowId, enabled }) => enabled && !pendingIds.has(rowId));
    if (
      !running(
        copies,
        new Set(view.copies.filter((c) => c.pending).map((c) => c.id))
      ) ||
      !running(
        assets,
        new Set(view.assets.filter((a) => a.pending).map((a) => a.id))
      )
    ) {
      throw new BadRequestException(
        'At least one copy and one asset must stay on.'
      );
    }

    // equal to the budget cancels a pending increase
    let dailyBudgetCents = view.dailyBudgetCents;
    let pendingDailyBudgetCents: number | null = null;
    if (body.dailyBudgetCents < view.dailyBudgetCents) {
      dailyBudgetCents = body.dailyBudgetCents;
      applied.push('budget_down');
    } else if (body.dailyBudgetCents > view.dailyBudgetCents) {
      pendingDailyBudgetCents = body.dailyBudgetCents;
      pending.push('budget_up');
    }

    const audience: AdAudience = {
      ageMin: body.audience.ageMin ?? null,
      ageMax: body.audience.ageMax ?? null,
      interests: body.audience.interests.map(({ label }) => ({ label })),
    };
    // jsonb does not keep the order of the keys, so the parts are compared
    const { ageMin, ageMax, interests } = view.audience;
    if (
      audience.ageMin !== ageMin ||
      audience.ageMax !== ageMax ||
      audience.interests.map(({ label }) => label).join('\n') !==
        interests.map(({ label }) => label).join('\n')
    ) {
      applied.push('audience');
    }

    const removedCopyIds = view.copies
      .filter(({ id: copy, pending }) => pending && !sentCopies.has(copy))
      .map(({ id: copy }) => copy);
    const removedAssetIds = view.assets
      .filter(({ id: asset, pending }) => pending && !sentAssets.has(asset))
      .map(({ id: asset }) => asset);
    const newCopies = body.copies.filter(
      ({ id: copy }) => !copy || !copyIds.has(copy)
    );
    const newAssets = body.assets.filter(
      ({ id: asset }) => !asset || !assetIds.has(asset)
    );

    const input: AdRunningInput = {
      dailyBudgetCents,
      pendingDailyBudgetCents,
      audience,
      copies,
      assets,
      removedCopyIds,
      removedAssetIds,
      newCopies: newCopies.map(({ name, text, enabled }) => ({
        name,
        text,
        enabled,
      })),
      newAssets: newAssets.map(({ mediaId, enabled }) => ({
        mediaId,
        enabled,
      })),
    };
    const created = await this._adsRepository.saveRunning(
      id,
      userId,
      RUNNING,
      campaign.updatedAt,
      input,
      campaign.version
    );
    if (!created) {
      throw new ConflictException('The campaign changed, open it again.');
    }

    pending.push(
      ...created.copyIds.map((copy) => `copy_new:${copy}`),
      ...created.assetIds.map((asset) => `asset_new:${asset}`),
      ...removedCopyIds.map((copy) => `copy_removed:${copy}`),
      ...removedAssetIds.map((asset) => `asset_removed:${asset}`)
    );
    // what applies right away reaches the platforms, what waits does not
    if (applied.length) {
      await this._adsSyncService.request(id);
    }

    return { campaign: await this._view(orgIds, id), applied, pending };
  }

  // The limit is checked against the budget that will run; an APPROVED or
  // ACTIVE campaign is already in the committed amount, a PAUSED one is not
  // C6-2: Approvals sends the updatedAt its card showed, so changes saved
  // after it loaded are not approved unseen
  async approveChanges(
    userId: string,
    id: string,
    expectedUpdatedAt?: string
  ): Promise<AdDecision> {
    const orgIds = await this._allowedOrgIds(userId);
    const campaign = await this._find(orgIds, id);
    this._assertRunning(campaign.status, 'approved');
    if (
      expectedUpdatedAt &&
      campaign.updatedAt.getTime() !== new Date(expectedUpdatedAt).getTime()
    ) {
      throw new ConflictException('The campaign changed, open it again.');
    }

    const dailyCents =
      campaign.pendingDailyBudgetCents ?? campaign.dailyBudgetCents;
    const [limit] = await this.limits(userId, [campaign.organizationId]);
    const { fits, maxDailyCents } = this.fits(
      limit,
      dailyCents,
      AD_SPENDING_STATUSES.includes(campaign.status)
        ? campaign.dailyBudgetCents
        : 0
    );
    if (!fits) {
      return { ok: false, reason: 'OVER_LIMIT', maxDailyCents };
    }

    const done = await this._adsRepository.approveChanges(
      id,
      RUNNING,
      dailyCents,
      campaign.version,
      campaign.updatedAt
    );
    if (!done) {
      throw new ConflictException('The campaign changed, open it again.');
    }
    await this._adsSyncService.request(id);

    return { ok: true, campaign: await this._view(orgIds, id) };
  }

  async discardChanges(userId: string, id: string) {
    const orgIds = await this._allowedOrgIds(userId);
    const campaign = await this._find(orgIds, id);
    this._assertRunning(campaign.status, 'changed');

    const done = await this._adsRepository.discardPending(id, {
      from: RUNNING,
      expectedUpdatedAt: campaign.updatedAt,
    });
    if (!done) {
      throw new ConflictException('The campaign changed, open it again.');
    }

    return this._view(orgIds, id);
  }

  async limits(userId: string, orgIds?: string[]): Promise<AdLimitView[]> {
    const orgs = (await this._adsRepository.adminOrgs(userId)).filter(
      ({ id }) => !orgIds || orgIds.includes(id)
    );

    return this._limitViews(orgs);
  }

  // The limit of one organization without a user: the agent keeps the budget
  // it drafts inside it
  async limitView(orgId: string): Promise<AdLimitView> {
    const org = await this._adsRepository.orgLimit(orgId);
    if (!org) {
      throw new NotFoundException('Organization not found.');
    }
    const [limit] = await this._limitViews([org]);

    return limit;
  }

  private async _limitViews(
    orgs: Awaited<ReturnType<AdsRepository['adminOrgs']>>
  ): Promise<AdLimitView[]> {
    const orgIds = orgs.map(({ id }) => id);
    const now = new Date();
    const daysInMonth = new Date(
      now.getFullYear(),
      now.getMonth() + 1,
      0
    ).getDate();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const [committed, active, spent, reached] = await Promise.all([
      this._adsRepository.committedDailyCents(orgIds),
      this._adsRepository.activeDailyCents(orgIds),
      this._adsMetricsRepository.spent(orgIds, monthStart, next),
      this._adsRepository.reachedAlerts(orgIds, monthStart),
    ]);
    const resetsOn = [
      next.getFullYear(),
      String(next.getMonth() + 1).padStart(2, '0'),
      '01',
    ].join('-');

    return Promise.all(
      orgs.map(async (org) => {
        const [counts, currencyLocked] = await Promise.all([
          this._adsRepository.countByStatus([org.id]),
          this._adsRepository.hasLiveCampaign(org.id),
        ]);
        const offCount = counts[AdCampaignStatus.OFF_LIMIT];
        const alert = reached[org.id];

        return {
          organization: { id: org.id, name: org.name },
          currency: org.adsCurrency,
          limitCents: org.adsMonthlyLimitCents,
          warnPercent: org.adsWarnPercent,
          spentCents: spent[org.id] ?? 0,
          committedDailyCents: committed[org.id] ?? 0,
          activeDailyCents: active[org.id] ?? 0,
          runningCount:
            counts[AdCampaignStatus.APPROVED] + counts[AdCampaignStatus.ACTIVE],
          daysLeft: daysInMonth - now.getDate() + 1,
          resetsOn,
          currencyLocked,
          reached:
            alert && offCount
              ? {
                  at: alert.createdAt.toISOString(),
                  limitCents: (alert.data as { limitCents: number }).limitCents,
                  offCount,
                }
              : null,
        };
      })
    );
  }

  // C6-4: what is left of the month once what is committed runs to its end;
  // it may be negative. null without a limit
  available(limit: AdLimitView): number | null {
    if (limit.limitCents === null) {
      return null;
    }

    return (
      limit.limitCents -
      limit.spentCents -
      limit.committedDailyCents * limit.daysLeft
    );
  }

  // excludeCurrent: the daily budget of the campaign when it is already part
  // of committedDailyCents
  fits(limit: AdLimitView, newDailyCents: number, excludeCurrent = 0) {
    const left = this.available(limit);
    if (left === null) {
      return { fits: true, maxDailyCents: null };
    }

    const available = left + excludeCurrent * limit.daysLeft;

    return {
      fits: newDailyCents * limit.daysLeft <= available,
      maxDailyCents: Math.max(0, Math.floor(available / limit.daysLeft)),
    };
  }

  async saveLimits(userId: string, body: AdLimitsDto) {
    const admin = await this._adsRepository.adminOrgs(userId);
    const rows = body.rows.map((row) => {
      const org = admin.find(({ id }) => id === row.organizationId);
      if (!org) {
        throw new NotFoundException('Organization not found.');
      }

      return { org, row };
    });

    for (const { org, row } of rows) {
      if (row.currency === org.adsCurrency) {
        continue;
      }
      if (await this._adsRepository.hasLiveCampaign(org.id)) {
        throw new BadRequestException(
          'The currency can change only while no campaign is approved or running.'
        );
      }
      // F-1: a budget is sent in the organization's currency, so it must be
      // the one of its ad accounts
      if (await this._adsRepository.hasAdAccount(org.id)) {
        throw new BadRequestException(
          `Disconnect the ad accounts first, they use ${org.adsCurrency}.`
        );
      }
    }

    await this._adsRepository.saveLimits(
      rows.map(({ row }) => ({
        orgId: row.organizationId,
        limitCents: row.limitCents ?? null,
        warnPercent: row.warnPercent,
        currency: row.currency,
      }))
    );

    return this.limits(
      userId,
      rows.map(({ row }) => row.organizationId)
    );
  }

  // "Before it goes out". With landing false the page is not fetched, only the
  // address is checked, so the screen can show the list live
  async checks(view: AdCampaignView, landing: boolean): Promise<AdCheck[]> {
    const minimum =
      MIN_DAILY_PER_PLATFORM_CENTS * Math.max(view.platforms.length, 1);
    const landingOk = landing
      ? await this.checkLanding(view.landingUrl)
      : { ok: this._isHttps(view.landingUrl), status: null };
    const long = view.copies.filter(
      ({ text }) => text.length > GOOGLE_DESCRIPTION_MAX
    ).length;

    const checks: AdCheck[] = [
      { key: 'name', ok: view.name.trim() !== '', blocking: true },
      { key: 'objective', ok: view.objective !== null, blocking: true },
      { key: 'platforms', ok: view.platforms.length > 0, blocking: true },
      {
        key: 'budget',
        ok: view.dailyBudgetCents >= minimum,
        blocking: true,
        params: {
          min: minimum,
          platforms: view.platforms.length,
          currency: view.currency,
        },
      },
      {
        key: 'landing',
        ok: landingOk.ok,
        blocking: true,
        ...(landingOk.status === null
          ? {}
          : { params: { status: landingOk.status } }),
      },
      {
        key: 'variants',
        ok: view.copies.length > 0 && view.assets.length > 0,
        blocking: true,
      },
    ];

    // C3-13: what confirms the results must be connected before it goes out
    if (view.objective === AdObjective.SALES) {
      checks.push({
        key: 'sales_source',
        ok: !!(await this._adsSalesRepository.activeSource(
          view.organization.id
        )),
        blocking: true,
        params: { org: view.organization.name },
      });
    }
    if (view.objective === AdObjective.LEAD_GENERATION) {
      checks.push({
        key: 'lead_source',
        ok: !!(await this._adsSalesRepository.activeLeadSource(
          view.organization.id
        )),
        blocking: true,
        params: { org: view.organization.name },
      });
    }

    if (view.platforms.includes(AdPlatform.GOOGLE_ADS)) {
      checks.push({
        key: 'google_length',
        ok: long === 0,
        blocking: false,
        params: { count: long, max: GOOGLE_DESCRIPTION_MAX },
      });
    }

    // A platform without a connected account only warns: Start runs the
    // campaign on the others
    const connected = new Set(
      (await this._connectedAccounts(view)).map(({ platform }) => platform)
    );
    for (const platform of view.platforms) {
      checks.push({
        key: 'platform_connected',
        ok: connected.has(platform),
        blocking: false,
        params: { platform },
      });
    }

    return checks;
  }

  // The landing check of the form: only for an organization you administer
  async landing(userId: string, body: AdLandingDto) {
    await this._adminOrg(userId, body.organizationId);

    return this.checkLanding(body.url);
  }

  async checkLanding(url: string) {
    try {
      if (!this._isHttps(url)) {
        return { ok: false, status: null };
      }

      const response = await fetch(url, {
        // @ts-ignore — undici option, not in lib.dom fetch types
        dispatcher: getSsrfSafeDispatcher(),
        // a redirect is an answer, it is not followed
        redirect: 'manual',
        signal: AbortSignal.timeout(LANDING_TIMEOUT_MS),
      });
      await response.body?.cancel();

      return {
        ok: response.status >= 200 && response.status < 400,
        status: response.status as number | null,
      };
    } catch (err) {
      return { ok: false, status: null };
    }
  }

  // The accounts a campaign can run on: connected, and spending in the
  // currency of its budget (F-1)
  private async _connectedAccounts(view: AdCampaignView) {
    return (
      await this._adsRepository.connectedAccounts(view.organization.id)
    ).filter(({ currency }) => currency === view.currency);
  }

  // A status change that writes nothing else; one that turns the campaign
  // off also leaves its deployments waiting for the sync
  private async _move(
    userId: string,
    id: string,
    from: AdCampaignStatus[],
    data: Prisma.AdCampaignUncheckedUpdateManyInput,
    what: string,
    turnOff = false
  ) {
    const orgIds = await this._allowedOrgIds(userId);
    const campaign = await this._find(orgIds, id);
    if (!from.includes(campaign.status)) {
      throw new ConflictException(
        `The campaign is ${campaign.status}, it cannot be ${what}.`
      );
    }

    const done = turnOff
      ? await this._adsRepository.turnOff(id, from, data)
      : await this._adsRepository.transition(id, from, data);
    if (!done) {
      throw new ConflictException('The campaign changed, open it again.');
    }

    return this._view(orgIds, id);
  }

  // The claim is guarded on the snapshot that was checked, so content edited
  // while the landing page was fetched is not approved
  private async _decide(
    userId: string,
    id: string,
    from: AdCampaignStatus[],
    action: 'approve' | 'resume',
    expectedUpdatedAt?: string
  ): Promise<AdDecision> {
    const orgIds = await this._allowedOrgIds(userId);
    const campaign = await this._find(orgIds, id);
    // C2-7: only the limit brings it back
    if (campaign.status === AdCampaignStatus.OFF_LIMIT) {
      throw new ConflictException(
        'It comes back when the spending limit allows it.'
      );
    }
    if (!from.includes(campaign.status)) {
      throw new ConflictException(
        `The campaign is ${campaign.status}, it cannot be ${action}d.`
      );
    }
    if (
      expectedUpdatedAt &&
      campaign.updatedAt.getTime() !== new Date(expectedUpdatedAt).getTime()
    ) {
      throw new ConflictException('The campaign changed, open it again.');
    }

    const [view] = await this._toViews([campaign]);
    const checks = await this.checks(view, true);
    if (checks.some(({ ok, blocking }) => !ok && blocking)) {
      return { ok: false, checks, campaign: view };
    }

    const [limit] = await this.limits(userId, [campaign.organizationId]);
    const { fits, maxDailyCents } = this.fits(limit, view.dailyBudgetCents);
    if (!fits) {
      return { ok: false, reason: 'OVER_LIMIT', maxDailyCents };
    }

    const now = new Date();
    const done =
      action === 'approve'
        ? await this._adsRepository.approve(
            id,
            from,
            {
              status: AdCampaignStatus.APPROVED,
              approvedAt: now,
              approvedById: userId,
              startedAt: now,
            },
            campaign.version,
            campaign.updatedAt
          )
        : await this._adsRepository.resume(id, from, campaign.updatedAt);
    if (!done) {
      throw new ConflictException('The campaign changed, open it again.');
    }

    return { ok: true, campaign: await this._view(orgIds, id) };
  }

  private _assertRunning(status: AdCampaignStatus, what: string) {
    if (!RUNNING.includes(status)) {
      throw new ConflictException(
        `The campaign is ${status}, only an approved, active or paused campaign can be ${what}.`
      );
    }
  }

  private _isHttps(url: string) {
    try {
      return new URL(url).protocol === 'https:';
    } catch (err) {
      return false;
    }
  }

  private _input(body: AdDraftDto): AdDraftInput {
    return {
      name: body.name,
      objective: body.objective ?? null,
      landingUrl: body.landingUrl,
      platforms: body.platforms,
      audience: {
        ageMin: body.audience.ageMin ?? null,
        ageMax: body.audience.ageMax ?? null,
        interests: body.audience.interests.map(({ label }) => ({ label })),
      },
      dailyBudgetCents: body.dailyBudgetCents,
      // what a person writes is human; a copy written with AI stays AI only
      // while its text is the one the AI wrote (Ruling B-7)
      copies: body.copies.map((copy) => ({
        id: copy.id,
        name: copy.name,
        text: copy.text,
        author:
          copy.author === AdAuthor.AI && copy.text === copy.originalAiText
            ? AdAuthor.AI
            : AdAuthor.HUMAN,
        originalAiText: copy.originalAiText ?? null,
      })),
      assets: body.assets.map(({ id, mediaId }) => ({ id, mediaId })),
    };
  }

  // Ruling B-8, against what is stored. A copy that has text written with AI
  // becomes HUMAN (its author the editor) when its text changes, and AI again
  // when it is set back to that text; a copy a person wrote keeps its author.
  // A line of the agent draft whose value changes becomes HUMAN with
  // editedById, AI again when it is set back to originalAi, and the editor is
  // added to editedByIds once. A line the agent never wrote (it stopped
  // first) that the person filled is HUMAN, so a run after it leaves it
  // alone; the copies by hand fill the copy lines left, in order. A failure
  // whose line is now HUMAN is cleared
  private _provenance(
    campaign: AdCampaignRow,
    input: AdDraftInput,
    userId: string
  ): { input: AdDraftInput; provenance?: AdDraftProvenance } {
    const stored = new Map(campaign.copies.map((copy) => [copy.id, copy]));
    const copies = input.copies.map((copy) => {
      const current = copy.id ? stored.get(copy.id) : undefined;
      if (!current) {
        return copy;
      }
      if (copy.author === AdAuthor.AI) {
        return { ...copy, setAuthor: true };
      }
      const original = copy.originalAiText ?? current.originalAiText;
      if (
        original === null ||
        (copy.text === current.text && original === current.originalAiText)
      ) {
        return copy;
      }

      return {
        ...copy,
        author: copy.text === original ? AdAuthor.AI : AdAuthor.HUMAN,
        originalAiText: original,
        setAuthor: true,
      };
    });

    const state = campaign.draftLines as unknown as AdDraftState | null;
    if (!state) {
      return { input: { ...input, copies } };
    }

    let edited = false;
    const lines = state.lines.map((line): AdDraftLine => {
      if (line.copyId) {
        // the line follows its copy row; a copy that was removed is an edit
        const current = stored.get(line.copyId);
        const copy = current && copies.find(({ id }) => id === current.id);
        if (!current || !copy) {
          if (line.value === null && line.author === 'HUMAN') {
            return line;
          }
          edited = true;

          return { ...line, value: null, author: 'HUMAN', editedById: userId };
        }
        if (copy.text === line.value && !copy.setAuthor) {
          return line;
        }
        edited ||= copy.text !== line.value;
        const author = copy.setAuthor ? copy.author : current.author;

        return {
          ...line,
          value: copy.text,
          author,
          originalAi:
            (copy.setAuthor ? copy.originalAiText : current.originalAiText) ??
            line.originalAi,
          editedById:
            author === AdAuthor.AI
              ? null
              : copy.setAuthor
              ? userId
              : current.authorId,
        };
      }

      const value = LINE_VALUES[line.key]?.(input);
      if (
        value === undefined ||
        comparable(line.key, value) === comparable(line.key, line.value)
      ) {
        return line;
      }
      edited = true;

      // a line only a person wrote has no value of the agent to go back to
      return line.originalAi !== null &&
        comparable(line.key, value) === comparable(line.key, line.originalAi)
        ? { ...line, value, author: 'AI', editedById: null }
        : { ...line, value, author: 'HUMAN', editedById: userId };
    });

    const writtenAt = new Date().toISOString();
    const byHand = (
      key: AdDraftLineKey,
      value: unknown,
      extra: Partial<AdDraftLine> = {}
    ): AdDraftLine => ({
      key,
      author: 'HUMAN',
      value,
      originalAi: null,
      rationale: '',
      note: null,
      editedById: userId,
      writtenAt,
      ...extra,
    });
    const before = this._stored(campaign);
    for (const key of AD_DRAFT_LINES) {
      const valueOf = LINE_VALUES[key];
      if (!valueOf || lines.some((line) => line.key === key)) {
        continue;
      }
      const value = valueOf(input);
      if (
        filled(key, value) &&
        comparable(key, value) !== comparable(key, valueOf(before))
      ) {
        lines.push(byHand(key, value));
        edited = true;
      }
    }

    const linked = new Set(lines.map(({ copyId }) => copyId));
    const copyKeys = AD_DRAFT_LINES.filter(
      (key) => !LINE_VALUES[key] && !lines.some((line) => line.key === key)
    );
    const withLines = copies.map((copy) => {
      const current = copy.id ? stored.get(copy.id) : undefined;
      const author = current && !copy.setAuthor ? current.author : copy.author;
      if (
        !copyKeys.length ||
        author !== AdAuthor.HUMAN ||
        (current && linked.has(current.id))
      ) {
        return copy;
      }
      const copyId = current?.id ?? randomUUID();
      lines.push(
        byHand(copyKeys.shift()!, copy.text, {
          originalAi: copy.originalAiText ?? null,
          editedById:
            current && !copy.setAuthor ? current.authorId ?? userId : userId,
          copyId,
        })
      );
      edited = true;

      return current ? copy : { ...copy, newId: copyId };
    });

    const failure = campaign.draftFailure as unknown as AdDraftFailure | null;

    return {
      input: { ...input, copies: withLines },
      provenance: {
        draftLines: { ...state, lines },
        editedByIds:
          edited && !campaign.editedByIds.includes(userId)
            ? [...campaign.editedByIds, userId]
            : campaign.editedByIds,
        clearFailure:
          !!failure &&
          lines.some(
            ({ key, author }) => key === failure.key && author === 'HUMAN'
          ),
      },
    };
  }

  // The campaign as it is stored, in the shape of a save
  private _stored(campaign: AdCampaignRow): AdDraftInput {
    return {
      name: campaign.name,
      objective: campaign.objective,
      landingUrl: campaign.landingUrl,
      platforms: campaign.platforms,
      audience: campaign.audience as unknown as AdAudience,
      dailyBudgetCents: campaign.dailyBudgetCents,
      copies: [],
      assets: campaign.assets.map(({ id, mediaId }) => ({ id, mediaId })),
    };
  }

  // The organization of the body must be one the user administers
  private async _adminOrg(userId: string, orgId: string) {
    const orgs = await this._adsRepository.adminOrgs(userId);
    if (!orgs.some(({ id }) => id === orgId)) {
      throw new NotFoundException('Organization not found.');
    }
  }

  private async _checkMedia(orgId: string, assets: { mediaId: string }[]) {
    const ids = [...new Set(assets.map(({ mediaId }) => mediaId))];
    const media = await this._adsRepository.orgMedia(orgId, ids);
    if (media.length !== ids.length) {
      throw new BadRequestException(
        'This file is not in the media of the organization.'
      );
    }
  }

  private async _allowedOrgIds(userId: string, orgIds?: string[]) {
    const admin = (await this._adsRepository.adminOrgs(userId)).map(
      ({ id }) => id
    );

    return orgIds ? admin.filter((id) => orgIds.includes(id)) : admin;
  }

  private async _find(orgIds: string[], id: string) {
    const campaign = await this._adsRepository.findOne(orgIds, id);
    if (!campaign) {
      throw new NotFoundException('Campaign not found.');
    }

    return campaign;
  }

  private async _view(orgIds: string[], id: string) {
    const [view] = await this._toViews([await this._find(orgIds, id)]);

    return view;
  }

  private async _toViews(rows: AdCampaignRow[]): Promise<AdCampaignView[]> {
    const userIds = [
      ...new Set(
        rows.flatMap((row) => [
          ...row.editedByIds,
          ...row.copies.flatMap(({ authorId }) => (authorId ? [authorId] : [])),
          ...(
            (row.draftLines as unknown as AdDraftState | null)?.lines ?? []
          ).flatMap(({ editedById }) => (editedById ? [editedById] : [])),
        ])
      ),
    ];
    const users = userIds.length
      ? await this._adsRepository.userNames(userIds)
      : [];
    const names = new Map(users.map(({ id, name }) => [id, name ?? '']));
    const losing = rows.length
      ? await this._adsRepository.losingMoneyAlerts(rows.map(({ id }) => id))
      : {};
    const proposals = rows.length
      ? await this._adsRepository.openProposals(rows.map(({ id }) => id))
      : {};

    return rows.map((row) => {
      // C5-2: the campaign's own rows are the ones of its version; the rows
      // of a higher version belong to its open proposal
      const ofVersion = <T extends { version: number }>(items: T[]) =>
        items.filter(({ version }) => version === row.version);
      const copies = ofVersion(row.copies);
      const assets = ofVersion(row.assets);
      const variants = ofVersion(row.variants);
      const locked = new Set(variants.map(({ copyId }) => copyId));

      return {
        id: row.id,
        organization: { id: row.organization.id, name: row.organization.name },
        currency: row.organization.adsCurrency,
        name: row.name,
        objective: row.objective,
        status: row.status,
        trackingKey: row.trackingKey,
        landingUrl: row.landingUrl,
        platforms: row.platforms,
        audience: row.audience as unknown as AdAudience,
        dailyBudgetCents: row.dailyBudgetCents,
        pendingDailyBudgetCents: row.pendingDailyBudgetCents,
        version: row.version,
        createdByAi: row.createdByAi,
        createdBy: row.createdBy
          ? { id: row.createdBy.id, name: row.createdBy.name ?? '' }
          : null,
        editedBy: row.editedByIds.flatMap((id) =>
          names.has(id) ? [{ id, name: names.get(id)! }] : []
        ),
        approvedBy: row.approvedBy
          ? { id: row.approvedBy.id, name: row.approvedBy.name ?? '' }
          : null,
        approvedAt: row.approvedAt,
        startedAt: row.startedAt,
        endedAt: row.endedAt,
        createdAt: row.createdAt,
        copies: copies.map((copy) => ({
          id: copy.id,
          name: copy.name,
          text: copy.text,
          author: copy.author,
          authorName: copy.authorId ? names.get(copy.authorId) ?? null : null,
          originalAiText: copy.originalAiText,
          enabled: copy.enabled,
          pending: copy.pending,
          locked: locked.has(copy.id),
        })),
        assets: assets.map((asset) => ({
          id: asset.id,
          label: asset.label,
          mediaId: asset.mediaId,
          name: asset.media.name,
          path: asset.media.path,
          thumbnail: asset.media.thumbnail,
          kind: asset.kind,
          enabled: asset.enabled,
          pending: asset.pending,
        })),
        variants: variants.map(({ id, code, copyId, assetId }) => ({
          id,
          code,
          copyId,
          assetId,
        })),
        hasPendingChanges:
          row.pendingDailyBudgetCents !== null ||
          copies.some(({ pending }) => pending) ||
          assets.some(({ pending }) => pending),
        metrics: null,
        brief: row.brief,
        draft: this._draftView(row, names),
        deployments: row.deployments
          .filter(({ adAccount }) => !adAccount.deletedAt)
          .map((deployment) => ({
            platform: deployment.platform,
            account: {
              id: deployment.adAccount.id,
              name: deployment.adAccount.name,
              status: deployment.adAccount.status,
            },
            dailyBudgetCents: deployment.dailyBudgetCents,
            nativeType: deployment.nativeType,
            texts: deployment.texts as unknown as AdDeployedText[],
            interests: deployment.interests as unknown as AdDeployedInterest[],
            syncStatus: deployment.syncStatus,
            syncError: deployment.syncError,
            syncedAt: deployment.syncedAt,
          })),
        // F-1: an account in another currency is not one a campaign runs on
        connectedPlatforms: row.organization.adAccounts
          .filter(({ currency }) => currency === row.organization.adsCurrency)
          .map(({ platform }) => platform),
        losingMoney: this._losingMoneyView(row.status, losing[row.id]),
        proposal: proposals[row.id] ?? null,
      };
    });
  }

  // C6-2: the items of one campaign: a campaign waiting for approval, its
  // READY proposal, and its changes waiting while it runs
  private _approvalItems(
    row: AdWaitingCampaign,
    remainingCents: number | null
  ): AdApprovalItem[] {
    const ofVersion = (version: number) => ({
      copies: row.copies.filter((copy) => copy.version === version),
      assets: row.assets.filter((asset) => asset.version === version),
    });
    const enabled = <T extends { enabled: boolean }>(rows: T[]) =>
      rows.filter((item) => item.enabled);
    const item = (
      kind: AdApprovalItem['kind'],
      version: number,
      dailyBudgetCents: number,
      changes: AdApprovalItem['changes'],
      updatedAt: Date
    ): AdApprovalItem => {
      const { copies, assets } = ofVersion(version);
      const asset = enabled(assets)[0];

      return {
        kind,
        key: `${kind}:${row.id}`,
        id: row.id,
        organization: { id: row.organization.id, name: row.organization.name },
        name: row.name,
        currency: row.organization.adsCurrency,
        objective: row.objective,
        platforms: row.platforms,
        createdByAi: row.createdByAi,
        version,
        dailyBudgetCents,
        copy: enabled(copies)[0]?.text ?? null,
        image: asset
          ? {
              path: asset.media.path,
              thumbnail: asset.media.thumbnail,
              kind: asset.kind,
            }
          : null,
        copies: enabled(copies).length,
        assets: enabled(assets).length,
        changes,
        remainingCents,
        waitingSince: updatedAt.toISOString(),
        expectedUpdatedAt: updatedAt.toISOString(),
      };
    };
    const items: AdApprovalItem[] = [];

    if (row.status === AdCampaignStatus.AWAITING_APPROVAL) {
      items.push(
        item('CAMPAIGN', row.version, row.dailyBudgetCents, [], row.updatedAt)
      );
    }

    // the rows that differ between the version that ran and the proposal
    const [proposal] = row.proposals;
    if (proposal) {
      const ran = ofVersion(proposal.version - 1);
      const next = ofVersion(proposal.version);
      const from = {
        budget: row.dailyBudgetCents,
        copies: enabled(ran.copies).filter(({ pending }) => !pending).length,
        assets: enabled(ran.assets).filter(({ pending }) => !pending).length,
      };
      const to = {
        budget: proposal.dailyBudgetCents,
        copies: enabled(next.copies).length,
        assets: enabled(next.assets).length,
      };
      items.push(
        item(
          'PROPOSAL',
          proposal.version,
          proposal.dailyBudgetCents,
          (['budget', 'copies', 'assets'] as const)
            .filter((key) => from[key] !== to[key])
            .map((key) => ({ key, from: from[key], to: to[key] })),
          proposal.updatedAt
        )
      );
    }

    // the rule of the Ads "Changes waiting for approval" chip: any pending
    // row, even one saved off
    const { copies, assets } = ofVersion(row.version);
    if (
      RUNNING.includes(row.status) &&
      (row.pendingDailyBudgetCents !== null ||
        copies.some(({ pending }) => pending) ||
        assets.some(({ pending }) => pending))
    ) {
      // a row counts the enabled ones, like the item's copies and assets
      const count = (rows: { enabled: boolean; pending: boolean }[]) => ({
        from: enabled(rows).filter(({ pending }) => !pending).length,
        to: enabled(rows).length,
      });
      const counts = { copies: count(copies), assets: count(assets) };
      items.push(
        item(
          'CHANGES',
          row.version,
          row.pendingDailyBudgetCents ?? row.dailyBudgetCents,
          [
            ...(row.pendingDailyBudgetCents !== null
              ? [
                  {
                    key: 'budget' as const,
                    from: row.dailyBudgetCents,
                    to: row.pendingDailyBudgetCents,
                  },
                ]
              : []),
            ...(['copies', 'assets'] as const)
              .filter((key) => counts[key].from !== counts[key].to)
              .map((key) => ({ key, ...counts[key] })),
          ],
          row.updatedAt
        )
      );
    }

    return items;
  }

  private _losingMoneyView(
    status: AdCampaignStatus,
    alert?: { createdAt: Date; data: Prisma.JsonValue; choice: string | null }
  ): AdLosingMoneyView | null {
    if (status !== AdCampaignStatus.ACTIVE || !alert || alert.choice) {
      return null;
    }
    const data = alert.data as unknown as AdLosingMoneyView;

    return {
      at: alert.createdAt.toISOString(),
      roas: data.roas,
      spentCents: data.spentCents,
      revenueCents: data.revenueCents,
    };
  }

  // A copy line takes its text and author from the copy row: that is where a
  // person edits it
  private _draftView(
    row: AdCampaignRow,
    names: Map<string, string>
  ): AdCampaignView['draft'] {
    if (!row.createdByAi) {
      return null;
    }
    const state = row.draftLines as unknown as AdDraftState | null;
    const person = (id: string | null) =>
      id && names.has(id) ? { id, name: names.get(id)! } : null;

    return {
      startedAt: state?.startedAt ?? null,
      from: state?.from ?? 1,
      sources: state?.sources ?? null,
      lines: (state?.lines ?? []).map((line) => {
        const copy = row.copies.find(({ id }) => id === line.copyId);
        const edited = copy
          ? {
              value: copy.text,
              author: copy.author,
              originalAi: copy.originalAiText,
              editedById: copy.authorId,
            }
          : {};
        const view = { ...line, ...edited };

        return { ...view, editedBy: person(view.editedById) };
      }),
      failure: row.draftFailure as unknown as AdDraftFailure | null,
    };
  }
}
