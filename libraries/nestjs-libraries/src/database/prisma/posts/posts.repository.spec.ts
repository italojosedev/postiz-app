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
      { decryptFields: async (integration: any) => integration } as any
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
    approvedById?: string,
    batchId?: string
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
      batchId,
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

  it('never returns approvedById from the queries that reach a response', async () => {
    const batchId = `batch-${makeId(10)}`;
    const { posts } = await save('schedule', [], ctx.a.admin, batchId);
    const other = await save('schedule', [], ctx.a.admin, batchId);
    const [first] = posts;

    const post = await repository.getPost(first.id, true, ctx.a.id);
    expect(post).not.toHaveProperty('approvedById');
    expect(post!.childrenPost).toHaveLength(1);
    expect(post!.childrenPost[0]).not.toHaveProperty('approvedById');

    const group = await repository.getPostsByGroup(ctx.a.id, first.group);
    expect(group).toHaveLength(2);
    group.forEach((row) => expect(row).not.toHaveProperty('approvedById'));

    const batch = await repository.getPostsByBatch(
      ctx.a.id,
      batchId,
      first.group
    );
    expect(batch.map((row) => row.group)).toEqual([
      other.posts[0].group,
      other.posts[0].group,
    ]);
    batch.forEach((row) => expect(row).not.toHaveProperty('approvedById'));

    const moved = await repository.changeDate(
      ctx.a.id,
      first.id,
      '2030-05-08T10:00:00',
      false
    );
    expect(moved).not.toHaveProperty('approvedById');

    await ctx.prisma.post.update({
      where: { id: first.id },
      data: { releaseId: 'missing' },
    });
    const released = await repository.updateReleaseId(
      first.id,
      ctx.a.id,
      'release-1'
    );
    expect(released).not.toHaveProperty('approvedById');

    // the column itself is still written
    expect((await rows([first.id]))[0].approvedById).toBe(ctx.a.admin);
  });

  it('lists the drafts of the organizations with the channel, never its tokens', async () => {
    const draft = await save('draft');
    await save('schedule');

    const listed = await repository.getDraftsForApproval([ctx.a.id]);
    const found = listed.find(({ id }) => id === draft.posts[0].id);

    // the first post of each thread only, and no scheduled post
    expect(listed.every(({ id }) => id !== draft.posts[1].id)).toBe(true);
    expect(found.integration).toEqual({
      id: ctx.integrations.a.x,
      name: expect.any(String),
      picture: null,
      providerIdentifier: 'x',
      disabled: false,
      refreshNeeded: false,
    });
    expect(found.organization.id).toBe(ctx.a.id);
    expect(await repository.getDraftsForApproval([ctx.b.id])).toEqual([]);
    expect(
      await repository.getDraftsForApproval([ctx.b.id], draft.posts[0].id)
    ).toEqual([]);
    expect(
      await repository.countCommentsByGroup([draft.posts[0].group])
    ).toEqual({ [draft.posts[0].group]: 1 });
  });

  it('approves a draft once: the thread is queued with its approver', async () => {
    const { posts } = await save('draft');
    const [first] = posts;

    expect(
      await repository.decideDraft(
        ctx.a.id,
        first.id,
        first.group,
        { state: 'QUEUE', approvedById: ctx.a.admin },
        first.updatedAt
      )
    ).toBe(true);

    const saved = await rows(posts.map((p) => p.id));
    expect(saved.map((row) => row.state)).toEqual(['QUEUE', 'QUEUE']);
    expect(saved.map((row) => row.approvedById)).toEqual([
      ctx.a.admin,
      ctx.a.admin,
    ]);

    // already decided: neither approved again nor deleted
    expect(
      await repository.decideDraft(ctx.a.id, first.id, first.group, {
        state: 'QUEUE',
        approvedById: ctx.a.user,
      })
    ).toBe(false);
    expect(
      await repository.decideDraft(ctx.a.id, first.id, first.group, {
        deletedAt: new Date(),
      })
    ).toBe(false);
    expect((await rows([first.id]))[0].deletedAt).toBeNull();
  });

  it('passes a draft: the whole thread is deleted', async () => {
    const { posts } = await save('draft');
    const [first] = posts;

    expect(
      await repository.decideDraft(ctx.a.id, first.id, first.group, {
        deletedAt: new Date(),
      })
    ).toBe(true);

    const saved = await rows(posts.map((p) => p.id));
    saved.forEach((row) => expect(row.deletedAt).not.toBeNull());
    expect(await repository.getDraftsForApproval([ctx.a.id], first.id)).toEqual(
      []
    );
  });

  it('refuses a draft changed since it was shown, or of another organization', async () => {
    const { posts } = await save('draft');
    const [first] = posts;

    expect(
      await repository.decideDraft(
        ctx.a.id,
        first.id,
        first.group,
        { state: 'QUEUE', approvedById: ctx.a.admin },
        new Date(first.updatedAt.getTime() - 1000)
      )
    ).toBe(false);
    expect(
      await repository.decideDraft(ctx.b.id, first.id, first.group, {
        deletedAt: new Date(),
      })
    ).toBe(false);

    const saved = await rows(posts.map((p) => p.id));
    expect(saved.map((row) => row.state)).toEqual(['DRAFT', 'DRAFT']);
    expect(saved.map((row) => row.deletedAt)).toEqual([null, null]);
    expect(saved.map((row) => row.approvedById)).toEqual([null, null]);
  });
});
