import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AdAssetKind,
  AdAuthor,
  AdCampaignStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
  Prisma,
} from '@prisma/client';
import {
  AdAudience,
  AdCampaignRow,
  AdDraftInput,
  AdsRepository,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import {
  AdDraftDto,
  AdLimitsDto,
  AdListQueryDto,
} from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';

// One minimum for every currency: 5.00 a day per platform
export const MIN_DAILY_PER_PLATFORM_CENTS = 500;
export const GOOGLE_DESCRIPTION_MAX = 90;
export const LANDING_TIMEOUT_MS = 5000;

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
    | 'platform_connected';
  ok: boolean;
  blocking: boolean;
  params?: Record<string, string | number>;
}

export interface AdLimitView {
  organization: { id: string; name: string };
  currency: AdCurrency;
  limitCents: number | null;
  warnPercent: number;
  spentCents: number;
  committedDailyCents: number;
  runningCount: number;
  daysLeft: number;
  resetsOn: string;
  currencyLocked: boolean;
}

export type AdDecision =
  | { ok: true; campaign: AdCampaignView }
  | { ok: false; checks: AdCheck[]; campaign: AdCampaignView }
  | { ok: false; reason: 'OVER_LIMIT'; maxDailyCents: number | null };

const EDITABLE: AdCampaignStatus[] = [
  AdCampaignStatus.DRAFT,
  AdCampaignStatus.AWAITING_APPROVAL,
];

// The list order of the Ads screen
const STATUS_RANK: AdCampaignStatus[] = [
  AdCampaignStatus.AWAITING_APPROVAL,
  AdCampaignStatus.APPROVED,
  AdCampaignStatus.PAUSED,
  AdCampaignStatus.DRAFT,
  AdCampaignStatus.ENDED,
];

const rankOf = (status: AdCampaignStatus) => {
  const rank = STATUS_RANK.indexOf(status);

  return rank === -1 ? STATUS_RANK.length : rank;
};

@Injectable()
export class AdsService {
  constructor(private _adsRepository: AdsRepository) {}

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

