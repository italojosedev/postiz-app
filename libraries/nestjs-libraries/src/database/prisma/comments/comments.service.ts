import { HttpException, Injectable, Logger } from '@nestjs/common';
import {
  TypedSearchAttributes,
  WorkflowNotFoundError,
} from '@temporalio/common';
import { TemporalService } from 'nestjs-temporal-core';
import { CommentsRepository } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.repository';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { AgentSettingsService } from '@gitroom/nestjs-libraries/database/prisma/agent-settings/agent.settings.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { organizationId } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';

const workflowIdOf = (monitorId: string) => `comments_channel_${monitorId}`;

@Injectable()
export class CommentsService {
  private readonly _logger = new Logger(CommentsService.name);

  constructor(
    private _commentsRepository: CommentsRepository,
    private _integrationManager: IntegrationManager,
    private _brandHubService: BrandHubService,
    private _agentSettingsService: AgentSettingsService,
    private _temporalService: TemporalService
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
