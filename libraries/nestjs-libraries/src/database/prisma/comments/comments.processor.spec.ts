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
import { CommentsAiService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.ai.service';
import { CommentsProcessorService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.processor.service';
import {
  CommentsFixture,
  createCommentsFixture,
} from '@gitroom/nestjs-libraries/database/prisma/comments/test/comments.fixture';
import {
  CommentReplyRules,
  CommentTone,
  DEFAULT_COMMENT_REPLY_RULES,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';

describe('comments processor', () => {
  let fx: CommentsFixture;
  let processor: CommentsProcessorService;
  let answer: ReturnType<typeof vi.fn>;
  let rules: CommentReplyRules;
  let products: { active: boolean; landingUrl: string | null }[];
  let monitorId: string;

  const rulesOn = (over: Partial<CommentReplyRules> = {}) => {
    rules = { ...DEFAULT_COMMENT_REPLY_RULES, autoReply: true, ...over };
  };
  const aiSays = (over: Record<string, unknown> = {}) =>
    answer.mockResolvedValue({
      tone: 'positive',
      isQuestionOrRequest: false,
      reply: 'Thank you!',
      ...over,
    });
  const seed = async (over: Record<string, unknown> = {}) => {
    const id = await fx.seedComment(fx.instagram, monitorId);
    await fx.prisma.socialComment.update({ where: { id }, data: over });
    return id;
  };
  const row = (id: string) =>
    fx.prisma.socialComment.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    fx = await createCommentsFixture();
    monitorId = await fx.monitorFor(fx.instagram);
    await fx.prisma.integration.update({
      where: { id: fx.instagram },
      data: { internalId: 'ig-own-id', profile: 'brand.account' },
    });
  });

  afterAll(async () => {
    await fx.cleanup();
  });

  beforeEach(() => {
    rulesOn();
    products = [];
    const ai = new CommentsAiService({} as any, {} as any);
    answer = vi.fn();
    vi.spyOn(ai, 'answer').mockImplementation(answer as any);
    aiSays();
    processor = new CommentsProcessorService(
      fx.repository,
      fx.network,
      ai,
      { getCommentReplies: async () => rules } as any,
      { getProducts: async () => products } as any,
      {
        getSocialIntegration: (id: string) => fx.providers[id],
      } as unknown as IntegrationManager
    );
    vi.spyOn(fx.network, 'autoBudget').mockClear().mockResolvedValue(true);
    fx.providers.instagram.replyToComment.mockReset();
    fx.providers.instagram.replyToComment.mockResolvedValue({
      replyExternalId: 'r-1',
    });
  });

  it("the brand's own comment is skipped by id or by handle", async () => {
    const byId = await seed({ authorExternalId: 'ig-own-id' });
    const byHandle = await seed({ authorHandle: '@Brand.Account' });
    await processor.process(byId);
    await processor.process(byHandle);

    for (const id of [byId, byHandle]) {
      const r = await row(id);
      expect([r.status, r.reason]).toEqual(['SKIPPED', 'own_comment']);
    }
    expect(answer).not.toHaveBeenCalled();
  });

  it('a blocked handle in another case is skipped', async () => {
    rulesOn({ blockedHandles: ['troll'] });
    const id = await seed({ authorHandle: '@TROLL' });
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.reason]).toEqual(['SKIPPED', 'blocked_handle']);
    expect(answer).not.toHaveBeenCalled();
  });

  it('a comment older than a day waits as too_old and never calls the AI', async () => {
    const old = await seed({
      commentedAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
    });
    const fresh = await seed({
      commentedAt: new Date(Date.now() - 23 * 60 * 60 * 1000),
    });
    await processor.process(old);
    await processor.process(fresh);

    const r = await row(old);
    expect([r.status, r.reason]).toEqual(['PENDING', 'too_old']);
    expect((await row(fresh)).status).toBe('REPLIED');
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it("the brand's own old comment is skipped as own_comment, not too_old", async () => {
    const id = await seed({
      authorExternalId: 'ig-own-id',
      commentedAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
    });
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.reason]).toEqual(['SKIPPED', 'own_comment']);
  });

  it('auto-reply off leaves the comment pending and never calls the AI', async () => {
    rulesOn({ autoReply: false });
    const id = await seed();
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.reason]).toEqual(['PENDING', 'auto_reply_off']);
    expect(answer).not.toHaveBeenCalled();
  });

  it('a comment with no text waits for a member and never calls the AI', async () => {
    const empty = await seed({ text: '' });
    const blank = await seed({ text: '  ' });
    await processor.process(empty);
    await processor.process(blank);

    for (const id of [empty, blank]) {
      const r = await row(id);
      expect([r.status, r.reason]).toEqual(['PENDING', 'no_text']);
    }
    expect(answer).not.toHaveBeenCalled();
    expect(fx.network.autoBudget).not.toHaveBeenCalled();
  });

  it('a comment with no text and auto-reply off keeps auto_reply_off', async () => {
    rulesOn({ autoReply: false });
    const id = await seed({ text: '' });
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.reason]).toEqual(['PENDING', 'auto_reply_off']);
  });

  it("without the organization's own key the comment waits as no_ai_key", async () => {
    answer.mockResolvedValue('no_key');
    const id = await seed();
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.reason]).toEqual(['PENDING', 'no_ai_key']);
  });

  it('a skipped tone is recorded with the tone', async () => {
    aiSays({ tone: 'spam', reply: 'x' });
    const id = await seed();
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.reason, r.tone]).toEqual(['SKIPPED', 'tone', 'spam']);
  });

  it('questions scope skips a comment that is not a question', async () => {
    rulesOn({ scope: 'questions' });
    aiSays({ isQuestionOrRequest: false });
    const id = await seed();
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.reason, r.tone]).toEqual([
      'SKIPPED',
      'out_of_scope',
      'positive',
    ]);
  });

  it('a refusal ends as no_reply even in questions scope', async () => {
    rulesOn({ scope: 'questions' });
    aiSays({ tone: null, reply: null });
    const id = await seed();
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.reason, r.tone]).toEqual(['SKIPPED', 'no_reply', null]);
  });

  it('a null reply is skipped as no_reply', async () => {
    aiSays({ reply: null });
    const id = await seed();
    await processor.process(id);

    expect((await row(id)).reason).toBe('no_reply');
  });

  it('a reply with a foreign URL is skipped, never sent', async () => {
    products = [{ active: true, landingUrl: 'https://shop.com' }];
    aiSays({ reply: 'Buy at https://evil.io/x' });
    const id = await seed();
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.reason]).toEqual(['SKIPPED', 'invalid_reply']);
    expect(fx.providers.instagram.replyToComment).not.toHaveBeenCalled();
  });

  it('an inactive product landing URL is not allowed', async () => {
    products = [{ active: false, landingUrl: 'https://old.com' }];
    aiSays({ reply: 'See https://old.com/a' });
    const id = await seed();
    await processor.process(id);

    expect((await row(id)).reason).toBe('invalid_reply');
  });

  it('a product landing URL is allowed', async () => {
    products = [{ active: true, landingUrl: 'https://shop.com' }];
    aiSays({ reply: 'See https://shop.com' });
    const id = await seed();
    await processor.process(id);

    expect((await row(id)).status).toBe('REPLIED');
  });

  it('a reply over 500 characters is skipped', async () => {
    aiSays({ reply: 'a'.repeat(501) });
    const id = await seed();
    await processor.process(id);

    expect((await row(id)).reason).toBe('invalid_reply');
  });

  it('an over-budget comment stays NEW for the next tick', async () => {
    vi.spyOn(fx.network, 'autoBudget').mockResolvedValue(false);
    const id = await seed();
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.reason]).toEqual(['NEW', 'limit_reached']);
    expect(answer).not.toHaveBeenCalled();
  });

  it('a failing AI call leaves the comment NEW', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    answer.mockRejectedValue(new Error('timeout'));
    const id = await seed();
    await ioRedis.del(`comments:ai-fail:${id}`);
    await expect(processor.process(id)).resolves.toBeUndefined();

    expect((await row(id)).status).toBe('NEW');
    expect(log.mock.calls[0][0]).toContain('[comments]');
    log.mockRestore();
  });

  it('the third AI failure leaves the comment pending as ai_error', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    answer.mockRejectedValue(new Error('invalid api key'));
    const id = await seed();
    await ioRedis.del(`comments:ai-fail:${id}`);

    await processor.process(id);
    await processor.process(id);
    expect((await row(id)).status).toBe('NEW');
    await processor.process(id);
    log.mockRestore();

    const r = await row(id);
    expect([r.status, r.reason, r.detail]).toEqual([
      'PENDING',
      'ai_error',
      'invalid api key',
    ]);
    await ioRedis.del(`comments:ai-fail:${id}`);
  });

  it('a member reply during the AI call is never overwritten', async () => {
    const id = await seed();
    answer.mockImplementation(async () => {
      await fx.prisma.socialComment.update({
        where: { id },
        data: { status: 'REPLIED', replyText: 'by a member' },
      });
      return {
        tone: 'spam',
        isQuestionOrRequest: false,
        reply: null,
      };
    });
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.reason, r.replyText]).toEqual([
      'REPLIED',
      null,
      'by a member',
    ]);
    expect(fx.providers.instagram.replyToComment).not.toHaveBeenCalled();
  });

  it('a reply that lands before the budget write stays REPLIED', async () => {
    const id = await seed();
    vi.spyOn(fx.network, 'autoBudget').mockImplementation(async () => {
      await fx.prisma.socialComment.update({
        where: { id },
        data: { status: 'REPLIED' },
      });
      return false;
    });
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.reason]).toEqual(['REPLIED', null]);
  });

  it('a valid reply is sent as AUTO', async () => {
    const id = await seed();
    await processor.process(id);

    const r = await row(id);
    expect([r.status, r.repliedVia, r.replyText, r.tone]).toEqual([
      'REPLIED',
      'AUTO',
      'Thank you!',
      'positive',
    ]);
    expect(fx.providers.instagram.replyToComment).toHaveBeenCalledTimes(1);
  });

  it('a comment that is not NEW is left alone', async () => {
    const id = await seed({ status: 'PENDING' });
    await processor.process(id);

    expect(answer).not.toHaveBeenCalled();
    expect((await row(id)).status).toBe('PENDING');
  });

  it('suggest returns text and sends nothing', async () => {
    rulesOn({ autoReply: false, skipTones: ['positive' as CommentTone] });
    const id = await seed();
    const result = await processor.suggest(fx.orgId, id);

    expect(result).toEqual({ text: 'Thank you!' });
    expect(fx.providers.instagram.replyToComment).not.toHaveBeenCalled();
    expect((await row(id)).status).toBe('NEW');
  });

  it('suggest reports a draft with a bad link as invalid_reply', async () => {
    aiSays({ reply: 'Buy at https://evil.io/x' });
    const id = await seed();

    expect(await processor.suggest(fx.orgId, id)).toEqual({
      error: 'invalid_reply',
    });
  });

  it('suggest refuses a blocked handle', async () => {
    rulesOn({ blockedHandles: ['troll'] });
    const id = await seed({ authorHandle: 'troll' });

    expect(await processor.suggest(fx.orgId, id)).toEqual({
      error: 'blocked_handle',
    });
    expect(answer).not.toHaveBeenCalled();
  });

  it('suggest without the own key says so', async () => {
    answer.mockResolvedValue('no_key');
    const id = await seed();

    expect(await processor.suggest(fx.orgId, id)).toEqual({
      error: 'no_ai_key',
    });
  });

  it('poll stops and removes rows when the channel was deleted', async () => {
    const gone = await fx.prisma.integration.create({
      data: {
        organizationId: fx.orgId,
        internalId: 'gone-1',
        name: 'Gone',
        providerIdentifier: 'instagram',
        type: 'social',
        token: 't',
        deletedAt: new Date(),
      },
      select: { id: true },
    });
    const goneMonitor = await fx.monitorFor(gone.id);
    await fx.seedComment(gone.id, goneMonitor);

    const result = await processor.poll(goneMonitor);

    expect(result.stop).toBe(true);
    expect(
      await fx.prisma.socialComment.count({ where: { integrationId: gone.id } })
    ).toBe(0);
    expect(
      await fx.prisma.commentMonitor.count({ where: { id: goneMonitor } })
    ).toBe(0);
  });

  it('poll stops when the monitor is gone or disabled', async () => {
    expect((await processor.poll('missing')).stop).toBe(true);
    await fx.prisma.commentMonitor.update({
      where: { id: monitorId },
      data: { enabled: false },
    });
    try {
      expect((await processor.poll(monitorId)).stop).toBe(true);
    } finally {
      await fx.prisma.commentMonitor.update({
        where: { id: monitorId },
        data: { enabled: true },
      });
    }
  });

  it('a deleted channel with a disabled monitor still removes its rows', async () => {
    const gone = await fx.prisma.integration.create({
      data: {
        organizationId: fx.orgId,
        internalId: 'gone-2',
        name: 'Gone',
        providerIdentifier: 'instagram',
        type: 'social',
        token: 't',
        deletedAt: new Date(),
      },
      select: { id: true },
    });
    const goneMonitor = await fx.monitorFor(gone.id);
    await fx.prisma.commentMonitor.update({
      where: { id: goneMonitor },
      data: { enabled: false },
    });
    await fx.seedComment(gone.id, goneMonitor);

    expect((await processor.poll(goneMonitor)).stop).toBe(true);
    expect(
      await fx.prisma.socialComment.count({ where: { integrationId: gone.id } })
    ).toBe(0);
  });

  it('poll fetches, returns the NEW ids and the provider interval', async () => {
    fx.providers.instagram.listComments.mockResolvedValue({
      comments: [],
      cursor: null,
      calls: 1,
    });
    const id = await seed();
    const result = await processor.poll(monitorId);

    expect(result.stop).toBe(false);
    expect(result.waitMinutes).toBe(10);
    expect(result.commentIds).toContain(id);
  });

  it('poll leaves an old NEW comment to the rules of process', async () => {
    fx.providers.instagram.listComments.mockResolvedValue({
      comments: [],
      cursor: null,
      calls: 1,
    });
    const old = await seed({
      commentedAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
    });

    const result = await processor.poll(monitorId);

    expect(result.commentIds).toContain(old);
    expect((await row(old)).status).toBe('NEW');
  });

  it('poll returns the newest NEW comments first', async () => {
    fx.providers.instagram.listComments.mockResolvedValue({
      comments: [],
      cursor: null,
      calls: 1,
    });
    const hoursAgo = (hours: number) =>
      seed({ commentedAt: new Date(Date.now() - hours * 60 * 60 * 1000) });
    const middle = await hoursAgo(2);
    const oldest = await hoursAgo(3);
    const newest = await hoursAgo(1);

    const result = await processor.poll(monitorId);

    expect(
      result.commentIds.filter((id) => [middle, oldest, newest].includes(id))
    ).toEqual([newest, middle, oldest]);
  });

  it('poll keeps going on a disabled channel and returns no ids', async () => {
    await fx.prisma.integration.update({
      where: { id: fx.instagram },
      data: { disabled: true },
    });
    await seed();
    const result = await processor.poll(monitorId);
    await fx.prisma.integration.update({
      where: { id: fx.instagram },
      data: { disabled: false },
    });

    expect(result.stop).toBe(false);
    expect(result.commentIds).toEqual([]);
    expect(result.waitMinutes).toBe(10);
  });
});
