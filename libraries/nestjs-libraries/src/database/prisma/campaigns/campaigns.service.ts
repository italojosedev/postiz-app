import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  AdCurrency,
  CampaignPassReason,
  CampaignStatus,
  Prisma,
} from '@prisma/client';
import { escape } from 'lodash';
import {
  CampaignChange,
  CampaignChannel,
  CampaignRow,
  CampaignsRepository,
} from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.repository';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import {
  ApproveCampaignDto,
  DraftDecisionDto,
  CampaignVersionDto,
  CreateCampaignDto,
  PassCampaignDto,
  ReworkCampaignDto,
} from '@gitroom/nestjs-libraries/dtos/campaigns/campaign.dto';

export interface CampaignFailure {
  at: string;
  channels: {
    integrationId: string;
    problem: 'DISCONNECTED' | 'INVALID_POST' | 'HELD_BACK';
  }[];
}

// A channel approve would refuse, with what validatePosts said about its post
export interface CampaignChannelProblem {
  integrationId: string;
  name: string | null;
  problem: 'DISCONNECTED' | 'INVALID_POST';
  reason: string | null;
}

export interface CampaignView {
  id: string;
  organization: { id: string; name: string };
  name: string;
  status: CampaignStatus;
  publishDate: string;
  version: number;
  copy: string;
  imagePrompt: string | null;
  imageUrl: string | null;
  budgetCents: number;
  videoSeconds: number | null;
  renderMinutes: number | null;
  channels: (CampaignChannel & {
    name: string;
    picture: string | null;
    providerIdentifier: string;
    scheduledAt: string;
  })[];
  changes: CampaignChange[];
  reworkNote: string | null;
  passReason: CampaignPassReason | null;
  decidedAt: string | null;
  failure: CampaignFailure | null;
  remainingCents: number | null;
  currency: AdCurrency;
  renderPosition: number | null;
  workerLastSeenAt: string | null;
  renderWaiting: boolean;
}

// A draft post waiting in Approvals: approving schedules it at its date, on
// its channel. expectedUpdatedAt is the draft as the queue showed it
export interface DraftApprovalItem {
  id: string;
  organization: { id: string; name: string };
  publishDate: string;
  content: string;
  media: { path: string; thumbnail: string | null }[];
  comments: number;
  channel: {
    integrationId: string;
    name: string;
    picture: string | null;
    providerIdentifier: string;
  };
  expectedUpdatedAt: string;
}

// An approve of a draft refused before anything changed
export type DraftDecision =
  | { ok: true }
  | {
      ok: false;
      problem: CampaignChannelProblem['problem'];
      reason: string | null;
    };

export interface RenderQueueItem {
  id: string;
  name: string;
  imagePrompt: string | null;
  imageUrl: string | null;
  videoSeconds: number;
  priority: number;
}

type PostValidation = Awaited<
  ReturnType<PostsService['validatePosts']>
>[number];

const DECIDABLE: CampaignStatus[] = [
  CampaignStatus.AWAITING,
  CampaignStatus.FAILED,
];

// The render worker is offline when it last checked in more than this ago
const WORKER_OFFLINE_MS = 10 * 60 * 1000;

@Injectable()
export class CampaignsService {
  private readonly _logger = new Logger(CampaignsService.name);

  constructor(
    private _campaignsRepository: CampaignsRepository,
    private _postsService: PostsService,
    private _adsService: AdsService
  ) {}

  organizations(userId: string) {
    return this._campaignsRepository.deciderOrgIds(userId);
  }

  // An active ADMIN or SUPERADMIN of the organization, the ones who decide
  async isDecider(userId: string, organizationId: string) {
    return (await this.organizations(userId)).some(
      ({ id }) => id === organizationId
    );
  }

