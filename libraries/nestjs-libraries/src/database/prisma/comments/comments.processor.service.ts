import { Injectable } from '@nestjs/common';
import { SocialCommentStatus } from '@prisma/client';
import { CommentsRepository } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.repository';
import { CommentsNetworkService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.network.service';
import { CommentsAiService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.ai.service';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { BrandHubRepository } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.repository';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { normalizeHandle } from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';

const BATCH = 30;
const DEFAULT_WAIT_MINUTES = 10;
// A comment older than this is not answered automatically
const MAX_AGE_HOURS = 24;
// AI errors a comment may have before it waits for a member
const AI_FAILURES = 3;
const COUNTER_TTL = 60 * 60 * 24 * 2;
const DETAIL_MAX = 500;

@Injectable()
export class CommentsProcessorService {
  constructor(
    private _commentsRepository: CommentsRepository,
    private _commentsNetworkService: CommentsNetworkService,
    private _commentsAiService: CommentsAiService,
    private _brandHubService: BrandHubService,
    private _brandHubRepository: BrandHubRepository,
    private _integrationManager: IntegrationManager
  ) {}

  // One tick of a channel: fetch, then hand back the comments to process. It
  // stops when nobody needs the loop: no monitor, switched off, channel deleted
  async poll(
    monitorId: string
  ): Promise<{ stop: boolean; commentIds: string[]; waitMinutes: number }> {
    const stop = { stop: true, commentIds: [] as string[], waitMinutes: 0 };

    const monitor = await this._commentsRepository.monitor(monitorId);
    if (!monitor) {
      return stop;
    }

    const channel = await this._commentsRepository.channel(
      monitor.integrationId
    );
    if (!channel || channel.deletedAt) {
      await this._commentsRepository.deleteForIntegrations(
        monitor.organizationId,
        [monitor.integrationId]
      );
      return stop;
    }

    if (!monitor.enabled) {
      return stop;
    }

    const { paused } = await this._commentsNetworkService.fetchNew(monitorId);
    const waitMinutes =
      this._integrationManager.getSocialIntegration(channel.providerIdentifier)
        .commentsPollMinutes ?? DEFAULT_WAIT_MINUTES;

    // A paused channel makes no call, so a reply could not go out either
    if (paused) {
      return { stop: false, commentIds: [], waitMinutes };
    }

    return {
      stop: false,
      commentIds: await this._commentsRepository.newIds(monitorId, BATCH),
      waitMinutes,
    };
  }

  // The rules of the Brand, in order. Every outcome is written only while the
  // comment is still NEW, so a reply that landed meanwhile is never overwritten.
  // An AI error leaves the comment NEW for the next tick, up to a few times
  async process(commentId: string): Promise<void> {
    const comment = await this._commentsRepository.forProcessing(commentId);
    if (!comment || comment.status !== 'NEW') {
      return;
    }

    const { integration } = comment;
    const done = (
      status: SocialCommentStatus,
      reason: string,
      tone?: string,
      detail?: string
    ) =>
      this._commentsRepository.finishIfNew(commentId, {
        status,
        reason,
        ...(tone ? { tone } : {}),
        ...(detail ? { detail } : {}),
      });

    const handle = normalizeHandle(comment.authorHandle ?? '');
    const own = normalizeHandle(integration.profile ?? '');
    if (
      comment.authorExternalId === integration.internalId ||
      (!!handle && handle === own)
    ) {
      await done('SKIPPED', 'own_comment');
      return;
    }

    const rules = await this._brandHubService.getCommentReplies(
      comment.organizationId
    );
    if (this._blocked(rules.blockedHandles, handle)) {
      await done('SKIPPED', 'blocked_handle');
      return;
    }

    // The AI never answers a backlog, nor what was left when a monitor is
    // switched on again: an old comment waits for a member
    if (
      comment.commentedAt.getTime() <
      Date.now() - MAX_AGE_HOURS * 60 * 60 * 1000
    ) {
      await done('PENDING', 'too_old');
      return;
    }

    if (!rules.autoReply) {
      await done('PENDING', 'auto_reply_off');
      return;
    }

    // A GIF or sticker comment comes without text: the AI would answer nothing
    if (!comment.text.trim()) {
      await done('PENDING', 'no_text');
      return;
    }

    if (!(await this._commentsNetworkService.autoBudget(integration))) {
      await done('NEW', 'limit_reached');
      return;
    }

    let answer: Awaited<ReturnType<CommentsAiService['answer']>>;
    try {
      answer = await this._commentsAiService.answer(comment.organizationId, {
        postText: comment.postText,
        comment: comment.text,
        rules,
        mode: 'auto',
      });
    } catch (err) {
      console.log('[comments] the AI could not answer a comment', err);
      await this._aiFailed(commentId, err, done);
      return;
    }

    if (answer === 'no_key') {
      await done('PENDING', 'no_ai_key');
      return;
    }

    // A refusal has no tone to keep, and no scope turns it into something else
    if (answer.tone === null) {
      await done('SKIPPED', 'no_reply');
      return;
    }

    const { tone, reply } = answer;
    if (rules.skipTones.includes(tone)) {
      await done('SKIPPED', 'tone', tone);
      return;
    }

    if (rules.scope === 'questions' && !answer.isQuestionOrRequest) {
      await done('SKIPPED', 'out_of_scope', tone);
      return;
    }

    if (reply === null) {
      await done('SKIPPED', 'no_reply', tone);
      return;
    }

    if (
      !this._commentsAiService.validReply(
        reply,
        await this._landingUrls(comment.organizationId)
      )
    ) {
      await done('SKIPPED', 'invalid_reply', tone);
      return;
    }

    if (!(await this._commentsRepository.finishIfNew(commentId, { tone }))) {
      return;
    }
    await this._commentsNetworkService.send(commentId, reply.trim(), 'AUTO');
  }

  // A draft for a member to edit. It ignores autoReply and skipTones, never
  // runs for a blocked handle, and never sends or changes the comment
  async suggest(
    orgId: string,
    commentId: string
  ): Promise<
    | { text: string }
    | {
        error: 'no_ai_key' | 'blocked_handle' | 'no_reply' | 'invalid_reply';
      }
  > {
    const comment = await this._commentsRepository.get(orgId, commentId);
    if (!comment) {
      return { error: 'no_reply' };
    }

    const rules = await this._brandHubService.getCommentReplies(orgId);
    if (
      this._blocked(rules.blockedHandles, normalizeHandle(comment.authorHandle))
    ) {
      return { error: 'blocked_handle' };
    }

    const answer = await this._commentsAiService.answer(orgId, {
      postText: comment.postText,
      comment: comment.text,
      rules,
      mode: 'suggest',
    });
    if (answer === 'no_key') {
      return { error: 'no_ai_key' };
    }

    if (answer.reply === null) {
      return { error: 'no_reply' };
    }

    if (
      !this._commentsAiService.validReply(
        answer.reply,
        await this._landingUrls(orgId)
      )
    ) {
      return { error: 'invalid_reply' };
    }

    return { text: answer.reply.trim() };
  }

  // The failure is counted per comment. The third one stops the retries: a
  // revoked key or a model without structured output would starve the channel
  private async _aiFailed(
    commentId: string,
    err: unknown,
    done: (
      status: SocialCommentStatus,
      reason: string,
      tone?: string,
      detail?: string
    ) => Promise<boolean>
  ) {
    const key = `comments:ai-fail:${commentId}`;
    const failures = await ioRedis.incrby(key, 1);
    await ioRedis.expire(key, COUNTER_TTL);

    if (failures >= AI_FAILURES) {
      const message = err instanceof Error ? err.message : String(err);
      await done(
        'PENDING',
        'ai_error',
        undefined,
        message.slice(0, DETAIL_MAX)
      );
    }
  }

  private _blocked(blockedHandles: string[], handle: string) {
    return !!handle && blockedHandles.map(normalizeHandle).includes(handle);
  }

  // The only links an AI reply may carry
  private async _landingUrls(orgId: string) {
    const products = await this._brandHubRepository.getProducts(orgId);
    return products.flatMap((product) =>
      product.active && product.landingUrl ? [product.landingUrl] : []
    );
  }
}
