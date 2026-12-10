import { Injectable } from '@nestjs/common';
import { Prisma, SocialCommentStatus, SocialCommentVia } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { SocialCommentItem } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';

const PAGE_SIZE = 30;

// The only Integration read that carries the credentials: the network service
// needs the token to call the provider, nothing returned to a client uses it
const CHANNEL = {
  id: true,
  internalId: true,
  organizationId: true,
  name: true,
  customName: true,
  picture: true,
  providerIdentifier: true,
  type: true,
  token: true,
  disabled: true,
  tokenExpiration: true,
  refreshToken: true,
  profile: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
  inBetweenSteps: true,
  refreshNeeded: true,
  postingTimes: true,
  customInstanceDetails: true,
  customerId: true,
  rootInternalId: true,
  additionalSettings: true,
} satisfies Prisma.IntegrationSelect;

// What a comment shows about its channel, never the credentials
const COMMENT_VIEW = {
  id: true,
  organizationId: true,
  integrationId: true,
  monitorId: true,
  externalId: true,
  externalPostId: true,
  postId: true,
  postUrl: true,
  postText: true,
  authorExternalId: true,
  authorHandle: true,
  authorName: true,
  text: true,
  commentedAt: true,
  status: true,
  reason: true,
  detail: true,
  tone: true,
  replyText: true,
  replyExternalId: true,
  repliedVia: true,
  repliedById: true,
  repliedAt: true,
  createdAt: true,
  updatedAt: true,
  integration: {
    select: {
      id: true,
      name: true,
      picture: true,
      providerIdentifier: true,
    },
  },
  // The member's name only, never the e-mail
  repliedBy: { select: { name: true } },
} satisfies Prisma.SocialCommentSelect;

export type CommentFinish = Prisma.SocialCommentUncheckedUpdateInput;

@Injectable()
export class CommentsRepository {
  constructor(
    private _monitor: PrismaRepository<'commentMonitor'>,
    private _comment: PrismaRepository<'socialComment'>,
    private _integration: PrismaRepository<'integration'>,
    private _post: PrismaRepository<'post'>,
    private _user: PrismaRepository<'user'>
  ) {}

  monitor(id: string) {
    return this._monitor.model.commentMonitor.findUnique({ where: { id } });
  }

  monitorByIntegration(orgId: string, integrationId: string) {
    return this._monitor.model.commentMonitor.findFirst({
      where: { organizationId: orgId, integrationId },
    });
  }

  // Nothing older than startedAt is ever collected, so a monitor that is
  // created or switched on again starts from now, with no cursor and no pause.
  // Switching on one that is already on changes nothing
  async upsertMonitor(orgId: string, integrationId: string, enabled: boolean) {
    const current = await this.monitorByIntegration(orgId, integrationId);
    if (!current) {
      return this._monitor.model.commentMonitor.upsert({
        where: { integrationId },
        create: {
          organizationId: orgId,
          integrationId,
          enabled,
          startedAt: new Date(),
        },
        update: { enabled },
      });
    }

    return this._monitor.model.commentMonitor.update({
      where: { id: current.id },
      data:
        enabled && !current.enabled
          ? {
              enabled,
              startedAt: new Date(),
              cursor: Prisma.JsonNull,
              pausedReason: null,
            }
          : { enabled },
    });
  }