  async list(
    userId: string,
    statuses: CampaignStatus[],
    orgIds?: string[],
    renderWaiting = false
  ) {
    const allowed = await this._allowedOrgIds(userId, orgIds);
    if (renderWaiting) {
      const pending = await this._campaignsRepository.findRenderPending(
        allowed
      );
      const views = await this._toViews(
        pending.filter(({ status }) => statuses.includes(status))
      );

      return views.filter((view) => view.renderWaiting);
    }

    const rows = await this._campaignsRepository.findMany(allowed, statuses);

    // FAILED first, then the rest; the repository already sorted by publishDate
    const rank = (row: CampaignRow) =>
      row.status === CampaignStatus.FAILED ? 0 : 1;

    return this._toViews([...rows].sort((a, b) => rank(a) - rank(b)));
  }

  async counts(userId: string, orgIds?: string[]) {
    return this._campaignsRepository.countByStatus(
      await this._allowedOrgIds(userId, orgIds)
    );
  }

  async summary(userId: string, from: Date, to: Date, orgIds?: string[]) {
    const allowed = await this._allowedOrgIds(userId, orgIds);
    const rows = await this._campaignsRepository.findDecided(allowed, from, to);

    return this._toViews(
      rows.filter(({ status }) => status !== CampaignStatus.AWAITING)
    );
  }

  async heartbeat(orgId: string) {
    await this._campaignsRepository.touchWorker(orgId, new Date());
  }

  // The render worker of the organization checked in within
  // WORKER_OFFLINE_MS (C5-8: an Ads cut waits only for an online one)
  async workerOnline(orgId: string) {
    const lastSeen = (await this._campaignsRepository.workersLastSeen([orgId]))[
      orgId
    ];

    return !!lastSeen && Date.now() - lastSeen.getTime() <= WORKER_OFFLINE_MS;
  }

  async renderQueue(orgId: string): Promise<RenderQueueItem[]> {
    const queue = await this._campaignsRepository.renderQueue(orgId);

    return queue.map((campaign) => ({
      id: campaign.id,
      name: campaign.name,
      imagePrompt: campaign.versions[0].imagePrompt,
      imageUrl: campaign.versions[0].imageUrl,
      videoSeconds: campaign.versions[0].videoSeconds,
      priority: campaign.renderPriority,
    }));
  }

  async markRendered(orgId: string, id: string) {
    const done = await this._campaignsRepository.markRendered(
      orgId,
      id,
      new Date()
    );
    if (!done) {
      throw new NotFoundException('Campaign not found in the render queue.');
    }
  }

  async create(orgId: string, body: CreateCampaignDto) {
    const { id } = await this._campaignsRepository.createCampaign(orgId, {
      name: body.name,
      publishDate: new Date(body.publishDate),
      version: body.version,
    });

    return this._view([orgId], id);
  }

  async addVersion(orgId: string, id: string, body: CampaignVersionDto) {
    const campaign = await this._find([orgId], id);
    if (campaign.status !== CampaignStatus.REWORKING) {
      throw new ConflictException(
        `The campaign is ${campaign.status}, only a REWORKING campaign takes a new version.`
      );
    }

    const done = await this._campaignsRepository.addVersion(
      id,
      campaign.currentVersion + 1,
      { ...body, reworkNote: campaign.reworkNote }
    );
    if (!done) {
      const { status } = await this._find([orgId], id);
      throw new ConflictException(`The campaign is already ${status}.`);
    }

    return this._view([orgId], id);
  }

  pass(userId: string, id: string, body: PassCampaignDto) {
    return this._decide(userId, id, {
      status: CampaignStatus.PASSED,
      passReason: body.reason,
      failure: Prisma.DbNull,
    });
  }

  rework(userId: string, id: string, body: ReworkCampaignDto) {
    return this._decide(userId, id, {
      status: CampaignStatus.REWORKING,
      reworkNote: body.note,
      failure: Prisma.DbNull,
    });
  }

