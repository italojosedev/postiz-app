import { Injectable, Logger } from '@nestjs/common';
import {
  Integration,
  SocialCommentStatus,
  SocialCommentVia,
} from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { CommentsRepository } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.repository';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import {
  CommentNotFound,
  Disconnect,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { SocialProvider } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { timer } from '@gitroom/helpers/utils/timer';

dayjs.extend(utc);
dayjs.extend(timezone);

// Automatic replies per channel per hour, for every provider
const AUTO_PER_HOUR = 30;
const COUNTER_TTL = 60 * 60 * 24 * 2;
const DETAIL_MAX = 500;

type Channel = Pick<Integration, 'id' | 'providerIdentifier'>;

// The refresh gave nothing back: the channel needs the user
class ChannelNeedsRefresh extends Error {
  constructor() {
    super('The channel needs to be reconnected');
  }
}

// A member or the MCP may answer a comment that waits, was skipped or failed.
// The AI only takes a NEW one, so it never overrides a member's Ignore or a
// failed manual reply
const CLAIMABLE: Record<SocialCommentVia, SocialCommentStatus[]> = {
  AUTO: ['NEW'],
  APP: ['NEW', 'PENDING', 'SKIPPED', 'FAILED'],
  MCP: ['NEW', 'PENDING', 'SKIPPED', 'FAILED'],
};

@Injectable()
export class CommentsNetworkService {
  private readonly _logger = new Logger(CommentsNetworkService.name);

  constructor(
    private _commentsRepository: CommentsRepository,
    private _integrationManager: IntegrationManager,
    private _refreshIntegrationService: RefreshIntegrationService,
    private _integrationService: IntegrationService
  ) {}

  // New top-level comments of the channel since the monitor started. It makes
  // no call, and says why, when the channel cannot be used right now. Any
  // other failure pauses the channel as 'error' until the next tick instead of
  // throwing, so a broken channel is not retried at once
  async fetchNew(
    monitorId: string
  ): Promise<{ stored: number; paused?: string }> {
    const monitor = await this._commentsRepository.monitor(monitorId);
    if (!monitor) {
      return { stored: 0 };
    }

    const channel = await this._commentsRepository.channel(
      monitor.integrationId
    );
    // poll() ends the loop and removes the rows of a deleted channel
    if (!channel || channel.deletedAt) {
      return { stored: 0 };
    }

    const pause = (reason: string) => this._pause(monitor, reason);

    if (channel.disabled) {
      return pause('disabled');
    }
    if (channel.refreshNeeded) {
      return pause('refresh_needed');
    }
    if (channel.inBetweenSteps) {
      return pause('in_between_steps');
    }

    const provider = this._integrationManager.getSocialIntegration(
      channel.providerIdentifier
    );
    if (!provider.listComments) {
      return { stored: 0 };
    }

    const quota = provider.commentsQuota;
    if (
      quota &&
      (await this._count(this._unitsKey(channel.providerIdentifier))) >=
        quota.dailyUnits
    ) {
      return pause('daily_limit');
    }

    let page: Awaited<ReturnType<NonNullable<typeof provider.listComments>>>;
    let listed = false;
    try {
      // The tokens are stored encrypted (plain on rows written before that)
      const decrypted = await this._integrationService.decryptTokens(channel);
      page = await this._withToken(decrypted, provider, (token) => {
        listed = true;
        return provider.listComments!(
          decrypted,
          token,
          monitor.startedAt,
          monitor.cursor ?? undefined
        );
      });
    } catch (err) {
      if (err instanceof ChannelNeedsRefresh || err instanceof RefreshToken) {
        return pause('refresh_needed');
      }
      if (err instanceof Disconnect) {
        try {
          await this._integrationService.disconnectChannel(
            channel.organizationId,
            channel,
            err.message
          );
        } catch (disconnectErr) {
          this._logger.error(
            `Monitor ${
              monitor.id
            } could not disconnect the channel: ${this._message(disconnectErr)}`
          );
        }
        return pause('refresh_needed');
      }

      this._logger.error(
        `Monitor ${monitor.id} could not list the comments: ${this._message(
          err
        )}`
      );
      // at least one call went out, it counts against the quota
      if (quota && listed) {
        try {
          await this.spend(channel.providerIdentifier, quota.listUnits);
        } catch (spendErr) {
          this._logger.error(
            `Monitor ${monitor.id} could not count the call: ${this._message(
              spendErr
            )}`
          );
        }
      }
      return pause('error');
    }

    if (quota) {
      await this.spend(
        channel.providerIdentifier,
        quota.listUnits * page.calls
      );
    }

    try {
      const postIds = await this._commentsRepository.postIdsByRelease(
        channel.id,
        [...new Set(page.comments.map((c) => c.externalPostId))]
      );
      const stored = await this._commentsRepository.storeNew(
        monitor,
        page.comments,
        postIds
      );
      await this._commentsRepository.finishPoll(
        monitor.id,
        page.cursor ?? null
      );

      return { stored };
    } catch (err) {
      this._logger.error(
        `Monitor ${monitor.id} could not store the comments: ${this._message(
          err
        )}`
      );
      return pause('error');
    }
  }

