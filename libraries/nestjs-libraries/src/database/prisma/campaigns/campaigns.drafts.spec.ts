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
import { ConflictException, NotFoundException } from '@nestjs/common';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import {
  CampaignOrgs,
  createCampaignOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/campaigns/test/campaigns.fixture';

describe('CampaignsService drafts', () => {
  let ctx: CampaignOrgs;
  let service: CampaignsService;
  const posts = {
    getDraftsForApproval: vi.fn(),
    getPostsRecursively: vi.fn(),
    validatePosts: vi.fn(),
    approveDraft: vi.fn(),
    deleteDraft: vi.fn(),
  };

  const draft = (over: any = {}) => ({
    id: 'p1',
    group: 'g1',
    publishDate: new Date('2030-05-06T19:00:00Z'),
    content: '<p>Warm up</p>',
    updatedAt: new Date('2030-05-01T10:00:00.123Z'),
    organization: { id: ctx.a.id, name: 'ALYA' },
    integration: {
      id: ctx.integrations.a.x,
      name: 'Gamelo',
      picture: null as string | null,
      providerIdentifier: 'x',
      disabled: false,
      refreshNeeded: false,
    },
    comments: 1,
    media: [
      {
        id: 'm1',
        path: 'https://cdn.test/a.mp4',
        thumbnail: 'https://cdn.test/a.jpg',
      },
      { id: 'm2', path: 'https://cdn.test/b.png' },
    ],
    ...over,
  });

  const valid = {
    valid: true,
    errors: true,
    emptyContent: false,
    tooLong: false,
    settingsError: '',
  };

  beforeAll(async () => {
    ctx = await createCampaignOrgs();
    service = new CampaignsService(ctx.repository, posts as any, ctx.ads);
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  beforeEach(() => {
    Object.values(posts).forEach((mock) => mock.mockReset());
    posts.getDraftsForApproval.mockImplementation(async () => [draft()]);
    posts.getPostsRecursively.mockResolvedValue([
      {
        content: '<p>Warm up</p>',
        image: '[{"id":"m1","path":"https://cdn.test/a.mp4"}]',
        settings: '{"__type":"x","who_can_reply_post":"everyone"}',
      },
      { content: '<p>Comment</p>', image: '[]', settings: '{}' },
    ]);
    posts.validatePosts.mockResolvedValue([valid]);
    posts.approveDraft.mockResolvedValue(true);
    posts.deleteDraft.mockResolvedValue(true);
  });

  it('lists the drafts of the organizations the user decides for', async () => {
    const items = await service.drafts(ctx.a.admin);

    expect(posts.getDraftsForApproval).toHaveBeenCalledWith([ctx.a.id]);
    expect(items).toEqual([
      {
        id: 'p1',
        organization: { id: ctx.a.id, name: 'ALYA' },
        publishDate: '2030-05-06T19:00:00.000Z',
        content: '<p>Warm up</p>',
        media: [
          {
            path: 'https://cdn.test/a.mp4',
            thumbnail: 'https://cdn.test/a.jpg',
          },
          { path: 'https://cdn.test/b.png', thumbnail: null },
        ],
        comments: 1,
        channel: {
          integrationId: ctx.integrations.a.x,
          name: 'Gamelo',
          picture: null,
          providerIdentifier: 'x',
        },
        expectedUpdatedAt: '2030-05-01T10:00:00.123Z',
      },
    ]);
  });

  it('shows nothing to a member who does not decide', async () => {
    expect(await service.drafts(ctx.a.user)).toEqual([]);
    expect(await service.drafts(ctx.a.disabledAdmin)).toEqual([]);
    expect(await service.drafts(ctx.a.admin, [ctx.b.id])).toEqual([]);
    expect(posts.getDraftsForApproval).not.toHaveBeenCalled();
  });

  it('approve validates the whole thread and schedules the draft as shown', async () => {
    const result = await service.approveDraft(ctx.a.admin, 'p1', {
      expectedUpdatedAt: '2030-05-01T10:00:00.123Z',
    });

    expect(result).toEqual({ ok: true });
    expect(posts.getDraftsForApproval).toHaveBeenCalledWith([ctx.a.id], 'p1');
    expect(posts.validatePosts).toHaveBeenCalledWith(ctx.a.id, [
      {
        integration: { id: ctx.integrations.a.x },
        settings: { __type: 'x', who_can_reply_post: 'everyone' },
        value: [
          {
            content: '<p>Warm up</p>',
            image: [{ id: 'm1', path: 'https://cdn.test/a.mp4' }],
          },
          { content: '<p>Comment</p>', image: [] },
        ],
      },
    ]);
    expect(posts.approveDraft).toHaveBeenCalledWith(
      ctx.a.id,
      { id: 'p1', group: 'g1', providerIdentifier: 'x' },
      ctx.a.admin,
      new Date('2030-05-01T10:00:00.123Z')
    );
  });

  it('approve reads settings or media it cannot parse as empty', async () => {
    posts.getPostsRecursively.mockResolvedValue([
      { content: '<p>Warm up</p>', image: 'not json', settings: null },
    ]);

    await service.approveDraft(ctx.a.admin, 'p1', {});

    expect(posts.validatePosts).toHaveBeenCalledWith(ctx.a.id, [
      {
        integration: { id: ctx.integrations.a.x },
        settings: {},
        value: [{ content: '<p>Warm up</p>', image: [] }],
      },
    ]);
  });

  it('approve refuses a channel that needs reconnecting, and changes nothing', async () => {
    posts.getDraftsForApproval.mockResolvedValue([
      draft({ integration: { ...draft().integration, refreshNeeded: true } }),
    ]);

    expect(await service.approveDraft(ctx.a.admin, 'p1', {})).toEqual({
      ok: false,
      problem: 'DISCONNECTED',
      reason: null,
    });
    expect(posts.approveDraft).not.toHaveBeenCalled();
  });

  it('approve refuses a post the channel does not accept, with the reason', async () => {
    posts.validatePosts.mockResolvedValue([
      { ...valid, valid: false, settingsError: 'title is required' },
    ]);

    expect(await service.approveDraft(ctx.a.admin, 'p1', {})).toEqual({
      ok: false,
      problem: 'INVALID_POST',
      reason: 'title is required',
    });
    expect(posts.approveDraft).not.toHaveBeenCalled();
  });

  it('approve answers 409 when the draft changed or was decided first', async () => {
    posts.approveDraft.mockResolvedValue(false);

    await expect(
      service.approveDraft(ctx.a.admin, 'p1', {})
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('a draft that is not waiting for this user is not found', async () => {
    posts.getDraftsForApproval.mockResolvedValue([]);

    await expect(
      service.approveDraft(ctx.a.admin, 'p1', {})
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.passDraft(ctx.a.admin, 'p1', {})
    ).rejects.toBeInstanceOf(NotFoundException);
    // a member who does not decide looks in no organization
    await service.passDraft(ctx.a.user, 'p1', {}).catch(() => undefined);
    expect(posts.getDraftsForApproval).toHaveBeenLastCalledWith([], 'p1');
    expect(posts.deleteDraft).not.toHaveBeenCalled();
  });

  it('pass deletes the draft as it was shown', async () => {
    expect(
      await service.passDraft(ctx.a.admin, 'p1', {
        expectedUpdatedAt: '2030-05-01T10:00:00.123Z',
      })
    ).toEqual({ ok: true });
    expect(posts.deleteDraft).toHaveBeenCalledWith(
      ctx.a.id,
      { id: 'p1', group: 'g1' },
      new Date('2030-05-01T10:00:00.123Z')
    );
  });

  it('pass answers 409 when the draft was scheduled or changed first', async () => {
    posts.deleteDraft.mockResolvedValue(false);

    await expect(
      service.passDraft(ctx.a.admin, 'p1', {})
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
