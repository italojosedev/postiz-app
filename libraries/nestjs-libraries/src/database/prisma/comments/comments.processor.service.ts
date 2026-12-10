import { Injectable } from '@nestjs/common';
import { SocialCommentStatus } from '@prisma/client';
import { CommentsRepository } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.repository';
import { CommentsNetworkService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.network.service';
import { CommentsAiService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.ai.service';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { BrandHubRepository } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.repository';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { normalizeHandle } from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';

const BATCH = 30;
const DEFAULT_WAIT_MINUTES = 10;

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
    if (!monitor?.enabled) {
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

    const { paused } = await this._commentsNetworkService.fetchNew(monitorId);
    const waitMinutes =
      this._integrationManager.getSocialIntegration(channel.providerIdentifier)
        .commentsPollMinutes ?? DEFAULT_WAIT_MINUTES;

    // A paused channel makes no call, so a reply could not go out either
    return {
      stop: false,
      commentIds: paused
        ? []
        : await this._commentsRepository.newIds(monitorId, BATCH),
      waitMinutes,
    };
  }

  // The rules of the Brand, in order. An AI error leaves the comment NEW so
  // the next tick tries again
  async process(commentId: string): Promise<void> {
    const comment = await this._commentsRepository.forProcessing(commentId);
    if (!comment || comment.status !== 'NEW') {
      return;
    }

    const { integration } = comment;
    const done = (status: SocialCommentStatus, reason: string, tone?: string) =>
      this._commentsRepository.finish(commentId, {
        status,
        reason,
        ...(tone ? { tone } : {}),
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

    if (!rules.autoReply) {
      await done('PENDING', 'auto_reply_off');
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
      });
    } catch (err) {
      console.log('[comments] the AI could not answer a comment', err);
      return;
    }

    if (answer === 'no_key') {
      await done('PENDING', 'no_ai_key');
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

    await this._commentsRepository.finish(commentId, { tone });
    await this._commentsNetworkService.send(commentId, reply.trim(), 'AUTO');
  }

  // A draft for a member to edit. It ignores autoReply and skipTones, never
  // runs for a blocked handle, and never sends or changes the comment
  async suggest(
    orgId: string,
    commentId: string
  ): Promise<
    { text: string } | { error: 'no_ai_key' | 'blocked_handle' | 'no_reply' }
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
    });
    if (answer === 'no_key') {
      return { error: 'no_ai_key' };
    }

    if (
      answer.reply === null ||
      !this._commentsAiService.validReply(
        answer.reply,
        await this._landingUrls(orgId)
      )
    ) {
      return { error: 'no_reply' };
    }

    return { text: answer.reply.trim() };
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