  // The claim comes first: a doubled call, or a member and the AI at the same
  // time, finds the comment already REPLYING and sends nothing. Brand rules are
  // not checked here, the callers that need them do. A retry passes from, so
  // it takes back its FAILED row whoever wrote the reply
  async send(
    commentId: string,
    text: string,
    via: SocialCommentVia,
    userId?: string,
    from: SocialCommentStatus[] = CLAIMABLE[via]
  ): Promise<'replied' | 'busy' | 'failed'> {
    const comment = await this._commentsRepository.forSending(commentId);
    if (!comment) {
      return 'failed';
    }

    const claimed = await this._commentsRepository.claim(
      commentId,
      from,
      text,
      via,
      userId
    );
    if (!claimed) {
      return 'busy';
    }

    let channel: Awaited<ReturnType<CommentsRepository['channel']>>;
    let provider: SocialProvider;
    let replyExternalId: string;
    try {
      const row = await this._commentsRepository.channel(comment.integrationId);
      if (!row) {
        throw new Error('The channel does not exist anymore');
      }
      // The tokens are stored encrypted (plain on rows written before that)
      channel = await this._integrationService.decryptTokens(row);

      provider = this._integrationManager.getSocialIntegration(
        channel.providerIdentifier
      );
      if (!provider.replyToComment) {
        throw new Error('The channel cannot reply to comments');
      }

      const sent = channel;
      ({ replyExternalId } = await this._withToken(sent, provider, (token) =>
        provider.replyToComment!(sent, token, comment.externalId, text)
      ));
    } catch (err) {
      // Nothing went out. If this write fails too the row stays REPLYING,
      // which no automatic path claims again. The reason is a code the screen
      // translates, the detail is what the platform said
      try {
        await this._commentsRepository.finish(commentId, {
          status: 'FAILED',
          reason: this._failure(err),
          detail: this._message(err),
        });
      } catch (writeErr) {
        this._logger.error(
          `Comment ${commentId} could not record the failure: ${this._message(
            writeErr
          )}`
        );
      }

      return 'failed';
    }

    // The reply is live from here on: nothing below may write FAILED. A
    // counter that fails to move must not undo it
    try {
      if (provider.commentsQuota) {
        await this.spend(
          channel.providerIdentifier,
          provider.commentsQuota.replyUnits
        );
      }
      if (via === 'AUTO') {
        await this._incr(this._autoKey(channel.id), 1);
        await this._incr(this._hourKey(channel.id), 1);
      }
    } catch (err) {
      this._logger.error(
        `Comment ${commentId} could not count the reply: ${this._message(err)}`
      );
    }

    const replied = {
      status: 'REPLIED' as const,
      replyExternalId,
      repliedVia: via,
      repliedAt: new Date(),
      reason: null as string | null,
      detail: null as string | null,
    };
    try {
      await this._commentsRepository.finish(commentId, replied);
    } catch {
      try {
        await this._commentsRepository.finish(commentId, replied);
      } catch (err) {
        // The row stays REPLYING: a member marks it from the screen
        this._logger.error(
          `Comment ${commentId} was sent but could not be recorded: ${this._message(
            err
          )}`
        );
      }
    }

    return 'replied';
  }