  // The active channels of the organization with their monitor, never the
  // credentials
  channelsWithMonitor(orgId: string) {
    return this._integration.model.integration.findMany({
      where: { organizationId: orgId, deletedAt: null, inBetweenSteps: false },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        picture: true,
        providerIdentifier: true,
        commentMonitor: { select: { enabled: true, pausedReason: true } },
      },
    });
  }

  // Whether the channel exists in the organization, and if it still lives
  channelState(orgId: string, integrationId: string) {
    return this._integration.model.integration.findFirst({
      where: { id: integrationId, organizationId: orgId },
      select: { id: true, providerIdentifier: true, deletedAt: true },
    });
  }

  setPaused(id: string, pausedReason: string | null) {
    return this._monitor.model.commentMonitor.update({
      where: { id },
      data: { pausedReason },
      select: { id: true },
    });
  }

  // A successful poll: the new cursor and no pause
  finishPoll(id: string, cursor: Prisma.InputJsonValue | null) {
    return this._monitor.model.commentMonitor.update({
      where: { id },
      data: {
        cursor: cursor ?? Prisma.JsonNull,
        lastPolledAt: new Date(),
        pausedReason: null,
      },
      select: { id: true },
    });
  }

  channel(integrationId: string) {
    return this._integration.model.integration.findUnique({
      where: { id: integrationId },
      select: CHANNEL,
    });
  }

  async storeNew(
    monitor: { id: string; organizationId: string; integrationId: string },
    items: SocialCommentItem[],
    postIds: Map<string, string>
  ) {
    if (!items.length) {
      return 0;
    }

    const { count } = await this._comment.model.socialComment.createMany({
      data: items.map((item) => ({
        organizationId: monitor.organizationId,
        integrationId: monitor.integrationId,
        monitorId: monitor.id,
        externalId: item.externalId,
        externalPostId: item.externalPostId,
        postId: postIds.get(item.externalPostId) ?? null,
        postUrl: item.postUrl,
        postText: item.postText,
        authorExternalId: item.authorExternalId,
        authorHandle: item.authorHandle,
        authorName: item.authorName,
        text: item.text,
        commentedAt: item.commentedAt,
      })),
      skipDuplicates: true,
    });

    return count;
  }

  // A NEW comment older than `before` waits for a member: the AI never answers
  // a backlog, nor what was left when a monitor is switched on again
  async pendOlderThan(monitorId: string, before: Date) {
    const { count } = await this._comment.model.socialComment.updateMany({
      where: { monitorId, status: 'NEW', commentedAt: { lt: before } },
      data: { status: 'PENDING', reason: 'too_old' },
    });

    return count;
  }

  // The newest first, so a busy channel answers what was just written
  async newIds(monitorId: string, take: number) {
    const rows = await this._comment.model.socialComment.findMany({
      where: { monitorId, status: 'NEW' },
      orderBy: { commentedAt: 'desc' },
      take,
      select: { id: true },
    });

    return rows.map((row) => row.id);
  }

  // The comment and what the network call needs, for the claim and the send
  forSending(id: string) {
    return this._comment.model.socialComment.findUnique({
      where: { id },
      select: {
        id: true,
        organizationId: true,
        integrationId: true,
        externalId: true,
      },
    });
  }

  // The comment with what the processing rules compare it to: the channel's
  // own ids, never its credentials
  forProcessing(id: string) {
    return this._comment.model.socialComment.findUnique({
      where: { id },
      select: {
        id: true,
        organizationId: true,
        integrationId: true,
        status: true,
        postText: true,
        authorExternalId: true,
        authorHandle: true,
        text: true,
        integration: {
          select: {
            id: true,
            internalId: true,
            profile: true,
            providerIdentifier: true,
            deletedAt: true,
          },
        },
      },
    });
  }

  get(orgId: string, id: string) {
    return this._comment.model.socialComment.findFirst({
      where: { id, organizationId: orgId },
      select: COMMENT_VIEW,
    });
  }

  async list(
    orgId: string,
    query: {
      integrationId?: string;
      status?: SocialCommentStatus;
      page: number;
    }
  ) {
    const where: Prisma.SocialCommentWhereInput = {
      organizationId: orgId,
      ...(query.integrationId ? { integrationId: query.integrationId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    // One extra row tells whether there is a next page
    const rows = await this._comment.model.socialComment.findMany({
      where,
      orderBy: { commentedAt: 'desc' },
      skip: query.page * PAGE_SIZE,
      take: PAGE_SIZE + 1,
      select: COMMENT_VIEW,
    });

    return {
      comments: rows.slice(0, PAGE_SIZE),
      hasMore: rows.length > PAGE_SIZE,
    };
  }

  // The display name of a member, never the e-mail
  async memberName(userId: string) {
    const user = await this._user.model.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });

    return user?.name ?? null;
  }

  // Moves a comment that still waits (or failed) to SKIPPED. False means it
  // was in another status
  async ignore(id: string, detail: string | null) {
    const { count } = await this._comment.model.socialComment.updateMany({
      where: { id, status: { in: ['NEW', 'PENDING', 'FAILED'] } },
      data: { status: 'SKIPPED', reason: 'ignored', detail },
    });

    return count === 1;
  }

  // A member settles a reply stuck in REPLYING since before `stuckBefore`.
  // False means it moved on, or may still be on its way
  async resolveReplying(id: string, stuckBefore: Date, data: CommentFinish) {
    const { count } = await this._comment.model.socialComment.updateMany({
      where: { id, status: 'REPLYING', updatedAt: { lt: stuckBefore } },
      data,
    });

    return count === 1;
  }

  // One statement moves the comment to REPLYING, so only one caller gets true.
  // The via is stored here so a FAILED row still knows who tried
  async claim(
    id: string,
    from: SocialCommentStatus[],
    replyText: string,
    via: SocialCommentVia,
    userId?: string
  ) {
    const { count } = await this._comment.model.socialComment.updateMany({
      where: { id, status: { in: from } },
      data: {
        status: 'REPLYING',
        replyText,
        repliedVia: via,
        repliedById: userId ?? null,
      },
    });

    return count === 1;
  }

  finish(id: string, data: CommentFinish) {
    return this._comment.model.socialComment.update({
      where: { id },
      data,
      select: { id: true },
    });
  }

  // Writes an outcome only while the comment is still NEW, mirroring claim: a
  // member's reply or an overlapping run is never overwritten. False means the
  // row moved on
  async finishIfNew(id: string, data: CommentFinish) {
    const { count } = await this._comment.model.socialComment.updateMany({
      where: { id, status: 'NEW' },
      data,
    });

    return count === 1;
  }

  async deleteForIntegrations(orgId: string, integrationIds: string[]) {
    if (!integrationIds.length) {
      return;
    }

    await this._comment.model.socialComment.deleteMany({
      where: { organizationId: orgId, integrationId: { in: integrationIds } },
    });
    await this._monitor.model.commentMonitor.deleteMany({
      where: { organizationId: orgId, integrationId: { in: integrationIds } },
    });
  }

  // releaseId (the platform post id) -> the Postiz post
  async postIdsByRelease(integrationId: string, releaseIds: string[]) {
    const map = new Map<string, string>();
    if (!releaseIds.length) {
      return map;
    }

    const posts = await this._post.model.post.findMany({
      where: {
        integrationId,
        releaseId: { in: releaseIds },
        deletedAt: null,
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true, releaseId: true },
    });

    for (const post of posts) {
      if (post.releaseId && !map.has(post.releaseId)) {
        map.set(post.releaseId, post.id);
      }
    }

    return map;
  }
}
