import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import {
  CampaignOrgs,
  createCampaignOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/campaigns/test/campaigns.fixture';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

describe('PostsRepository createOrUpdatePost approvedById', () => {
  let ctx: CampaignOrgs;
  let repository: PostsRepository;

  beforeAll(async () => {
    ctx = await createCampaignOrgs();
    // Built by hand, without Nest DI, against DATABASE_URL
    repository = new PostsRepository(
      new PrismaRepository<'post'>(ctx.prisma),
      new PrismaRepository<'popularPosts'>(ctx.prisma),
      new PrismaRepository<'comments'>(ctx.prisma),
      new PrismaRepository<'tags'>(ctx.prisma),
      new PrismaRepository<'tagsPosts'>(ctx.prisma),
      new PrismaRepository<'errors'>(ctx.prisma),
      {} as any
    );
  });

  afterAll(async () => {
    await ctx.prisma.post.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
    await ctx.cleanup();
  });

  const body = (ids: string[] = []) => ({
    integration: { id: ctx.integrations.a.x },
    group: makeId(10),
    settings: { __type: 'x' } as any,
    value: [
      { id: ids[0], content: '<p>Post</p>', image: [] as any[] },
      { id: ids[1], content: '<p>Comment</p>', image: [] as any[] },
    ],
  });

  const save = (
    state: 'draft' | 'schedule' | 'update',
    ids: string[] = [],
    approvedById?: string
  ) =>
    repository.createOrUpdatePost(
      state,
      ctx.a.id,
      '2030-05-06T10:00:00',
      body(ids),
      [],
      'MCP',
      undefined,
      false,
      undefined,
      approvedById
    );

  const rows = (ids: string[]) =>
    ctx.prisma.post.findMany({
      where: { id: { in: ids } },
      orderBy: { createdAt: 'asc' },
    });

  it('writes approvedById on every created post of the thread', async () => {
    const { posts } = await save('schedule', [], ctx.a.admin);

    const saved = await rows(posts.map((p) => p.id));
    expect(saved).toHaveLength(2);
    saved.forEach((row) => {
      expect(row.approvedById).toBe(ctx.a.admin);
      expect(row.state).toBe('QUEUE');
      expect(row.creationMethod).toBe('MCP');
    });
  });

  it('leaves approvedById empty when no approver is given', async () => {
    const { posts } = await save('draft');

    const saved = await rows(posts.map((p) => p.id));
    expect(saved.map((row) => row.approvedById)).toEqual([null, null]);
    expect(saved.map((row) => row.state)).toEqual(['DRAFT', 'DRAFT']);
  });

  it('never writes approvedById on an update, whatever is passed', async () => {
    const created = await save('schedule', [], ctx.a.admin);
    const ids = created.posts.map((p) => p.id);

    await save('update', ids, ctx.a.user);
    expect((await rows(ids)).map((row) => row.approvedById)).toEqual([
      ctx.a.admin,
      ctx.a.admin,
    ]);

    const draft = await save('draft');
    const draftIds = draft.posts.map((p) => p.id);
    await save('update', draftIds, ctx.a.admin);
    expect((await rows(draftIds)).map((row) => row.approvedById)).toEqual([
      null,
      null,
    ]);
  });
});