  async approve(
    userId: string,
    id: string,
    body: ApproveCampaignDto,
    boost: boolean
  ) {
    const orgIds = await this._allowedOrgIds(userId);
    const campaign = await this._find(orgIds, id);
    if (!DECIDABLE.includes(campaign.status)) {
      throw new ConflictException(
        `The campaign is already ${campaign.status}.`
      );
    }

    const version = campaign.versions[0];
    const excluded = body.excludeIntegrationIds ?? [];
    const channels = (version.channels as unknown as CampaignChannel[]).filter(
      ({ integrationId }) => !excluded.includes(integrationId)
    );
    if (!channels.length) {
      throw new BadRequestException('Keep at least one channel.');
    }

    const group = makeId(10);
    const { posts, problems } = await this._channelPosts(
      campaign.organizationId,
      campaign.publishDate,
      { ...version, channels },
      group
    );

    const now = new Date();
    if (problems.length) {
      const done = await this._campaignsRepository.transition(id, DECIDABLE, {
        status: CampaignStatus.FAILED,
        failure: {
          at: now.toISOString(),
          channels: channels.map(({ integrationId }) => ({
            integrationId,
            problem:
              problems.find((item) => item.integrationId === integrationId)
                ?.problem ?? 'HELD_BACK',
          })),
        } satisfies CampaignFailure,
        decidedAt: now,
        decidedById: userId,
      });

      return this._decided(orgIds, id, done);
    }

    // claim the campaign first, so a double tap cannot schedule twice
    const claimed = await this._campaignsRepository.transition(id, DECIDABLE, {
      status: boost ? CampaignStatus.BOOSTED : CampaignStatus.APPROVED,
      decidedAt: now,
      decidedById: userId,
      failure: Prisma.DbNull,
      postGroup: group,
      renderQueuedAt: version.videoSeconds ? now : undefined,
      renderPriority: boost ? 1 : 0,
    });
    if (!claimed) {
      const { status } = await this._find(orgIds, id);
      throw new ConflictException(`The campaign is already ${status}.`);
    }

    try {
      const created = await this._postsService.createPost(
        campaign.organizationId,
        {
          type: 'schedule',
          shortLink: false,
          date: this._scheduledAt(campaign.publishDate, channels[0].time),
          tags: [],
          posts,
        },
        'WEB'
      );
      if (created.length !== posts.length) {
        throw new Error(
          `Scheduled ${created.length} of ${posts.length} posts.`
        );
      }
    } catch (err) {
      this._logger.error(`Campaign ${id} could not be scheduled`, err);
      // posts created before the failure would still publish
      try {
        await this._postsService.deletePost(campaign.organizationId, group);
      } catch (cleanup) {
        this._logger.error(
          `Campaign ${id} posts could not be removed`,
          cleanup
        );
      }
      await this._campaignsRepository.transition(
        id,
        [CampaignStatus.APPROVED, CampaignStatus.BOOSTED],
        {
          status: CampaignStatus.FAILED,
          failure: {
            at: new Date().toISOString(),
            channels: channels.map(({ integrationId }) => ({
              integrationId,
              problem: 'HELD_BACK',
            })),
          } satisfies CampaignFailure,
          postGroup: null,
          renderQueuedAt: null,
          renderPriority: 0,
        }
      );

      throw new BadGatewayException('The posts could not be scheduled.');
    }

    return this._view(orgIds, id);
  }

  // The draft posts of the organizations the user decides for, by publish date
  async drafts(
    userId: string,
    orgIds?: string[]
  ): Promise<DraftApprovalItem[]> {
    const allowed = await this._allowedOrgIds(userId, orgIds);
    if (!allowed.length) {
      return [];
    }

    const drafts = await this._postsService.getDraftsForApproval(allowed);

    return drafts.map((draft) => ({
      id: draft.id,
      organization: draft.organization,
      publishDate: draft.publishDate.toISOString(),
      content: draft.content,
      media: draft.media.map(({ path, thumbnail }) => ({
        path,
        thumbnail: thumbnail ?? null,
      })),
      comments: draft.comments,
      channel: {
        integrationId: draft.integration.id,
        name: draft.integration.name,
        picture: draft.integration.picture,
        providerIdentifier: draft.integration.providerIdentifier,
      },
      expectedUpdatedAt: draft.updatedAt.toISOString(),
    }));
  }

