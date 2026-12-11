import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { SocialCommentStatus, SocialCommentVia } from '@prisma/client';
import {
  TypedSearchAttributes,
  WorkflowNotFoundError,
} from '@temporalio/common';
import { TemporalService } from 'nestjs-temporal-core';
import { CommentsRepository } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.repository';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { AgentSettingsService } from '@gitroom/nestjs-libraries/database/prisma/agent-settings/agent.settings.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { CommentsNetworkService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.network.service';
import { CommentsProcessorService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.processor.service';
import { normalizeHandle } from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';
import { organizationId } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';

const workflowIdOf = (monitorId: string) => `comments_channel_${monitorId}`;

// A reply may still be on its way before this, so a member cannot settle it
const REPLYING_STUCK_MINUTES = 10;

@Injectable()
export class CommentsService {
  private readonly _logger = new Logger(CommentsService.name);

  constructor(
    private _commentsRepository: CommentsRepository,
    private _integrationManager: IntegrationManager,
    private _brandHubService: BrandHubService,
    private _agentSettingsService: AgentSettingsService,
    private _temporalService: TemporalService,
    private _commentsNetworkService: CommentsNetworkService,
    private _commentsProcessorService: CommentsProcessorService
  ) {}

  // A channel can be monitored when its provider can read and answer comments
  private _supportsComments(providerIdentifier: string) {
    try {
      const provider =
        this._integrationManager.getSocialIntegration(providerIdentifier);
      return (
        typeof provider?.listComments === 'function' &&
        typeof provider?.replyToComment === 'function'
      );
    } catch {
      return false;
    }
  }

  // The channels that can be monitored, whether each one is, and what the
  // screen needs to explain the automatic replies
  async monitors(orgId: string) {
    const [channels, rules, openAi] = await Promise.all([
      this._commentsRepository.channelsWithMonitor(orgId),
      this._brandHubService.getCommentReplies(orgId),
      this._agentSettingsService.getOpenAi(orgId),
    ]);

    return {
      channels: channels
        .filter((channel) => this._supportsComments(channel.providerIdentifier))
        .map((channel) => ({
          integrationId: channel.id,
          name: channel.name,
          picture: channel.picture,
          providerIdentifier: channel.providerIdentifier,
          enabled: channel.commentMonitor?.enabled ?? false,
          pausedReason: channel.commentMonitor?.pausedReason ?? null,
        })),
      autoReply: rules.autoReply,
      ownAiKey: openAi.custom === true && !!openAi.apiKey,
    };
  }

  async setMonitor(
    orgId: string,
    integrationId: string,
    enabled: boolean
  ): Promise<void> {
    const channel = await this._commentsRepository.channelState(
      orgId,
      integrationId
    );
    if (!channel) {
      throw new HttpException('Channel not found', 404);
    }

    // A deleted channel keeps nothing: its loop ends, its rows go
    if (channel.deletedAt) {
      const monitor = await this._commentsRepository.monitorByIntegration(
        orgId,
        integrationId
      );
      if (monitor) {
        await this._end(monitor.id);
      }
      await this._commentsRepository.deleteForIntegrations(orgId, [
        integrationId,
      ]);
      throw new HttpException('Channel not found', 404);
    }

    if (!this._supportsComments(channel.providerIdentifier)) {
      throw new HttpException('This channel does not support comments', 400);
    }

    if (!enabled) {
      const monitor = await this._commentsRepository.monitorByIntegration(
        orgId,
        integrationId
      );
      if (monitor) {
        await this._commentsRepository.upsertMonitor(
          orgId,
          integrationId,
          false
        );
        await this._end(monitor.id);
      }
      return;
    }

    const client = this._temporalService.client.getRawClient();
    if (!client) {
      throw new HttpException('Comments are not available', 503);
    }

    const monitor = await this._commentsRepository.upsertMonitor(
      orgId,
      integrationId,
      true
    );

    try {
      await client.workflow.start('commentsChannelWorkflow', {
        workflowId: workflowIdOf(monitor.id),
        taskQueue: 'main',
        workflowIdConflictPolicy: 'USE_EXISTING',
        args: [{ monitorId: monitor.id }],
        typedSearchAttributes: new TypedSearchAttributes([
          { key: organizationId, value: orgId },
        ]),
      });
    } catch (err) {
      // a monitor on without its workflow would show as working and never run
      this._logger.error(`Monitor ${monitor.id} could not start: ${err}`);
      await this._commentsRepository.upsertMonitor(orgId, integrationId, false);
      throw new HttpException('Comments are not available', 503);
    }
  }

  async list(
    orgId: string,
    query: {
      integrationId?: string;
      status?: SocialCommentStatus;
      page?: number;
    }
  ) {
    const { comments, hasMore } = await this._commentsRepository.list(orgId, {
      ...query,
      page: query.page ?? 0,
    });

    return {
      comments: comments.map((comment) => this._view(comment)),
      hasMore,
    };
  }

  // The member reply never checks the block list, the MCP does
  async reply(
    orgId: string,
    id: string,
    text: string,
    via: Extract<SocialCommentVia, 'APP' | 'MCP'>,
    userId?: string
  ) {
    const comment = await this._own(orgId, id);
    if (comment.status === 'REPLIED' || comment.status === 'REPLYING') {
      throw new HttpException('This comment is already answered', 409);
    }

    if (via === 'MCP') {
      const rules = await this._brandHubService.getCommentReplies(orgId);
      if (
        rules.blockedHandles.includes(normalizeHandle(comment.authorHandle))
      ) {
        throw new HttpException('This author is blocked', 403);
      }
    }

    return this._send(orgId, id, text, via, userId);
  }

  async ignore(orgId: string, id: string, userId: string) {
    await this._own(orgId, id);

    const ignored = await this._commentsRepository.ignore(
      id,
      await this._commentsRepository.memberName(userId)
    );
    if (!ignored) {
      throw new HttpException('This comment can not be ignored now', 409);
    }

    return this._view(await this._own(orgId, id));
  }

  async retry(orgId: string, id: string) {
    const comment = await this._own(orgId, id);
    if (comment.status !== 'FAILED' || !comment.replyText) {
      throw new HttpException('There is no failed reply to send again', 409);
    }

    return this._send(
      orgId,
      id,
      comment.replyText,
      comment.repliedVia ?? 'APP',
      comment.repliedById ?? undefined,
      ['FAILED']
    );
  }

  // A reply that went out but could not be recorded stays REPLYING until a
  // member says how it ended, once it is clearly not still being sent: a
  // reply marked failed in flight and retried would go out twice
  async resolve(orgId: string, id: string, status: 'REPLIED' | 'FAILED') {
    const comment = await this._own(orgId, id);
    if (comment.status !== 'REPLYING') {
      throw new HttpException('This comment is not waiting for a result', 409);
    }

    const resolved = await this._commentsRepository.resolveReplying(
      id,
      new Date(Date.now() - REPLYING_STUCK_MINUTES * 60 * 1000),
      status === 'REPLIED'
        ? {
            status,
            repliedAt: comment.repliedAt ?? new Date(),
            reason: null,
            detail: null,
          }
        : {
            status,
            reason: 'network_error',
            detail: 'marked failed by a member',
          }
    );
    if (!resolved) {
      throw new HttpException('This reply is still being sent', 409);
    }

    return this._view(await this._own(orgId, id));
  }

  // The AI problems are data for the screen, not an HTTP error
  async suggest(orgId: string, id: string) {
    await this._own(orgId, id);

    try {
      return await this._commentsProcessorService.suggest(orgId, id);
    } catch (err) {
      console.log('[comments] suggest failed', err);
      return { error: 'ai_error' as const };
    }
  }

  // The comment of this organization, or 404
  private async _own(orgId: string, id: string) {
    const comment = await this._commentsRepository.get(orgId, id);
    if (!comment) {
      throw new HttpException('Comment not found', 404);
    }

    return comment;
  }

  private async _send(
    orgId: string,
    id: string,
    text: string,
    via: SocialCommentVia,
    userId?: string,
    from?: SocialCommentStatus[]
  ) {
    const result = await this._commentsNetworkService.send(
      id,
      text,
      via,
      userId,
      from
    );
    if (result === 'busy') {
      throw new HttpException('This comment is already answered', 409);
    }

    const comment = await this._own(orgId, id);
    if (result === 'failed') {
      throw new HttpException(
        comment.detail || 'The reply could not be sent',
        HttpStatus.BAD_GATEWAY
      );
    }

    return this._view(comment);
  }

  private _view(
    comment: NonNullable<Awaited<ReturnType<CommentsRepository['get']>>>
  ) {
    return {
      id: comment.id,
      integrationId: comment.integrationId,
      providerIdentifier: comment.integration.providerIdentifier,
      channelName: comment.integration.name,
      postUrl: comment.postUrl,
      authorHandle: comment.authorHandle,
      authorName: comment.authorName,
      text: comment.text,
      commentedAt: comment.commentedAt,
      status: comment.status,
      reason: comment.reason,
      detail: comment.detail,
      tone: comment.tone,
      replyText: comment.replyText,
      repliedVia: comment.repliedVia,
      repliedBy: comment.repliedBy?.name ?? null,
      repliedAt: comment.repliedAt,
      updatedAt: comment.updatedAt,
    };
  }

  // A run that already ended (or never started) is not an error
  private async _end(monitorId: string) {
    try {
      const workflow = await this._temporalService.client.getWorkflowHandle(
        workflowIdOf(monitorId)
      );
      await workflow.terminate();
    } catch (err) {
      if (!(err instanceof WorkflowNotFoundError)) {
        this._logger.warn(
          `Monitor ${monitorId} workflow could not be ended: ${err}`
        );
      }
    }
  }
}
