import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestContext } from '@mastra/core/request-context';
import { PostAttachmentsTool } from '@gitroom/nestjs-libraries/chat/tools/post.attachments.tool';
import { PostSettingsTool } from '@gitroom/nestjs-libraries/chat/tools/post.settings.tool';
import { McpConfirmationService } from '@gitroom/nestjs-libraries/chat/mcp.confirmation.service';

describe('postAttachmentsTool and postSettingsTool confirmation', () => {
  let posts: any;
  let campaigns: any;
  let attachmentsTool: any;
  let settingsTool: any;

  const stored = (state: string) => [
    {
      id: 'p1',
      state,
      publishDate: new Date('2030-05-06T10:00:00Z'),
      parentPostId: null,
      integration: {
        id: 'i1',
        name: 'Page',
        customName: null,
        providerIdentifier: 'linkedin-page',
        token: 'secret',
      },
    },
  ];

  const attachmentsInput = (over: Record<string, unknown> = {}) => ({
    id: 'p1',
    attachments: ['https://uploads.test/a.png'],
    ...over,
  });

  const settingsInput = (over: Record<string, unknown> = {}) => ({
    id: 'p1',
    settings: [{ key: 'title', value: 'New title' }],
    ...over,
  });

  const call = (
    tool: any,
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
    const updated = {
      postId: 'p1',
      publishDate: '2030-05-06T10:00:00',
    };
    posts = {
      getPostsRecursively: vi.fn().mockResolvedValue(stored('QUEUE')),
      updatePostAttachments: vi.fn().mockResolvedValue(updated),
      updatePostSettings: vi.fn().mockResolvedValue(updated),
    };
    campaigns = {
      isDecider: vi.fn().mockResolvedValue(true),
    };
    const confirmation = new McpConfirmationService();
    attachmentsTool = new PostAttachmentsTool(
      posts,
      campaigns,
      confirmation
    ).run();
    settingsTool = new PostSettingsTool(posts, campaigns, confirmation).run();
  });

  const cases = [
    {
      name: 'postAttachmentsTool',
      tool: () => attachmentsTool,
      input: attachmentsInput,
      changed: () =>
        attachmentsInput({ attachments: ['https://uploads.test/b.png'] }),
      update: () => posts.updatePostAttachments,
    },
    {
      name: 'postSettingsTool',
      tool: () => settingsTool,
      input: settingsInput,
      changed: () =>
        settingsInput({ settings: [{ key: 'title', value: 'Other title' }] }),
      update: () => posts.updatePostSettings,
    },
  ];

  describe.each(cases)('$name', ({ tool, input, changed, update }) => {
    it('an API-key connection cannot change a scheduled post', async () => {
      const out = await call(tool(), input());

      expect(out.output.errors).toContain('Only an admin');
      expect(posts.getPostsRecursively).toHaveBeenCalledWith(
        'p1',
        true,
        'org1',
        true
      );
      expect(campaigns.isDecider).not.toHaveBeenCalled();
      expect(update()).not.toHaveBeenCalled();
    });

    it('a member who is not an admin cannot change a scheduled post, even with a token', async () => {
      campaigns.isDecider.mockResolvedValue(false);

      const out = await call(
        tool(),
        { ...input(), confirmationToken: 'a'.repeat(64) },
        { user: 'u2' }
      );

      expect(campaigns.isDecider).toHaveBeenCalledWith('u2', 'org1');
      expect(out.output.errors).toContain('Only an admin');
      expect(update()).not.toHaveBeenCalled();
    });

    it('an admin gets a preview and a token, then the change is applied once with the token', async () => {
      const first = await call(tool(), input(), { user: 'u1' });

      expect(first.output.confirmation).toEqual({
        token: expect.stringMatching(/^[0-9a-f]{64}$/),
        expiresInSeconds: 600,
        preview: expect.objectContaining({
          postId: 'p1',
          channel: 'Page',
          platform: 'linkedin-page',
          publishDate: '2030-05-06T10:00:00.000Z',
        }),
      });
      expect(JSON.stringify(first)).not.toContain('secret');
      expect(tool().outputSchema.safeParse(first).success).toBe(true);
      expect(update()).not.toHaveBeenCalled();

      const withToken = {
        ...input(),
        confirmationToken: first.output.confirmation.token,
      };
      const out = await call(tool(), withToken, { user: 'u1' });

      expect(out.output).toEqual({
        postId: 'p1',
        publishDate: '2030-05-06T10:00:00',
      });
      expect(update()).toHaveBeenCalledTimes(1);
      expect(update().mock.calls[0][0]).toBe('org1');
      expect(update().mock.calls[0][1]).toBe('p1');

      const again = await call(tool(), withToken, { user: 'u1' });
      expect(again.output.errors).toContain('without confirmationToken');
      expect(update()).toHaveBeenCalledTimes(1);
    });

    it('a change made after the preview needs a new token', async () => {
      const first = await call(tool(), input(), { user: 'u1' });

      const out = await call(
        tool(),
        { ...changed(), confirmationToken: first.output.confirmation.token },
        { user: 'u1' }
      );

      expect(out.output.errors).toContain('without confirmationToken');
      expect(update()).not.toHaveBeenCalled();
    });

    it('a draft is changed on the first call, on any connection', async () => {
      posts.getPostsRecursively.mockResolvedValue(stored('DRAFT'));

      const out = await call(tool(), input());

      expect(out.output).toEqual({
        postId: 'p1',
        publishDate: '2030-05-06T10:00:00',
      });
      expect(update()).toHaveBeenCalledTimes(1);
      expect(campaigns.isDecider).not.toHaveBeenCalled();
    });

    it('the in-app chat changes a scheduled post on the first call', async () => {
      const out = await call(tool(), input(), { ui: 'true' });

      expect(out.output).toEqual({
        postId: 'p1',
        publishDate: '2030-05-06T10:00:00',
      });
      expect(update()).toHaveBeenCalledTimes(1);
      expect(posts.getPostsRecursively).not.toHaveBeenCalled();
      expect(campaigns.isDecider).not.toHaveBeenCalled();
    });
  });

  it('a token for the media of a post cannot change its settings', async () => {
    const first = await call(attachmentsTool, attachmentsInput(), {
      user: 'u1',
    });

    const out = await call(
      settingsTool,
      { ...settingsInput(), confirmationToken: first.output.confirmation.token },
      { user: 'u1' }
    );

    expect(out.output.errors).toContain('without confirmationToken');
    expect(posts.updatePostSettings).not.toHaveBeenCalled();
  });

  it('applies exactly the previewed media and settings', async () => {
    const media = await call(attachmentsTool, attachmentsInput(), {
      user: 'u1',
    });
    expect(media.output.confirmation.preview.media).toEqual([
      'https://uploads.test/a.png',
    ]);
    await call(
      attachmentsTool,
      {
        ...attachmentsInput(),
        confirmationToken: media.output.confirmation.token,
      },
      { user: 'u1' }
    );
    expect(posts.updatePostAttachments.mock.calls[0][2]).toEqual([
      { id: expect.any(String), path: 'https://uploads.test/a.png' },
    ]);

    const settings = await call(settingsTool, settingsInput(), { user: 'u1' });
    expect(settings.output.confirmation.preview.settings).toEqual([
      { key: 'title', value: 'New title' },
    ]);
    await call(
      settingsTool,
      {
        ...settingsInput(),
        confirmationToken: settings.output.confirmation.token,
      },
      { user: 'u1' }
    );
    expect(posts.updatePostSettings.mock.calls[0][2]).toEqual({
      title: 'New title',
    });
  });
});