    return this._toViews(
      [...rows].sort(
        (a, b) =>
          rankOf(a.status) - rankOf(b.status) ||
          b.updatedAt.getTime() - a.updatedAt.getTime()
      )
    );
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
    // approved meanwhile is left alone
    const done = await this._adsRepository.replaceDraft(
      id,
      userId,
      this._input(body),
      {
        from: EDITABLE,
        status: AdCampaignStatus.DRAFT,
        organizationId: body.organizationId,
      }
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

  // Approve and resume are decided against the checks and the limit of now
  async approve(userId: string, id: string) {
    return this._decide(
      userId,
      id,
      [AdCampaignStatus.AWAITING_APPROVAL],
      'approve'
    );
  }

  resume(userId: string, id: string) {
    return this._decide(userId, id, [AdCampaignStatus.PAUSED], 'resume');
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

  pause(userId: string, id: string) {
    return this._move(
      userId,
      id,
      [AdCampaignStatus.APPROVED],
      { status: AdCampaignStatus.PAUSED },
      'paused'
    );
  }

  end(userId: string, id: string) {
    return this._move(
      userId,
      id,
      [AdCampaignStatus.APPROVED, AdCampaignStatus.PAUSED],
      { status: AdCampaignStatus.ENDED, endedAt: new Date() },
      'ended'
    );
  }

  async limits(userId: string, orgIds?: string[]): Promise<AdLimitView[]> {
    const orgs = (await this._adsRepository.adminOrgs(userId)).filter(
      ({ id }) => !orgIds || orgIds.includes(id)
    );
    const committed = await this._adsRepository.committedDailyCents(
      orgs.map(({ id }) => id)
    );
    const now = new Date();
    const daysInMonth = new Date(
      now.getFullYear(),
      now.getMonth() + 1,
      0
    ).getDate();
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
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

        return {
          organization: { id: org.id, name: org.name },
          currency: org.adsCurrency,
          limitCents: org.adsMonthlyLimitCents,
          warnPercent: org.adsWarnPercent,
          // nothing runs in A
          spentCents: 0,
          committedDailyCents: committed[org.id] ?? 0,
          runningCount: counts[AdCampaignStatus.APPROVED],
          daysLeft: daysInMonth - now.getDate() + 1,
          resetsOn,
          currencyLocked,
        };
      })
    );
  }

  // excludeCurrent: the daily budget of the campaign when it is already part
  // of committedDailyCents
  fits(limit: AdLimitView, newDailyCents: number, excludeCurrent = 0) {
    if (limit.limitCents === null) {
      return { fits: true, maxDailyCents: null };
    }

    const available =
      limit.limitCents -
      limit.spentCents -
      (limit.committedDailyCents - excludeCurrent) * limit.daysLeft;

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
      if (
        row.currency !== org.adsCurrency &&
        (await this._adsRepository.hasLiveCampaign(org.id))
      ) {
        throw new BadRequestException(
          'The currency can change only while no campaign is approved or running.'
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

    if (view.platforms.includes(AdPlatform.GOOGLE_ADS)) {
      checks.push({
        key: 'google_length',
        ok: long === 0,
        blocking: false,
        params: { count: long, max: GOOGLE_DESCRIPTION_MAX },
      });
    }

    // Nothing is deployed in A, so a missing account only warns
    for (const platform of view.platforms) {
      checks.push({
        key: 'platform_connected',
        ok: false,
        blocking: false,
        params: { platform },
      });
    }

    return checks;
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

  // A status change that writes nothing else
  private async _move(
    userId: string,
    id: string,
    from: AdCampaignStatus[],
    data: Prisma.AdCampaignUncheckedUpdateManyInput,
    what: string
  ) {
    const orgIds = await this._allowedOrgIds(userId);
    const campaign = await this._find(orgIds, id);
    if (!from.includes(campaign.status)) {
      throw new ConflictException(
        `The campaign is ${campaign.status}, it cannot be ${what}.`
      );
    }

    if (!(await this._adsRepository.transition(id, from, data))) {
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
    action: 'approve' | 'resume'
  ): Promise<AdDecision> {
    const orgIds = await this._allowedOrgIds(userId);
    const campaign = await this._find(orgIds, id);
    if (!from.includes(campaign.status)) {
      throw new ConflictException(
        `The campaign is ${campaign.status}, it cannot be ${action}d.`
      );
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
        : await this._adsRepository.transition(
            id,
            from,
            { status: AdCampaignStatus.APPROVED },
            campaign.updatedAt
          );
    if (!done) {
      throw new ConflictException('The campaign changed, open it again.');
    }

    return { ok: true, campaign: await this._view(orgIds, id) };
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
      // the API has no author: what a person writes is human
      copies: body.copies.map((copy) => ({
        id: copy.id,
        name: copy.name,
        text: copy.text,
        author: AdAuthor.HUMAN,
      })),
      assets: body.assets.map(({ id, mediaId }) => ({ id, mediaId })),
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
        ])
      ),
    ];
    const users = userIds.length
      ? await this._adsRepository.userNames(userIds)
      : [];
    const names = new Map(users.map(({ id, name }) => [id, name ?? '']));

    return rows.map((row) => {
      const locked = new Set(row.variants.map(({ copyId }) => copyId));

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
        copies: row.copies.map((copy) => ({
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
        assets: row.assets.map((asset) => ({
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
        variants: row.variants.map(({ id, code, copyId, assetId }) => ({
          id,
          code,
          copyId,
          assetId,
        })),
        hasPendingChanges:
          row.pendingDailyBudgetCents !== null ||
          row.copies.some(({ pending }) => pending) ||
          row.assets.some(({ pending }) => pending),
      };
    });
  }
}