  // Schedules the draft as it is, validated like any post that is scheduled.
  // A channel that needs reconnecting or a post the channel refuses is
  // answered, and the draft stays as it was
  async approveDraft(
    userId: string,
    id: string,
    body: DraftDecisionDto
  ): Promise<DraftDecision> {
    const draft = await this._findDraft(userId, id);
    if (draft.integration.disabled || draft.integration.refreshNeeded) {
      return { ok: false, problem: 'DISCONNECTED', reason: null };
    }

    const orgId = draft.organization.id;
    const thread = await this._postsService.getPostsRecursively(
      id,
      false,
      orgId,
      true
    );
    const [validation] = await this._postsService.validatePosts(orgId, [
      {
        integration: { id: draft.integration.id },
        settings: this._parse(thread[0]?.settings, {}),
        value: thread.map((post) => ({
          content: post.content,
          image: this._parse(post.image, []),
        })),
      },
    ]);
    if (this._invalid(validation)) {
      return {
        ok: false,
        problem: 'INVALID_POST',
        reason: this._invalidReason(validation),
      };
    }

    const done = await this._postsService.approveDraft(
      orgId,
      {
        id,
        group: draft.group,
        providerIdentifier: draft.integration.providerIdentifier,
      },
      userId,
      this._shownAt(body)
    );

    return this._draftDecided(done);
  }

  // Passing a draft deletes it, the same as deleting it in the calendar
  async passDraft(userId: string, id: string, body: DraftDecisionDto) {
    const draft = await this._findDraft(userId, id);
    const done = await this._postsService.deleteDraft(
      draft.organization.id,
      { id, group: draft.group },
      this._shownAt(body)
    );

    return this._draftDecided(done);
  }

  private async _findDraft(userId: string, id: string) {
    const [draft] = await this._postsService.getDraftsForApproval(
      await this._allowedOrgIds(userId),
      id
    );
    if (!draft) {
      throw new NotFoundException('Draft not found.');
    }

    return draft;
  }

  private _shownAt(body: DraftDecisionDto) {
    return body.expectedUpdatedAt
      ? new Date(body.expectedUpdatedAt)
      : undefined;
  }

  private _draftDecided(done: boolean): { ok: true } {
    if (!done) {
      throw new ConflictException('The draft changed or was already decided.');
    }

    return { ok: true };
  }

  // The settings or the media of a post as it stores them
  private _parse<T>(value: string | null | undefined, fallback: T): T {
    try {
      return value ? JSON.parse(value) : fallback;
    } catch (err) {
      return fallback;
    }
  }

  private async _decided(orgIds: string[], id: string, done: boolean) {
    if (!done) {
      const { status } = await this._find(orgIds, id);
      throw new ConflictException(`The campaign is already ${status}.`);
    }

    return this._view(orgIds, id);
  }

  // What approving this campaign would refuse, checked before it is saved:
  // the channels not connected in the organization and the posts that
  // validatePosts rejects
  async channelProblems(orgId: string, body: CreateCampaignDto) {
    const { problems } = await this._channelPosts(
      orgId,
      new Date(body.publishDate),
      body.version,
      makeId(10)
    );

    return problems;
  }

