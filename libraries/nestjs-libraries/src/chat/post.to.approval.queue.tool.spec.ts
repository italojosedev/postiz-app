import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RequestContext } from '@mastra/core/request-context';
import { CampaignStatus } from '@prisma/client';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { PostToApprovalQueueTool } from '@gitroom/nestjs-libraries/chat/tools/post.to.approval.queue.tool';
import {
  CampaignOrgs,
  createCampaignOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/campaigns/test/campaigns.fixture';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

describe('postToApprovalQueueTool', () => {
  let ctx: CampaignOrgs;
  let tool: any;
  const extra: string[] = [];
  let linkedin: string;
  let facebook: string;
  let pinterest: string;
  let disabled: string;
  let otherOrg: string;

  const addIntegration = async (
    organizationId: string,
    providerIdentifier: string,
    name: string,
    data: { disabled?: boolean } = {}
  ) => {
    const { id } = await ctx.prisma.integration.create({
      data: {
        organizationId,
        internalId: `queue-${makeId(10)}`,
        name,
        providerIdentifier,
        type: 'social',
        token: `fake-token-${makeId(10)}`,
        refreshToken: `fake-refresh-${makeId(10)}`,
        ...data,
      },
      select: { id: true },
    });
    extra.push(id);

    return id;
  };

  beforeAll(async () => {
    ctx = await createCampaignOrgs();
    // validatePosts runs for real: the settings DTO and checkValidity of
    // each provider, reading the integrations seeded here
    const posts = new PostsService(
      null as any,
      new IntegrationManager(),
      {
        getIntegrationById: (organizationId: string, id: string) =>
          ctx.prisma.integration.findFirst({ where: { organizationId, id } }),
      } as any,
      null as any,
      null as any,
      null as any,
      null as any,
      null as any
    );
    tool = new PostToApprovalQueueTool(
      new CampaignsService(ctx.repository, posts, ctx.ads)
    ).run();
    // LinkedIn and Facebook need no channel settings, Pinterest needs a board
    linkedin = await addIntegration(ctx.a.id, 'linkedin', 'LinkedIn');
    facebook = await addIntegration(ctx.a.id, 'facebook', 'Page');
    pinterest = await addIntegration(ctx.a.id, 'pinterest', 'Pins');
    disabled = await addIntegration(ctx.a.id, 'linkedin', 'Old LinkedIn', {
      disabled: true,
    });
    otherOrg = await addIntegration(ctx.b.id, 'linkedin', 'Their LinkedIn');
  });

  afterAll(async () => {
    await ctx.prisma.integration.deleteMany({ where: { id: { in: extra } } });
    await ctx.cleanup();
  });

  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://app.test';
    process.env.RESTRICT_UPLOAD_DOMAINS = 'uploads.test';
  });

  const call = (input: Record<string, unknown>, user?: string) => {
    const requestContext = new RequestContext();
    requestContext.set('organization', JSON.stringify({ id: ctx.a.id }));
    if (user) {
      requestContext.set('user', user);
    }
    return tool.execute(input, { requestContext });
  };

  const campaignsOf = (name: string) =>
    ctx.prisma.campaign.findMany({
      where: { organizationId: ctx.a.id, name },
      include: { versions: true },
    });

  it('creates an AWAITING campaign with budget 0 and one POST channel per integration at the UTC time of date', async () => {
    const name = `Queue ${makeId(6)}`;

    const out = await call({
      name,
      text: 'Hello\n\nSecond paragraph',
      imageUrl: 'https://uploads.test/a.png',
      date: '2030-05-06T14:35:00Z',
      channels: [{ integrationId: linkedin }, { integrationId: facebook }],
    });

    expect(out).toEqual({
      campaign: {
        id: expect.any(String),
        name,
        publishDate: '2030-05-06T14:35:00.000Z',
        status: CampaignStatus.AWAITING,
        channels: [
          {
            integrationId: linkedin,
            name: 'LinkedIn',
            platform: 'linkedin',
          },
          {
            integrationId: facebook,
            name: 'Page',
            platform: 'facebook',
          },
        ],
      },
      approvalsUrl: 'https://app.test/approvals',
    });
    expect(tool.outputSchema.safeParse(out).success).toBe(true);

    const [row] = await campaignsOf(name);
    expect(row.status).toBe(CampaignStatus.AWAITING);
    expect(row.versions).toHaveLength(1);
    expect(row.versions[0].budgetCents).toBe(0);
    expect(row.versions[0].copy).toBe('Hello\n\nSecond paragraph');
    expect(row.versions[0].imageUrl).toBe('https://uploads.test/a.png');
    expect(row.versions[0].channels).toEqual([
      { integrationId: linkedin, kind: 'POST', time: '14:35' },
      { integrationId: facebook, kind: 'POST', time: '14:35' },
    ]);
  });

  it('works for a member who is not an admin too', async () => {
    const name = `Queue ${makeId(6)}`;

    const out = await call(
      {
        name,
        text: 'Hello',
        date: '2030-05-06T09:00:00Z',
        channels: [{ integrationId: linkedin }],
      },
      ctx.a.user
    );

    expect(out.campaign.status).toBe(CampaignStatus.AWAITING);
    expect(await campaignsOf(name)).toHaveLength(1);
  });

  it('a channel of another organization is refused and nothing is created', async () => {
    const name = `Queue ${makeId(6)}`;

    const out = await call({
      name,
      text: 'Hello',
      date: '2030-05-06T09:00:00Z',
      channels: [{ integrationId: linkedin }, { integrationId: otherOrg }],
    });

    expect(out.errors).toContain(otherOrg);
    expect(out.campaign).toBeUndefined();
    expect(await campaignsOf(name)).toHaveLength(0);
  });

  it('a disabled channel is refused', async () => {
    const name = `Queue ${makeId(6)}`;

    const out = await call({
      name,
      text: 'Hello',
      date: '2030-05-06T09:00:00Z',
      channels: [{ integrationId: disabled }],
    });

    expect(out.errors).toContain(disabled);
    expect(await campaignsOf(name)).toHaveLength(0);
  });

  it('a channel whose provider requires settings is refused, naming it and pointing to approving now', async () => {
    const name = `Queue ${makeId(6)}`;

    const out = await call({
      name,
      text: 'Hello',
      imageUrl: 'https://uploads.test/a.png',
      date: '2030-05-06T09:00:00Z',
      channels: [{ integrationId: linkedin }, { integrationId: pinterest }],
    });

    expect(out.errors).toContain('Pins');
    expect(out.errors).toContain('Board is required');
    expect(out.errors).toContain('integrationSchedulePostTool');
    expect(out.errors).not.toContain(linkedin);
    expect(await campaignsOf(name)).toHaveLength(0);
  });

  it('an input the campaign DTO refuses is told back and nothing is created', async () => {
    const name = `Queue ${makeId(6)}`;

    const out = await call({
      name,
      text: 'Hello',
      imageUrl: 'https://elsewhere.test/a.exe',
      date: 'tomorrow',
      channels: [{ integrationId: linkedin }, { integrationId: linkedin }],
    });

    expect(out.errors).toContain('publishDate');
    expect(out.errors).toContain('version.imageUrl');
    expect(out.errors).toContain('version.channels');
    expect(await campaignsOf(name)).toHaveLength(0);
  });
});
