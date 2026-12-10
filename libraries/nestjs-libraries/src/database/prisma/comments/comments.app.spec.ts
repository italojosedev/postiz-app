import 'reflect-metadata';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { TemporalService } from 'nestjs-temporal-core';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';
import { CommentsProcessorService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.processor.service';
import {
  CommentsFixture,
  createCommentsFixture,
} from '@gitroom/nestjs-libraries/database/prisma/comments/test/comments.fixture';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { AgentSettingsService } from '@gitroom/nestjs-libraries/database/prisma/agent-settings/agent.settings.service';
import { DEFAULT_COMMENT_REPLY_RULES } from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

const statusOf = async (promise: Promise<unknown>) => {
  const err = (await promise.catch((e) => e)) as {
    getStatus?: () => number;
    message?: string;
  };
  return { status: err.getStatus?.(), message: err.message };
};

describe('comments api', () => {
  let fx: CommentsFixture;
  let service: CommentsService;
  let otherOrgId: string;
  let otherComment: string;
  let userId: string;
  let blocked: string[];
  const suggest = vi.fn();

  const seed = async (data: Record<string, unknown> = {}) => {
    const monitorId = await fx.monitorFor(fx.instagram);
    const id = await fx.seedComment(fx.instagram, monitorId);
    if (Object.keys(data).length) {
      await fx.prisma.socialComment.update({ where: { id }, data });
    }
    return id;
  };
  const row = (id: string) =>
    fx.prisma.socialComment.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    fx = await createCommentsFixture();
    const user = await fx.prisma.user.create({
      data: {
        email: `member-${makeId(8)}@secret-mail.test`,
        name: 'Maria Member',
        providerName: 'LOCAL',
        timezone: 0,
      },
      select: { id: true },
    });
    userId = user.id;

    const other = await fx.prisma.organization.create({
      data: { name: `Other ${makeId(6)}` },
      select: { id: true },
    });
    otherOrgId = other.id;
    const otherChannel = await fx.prisma.integration.create({
      data: {
        organizationId: otherOrgId,
        internalId: `other-${makeId(8)}`,
        name: 'Other',
        providerIdentifier: 'instagram',
        type: 'social',
        token: 'other-token',
      },
      select: { id: true },
    });
    const otherMonitor = await fx.prisma.commentMonitor.create({
      data: {
        organizationId: otherOrgId,
        integrationId: otherChannel.id,
        enabled: true,
        startedAt: new Date(),
      },
      select: { id: true },
    });
    otherComment = (
      await fx.prisma.socialComment.create({
        data: {
          organizationId: otherOrgId,
          integrationId: otherChannel.id,
          monitorId: otherMonitor.id,
          externalId: `o-${makeId(8)}`,
          externalPostId: 'media-1',
          authorExternalId: 'a',
          authorHandle: 'other',
          authorName: 'Other',
          text: 'Hi',
          commentedAt: new Date(),
        },
        select: { id: true },
      })
    ).id;

    service = new CommentsService(
      fx.repository,
      {
        getSocialIntegration: (identifier: string) => fx.providers[identifier],
      } as unknown as IntegrationManager,
      {
        getCommentReplies: async () => ({
          ...DEFAULT_COMMENT_REPLY_RULES,
          blockedHandles: blocked,
        }),
      } as unknown as BrandHubService,
      {} as unknown as AgentSettingsService,
      {} as unknown as TemporalService,
      fx.network,
      { suggest } as unknown as CommentsProcessorService
    );
  });

  afterAll(async () => {
    await fx.prisma.socialComment.deleteMany({
      where: { organizationId: otherOrgId },
    });
    await fx.prisma.commentMonitor.deleteMany({
      where: { organizationId: otherOrgId },
    });
    await fx.prisma.integration.deleteMany({
      where: { organizationId: otherOrgId },
    });
    await fx.prisma.socialComment.deleteMany({
      where: { organizationId: fx.orgId },
    });
    await fx.prisma.user.deleteMany({ where: { id: userId } });
    await fx.prisma.organization.deleteMany({ where: { id: otherOrgId } });
    await fx.cleanup();
  });

  beforeEach(async () => {
    blocked = [];
    suggest.mockReset();
    fx.providers.instagram.replyToComment.mockReset();
    fx.providers.instagram.replyToComment.mockResolvedValue({
      replyExternalId: 'r-1',
    });
    await fx.prisma.socialComment.deleteMany({
      where: { organizationId: fx.orgId },
    });
  });

  it('lists newest first, filtered by channel and status, 30 per page', async () => {
    const igMonitor = await fx.monitorFor(fx.instagram);
    const ytMonitor = await fx.monitorFor(fx.youtube);
    const base = new Date('2026-06-01T00:00:00.000Z').getTime();
    for (let i = 0; i < 31; i++) {
      await fx.prisma.socialComment.create({
        data: {
          organizationId: fx.orgId,
          integrationId: fx.instagram,
          monitorId: igMonitor,
          externalId: `ig-${i}`,
          externalPostId: 'm',
          authorExternalId: 'a',
          authorHandle: 'h',
          authorName: 'H',
          text: `t${i}`,
          commentedAt: new Date(base + i * 1000),
          status: i === 0 ? 'FAILED' : 'NEW',
        },
      });
    }
    await fx.prisma.socialComment.create({
      data: {
        organizationId: fx.orgId,
        integrationId: fx.youtube,
        monitorId: ytMonitor,
        externalId: 'yt-1',
        externalPostId: 'm',
        authorExternalId: 'a',
        authorHandle: 'h',
        authorName: 'H',
        text: 'yt',
        commentedAt: new Date(base - 5000),
      },
    });

    const first = await service.list(fx.orgId, { page: 0 });
    expect(first.comments).toHaveLength(30);
    expect(first.hasMore).toBe(true);
    expect(first.comments[0].text).toBe('t30');
    expect(first.comments[0].channelName).toBe('Fixture instagram');

    const second = await service.list(fx.orgId, { page: 1 });
    expect(second.comments).toHaveLength(2);
    expect(second.hasMore).toBe(false);
    expect(second.comments[1].text).toBe('yt');

    const channel = await service.list(fx.orgId, {
      integrationId: fx.youtube,
      page: 0,
    });
    expect(channel.comments.map((c) => c.text)).toEqual(['yt']);

    const failed = await service.list(fx.orgId, { status: 'FAILED', page: 0 });
    expect(failed.comments.map((c) => c.text)).toEqual(['t0']);
  });

  it("another organization's comment is 404", async () => {
    for (const call of [
      () => service.reply(fx.orgId, otherComment, 'Hi', 'APP', userId),
      () => service.ignore(fx.orgId, otherComment, userId),
      () => service.retry(fx.orgId, otherComment),
      () => service.resolve(fx.orgId, otherComment, 'FAILED'),
      () => service.suggest(fx.orgId, otherComment),
    ]) {
      expect((await statusOf(call())).status).toBe(404);
    }
    expect((await row(otherComment)).status).toBe('NEW');
    expect(fx.providers.instagram.replyToComment).not.toHaveBeenCalled();
  });

  it('a member reply ignores the block list and records APP and the member', async () => {
    blocked = ['someone'];
    const id = await seed();

    const view = await service.reply(fx.orgId, id, 'Thanks!', 'APP', userId);

    expect(view.status).toBe('REPLIED');
    expect(view.repliedVia).toBe('APP');
    expect(view.repliedBy).toBe('Maria Member');
    expect(view.replyText).toBe('Thanks!');
    expect((await row(id)).repliedById).toBe(userId);
  });

  it('a reply through the MCP is refused for a blocked handle', async () => {
    blocked = ['someone'];
    const id = await seed();

    expect(
      (await statusOf(service.reply(fx.orgId, id, 'Hi', 'MCP'))).status
    ).toBe(403);
    expect((await row(id)).status).toBe('NEW');
    expect(fx.providers.instagram.replyToComment).not.toHaveBeenCalled();
  });

  it('replying to a comment the AI is answering is 409', async () => {
    const replying = await seed({ status: 'REPLYING', repliedVia: 'AUTO' });
    const replied = await seed({ status: 'REPLIED' });

    for (const id of [replying, replied]) {
      expect(
        (await statusOf(service.reply(fx.orgId, id, 'Hi', 'APP', userId)))
          .status
      ).toBe(409);
    }
    expect(fx.providers.instagram.replyToComment).not.toHaveBeenCalled();
  });

  it('a failed reply is 502 with the network message', async () => {
    fx.providers.instagram.replyToComment.mockRejectedValue(
      new Error('quota exceeded')
    );
    const id = await seed();

    const result = await statusOf(
      service.reply(fx.orgId, id, 'Hi', 'APP', userId)
    );

    expect(result.status).toBe(502);
    expect(result.message).toContain('quota exceeded');
    expect((await row(id)).status).toBe('FAILED');
  });

  it('ignore only from waiting or failed', async () => {
    for (const status of ['NEW', 'PENDING', 'FAILED'] as const) {
      const id = await seed({ status });
      await service.ignore(fx.orgId, id, userId);
      expect((await row(id)).status).toBe('SKIPPED');
    }
    for (const status of ['SKIPPED', 'REPLYING', 'REPLIED'] as const) {
      const id = await seed({ status });
      expect(
        (await statusOf(service.ignore(fx.orgId, id, userId))).status
      ).toBe(409);
      expect((await row(id)).status).toBe(status);
    }
  });

  it('ignore records the member name', async () => {
    const id = await seed();

    await service.ignore(fx.orgId, id, userId);

    const stored = await row(id);
    expect(stored.reason).toBe('ignored');
    expect(stored.detail).toBe('Maria Member');
  });

  it('retry sends the stored reply again', async () => {
    const id = await seed({
      status: 'FAILED',
      replyText: 'Stored reply',
      repliedVia: 'APP',
      repliedById: userId,
      reason: 'network_error',
      detail: 'boom',
    });

    const view = await service.retry(fx.orgId, id);

    expect(view.status).toBe('REPLIED');
    expect(fx.providers.instagram.replyToComment).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      'Stored reply'
    );
    expect(view.repliedVia).toBe('APP');
    expect((await row(id)).repliedById).toBe(userId);
  });

  it('retry sends a failed AI reply again', async () => {
    const id = await seed({
      status: 'FAILED',
      replyText: 'AI reply',
      repliedVia: 'AUTO',
      reason: 'network_error',
      detail: 'boom',
    });

    const view = await service.retry(fx.orgId, id);

    expect(view.status).toBe('REPLIED');
    expect(view.repliedVia).toBe('AUTO');
    expect((await row(id)).replyText).toBe('AI reply');
  });

  it('retry is 409 unless the comment failed with a reply', async () => {
    const neverTried = await seed({ status: 'FAILED' });
    const waiting = await seed({ replyText: 'x' });

    for (const id of [neverTried, waiting]) {
      expect((await statusOf(service.retry(fx.orgId, id))).status).toBe(409);
    }
  });

  it('resolve only from REPLYING', async () => {
    const stuck = new Date(Date.now() - 11 * 60 * 1000);
    const replied = await seed({ status: 'REPLYING', updatedAt: stuck });
    const failed = await seed({ status: 'REPLYING', updatedAt: stuck });
    const waiting = await seed();

    const a = await service.resolve(fx.orgId, replied, 'REPLIED');
    expect(a.status).toBe('REPLIED');
    expect(a.repliedAt).not.toBeNull();
    expect(a.updatedAt).toBeInstanceOf(Date);

    const b = await service.resolve(fx.orgId, failed, 'FAILED');
    expect(b.status).toBe('FAILED');
    expect(b.reason).toBe('network_error');
    expect(b.detail).toBe('marked failed by a member');

    expect(
      (await statusOf(service.resolve(fx.orgId, waiting, 'REPLIED'))).status
    ).toBe(409);
    expect((await row(waiting)).status).toBe('NEW');
  });

  it('a reply that is still being sent cannot be resolved yet', async () => {
    const sending = await seed({
      status: 'REPLYING',
      updatedAt: new Date(Date.now() - 9 * 60 * 1000),
    });

    for (const status of ['REPLIED', 'FAILED'] as const) {
      expect(
        await statusOf(service.resolve(fx.orgId, sending, status))
      ).toEqual({ status: 409, message: 'This reply is still being sent' });
    }
    expect((await row(sending)).status).toBe('REPLYING');
  });

  it('the claim of a send restarts the wait before a member can resolve', async () => {
    const id = await seed({
      status: 'FAILED',
      updatedAt: new Date(Date.now() - 60 * 60 * 1000),
    });

    expect(await fx.repository.claim(id, ['FAILED'], 'Hi', 'APP')).toBe(true);

    expect(
      (await statusOf(service.resolve(fx.orgId, id, 'FAILED'))).status
    ).toBe(409);
    expect((await row(id)).status).toBe('REPLYING');
  });

  it('suggest answers with the text or the error as data', async () => {
    const id = await seed();
    suggest.mockResolvedValueOnce({ text: 'Hello' });
    suggest.mockResolvedValueOnce({ error: 'no_ai_key' });

    expect(await service.suggest(fx.orgId, id)).toEqual({ text: 'Hello' });
    expect(await service.suggest(fx.orgId, id)).toEqual({ error: 'no_ai_key' });
  });

  it("suggest on another organization's comment is 404", async () => {
    expect(
      (await statusOf(service.suggest(fx.orgId, otherComment))).status
    ).toBe(404);
    expect(suggest).not.toHaveBeenCalled();
  });

  it('an AI error in suggest returns ai_error', async () => {
    const id = await seed();
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    suggest.mockRejectedValue(new Error('model down'));

    expect(await service.suggest(fx.orgId, id)).toEqual({ error: 'ai_error' });
    log.mockRestore();
  });

  it('repliedBy is the member name, never the e-mail', async () => {
    const id = await seed({
      status: 'REPLIED',
      repliedVia: 'APP',
      repliedById: userId,
    });
    const none = await seed({ status: 'REPLIED', repliedVia: 'AUTO' });

    const { comments } = await service.list(fx.orgId, { page: 0 });
    const json = JSON.stringify(comments);

    expect(comments.find((c) => c.id === id)?.repliedBy).toBe('Maria Member');
    expect(comments.find((c) => c.id === none)?.repliedBy).toBeNull();
    expect(json).not.toContain('secret-mail.test');
    expect(json).not.toContain(userId);
    expect(json).not.toContain('fixture-token-secret');
  });
});