  // The post approve schedules on each channel of a version: the copy as
  // escaped paragraphs and the image, validated like any post. A channel
  // that is not connected gets no post
  private async _channelPosts(
    orgId: string,
    publishDate: Date,
    version: {
      copy: string;
      imageUrl?: string | null;
      channels: CampaignChannel[];
    },
    group: string
  ) {
    const found = new Map(
      (
        await this._campaignsRepository.channelIntegrations(
          orgId,
          version.channels.map(({ integrationId }) => integrationId)
        )
      ).map((item) => [item.id, item])
    );
    const connected = version.channels.filter(({ integrationId }) => {
      const integration = found.get(integrationId);

      return (
        integration &&
        !integration.deletedAt &&
        !integration.disabled &&
        !integration.refreshNeeded
      );
    });

    const content = version.copy
      .split(/\n\s*\n/)
      .map(
        (paragraph) =>
          `<p>${escape(paragraph.trim()).replace(/\n/g, '<br>')}</p>`
      )
      .join('');
    const posts = connected.map((channel) => ({
      integration: { id: channel.integrationId },
      group,
      date: this._scheduledAt(publishDate, channel.time),
      settings: {
        __type: found.get(channel.integrationId).providerIdentifier,
      } as any,
      value: [
        {
          content,
          id: makeId(10),
          delay: 0,
          image: version.imageUrl
            ? [{ id: makeId(10), path: version.imageUrl }]
            : [],
        },
      ],
    }));

    const validation = posts.length
      ? await this._postsService.validatePosts(orgId, posts)
      : [];
    const invalid = validation.filter((item) => this._invalid(item));

    const problems: CampaignChannelProblem[] = version.channels.flatMap(
      ({ integrationId }): CampaignChannelProblem[] => {
        if (!connected.some((item) => item.integrationId === integrationId)) {
          return [
            {
              integrationId,
              name: found.get(integrationId)?.name ?? null,
              problem: 'DISCONNECTED',
              reason: null,
            },
          ];
        }

        const item = invalid.find(({ id }) => id === integrationId);

        return item
          ? [
              {
                integrationId,
                name: item.name,
                problem: 'INVALID_POST',
                reason: this._invalidReason(item),
              },
            ]
          : [];
      }
    );

    return { posts, problems };
  }

  // What validatePosts refuses of a post
  private _invalid(item: PostValidation) {
    return (
      !item.valid || item.errors !== true || item.emptyContent || item.tooLong
    );
  }

  private _invalidReason(item: PostValidation) {
    return item.emptyContent
      ? 'The post should have at least one character or one image'
      : !item.valid
      ? item.settingsError || 'Please fix your settings'
      : item.errors !== true
      ? item.errors
      : `The maximum characters is ${item.maximumCharacters}`;
  }

  // The publish date with its UTC hours and minutes replaced by the channel time
  private _scheduledAt(publishDate: Date, time: string) {
    const [hours, minutes] = time.split(':').map(Number);
    const date = new Date(publishDate);
    date.setUTCHours(hours, minutes, 0, 0);

    return date.toISOString();
  }

  private async _decide(
    userId: string,
    id: string,
    data: {
      status: CampaignStatus;
      passReason?: CampaignPassReason;
      reworkNote?: string;
      failure?: typeof Prisma.DbNull;
    }
  ) {
    const orgIds = await this._allowedOrgIds(userId);
    await this._find(orgIds, id);

    const done = await this._campaignsRepository.transition(id, DECIDABLE, {
      ...data,
      decidedAt: new Date(),
      decidedById: userId,
    });

    return this._decided(orgIds, id, done);
  }

  private async _allowedOrgIds(userId: string, orgIds?: string[]) {
    const decider = (await this._campaignsRepository.deciderOrgIds(userId)).map(
      ({ id }) => id
    );

    return orgIds ? decider.filter((id) => orgIds.includes(id)) : decider;
  }

  private async _find(orgIds: string[], id: string) {
    const campaign = await this._campaignsRepository.findOne(orgIds, id);
    if (!campaign) {
      throw new NotFoundException('Campaign not found.');
    }

    return campaign;
  }

