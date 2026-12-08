import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestContext } from '@mastra/core/request-context';
import { IntegrationSchedulePostTool } from '@gitroom/nestjs-libraries/chat/tools/integration.schedule.post';
import { McpConfirmationService } from '@gitroom/nestjs-libraries/chat/mcp.confirmation.service';

describe('integrationSchedulePostTool confirmation', () => {
  let posts: any;
  let integrations: any;
  let campaigns: any;
  let tool: any;

  const socialPost = (over: Record<string, unknown> = {}) => [
    {
      integrationId: 'i1',
      isPremium: false,
      date: '2030-05-06T10:00:00Z',
      shortLink: false,
      type: 'schedule',
      postsAndComments: [
        {
          content: '<p>Hello</p>',
          attachments: ['https://uploads.test/a.png'],
        },
        { content: '<p>First comment</p>', attachments: [] },
      ],
      settings: [{ key: 'post_as_images_carousel', value: false }],
      ...over,
    },
  ];

  const call = (
    input: Record<string, unknown>,
    { user, ui }: { user?: string; ui?: string } = {}
  ) => {
    const requestContext = new RequestContext();
    requestContext.set('organization', JSON.stringify({ id: 'org1' }));
    if (user) {
      requestContext.set('user', user);
    }
    if (ui) {
      requestContext.set('ui', ui);
    }
    return tool.execute(input, { requestContext });
  };

  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://app.test';
    posts = {
      validatePosts: vi.fn().mockResolvedValue([
        {
          name: 'Page',
          valid: true,
          errors: true,
          emptyContent: false,
          tooLong: false,
          settingsError: '',
        },
      ]),
      createPost: vi
        .fn()
        .mockResolvedValue([{ postId: 'p1', integration: 'i1' }]),
    };
    integrations = {
      getIntegrationById: vi.fn().mockResolvedValue({
        id: 'i1',
        name: 'Page',
        customName: null,
        providerIdentifier: 'linkedin-page',
        token: 'secret',
      }),
    };
    campaigns = {
      organizations: vi.fn().mockResolvedValue([{ id: 'org1', name: 'Org' }]),
    };
    tool = new IntegrationSchedulePostTool(
      posts,
      integrations,
      campaigns,
      new McpConfirmationService()
    ).run();
  });

  it('an API-key connection cannot schedule: it is sent to the queue tool', async () => {
    const out = await call({ socialPost: socialPost() });

    expect(out.output.errors).toContain('postToApprovalQueueTool');
    expect(posts.createPost).not.toHaveBeenCalled();
    expect(campaigns.organizations).not.toHaveBeenCalled();
  });

  it('a user who is not an admin of the organization cannot publish now', async () => {
    campaigns.organizations.mockResolvedValue([{ id: 'other', name: 'X' }]);

    const out = await call(
      { socialPost: socialPost({ type: 'now' }) },
      { user: 'u2' }
    );

    expect(campaigns.organizations).toHaveBeenCalledWith('u2');
    expect(out.output.errors).toContain('postToApprovalQueueTool');
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('validation runs before a token is issued', async () => {
    posts.validatePosts.mockResolvedValue([
      {
        name: 'Page',
        valid: true,
        errors: true,
        emptyContent: false,
        tooLong: true,
        maximumCharacters: 10,
      },
    ]);

    const out = await call({ socialPost: socialPost() }, { user: 'u1' });

    expect(out.output.errors).toContain('The maximum characters is 10');
    expect(out.output.confirmation).toBeUndefined();
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('an admin without a token gets the preview and a token, nothing is created', async () => {
    const out = await call({ socialPost: socialPost() }, { user: 'u1' });

    expect(out).toEqual({
      output: {
        confirmation: {
          token: expect.stringMatching(/^[0-9a-f]{64}$/),
          expiresInSeconds: 600,
          preview: [
            {
              channel: 'Page',
              platform: 'linkedin-page',
              type: 'schedule',
              date: '2030-05-06T10:00:00Z',
              texts: ['<p>Hello</p>', '<p>First comment</p>'],
              media: ['https://uploads.test/a.png'],
              settings: ['post_as_images_carousel'],
            },
          ],
        },
      },
    });
    expect(tool.outputSchema.safeParse(out).success).toBe(true);
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('the second call with the token creates the post once, approved by the user', async () => {
    const first = await call({ socialPost: socialPost() }, { user: 'u1' });

    const out = await call(
      {
        socialPost: socialPost(),
        confirmationToken: first.output.confirmation.token,
      },
      { user: 'u1' }
    );

    expect(out).toEqual({
      output: [
        {
          postId: 'p1',
          integration: 'i1',
          previewUrl: 'https://app.test/p/p1?share=true',
        },
      ],
    });
    expect(posts.createPost).toHaveBeenCalledTimes(1);
    const [orgId, body, method, keepGroup, approvedById] =
      posts.createPost.mock.calls[0];
    expect(orgId).toBe('org1');
    expect(body.type).toBe('schedule');
    expect(method).toBe('MCP');
    expect(keepGroup).toBe(false);
    expect(approvedById).toBe('u1');
  });

  it('a draft confirmed together with a scheduled post is not marked approved', async () => {
    const both = [
      ...socialPost(),
      ...socialPost({ type: 'draft', date: '2030-05-07T10:00:00Z' }),
    ];
    const first = await call({ socialPost: both }, { user: 'u1' });
    expect(first.output.confirmation.preview).toHaveLength(2);

    await call(
      { socialPost: both, confirmationToken: first.output.confirmation.token },
      { user: 'u1' }
    );

    expect(posts.createPost).toHaveBeenCalledTimes(2);
    expect(posts.createPost.mock.calls[0][4]).toBe('u1');
    expect(posts.createPost.mock.calls[1][1].type).toBe('draft');
    expect(posts.createPost.mock.calls[1][4]).toBeUndefined();
  });

  it('a token cannot be used twice', async () => {
    const first = await call({ socialPost: socialPost() }, { user: 'u1' });
    const input = {
      socialPost: socialPost(),
      confirmationToken: first.output.confirmation.token,
    };
    await call(input, { user: 'u1' });

    const out = await call(input, { user: 'u1' });

    expect(out.output.errors).toContain('without confirmationToken');
    expect(posts.createPost).toHaveBeenCalledTimes(1);
  });

  it('a post changed after the preview needs a new token', async () => {
    const first = await call({ socialPost: socialPost() }, { user: 'u1' });

    const out = await call(
      {
        socialPost: socialPost({ date: '2030-05-07T10:00:00Z' }),
        confirmationToken: first.output.confirmation.token,
      },
      { user: 'u1' }
    );

    expect(out.output.errors).toContain('without confirmationToken');
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('a draft on the MCP needs no user and no token', async () => {
    const out = await call({ socialPost: socialPost({ type: 'draft' }) });

    expect(out.output).toEqual([
      {
        postId: 'p1',
        integration: 'i1',
        previewUrl: 'https://app.test/p/p1?share=true',
      },
    ]);
    expect(posts.createPost).toHaveBeenCalledTimes(1);
    expect(posts.createPost.mock.calls[0][4]).toBeUndefined();
    expect(campaigns.organizations).not.toHaveBeenCalled();
  });

  it('the in-app chat schedules on the first call, without a token', async () => {
    const out = await call({ socialPost: socialPost() }, { ui: 'true' });

    expect(out.output).toEqual([
      {
        postId: 'p1',
        integration: 'i1',
        previewUrl: 'https://app.test/p/p1?share=true',
      },
    ]);
    expect(posts.createPost).toHaveBeenCalledTimes(1);
    expect(posts.createPost.mock.calls[0][4]).toBeUndefined();
    expect(campaigns.organizations).not.toHaveBeenCalled();
  });
});