  // Whether one more automatic reply is allowed. It only reads: send moves
  // the counters after the reply went out
  async autoBudget(integration: Channel): Promise<boolean> {
    if ((await this._count(this._hourKey(integration.id))) >= AUTO_PER_HOUR) {
      return false;
    }

    const quota = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    ).commentsQuota;
    if (!quota) {
      return true;
    }

    if (
      (await this._count(this._autoKey(integration.id))) >=
      quota.autoRepliesPerDay
    ) {
      return false;
    }

    return (
      (await this._count(this._unitsKey(integration.providerIdentifier))) +
        quota.replyUnits <=
      quota.dailyUnits
    );
  }

  // Units of the provider quota used today, the instance shares one quota
  async spend(providerIdentifier: string, units: number) {
    await this._incr(this._unitsKey(providerIdentifier), units);
  }

  // Same refresh as PostsService.checkPostAnalytics: on expiry unless the
  // provider refuses to, and once more with a new token on RefreshToken
  private async _withToken<T>(
    channel: Integration,
    provider: SocialProvider,
    run: (token: string) => Promise<T>
  ): Promise<T> {
    let token = channel.token;

    if (
      dayjs(channel.tokenExpiration).isBefore(dayjs()) &&
      !provider.noRefreshBeforeCall
    ) {
      token = await this._refresh(channel, provider);
    }

    try {
      return await run(token);
    } catch (err) {
      if (!(err instanceof RefreshToken)) {
        throw err;
      }

      return run(await this._refresh(channel, provider));
    }
  }

  private async _refresh(channel: Integration, provider: SocialProvider) {
    const data = await this._refreshIntegrationService.refresh(channel);
    if (!data) {
      throw new ChannelNeedsRefresh();
    }

    if (!data.accessToken) {
      await this._integrationService.disconnectChannel(
        channel.organizationId,
        channel
      );
      throw new ChannelNeedsRefresh();
    }

    if (provider.refreshWait) {
      await timer(10000);
    }

    return data.accessToken;
  }

  private async _pause(monitor: { id: string }, reason: string) {
    await this._commentsRepository.setPaused(monitor.id, reason);
    return { stored: 0, paused: reason };
  }

  private _message(err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return message.slice(0, DETAIL_MAX);
  }

  // Why a reply did not go out, as the reason of the FAILED comment
  private _failure(err: unknown) {
    if (
      err instanceof ChannelNeedsRefresh ||
      err instanceof RefreshToken ||
      err instanceof Disconnect
    ) {
      return 'refresh_needed';
    }
    if (err instanceof CommentNotFound) {
      return 'comment_not_found';
    }
    return 'network_error';
  }

  private _ptDay() {
    return dayjs().tz('America/Los_Angeles').format('YYYY-MM-DD');
  }

  private _unitsKey(providerIdentifier: string) {
    return `comments:units:${providerIdentifier}:${this._ptDay()}`;
  }

  private _autoKey(integrationId: string) {
    return `comments:auto:${integrationId}:${this._ptDay()}`;
  }

  private _hourKey(integrationId: string) {
    return `comments:hour:${integrationId}:${dayjs
      .utc()
      .format('YYYY-MM-DDTHH')}`;
  }

  private async _count(key: string) {
    return Number((await ioRedis.get(key)) ?? 0);
  }

  private async _incr(key: string, by: number) {
    await ioRedis.incrby(key, by);
    await ioRedis.expire(key, COUNTER_TTL);
  }
}
