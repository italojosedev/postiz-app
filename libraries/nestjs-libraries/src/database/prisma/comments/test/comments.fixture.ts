import { vi } from 'vitest';
import {
  PrismaRepository,
  PrismaService,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { CommentsRepository } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.repository';
import { CommentsNetworkService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.network.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { ENCRYPTED_PREFIX } from '@gitroom/nestjs-libraries/services/encryption.service';

export const QUOTA = {
  listUnits: 1,
  replyUnits: 50,
  dailyUnits: 6000,
  autoRepliesPerDay: 20,
};

export interface FixtureProvider {
  commentsPollMinutes?: number;
  commentsQuota?: typeof QUOTA;
  noRefreshBeforeCall?: boolean;
  listComments: ReturnType<typeof vi.fn>;
  replyToComment: ReturnType<typeof vi.fn>;
}

export interface CommentsFixture {
  prisma: PrismaService;
  repository: CommentsRepository;
  orgId: string;
  // a channel of a provider without a quota (Instagram-like)
  instagram: string;
  // a channel of a provider with a quota (YouTube-like)
  youtube: string;
  youtubeIdentifier: string;
  providers: Record<string, FixtureProvider>;
  refresh: ReturnType<typeof vi.fn>;
  disconnectChannel: ReturnType<typeof vi.fn>;
  decryptTokens: ReturnType<typeof vi.fn>;
  network: CommentsNetworkService;
  monitorFor: (integrationId: string) => Promise<string>;
  seedComment: (
    integrationId: string,
    monitorId: string,
    externalId?: string
  ) => Promise<string>;
  cleanup: () => Promise<void>;
}

// Real DB, no Nest DI: an organization with an Instagram-like and a YouTube-like
// channel, providers stubbed through a fake IntegrationManager. The YouTube-like
// identifier is unique to the run so the Redis instance counter is its own
export const createCommentsFixture = async (): Promise<CommentsFixture> => {
  const prisma = new PrismaService();
  const tag = makeId(8);
  const youtubeIdentifier = `youtube-fixture-${tag}`;
  const orgIds: string[] = [];

  const providers: Record<string, FixtureProvider> = {
    instagram: {
      commentsPollMinutes: 10,
      listComments: vi.fn(),
      replyToComment: vi.fn(),
    },
    [youtubeIdentifier]: {
      commentsPollMinutes: 30,
      commentsQuota: QUOTA,
      listComments: vi.fn(),
      replyToComment: vi.fn(),
    },
  };

  const refresh = vi.fn();
  const disconnectChannel = vi.fn();
  // Like IntegrationService.decryptTokens: a value with the prefix is
  // "decrypted" (the prefix dropped), a plain one is used as it is
  const decrypt = (value: string | null) =>
    value?.startsWith(ENCRYPTED_PREFIX)
      ? value.slice(ENCRYPTED_PREFIX.length)
      : value;
  const decryptTokens = vi.fn(async (integration: any) => ({
    ...integration,
    token: decrypt(integration.token),
    refreshToken: decrypt(integration.refreshToken),
  }));
  const repository = new CommentsRepository(
    new PrismaRepository<'commentMonitor'>(prisma),
    new PrismaRepository<'socialComment'>(prisma),
    new PrismaRepository<'integration'>(prisma),
    new PrismaRepository<'post'>(prisma),
    new PrismaRepository<'user'>(prisma)
  );
  const network = new CommentsNetworkService(
    repository,
    {
      getSocialIntegration: (identifier: string) => providers[identifier],
    } as unknown as IntegrationManager,
    { refresh } as unknown as RefreshIntegrationService,
    { disconnectChannel, decryptTokens } as unknown as IntegrationService
  );

  const cleanup = async () => {
    await prisma.socialComment.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.commentMonitor.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.post.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.integration.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.$disconnect();
  };

  try {
    const { id: orgId } = await prisma.organization.create({
      data: { name: `Comments fixture ${tag}` },
      select: { id: true },
    });
    orgIds.push(orgId);

    const channel = async (providerIdentifier: string) =>
      (
        await prisma.integration.create({
          data: {
            organizationId: orgId,
            internalId: `${providerIdentifier}-${makeId(8)}`,
            name: `Fixture ${providerIdentifier}`,
            providerIdentifier,
            type: 'social',
            token: 'fixture-token-secret',
            refreshToken: 'fixture-refresh-secret',
            tokenExpiration: new Date(Date.now() + 3600 * 1000),
          },
          select: { id: true },
        })
      ).id;

    const instagram = await channel('instagram');
    const youtube = await channel(youtubeIdentifier);

    return {
      prisma,
      repository,
      orgId,
      instagram,
      youtube,
      youtubeIdentifier,
      providers,
      refresh,
      disconnectChannel,
      decryptTokens,
      network,
      monitorFor: async (integrationId: string) =>
        (
          await prisma.commentMonitor.upsert({
            where: { integrationId },
            create: {
              organizationId: orgId,
              integrationId,
              enabled: true,
              startedAt: new Date('2026-01-01T00:00:00.000Z'),
            },
            update: { enabled: true },
            select: { id: true },
          })
        ).id,
      seedComment: async (integrationId, monitorId, externalId) =>
        (
          await prisma.socialComment.create({
            data: {
              organizationId: orgId,
              integrationId,
              monitorId,
              externalId: externalId ?? `c-${makeId(8)}`,
              externalPostId: 'media-1',
              authorExternalId: 'author-1',
              authorHandle: 'someone',
              authorName: 'Someone',
              text: 'Nice post',
              commentedAt: new Date(),
            },
            select: { id: true },
          })
        ).id,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
};
