import 'reflect-metadata';
import {
  afterAll,
  vi,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { Logger } from '@nestjs/common';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import {
  CommentNotFound,
  Disconnect,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { SocialCommentItem } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { ENCRYPTED_PREFIX } from '@gitroom/nestjs-libraries/services/encryption.service';
import {
  CommentsFixture,
  QUOTA,
  createCommentsFixture,
} from '@gitroom/nestjs-libraries/database/prisma/comments/test/comments.fixture';

dayjs.extend(utc);
dayjs.extend(timezone);

const item = (externalId: string, over: Partial<SocialCommentItem> = {}) => ({
  externalId,
  externalPostId: 'media-1',
  postUrl: 'https://example.test/p/1',
  postText: 'A post',
  authorExternalId: 'author-1',
  authorHandle: 'someone',
  authorName: 'Someone',
  text: 'Nice post',
  commentedAt: new Date('2026-06-01T10:00:00.000Z'),
  ...over,
});

const ptDay = () => dayjs().tz('America/Los_Angeles').format('YYYY-MM-DD');
const utcHour = () => dayjs.utc().format('YYYY-MM-DDTHH');

describe('comments network service', () => {
  let fx: CommentsFixture;

  const keys = () => [
    `comments:units:${fx.youtubeIdentifier}:${ptDay()}`,
    `comments:auto:${fx.youtube}:${ptDay()}`,
    `comments:hour:${fx.youtube}:${utcHour()}`,
    `comments:auto:${fx.instagram}:${ptDay()}`,
    `comments:hour:${fx.instagram}:${utcHour()}`,
  ];
  const count = async (key: string) => Number((await ioRedis.get(key)) ?? 0);
  const yt = () => ({
    id: fx.youtube,
    providerIdentifier: fx.youtubeIdentifier,
  });
  const ig = () => ({ id: fx.instagram, providerIdentifier: 'instagram' });

  beforeAll(async () => {
    fx = await createCommentsFixture();
  });

  afterAll(async () => {
    await fx.cleanup();
  });

  beforeEach(async () => {
    for (const key of keys()) {
      await ioRedis.del(key);
    }
    for (const provider of Object.values(fx.providers)) {
      provider.listComments.mockReset();
      provider.replyToComment.mockReset();
    }
    fx.refresh.mockReset();
    fx.disconnectChannel.mockReset();
  });

  afterEach(async () => {
    await fx.prisma.socialComment.deleteMany({
      where: { organizationId: fx.orgId },
    });
    await fx.prisma.post.deleteMany({ where: { organizationId: fx.orgId } });
    await fx.prisma.commentMonitor.deleteMany({
      where: { organizationId: fx.orgId },
    });
    await fx.prisma.integration.updateMany({
      where: { organizationId: fx.orgId },
      data: {
        disabled: false,
        refreshNeeded: false,
        inBetweenSteps: false,
        deletedAt: null,
        token: 'fixture-token-secret',
        refreshToken: 'fixture-refresh-secret',
        tokenExpiration: new Date(Date.now() + 3600 * 1000),
      },
    });
    for (const key of keys()) {
      await ioRedis.del(key);
    }
  });

  describe('fetchNew', () => {
    it('stores new comments once even when listed twice', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      fx.providers.instagram.listComments.mockResolvedValue({
        comments: [item('c1'), item('c2'), item('c1')],
        cursor: { after: 'x' },
        calls: 1,
      });

      const first = await fx.network.fetchNew(monitorId);
      const second = await fx.network.fetchNew(monitorId);

      expect(first.stored).toBe(2);
      expect(second.stored).toBe(0);
      expect(
        await fx.prisma.socialComment.count({
          where: { integrationId: fx.instagram },
        })
      ).toBe(2);
      const monitor = await fx.repository.monitor(monitorId);
      expect(monitor?.cursor).toEqual({ after: 'x' });
      expect(monitor?.lastPolledAt).not.toBeNull();
    });

    it('links a comment to the Postiz post with the same releaseId', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      const post = await fx.prisma.post.create({
        data: {
          organizationId: fx.orgId,
          integrationId: fx.instagram,
          content: 'A post',
          group: 'g1',
          publishDate: new Date(),
          releaseId: 'media-1',
        },
        select: { id: true },
      });
      fx.providers.instagram.listComments.mockResolvedValue({
        comments: [item('c1'), item('c2', { externalPostId: 'media-unknown' })],
        cursor: null,
        calls: 1,
      });

      await fx.network.fetchNew(monitorId);

      const rows = await fx.prisma.socialComment.findMany({
        where: { integrationId: fx.instagram },
        select: { externalId: true, postId: true },
      });
      expect(rows.find((r) => r.externalId === 'c1')?.postId).toBe(post.id);
      expect(rows.find((r) => r.externalId === 'c2')?.postId).toBeNull();
    });

    it('a channel that needs reconnecting pauses the monitor', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      await fx.prisma.integration.update({
        where: { id: fx.instagram },
        data: { refreshNeeded: true },
      });

      const result = await fx.network.fetchNew(monitorId);

      expect(result).toEqual({ stored: 0, paused: 'refresh_needed' });
      expect(fx.providers.instagram.listComments).not.toHaveBeenCalled();
      expect((await fx.repository.monitor(monitorId))?.pausedReason).toBe(
        'refresh_needed'
      );
    });

    it('a disabled or in-between-steps channel pauses without a call', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      await fx.prisma.integration.update({
        where: { id: fx.instagram },
        data: { disabled: true },
      });
      expect(await fx.network.fetchNew(monitorId)).toEqual({
        stored: 0,
        paused: 'disabled',
      });

      await fx.prisma.integration.update({
        where: { id: fx.instagram },
        data: { disabled: false, inBetweenSteps: true },
      });
      expect(await fx.network.fetchNew(monitorId)).toEqual({
        stored: 0,
        paused: 'in_between_steps',
      });
      expect(fx.providers.instagram.listComments).not.toHaveBeenCalled();
    });

    it('a deleted channel makes no call', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      await fx.prisma.integration.update({
        where: { id: fx.instagram },
        data: { deletedAt: new Date() },
      });

      expect(await fx.network.fetchNew(monitorId)).toEqual({ stored: 0 });
      expect(fx.providers.instagram.listComments).not.toHaveBeenCalled();
    });

    it('a successful poll clears the pause', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      await fx.prisma.commentMonitor.update({
        where: { id: monitorId },
        data: { pausedReason: 'disabled' },
      });
      fx.providers.instagram.listComments.mockResolvedValue({
        comments: [],
        cursor: null,
        calls: 1,
      });

      await fx.network.fetchNew(monitorId);

      expect((await fx.repository.monitor(monitorId))?.pausedReason).toBeNull();
    });

    it('a refresh error is retried once with a fresh token', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      fx.refresh.mockResolvedValue({ accessToken: 'fresh-token' });
      fx.providers.instagram.listComments
        .mockRejectedValueOnce(new RefreshToken('instagram', '{}', '', 'x'))
        .mockResolvedValueOnce({
          comments: [item('c1')],
          cursor: null,
          calls: 1,
        });

      const result = await fx.network.fetchNew(monitorId);

      expect(result.stored).toBe(1);
      expect(fx.refresh).toHaveBeenCalledTimes(1);
      expect(fx.providers.instagram.listComments).toHaveBeenCalledTimes(2);
      expect(fx.providers.instagram.listComments.mock.calls[0][1]).toBe(
        'fixture-token-secret'
      );
      expect(fx.providers.instagram.listComments.mock.calls[1][1]).toBe(
        'fresh-token'
      );
    });

    it('an encrypted token is decrypted before the provider gets it', async () => {
      await fx.prisma.integration.update({
        where: { id: fx.instagram },
        data: { token: `${ENCRYPTED_PREFIX}fixture-token-secret` },
      });
      const monitorId = await fx.monitorFor(fx.instagram);
      fx.providers.instagram.listComments.mockResolvedValue({
        comments: [],
        cursor: null,
        calls: 1,
      });

      await fx.network.fetchNew(monitorId);

      expect(fx.providers.instagram.listComments.mock.calls[0][1]).toBe(
        'fixture-token-secret'
      );
    });

    it('tokens that can not be decrypted pause as error and do not throw', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      fx.decryptTokens.mockRejectedValueOnce(new Error('wrong key'));

      expect(await fx.network.fetchNew(monitorId)).toEqual({
        stored: 0,
        paused: 'error',
      });
      expect(fx.providers.instagram.listComments).not.toHaveBeenCalled();
    });

    it('a disconnect pauses the monitor even when disconnecting fails', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      fx.disconnectChannel.mockRejectedValue(new Error('mail down'));
      fx.providers.instagram.listComments.mockRejectedValue(
        new Disconnect('instagram', '{}', '', 'gone')
      );
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      const result = await fx.network.fetchNew(monitorId);
      log.mockRestore();

      expect(result).toEqual({ stored: 0, paused: 'refresh_needed' });
      expect(fx.disconnectChannel).toHaveBeenCalledWith(
        fx.orgId,
        expect.objectContaining({ id: fx.instagram }),
        'gone'
      );
      expect((await fx.repository.monitor(monitorId))?.pausedReason).toBe(
        'refresh_needed'
      );
    });

    it('spends the list units of every call on a provider with a quota', async () => {
      const monitorId = await fx.monitorFor(fx.youtube);
      fx.providers[fx.youtubeIdentifier].listComments.mockResolvedValue({
        comments: [],
        cursor: null,
        calls: 3,
      });

      await fx.network.fetchNew(monitorId);

      expect(
        await count(`comments:units:${fx.youtubeIdentifier}:${ptDay()}`)
      ).toBe(3 * QUOTA.listUnits);
    });

    it('a provider error pauses as error, counts the call and does not throw', async () => {
      const monitorId = await fx.monitorFor(fx.youtube);
      fx.providers[fx.youtubeIdentifier].listComments.mockRejectedValue(
        new Error('quota exceeded')
      );
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      const result = await fx.network.fetchNew(monitorId);
      const logged = log.mock.calls.length;
      log.mockRestore();

      expect(result).toEqual({ stored: 0, paused: 'error' });
      expect(logged).toBeGreaterThan(0);
      expect(
        await count(`comments:units:${fx.youtubeIdentifier}:${ptDay()}`)
      ).toBe(QUOTA.listUnits);
      expect((await fx.repository.monitor(monitorId))?.pausedReason).toBe(
        'error'
      );
    });

    it('a later successful poll clears the error pause', async () => {
      const monitorId = await fx.monitorFor(fx.youtube);
      fx.providers[fx.youtubeIdentifier].listComments
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValueOnce({
          comments: [item('c1')],
          cursor: null,
          calls: 1,
        });
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      const failed = await fx.network.fetchNew(monitorId);
      const recovered = await fx.network.fetchNew(monitorId);
      log.mockRestore();

      expect(failed).toEqual({ stored: 0, paused: 'error' });
      expect(recovered).toEqual({ stored: 1 });
      expect((await fx.repository.monitor(monitorId))?.pausedReason).toBeNull();
    });

    it('a counter error after a failed list is only logged', async () => {
      const monitorId = await fx.monitorFor(fx.youtube);
      fx.providers[fx.youtubeIdentifier].listComments.mockRejectedValue(
        new Error('boom')
      );
      const spend = vi
        .spyOn(fx.network, 'spend')
        .mockRejectedValue(new Error('redis down'));
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      const result = await fx.network.fetchNew(monitorId);
      const spent = spend.mock.calls.length;
      spend.mockRestore();
      log.mockRestore();

      expect(result).toEqual({ stored: 0, paused: 'error' });
      expect(spent).toBe(1);
    });

    it('a storage error pauses as error and does not throw', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      fx.providers.instagram.listComments.mockResolvedValue({
        comments: [item('c1')],
        cursor: null,
        calls: 1,
      });
      const store = vi
        .spyOn(fx.repository, 'storeNew')
        .mockRejectedValue(new Error('db blip'));
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      const result = await fx.network.fetchNew(monitorId);
      store.mockRestore();
      log.mockRestore();

      expect(result).toEqual({ stored: 0, paused: 'error' });
      expect((await fx.repository.monitor(monitorId))?.pausedReason).toBe(
        'error'
      );
    });

    it('over the instance units the YouTube poll makes no call', async () => {
      const monitorId = await fx.monitorFor(fx.youtube);
      await ioRedis.set(
        `comments:units:${fx.youtubeIdentifier}:${ptDay()}`,
        QUOTA.dailyUnits as any
      );

      const result = await fx.network.fetchNew(monitorId);

      expect(result).toEqual({ stored: 0, paused: 'daily_limit' });
      expect(
        fx.providers[fx.youtubeIdentifier].listComments
      ).not.toHaveBeenCalled();
      expect((await fx.repository.monitor(monitorId))?.pausedReason).toBe(
        'daily_limit'
      );
    });
  });

  describe('send', () => {
    it('a second claim sends nothing', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      const id = await fx.seedComment(fx.instagram, monitorId);
      fx.providers.instagram.replyToComment.mockResolvedValue({
        replyExternalId: 'r1',
      });

      const results = await Promise.all([
        fx.network.send(id, 'Thanks!', 'APP'),
        fx.network.send(id, 'Thanks!', 'APP'),
      ]);

      expect(results.sort()).toEqual(['busy', 'replied']);
      expect(fx.providers.instagram.replyToComment).toHaveBeenCalledTimes(1);
      const row = await fx.prisma.socialComment.findUnique({ where: { id } });
      expect(row?.status).toBe('REPLIED');
      expect(row?.repliedVia).toBe('APP');
      expect(row?.replyExternalId).toBe('r1');
      expect(row?.repliedAt).not.toBeNull();
    });

    it('a reply decrypts the token and the refresh token of the channel', async () => {
      await fx.prisma.integration.update({
        where: { id: fx.youtube },
        data: {
          token: `${ENCRYPTED_PREFIX}fixture-token-secret`,
          refreshToken: `${ENCRYPTED_PREFIX}fixture-refresh-secret`,
          tokenExpiration: new Date(Date.now() - 1000),
        },
      });
      const monitorId = await fx.monitorFor(fx.youtube);
      const id = await fx.seedComment(fx.youtube, monitorId);
      fx.refresh.mockResolvedValue({ accessToken: 'fresh-token' });
      fx.providers[fx.youtubeIdentifier].replyToComment.mockResolvedValue({
        replyExternalId: 'r1',
      });

      expect(await fx.network.send(id, 'Thanks!', 'APP')).toBe('replied');

      expect(fx.refresh.mock.calls[0][0].refreshToken).toBe(
        'fixture-refresh-secret'
      );
      expect(
        fx.providers[fx.youtubeIdentifier].replyToComment.mock.calls[0][1]
      ).toBe('fresh-token');
    });

    it('a reply with a token that is not expired sends it decrypted', async () => {
      await fx.prisma.integration.update({
        where: { id: fx.instagram },
        data: { token: `${ENCRYPTED_PREFIX}fixture-token-secret` },
      });
      const monitorId = await fx.monitorFor(fx.instagram);
      const id = await fx.seedComment(fx.instagram, monitorId);
      fx.providers.instagram.replyToComment.mockResolvedValue({
        replyExternalId: 'r1',
      });

      expect(await fx.network.send(id, 'Thanks!', 'APP')).toBe('replied');

      expect(fx.providers.instagram.replyToComment.mock.calls[0][1]).toBe(
        'fixture-token-secret'
      );
    });

    it('a reply whose tokens can not be decrypted records FAILED', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      const id = await fx.seedComment(fx.instagram, monitorId);
      fx.decryptTokens.mockRejectedValueOnce(new Error('wrong key'));

      expect(await fx.network.send(id, 'Thanks!', 'APP')).toBe('failed');

      const row = await fx.prisma.socialComment.findUnique({ where: { id } });
      expect([row?.status, row?.detail]).toEqual(['FAILED', 'wrong key']);
      expect(fx.providers.instagram.replyToComment).not.toHaveBeenCalled();
    });

    it('a channel that needs reconnecting records FAILED as refresh_needed', async () => {
      await fx.prisma.integration.update({
        where: { id: fx.youtube },
        data: { tokenExpiration: new Date(Date.now() - 1000) },
      });
      const monitorId = await fx.monitorFor(fx.youtube);
      const id = await fx.seedComment(fx.youtube, monitorId);
      fx.refresh.mockResolvedValue(false);

      expect(await fx.network.send(id, 'Thanks!', 'APP')).toBe('failed');

      const row = await fx.prisma.socialComment.findUnique({ where: { id } });
      expect([row?.status, row?.reason, row?.detail]).toEqual([
        'FAILED',
        'refresh_needed',
        'The channel needs to be reconnected',
      ]);
    });

    it('a comment that is gone records FAILED as comment_not_found', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      const id = await fx.seedComment(fx.instagram, monitorId);
      fx.providers.instagram.replyToComment.mockRejectedValue(
        new CommentNotFound('instagram', '{}', '{}', 'deleted')
      );

      expect(await fx.network.send(id, 'Thanks!', 'APP')).toBe('failed');

      const row = await fx.prisma.socialComment.findUnique({ where: { id } });
      expect([row?.status, row?.reason, row?.detail]).toEqual([
        'FAILED',
        'comment_not_found',
        'deleted',
      ]);
    });

    it('a network error records FAILED with the message', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      const id = await fx.seedComment(fx.instagram, monitorId);
      fx.providers.instagram.replyToComment.mockRejectedValue(
        new Error('platform said no')
      );

      expect(await fx.network.send(id, 'Thanks!', 'AUTO')).toBe('failed');

      const row = await fx.prisma.socialComment.findUnique({ where: { id } });
      expect(row?.status).toBe('FAILED');
      expect(row?.reason).toBe('network_error');
      expect(row?.detail).toBe('platform said no');
      expect(row?.repliedVia).toBe('AUTO');
    });

    it('an automatic reply only claims a NEW comment', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      fx.providers.instagram.replyToComment.mockResolvedValue({
        replyExternalId: 'r1',
      });

      for (const status of ['SKIPPED', 'FAILED', 'PENDING'] as const) {
        const id = await fx.seedComment(fx.instagram, monitorId);
        await fx.prisma.socialComment.update({
          where: { id },
          data: { status },
        });

        expect(await fx.network.send(id, 'Thanks!', 'AUTO')).toBe('busy');
        const row = await fx.prisma.socialComment.findUnique({ where: { id } });
        expect(row?.status).toBe(status);
      }
      expect(fx.providers.instagram.replyToComment).not.toHaveBeenCalled();
    });

    it('the hourly cap stops automatic replies at 30', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      const id = await fx.seedComment(fx.instagram, monitorId);
      fx.providers.instagram.replyToComment.mockResolvedValue({
        replyExternalId: 'r1',
      });
      await ioRedis.set(
        `comments:hour:${fx.instagram}:${utcHour()}`,
        29 as any
      );
      expect(await fx.network.autoBudget(ig())).toBe(true);

      await fx.network.send(id, 'Thanks!', 'AUTO');

      expect(await count(`comments:hour:${fx.instagram}:${utcHour()}`)).toBe(
        30
      );
      expect(await count(`comments:auto:${fx.instagram}:${ptDay()}`)).toBe(1);
      expect(await fx.network.autoBudget(ig())).toBe(false);
    });

    it('the provider daily cap and instance units stop automatic replies', async () => {
      expect(await fx.network.autoBudget(yt())).toBe(true);

      await ioRedis.set(
        `comments:auto:${fx.youtube}:${ptDay()}`,
        QUOTA.autoRepliesPerDay as any
      );
      expect(await fx.network.autoBudget(yt())).toBe(false);

      await ioRedis.set(`comments:auto:${fx.youtube}:${ptDay()}`, 1 as any);
      expect(await fx.network.autoBudget(yt())).toBe(true);

      await ioRedis.set(
        `comments:units:${fx.youtubeIdentifier}:${ptDay()}`,
        (QUOTA.dailyUnits - QUOTA.replyUnits + 1) as any
      );
      expect(await fx.network.autoBudget(yt())).toBe(false);
      // autoBudget only reads
      expect(
        await count(`comments:units:${fx.youtubeIdentifier}:${ptDay()}`)
      ).toBe(QUOTA.dailyUnits - QUOTA.replyUnits + 1);
    });

    it('a member reply is never refused by the instance cap but is counted', async () => {
      const monitorId = await fx.monitorFor(fx.youtube);
      const id = await fx.seedComment(fx.youtube, monitorId);
      fx.providers[fx.youtubeIdentifier].replyToComment.mockResolvedValue({
        replyExternalId: 'r1',
      });
      await ioRedis.set(
        `comments:units:${fx.youtubeIdentifier}:${ptDay()}`,
        QUOTA.dailyUnits as any
      );

      expect(await fx.network.send(id, 'Thanks!', 'APP')).toBe('replied');

      expect(
        await count(`comments:units:${fx.youtubeIdentifier}:${ptDay()}`)
      ).toBe(QUOTA.dailyUnits + QUOTA.replyUnits);
      // a member reply does not use the automatic budget
      expect(await count(`comments:auto:${fx.youtube}:${ptDay()}`)).toBe(0);
      expect(await count(`comments:hour:${fx.youtube}:${utcHour()}`)).toBe(0);
    });
  });

  describe('send bookkeeping', () => {
    it('a DB error after a live reply never records FAILED', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      const id = await fx.seedComment(fx.instagram, monitorId);
      fx.providers.instagram.replyToComment.mockResolvedValue({
        replyExternalId: 'r1',
      });
      const finish = vi
        .spyOn(fx.repository, 'finish')
        .mockRejectedValue(new Error('db blip'));
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      const result = await fx.network.send(id, 'Thanks!', 'APP');
      const calls = [...finish.mock.calls];
      finish.mockRestore();
      log.mockRestore();

      expect(result).toBe('replied');
      expect(calls).toHaveLength(2);
      for (const call of calls) {
        expect((call[1] as any).status).toBe('REPLIED');
      }
      const row = await fx.prisma.socialComment.findUnique({ where: { id } });
      expect(row?.status).toBe('REPLYING');
    });

    it('a DB error while recording a failure leaves REPLYING and does not throw', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      const id = await fx.seedComment(fx.instagram, monitorId);
      fx.providers.instagram.replyToComment.mockRejectedValue(
        new Error('platform said no')
      );
      const finish = vi
        .spyOn(fx.repository, 'finish')
        .mockRejectedValue(new Error('db blip'));
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      const result = await fx.network.send(id, 'Thanks!', 'APP');
      finish.mockRestore();
      log.mockRestore();

      expect(result).toBe('failed');
      const row = await fx.prisma.socialComment.findUnique({ where: { id } });
      expect(row?.status).toBe('REPLYING');
    });
  });

  describe('repository reads', () => {
    it('selects never return integration tokens', async () => {
      const monitorId = await fx.monitorFor(fx.instagram);
      const id = await fx.seedComment(fx.instagram, monitorId);

      const one = await fx.repository.get(fx.orgId, id);
      const many = await fx.repository.list(fx.orgId, { page: 0 });

      for (const out of [one, many]) {
        const json = JSON.stringify(out);
        expect(json).not.toContain('fixture-token-secret');
        expect(json).not.toContain('fixture-refresh-secret');
        expect(json).not.toContain('"token"');
      }
      expect(many.comments).toHaveLength(1);
      expect(one?.integration.providerIdentifier).toBe('instagram');
    });
  });
});
