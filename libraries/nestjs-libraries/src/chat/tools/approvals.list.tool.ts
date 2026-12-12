import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CampaignStatus } from '@prisma/client';
import {
  checkAuth,
  toolSession,
} from '@gitroom/nestjs-libraries/chat/auth.context';
import {
  CampaignsService,
  CampaignView,
} from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';

export const awaitingPostSchema = z.object({
  id: z.string(),
  name: z.string(),
  publishDate: z.string().describe('UTC'),
  copy: z.string(),
  imageUrl: z.string().nullable(),
  channels: z.array(
    z.object({
      integrationId: z.string(),
      name: z.string(),
      platform: z.string(),
      time: z.string().describe('UTC, HH:mm'),
    })
  ),
});

// only what the client needs to decide, never the whole campaign view
export const toAwaitingPost = (campaign: CampaignView) => ({
  id: campaign.id,
  name: campaign.name,
  publishDate: campaign.publishDate,
  copy: campaign.copy,
  imageUrl: campaign.imageUrl,
  channels: campaign.channels.map(
    ({ integrationId, name, providerIdentifier, time }) => ({
      integrationId,
      name,
      platform: providerIdentifier,
      time,
    })
  ),
});

@Injectable()
export class ApprovalsListTool implements AgentToolInterface {
  constructor(private _campaignsService: CampaignsService) {}
  name = 'approvalsListTool';
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'approvalsListTool',
      mcp: {
        annotations: {
          title: 'Posts Waiting for Approval',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      description: `
List the posts waiting in the Approvals queue of this organization (AWAITING), with their text, image, date and channels.
Use it when the user asks what is waiting for approval, then approve one with approvalApproveTool.
Draft posts wait in the Approvals screen too, but are not listed here: postsListTool lists them (state DRAFT), and an admin approves or deletes them in the Approvals screen (approvalsUrl).
"needs_admin" means this connection cannot see or approve them: only an admin of this organization connected with OAuth can.
`,
      inputSchema: z.object({}),
      outputSchema: z.union([
        z.object({ state: z.literal('needs_admin'), message: z.string() }),
        z.object({
          state: z.literal('ok'),
          campaigns: z.array(awaitingPostSchema),
          approvalsUrl: z.string(),
        }),
      ]),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const { organizationId, userId } = toolSession(context);

        // a missing user means fewer rights
        if (
          !userId ||
          !(await this._campaignsService.isDecider(userId, organizationId))
        ) {
          return {
            state: 'needs_admin' as const,
            message:
              'Only an admin of this organization, connected through the OAuth connector, can see and approve the posts waiting for approval.',
          };
        }

        const campaigns = await this._campaignsService.list(
          userId,
          [CampaignStatus.AWAITING],
          [organizationId]
        );

        return {
          state: 'ok' as const,
          campaigns: campaigns.map(toAwaitingPost),
          approvalsUrl: `${process.env.FRONTEND_URL}/approvals`,
        };
      },
    });
  }
}
