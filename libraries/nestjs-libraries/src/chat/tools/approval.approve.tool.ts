import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { HttpException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CampaignStatus } from '@prisma/client';
import {
  checkAuth,
  toolSession,
} from '@gitroom/nestjs-libraries/chat/auth.context';
import { McpConfirmationService } from '@gitroom/nestjs-libraries/chat/mcp.confirmation.service';
import {
  awaitingPostSchema,
  toAwaitingPost,
} from '@gitroom/nestjs-libraries/chat/tools/approvals.list.tool';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';

@Injectable()
export class ApprovalApproveTool implements AgentToolInterface {
  constructor(
    private _campaignsService: CampaignsService,
    private _mcpConfirmationService: McpConfirmationService
  ) {}
  name = 'approvalApproveTool';
  destructive = true;
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'approvalApproveTool',
      mcp: {
        annotations: {
          title: 'Approve a Waiting Post',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: true,
        },
      },
      description: `
Approve a post waiting in the Approvals queue: it is scheduled on its channels at its date. Find the id with approvalsListTool.
Only an admin of this organization connected with OAuth can approve. Approval needs a second, explicit confirmation:
- Call this tool once without confirmationToken: nothing is approved, the result is output.confirmation with a token and a preview of the post. Show the preview (text, image, date, channels) to the client and ask them to confirm explicitly ("Confirm approving this post and scheduling it?").
- Only after they confirm, call it again with the same campaignId and excludeIntegrationIds and confirmationToken set to the token. The token is used once and expires in 10 minutes.
Pass excludeIntegrationIds to approve the post without some of its channels. The result is output.campaign with the status after approval (APPROVED, or FAILED with the channels that failed in "failure") and approvalsUrl, or output.errors.
`,
      inputSchema: z.object({
        campaignId: z
          .string()
          .describe('The id of the waiting post, from approvalsListTool'),
        excludeIntegrationIds: z
          .array(z.string())
          .optional()
          .describe('Channels (integrationId) to leave out when approving'),
        confirmationToken: z
          .string()
          .optional()
          .describe(
            'The token from output.confirmation of the previous call, sent only after the client confirmed the preview. Leave it out to get the preview'
          ),
      }),
      outputSchema: z.object({
        output: z.union([
          z.object({ errors: z.string() }),
          z.object({
            confirmation: z.object({
              token: z.string(),
              expiresInSeconds: z.number(),
              preview: awaitingPostSchema,
              excludedChannels: z.array(z.string()),
            }),
          }),
          z.object({
            campaign: z.object({
              id: z.string(),
              name: z.string(),
              status: z.string(),
              failure: z
                .array(
                  z.object({ integrationId: z.string(), problem: z.string() })
                )
                .optional(),
            }),
            approvalsUrl: z.string(),
          }),
        ]),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const { organizationId, userId } = toolSession(context);
        const inApp =
          (context?.requestContext as any)?.get('ui') === 'true';

        // the service enforces the decider rule, this refuses early and says why
        if (
          !userId ||
          !(await this._campaignsService.isDecider(userId, organizationId))
        ) {
          return {
            output: {
              errors:
                'Only an admin of this organization connected with OAuth can approve a post waiting for approval.',
            },
          };
        }

        const excludeIntegrationIds = inputData.excludeIntegrationIds ?? [];

        try {
          // every path: the post must wait in the connected organization, the
          // service alone would accept any organization the user decides for
          const [campaign] = (
            await this._campaignsService.list(
              userId,
              [CampaignStatus.AWAITING, CampaignStatus.FAILED],
              [organizationId]
            )
          ).filter(({ id }) => id === inputData.campaignId);
          if (!campaign) {
            return {
              output: {
                errors:
                  'This post is not waiting for approval in this organization. Use approvalsListTool to see the ones that are.',
              },
            };
          }

          // the in-app chat card already asked the user
          if (!inApp) {
            const scope = { organizationId, userId, action: 'approveCampaign' };
            // bound to the version and date the client saw, so a post reworked
            // after the preview needs a new one
            const payload = {
              campaignId: inputData.campaignId,
              excludeIntegrationIds,
              version: campaign.version,
              publishDate: campaign.publishDate,
            };

            if (!inputData.confirmationToken) {
              const { token, expiresInSeconds } =
                await this._mcpConfirmationService.issue(scope, payload);

              return {
                output: {
                  confirmation: {
                    token,
                    expiresInSeconds,
                    preview: toAwaitingPost(campaign),
                    excludedChannels: excludeIntegrationIds,
                  },
                },
              };
            }

            if (
              !(await this._mcpConfirmationService.redeem(
                scope,
                payload,
                inputData.confirmationToken
              ))
            ) {
              return {
                output: {
                  errors:
                    'The confirmation token is invalid, expired, already used, or the post or the excluded channels changed since the preview. Call approvalApproveTool again without confirmationToken to get a new preview, and ask the client to confirm it.',
                },
              };
            }
          }

          const view = await this._campaignsService.approve(
            userId,
            inputData.campaignId,
            { excludeIntegrationIds },
            false
          );

          return {
            output: {
              campaign: {
                id: view.id,
                name: view.name,
                status: view.status,
                failure: view.failure?.channels,
              },
              approvalsUrl: `${process.env.FRONTEND_URL}/approvals`,
            },
          };
        } catch (err) {
          if (err instanceof HttpException) {
            return { output: { errors: err.message } };
          }
          throw err;
        }
      },
    });
  }
}
