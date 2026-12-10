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
import { HttpException } from '@nestjs/common';
import { WorkflowNotFoundError } from '@temporalio/common';
import { TemporalService } from 'nestjs-temporal-core';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';
import {
  CommentsFixture,
  createCommentsFixture,
} from '@gitroom/nestjs-libraries/database/prisma/comments/test/comments.fixture';
import { CommentsNetworkService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.network.service';
import { CommentsProcessorService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.processor.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { AgentSettingsService } from '@gitroom/nestjs-libraries/database/prisma/agent-settings/agent.settings.service';
import { DEFAULT_COMMENT_REPLY_RULES } from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';

const start = vi.fn();
const terminate = vi.fn();
const getWorkflowHandle = vi.fn(async () => ({ terminate }));
let rawClient: { workflow: { start: typeof start } } | undefined;
const temporal = {
  client: {
    getRawClient: () => rawClient,
    getWorkflowHandle,
  },
} as unknown as TemporalService;

describe('comments monitors', () => {
  let fx: CommentsFixture;
  let service: CommentsService;
  let autoReply: boolean;
  let openAi: { apiKey: string; model: string; custom: boolean };
  // a channel whose provider can not read comments
  let plain: string;

  const monitorOf = (integrationId: string) =>
    fx.prisma.commentMonitor.findFirst({ where: { integrationId } });

  beforeAll(async () => {
    fx = await createCommentsFixture();
    plain = (
      await fx.prisma.integration.create({
        data: {
          organizationId: fx.orgId,
          internalId: `plain-${fx.orgId}`,
          name: 'Plain',
          providerIdentifier: 'plain-provider',
          type: 'social',
          token: 'plain-token',
        },
        select: { id: true },
      })
    ).id;
    service = new CommentsService(
      fx.repository,
      {
        getSocialIntegration: (identifier: string) =>
          identifier === 'plain-provider' ? {} : fx.providers[identifier],
      } as unknown as IntegrationManager,
      {
        getCommentReplies: async () => ({
          ...DEFAULT_COMMENT_REPLY_RULES,
          autoReply,
        }),
      } as unknown as BrandHubService,
      { getOpenAi: async () => openAi } as unknown as AgentSettingsService,
      temporal,
      {} as unknown as CommentsNetworkService,
      {} as unknown as CommentsProcessorService
    );
  });

  afterAll(async () => {
    await fx.cleanup();
  });

  beforeEach(async () => {
    start.mockReset();
    terminate.mockReset();
    getWorkflowHandle.mockClear();
    rawClient = { workflow: { start } };
    autoReply = false;
    openAi = { apiKey: 'instance-key', model: 'm', custom: false };
    await fx.prisma.socialComment.deleteMany({
      where: { organizationId: fx.orgId },
    });
    await fx.prisma.commentMonitor.deleteMany({
      where: { organizationId: fx.orgId },
    });
    await fx.prisma.integration.updateMany({
      where: { organizationId: fx.orgId },
      data: { deletedAt: null },
    });
  });

  it('only channels whose provider supports comments are listed', async () => {
    const view = await service.monitors(fx.orgId);

    expect(
      view.channels.map((channel) => channel.integrationId).sort()
    ).toEqual([fx.instagram, fx.youtube].sort());
    expect(view.channels[0]).toEqual(
      expect.objectContaining({
        enabled: false,
        pausedReason: null,
        name: expect.any(String),
      })
    );
    expect(JSON.stringify(view)).not.toContain('fixture-token-secret');
  });

  it('lists the state of a monitor and the rules', async () => {
    autoReply = true;
    await fx.monitorFor(fx.instagram);
    await fx.prisma.commentMonitor.update({
      where: { integrationId: fx.instagram },
      data: { pausedReason: 'disabled' },
    });

    const view = await service.monitors(fx.orgId);
    const channel = view.channels.find((c) => c.integrationId === fx.instagram);

    expect(channel).toEqual(
      expect.objectContaining({ enabled: true, pausedReason: 'disabled' })
    );
    expect(view.autoReply).toBe(true);
  });

  it('switching on starts the workflow once and sets startedAt', async () => {
    const before = Date.now();

    await service.setMonitor(fx.orgId, fx.instagram, true);
    await service.setMonitor(fx.orgId, fx.instagram, true);

    const monitor = await monitorOf(fx.instagram);
    expect(monitor?.enabled).toBe(true);
    expect(monitor!.startedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(start).toHaveBeenCalledTimes(2);
    expect(start).toHaveBeenCalledWith(
      'commentsChannelWorkflow',
      expect.objectContaining({
        workflowId: `comments_channel_${monitor!.id}`,
        taskQueue: 'main',
        workflowIdConflictPolicy: 'USE_EXISTING',
        args: [{ monitorId: monitor!.id }],
      })
    );
  });

  it('switching on again after off resets startedAt, cursor and pausedReason', async () => {
    await service.setMonitor(fx.orgId, fx.instagram, true);
    await fx.prisma.commentMonitor.update({
      where: { integrationId: fx.instagram },
      data: {
        startedAt: new Date('2026-01-01T00:00:00.000Z'),
        cursor: { page: 'abc' },
        pausedReason: 'daily_limit',
      },
    });
    await service.setMonitor(fx.orgId, fx.instagram, false);

    const before = Date.now();
    await service.setMonitor(fx.orgId, fx.instagram, true);

    const monitor = await monitorOf(fx.instagram);
    expect(monitor?.enabled).toBe(true);
    expect(monitor!.startedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(monitor?.cursor).toBeNull();
    expect(monitor?.pausedReason).toBeNull();
  });

  it('switching on an already enabled monitor keeps startedAt', async () => {
    await service.setMonitor(fx.orgId, fx.instagram, true);
    const startedAt = new Date('2026-01-01T00:00:00.000Z');
    await fx.prisma.commentMonitor.update({
      where: { integrationId: fx.instagram },
      data: { startedAt, cursor: { page: 'abc' }, pausedReason: 'disabled' },
    });

    await service.setMonitor(fx.orgId, fx.instagram, true);

    const monitor = await monitorOf(fx.instagram);
    expect(monitor?.startedAt).toEqual(startedAt);
    expect(monitor?.cursor).toEqual({ page: 'abc' });
    expect(monitor?.pausedReason).toBe('disabled');
  });

  it('answers 503 when Temporal is missing and starts nothing', async () => {
    rawClient = undefined;

    await expect(
      service.setMonitor(fx.orgId, fx.instagram, true)
    ).rejects.toMatchObject({ status: 503 });
    expect(await monitorOf(fx.instagram)).toBeNull();
  });

  it('switching off terminates the workflow', async () => {
    await service.setMonitor(fx.orgId, fx.instagram, true);
    const monitor = await monitorOf(fx.instagram);

    await service.setMonitor(fx.orgId, fx.instagram, false);

    expect((await monitorOf(fx.instagram))?.enabled).toBe(false);
    expect(getWorkflowHandle).toHaveBeenCalledWith(
      `comments_channel_${monitor!.id}`
    );
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it('switching off swallows a workflow that already ended', async () => {
    await service.setMonitor(fx.orgId, fx.instagram, true);
    terminate.mockRejectedValue(
      new WorkflowNotFoundError('gone', 'comments', undefined)
    );

    await expect(
      service.setMonitor(fx.orgId, fx.instagram, false)
    ).resolves.toBeUndefined();
  });

  it('a channel without comment support is refused', async () => {
    await expect(
      service.setMonitor(fx.orgId, plain, true)
    ).rejects.toBeInstanceOf(HttpException);
    await expect(
      service.setMonitor(fx.orgId, plain, true)
    ).rejects.toMatchObject({ status: 400 });
    expect(await monitorOf(plain)).toBeNull();
    expect(start).not.toHaveBeenCalled();
  });

  it('a deleted channel stops the workflow and removes its comments', async () => {
    await service.setMonitor(fx.orgId, fx.instagram, true);
    const monitor = await monitorOf(fx.instagram);
    await fx.seedComment(fx.instagram, monitor!.id);
    await fx.prisma.integration.update({
      where: { id: fx.instagram },
      data: { deletedAt: new Date() },
    });

    const view = await service.monitors(fx.orgId);
    expect(view.channels.map((c) => c.integrationId)).toEqual([fx.youtube]);

    await expect(
      service.setMonitor(fx.orgId, fx.instagram, true)
    ).rejects.toMatchObject({ status: 404 });

    expect(terminate).toHaveBeenCalledTimes(1);
    expect(await monitorOf(fx.instagram)).toBeNull();
    expect(
      await fx.prisma.socialComment.count({
        where: { integrationId: fx.instagram },
      })
    ).toBe(0);
  });

  it('a channel of another organization is not found', async () => {
    await expect(
      service.setMonitor('someone-else', fx.instagram, true)
    ).rejects.toMatchObject({ status: 404 });
    expect(start).not.toHaveBeenCalled();
  });

  it('ownAiKey is false with only the instance key', async () => {
    expect((await service.monitors(fx.orgId)).ownAiKey).toBe(false);

    openAi = { apiKey: '', model: 'm', custom: true };
    expect((await service.monitors(fx.orgId)).ownAiKey).toBe(false);
  });

  it('ownAiKey is true with the key of the organization', async () => {
    openAi = { apiKey: 'own-key', model: 'm', custom: true };

    expect((await service.monitors(fx.orgId)).ownAiKey).toBe(true);
  });
});
