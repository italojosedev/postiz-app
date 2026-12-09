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
import { RequestContext } from '@mastra/core/request-context';
import { CampaignStatus } from '@prisma/client';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import { McpConfirmationService } from '@gitroom/nestjs-libraries/chat/mcp.confirmation.service';
import { ApprovalsListTool } from '@gitroom/nestjs-libraries/chat/tools/approvals.list.tool';
import { ApprovalApproveTool } from '@gitroom/nestjs-libraries/chat/tools/approval.approve.tool';
import {
  CampaignOrgs,
  createCampaignOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/campaigns/test/campaigns.fixture';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

describe('approvals tools', () => {
  let ctx: CampaignOrgs;
  let list: any;
  let approve: any;
  let linkedin: string;
  let linkedin2: string;
  const extra: string[] = [];
  const posts = {
    validatePosts: vi.fn(),
    createPost: vi.fn(),
    deletePost: vi.fn(),
  };

  const addIntegration = async (name: string) => {
    const { id } = await ctx.prisma.integration.create({
      data: {
        organizationId: ctx.a.id,
        internalId: `approvals-${makeId(10)}`,
        name,
        providerIdentifier: 'linkedin',
        type: 'social',
        token: `fake-token-${makeId(10)}`,
        refreshToken: `fake-refresh-${makeId(10)}`,
      },
      select: { id: true },
    });
    extra.push(id);

    return id;
  };

  beforeAll(async () => {
    ctx = await createCampaignOrgs();
    const campaigns = new CampaignsService(
      ctx.repository,
      posts as any,
      ctx.ads
    );
    list = new ApprovalsListTool(campaigns).run();
    approve = new ApprovalApproveTool(
      campaigns,
      new McpConfirmationService()
    ).run();
    linkedin = await addIntegration('LinkedIn');
    linkedin2 = await addIntegration('LinkedIn 2');
  });

  afterAll(async () => {
    await ctx.prisma.integration.deleteMany({ where: { id: { in: extra } } });
    await ctx.cleanup();
  });

  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://app.test';
    posts.validatePosts.mockReset();
    posts.createPost.mockReset();
    posts.validatePosts.mockImplementation(async (_org, items) =>
      items.map((post: any) => ({
        id: post.integration.id,
        valid: true,
        errors: true,
        emptyContent: false,
        tooLong: false,
        settingsError: '',
      }))
    );
    posts.createPost.mockImplementation(async (_org, body) =>
      body.posts.map(() => ({ postId: 'p', integration: 'i' }))
    );
  });

  const call = (
    tool: any,
    input: Record<string, unknown>,
    { user, ui, org }: { user?: string; ui?: string; org?: string } = {}
  ) => {
    const requestContext = new RequestContext();
    requestContext.set('organization', JSON.stringify({ id: org ?? ctx.a.id }));
    if (user) {
      requestContext.set('user', user);
    }
    if (ui) {
      requestContext.set('ui', ui);
    }
    return tool.execute(input, { requestContext });
  };

  const seed = (name = `Awaiting ${makeId(6)}`) =>
    ctx.seedCampaign(ctx.a.id, {
      name,
      publishDate: new Date('2030-05-06T10:30:45Z'),
      channels: [
        { integrationId: linkedin, kind: 'POST', time: '09:15' },
        { integrationId: linkedin2, kind: 'POST', time: '18:00' },
      ],
    });

  const status = async (id: string) =>
    (await ctx.prisma.campaign.findUniqueOrThrow({ where: { id } })).status;

  describe('approvalsListTool', () => {
    it('shows only the AWAITING posts of this organization to an admin', async () => {
      const awaiting = await seed();
      const approved = await ctx.seedCampaign(ctx.a.id, {
        status: CampaignStatus.APPROVED,
      });
      const other = await ctx.seedCampaign(ctx.b.id);

      const out = await call(list, {}, { user: ctx.a.admin });

      expect(out.state).toBe('ok');
      const ids = out.campaigns.map(({ id }: { id: string }) => id);
      expect(ids).toContain(awaiting);
      expect(ids).not.toContain(approved);
      expect(ids).not.toContain(other);
      const item = out.campaigns.find(
        ({ id }: { id: string }) => id === awaiting
      );
      expect(item).toEqual({
        id: awaiting,
        name: expect.any(String),
        publishDate: '2030-05-06T10:30:45.000Z',
        copy: 'Fixture copy',
        imageUrl: null,
        channels: [
          {
            integrationId: linkedin,
            name: 'LinkedIn',
            platform: 'linkedin',
            time: '09:15',
          },
          {
            integrationId: linkedin2,
            name: 'LinkedIn 2',
            platform: 'linkedin',
            time: '18:00',
          },
        ],
      });
      expect(list.outputSchema.safeParse(out).success).toBe(true);
    });

    it('needs an admin for a member who is not an admin, an API key and an admin of another organization', async () => {
      for (const session of [{ user: ctx.a.user }, {}, { user: ctx.b.admin }]) {
        const out = await call(list, {}, session);
        expect(out.state).toBe('needs_admin');
        expect(out.message).toEqual(expect.any(String));
        expect(out.campaigns).toBeUndefined();
        expect(list.outputSchema.safeParse(out).success).toBe(true);
      }
    });
  });

  describe('approvalApproveTool', () => {
    it('without a token it previews and leaves the post AWAITING', async () => {
      const id = await seed();

      const out = await call(
        approve,
        { campaignId: id, excludeIntegrationIds: [linkedin2] },
        { user: ctx.a.admin }
      );

      expect(out.output.confirmation).toEqual({
        token: expect.stringMatching(/^[0-9a-f]{64}$/),
        expiresInSeconds: 600,
        preview: expect.objectContaining({ id, copy: 'Fixture copy' }),
        excludedChannels: [linkedin2],
      });
      expect(approve.outputSchema.safeParse(out).success).toBe(true);
      expect(await status(id)).toBe(CampaignStatus.AWAITING);
      expect(posts.createPost).not.toHaveBeenCalled();
    });

    it('with the token it approves and schedules the posts', async () => {
      const id = await seed();
      const input = { campaignId: id, excludeIntegrationIds: [] as string[] };
      const { output } = await call(approve, input, { user: ctx.a.admin });

      const out = await call(
        approve,
        { ...input, confirmationToken: output.confirmation.token },
        { user: ctx.a.admin }
      );

      expect(out.output).toEqual({
        campaign: { id, name: expect.any(String), status: 'APPROVED' },
        approvalsUrl: 'https://app.test/approvals',
      });
      expect(approve.outputSchema.safeParse(out).success).toBe(true);
      expect(await status(id)).toBe(CampaignStatus.APPROVED);
      expect(posts.createPost).toHaveBeenCalledTimes(1);
      const [orgId, body] = posts.createPost.mock.calls[0];
      expect(orgId).toBe(ctx.a.id);
      expect(body.type).toBe('schedule');
      expect(body.posts.map((p: any) => p.date)).toEqual([
        '2030-05-06T09:15:00.000Z',
        '2030-05-06T18:00:00.000Z',
      ]);
    });

    it('a second approve of the same post is refused', async () => {
      const id = await seed();
      const input = { campaignId: id };
      const first = await call(approve, input, { user: ctx.a.admin });
      const second = await call(approve, input, { user: ctx.a.admin });
      await call(
        approve,
        { ...input, confirmationToken: first.output.confirmation.token },
        { user: ctx.a.admin }
      );

      const out = await call(
        approve,
        { ...input, confirmationToken: second.output.confirmation.token },
        { user: ctx.a.admin }
      );

      expect(out.output.errors).toContain('not waiting');
      expect(posts.createPost).toHaveBeenCalledTimes(1);

      // the preview of a post that is no longer waiting finds nothing
      const preview = await call(approve, input, { user: ctx.a.admin });
      expect(preview.output.errors).toContain('not waiting');
    });

    it('a spent token is refused', async () => {
      const id = await seed();
      const input = { campaignId: id };
      const { output } = await call(approve, input, { user: ctx.a.admin });
      const withToken = {
        ...input,
        confirmationToken: output.confirmation.token,
      };
      await call(approve, withToken, { user: ctx.a.admin });

      const again = await call(approve, withToken, { user: ctx.a.admin });

      expect(again.output.errors).toContain('not waiting');
    });

    it('a token of another campaign is refused and nothing is approved', async () => {
      const first = await seed();
      const second = await seed();
      const { output } = await call(
        approve,
        { campaignId: first },
        { user: ctx.a.admin }
      );

      const out = await call(
        approve,
        { campaignId: second, confirmationToken: output.confirmation.token },
        { user: ctx.a.admin }
      );

      expect(out.output.errors).toContain('invalid');
      expect(await status(first)).toBe(CampaignStatus.AWAITING);
      expect(await status(second)).toBe(CampaignStatus.AWAITING);
    });

    it('a post reworked or moved after the preview is not approved with the old token', async () => {
      const reworked = await seed();
      const moved = await seed();
      const tokens: Record<string, string> = {};
      for (const id of [reworked, moved]) {
        const { output } = await call(
          approve,
          { campaignId: id },
          { user: ctx.a.admin }
        );
        tokens[id] = output.confirmation.token;
      }

      // a new version the client never saw, as CampaignsRepository.addVersion
      const { budgetCents, channels } =
        await ctx.prisma.campaignVersion.findFirstOrThrow({
          where: { campaignId: reworked, version: 1 },
        });
      await ctx.prisma.campaignVersion.create({
        data: {
          campaignId: reworked,
          version: 2,
          copy: 'Reworked copy',
          budgetCents,
          channels: channels as any,
        },
      });
      await ctx.prisma.campaign.update({
        where: { id: reworked },
        data: { currentVersion: 2 },
      });
      await ctx.prisma.campaign.update({
        where: { id: moved },
        data: { publishDate: new Date('2030-05-07T10:30:45Z') },
      });

      for (const id of [reworked, moved]) {
        const out = await call(
          approve,
          { campaignId: id, confirmationToken: tokens[id] },
          { user: ctx.a.admin }
        );
        expect(out.output.errors).toContain('changed since the preview');
        expect(await status(id)).toBe(CampaignStatus.AWAITING);
      }
      expect(posts.createPost).not.toHaveBeenCalled();
    });

    it('a failed approval returns FAILED with the failure channels', async () => {
      const id = await seed();
      posts.validatePosts.mockImplementation(async (_org, items) =>
        items.map((post: any) => ({
          id: post.integration.id,
          valid: true,
          errors: post.integration.id === linkedin2 ? 'Too big' : true,
          emptyContent: false,
          tooLong: false,
          settingsError: '',
        }))
      );
      const input = { campaignId: id };
      const { output } = await call(approve, input, { user: ctx.a.admin });

      const out = await call(
        approve,
        { ...input, confirmationToken: output.confirmation.token },
        { user: ctx.a.admin }
      );

      expect(out.output.campaign.status).toBe('FAILED');
      expect(out.output.campaign.failure).toEqual([
        { integrationId: linkedin, problem: 'HELD_BACK' },
        { integrationId: linkedin2, problem: 'INVALID_POST' },
      ]);
      expect(approve.outputSchema.safeParse(out).success).toBe(true);
    });

    it('refuses a member, an API key and an admin of another organization, even with a token', async () => {
      const id = await seed();

      for (const session of [{ user: ctx.a.user }, {}, { user: ctx.b.admin }]) {
        const out = await call(
          approve,
          { campaignId: id, confirmationToken: 'a'.repeat(64) },
          session
        );
        expect(out.output.errors).toContain('admin');
      }
      expect(await status(id)).toBe(CampaignStatus.AWAITING);
    });

    it('a campaign of another organization is not found', async () => {
      const id = await ctx.seedCampaign(ctx.b.id);

      const out = await call(
        approve,
        { campaignId: id },
        { user: ctx.a.admin }
      );

      expect(out.output.errors).toEqual(expect.any(String));
      expect(out.output.confirmation).toBeUndefined();
    });

    it('an admin of two organizations cannot approve the other one through this connection', async () => {
      const id = await ctx.seedCampaign(ctx.b.id);
      const { id: membership } = await ctx.prisma.userOrganization.create({
        data: { organizationId: ctx.b.id, userId: ctx.a.admin, role: 'ADMIN' },
        select: { id: true },
      });

      try {
        const preview = await call(
          approve,
          { campaignId: id },
          { user: ctx.a.admin }
        );
        const inApp = await call(
          approve,
          { campaignId: id },
          { user: ctx.a.admin, ui: 'true' }
        );
        const token = await call(
          approve,
          { campaignId: id, confirmationToken: 'a'.repeat(64) },
          { user: ctx.a.admin }
        );

        for (const out of [preview, inApp, token]) {
          expect(out.output.errors).toContain('not waiting');
        }
        expect(await status(id)).toBe(CampaignStatus.AWAITING);
        expect(posts.createPost).not.toHaveBeenCalled();
      } finally {
        await ctx.prisma.userOrganization.delete({ where: { id: membership } });
      }
    });

    it('the in-app chat approves on the first call', async () => {
      const id = await seed();

      const out = await call(
        approve,
        { campaignId: id },
        { user: ctx.a.admin, ui: 'true' }
      );

      expect(out.output.campaign.status).toBe('APPROVED');
      expect(await status(id)).toBe(CampaignStatus.APPROVED);
    });
  });
});