  private async _view(orgIds: string[], id: string) {
    const [view] = await this._toViews([await this._find(orgIds, id)]);

    return view;
  }

  private async _toViews(rows: CampaignRow[]): Promise<CampaignView[]> {
    const orgIds = [
      ...new Set(rows.map(({ organizationId }) => organizationId)),
    ];
    if (!orgIds.length) {
      return [];
    }

    const now = new Date();
    const [limitViews, workers] = await Promise.all([
      Promise.all(orgIds.map((orgId) => this._adsService.limitView(orgId))),
      this._campaignsRepository.workersLastSeen(orgIds),
    ]);
    const limits = Object.fromEntries(
      limitViews.map((limit) => [limit.organization.id, limit])
    );

    const queues = Object.fromEntries(
      await Promise.all(
        orgIds
          .filter((orgId) =>
            rows.some(
              (row) =>
                row.organizationId === orgId &&
                row.renderQueuedAt &&
                !row.renderedAt
            )
          )
          .map(async (orgId) => {
            const queue = await this._campaignsRepository.renderQueue(orgId);

            return [orgId, queue.map(({ id }) => id)] as const;
          })
      )
    );

    const integrations = Object.fromEntries(
      await Promise.all(
        orgIds.map(async (orgId) => {
          const ids = rows
            .filter((row) => row.organizationId === orgId)
            .flatMap((row) =>
              (row.versions[0].channels as unknown as CampaignChannel[]).map(
                ({ integrationId }) => integrationId
              )
            );
          const found = await this._campaignsRepository.channelIntegrations(
            orgId,
            ids
          );

          return [
            orgId,
            new Map(found.map((item) => [item.id, item])),
          ] as const;
        })
      )
    );

    return rows.map((row) => {
      const version = row.versions[0];
      const limit = limits[row.organizationId];
      const position = (queues[row.organizationId] ?? []).indexOf(row.id);
      const lastSeen = workers[row.organizationId] ?? null;
      const offline =
        !lastSeen || now.getTime() - lastSeen.getTime() > WORKER_OFFLINE_MS;

      return {
        id: row.id,
        organization: row.organization,
        name: row.name,
        status: row.status,
        publishDate: row.publishDate.toISOString(),
        version: version.version,
        copy: version.copy,
        imagePrompt: version.imagePrompt,
        imageUrl: version.imageUrl,
        budgetCents: version.budgetCents,
        videoSeconds: version.videoSeconds,
        renderMinutes: version.renderMinutes,
        channels: (version.channels as unknown as CampaignChannel[]).map(
          (channel) => {
            const integration = integrations[row.organizationId].get(
              channel.integrationId
            );
            const gone = !integration || !!integration.deletedAt;

            return {
              ...channel,
              name: gone ? 'Disconnected channel' : integration.name,
              picture: gone ? null : integration.picture,
              providerIdentifier: gone ? '' : integration.providerIdentifier,
              scheduledAt: this._scheduledAt(row.publishDate, channel.time),
            };
          }
        ),
        changes: (version.changes as unknown as CampaignChange[]) ?? [],
        // addVersion clears the campaign's note, so a v2 reads it from its version
        reworkNote:
          row.status === CampaignStatus.REWORKING
            ? row.reworkNote
            : version.reworkNote,
        passReason: row.passReason,
        decidedAt: row.decidedAt?.toISOString() ?? null,
        failure: row.failure as unknown as CampaignFailure | null,
        remainingCents: this._adsService.available(limit),
        currency: limit.currency,
        renderPosition: position === -1 ? null : position + 1,
        workerLastSeenAt: lastSeen?.toISOString() ?? null,
        renderWaiting:
          !!version.videoSeconds &&
          (row.status === CampaignStatus.APPROVED ||
            row.status === CampaignStatus.BOOSTED) &&
          !!row.renderQueuedAt &&
          !row.renderedAt &&
          offline,
      };
    });
  }
}
