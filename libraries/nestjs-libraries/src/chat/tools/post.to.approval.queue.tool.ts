import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  checkAuth,
  toolSession,
} from '@gitroom/nestjs-libraries/chat/auth.context';
import { brandInput } from '@gitroom/nestjs-libraries/chat/brand.write';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import { CreateCampaignDto } from '@gitroom/nestjs-libraries/dtos/campaigns/campaign.dto';

@Injectable()
export class PostToApprovalQueueTool implements AgentToolInterface {
  constructor(private _campaignsService: CampaignsService) {}
  name = 'postToApprovalQueueTool';
  destructive = true;
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'postToApprovalQueueTool',
      mcp: {
        annotations: {
          title: 'Send Post to the Approvals Queue',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      description: `
Send a post to the Approvals queue of the organization, where it waits as AWAITING until an admin approves it in the Postiz app (Approvals screen) or in another conversation. Nothing is published or scheduled now.
Use it when this connection cannot approve (an API-key connection, or a member who is not an admin) or when the client wants the post to wait for an admin: integrationSchedulePostTool tells you when. If the client cancels, create nothing.
An awaiting post holds one plain text and at most one image for all its channels, with no comments and no channel settings. A richer post (several images, comments, a channel that needs settings such as a Pinterest board) is saved as a draft with integrationSchedulePostTool, which waits in the Approvals screen with everything it holds, or approved now with integrationSchedulePostTool by an admin connected with OAuth, or simplified.
Show the client the text, image, channels and date before sending it.
The result is { campaign, approvalsUrl } with the awaiting post and the link to the Approvals screen, or { errors } explaining why nothing was created.
`,
      inputSchema: z.object({
        name: z
          .string()
          .describe(
            'A short name for the post in the Approvals queue, at most 120 characters'
          ),
        text: z
          .string()
          .describe(
            'The text of the post for every channel, plain text (no HTML), at most 5000 characters. Separate paragraphs with a blank line'
          ),
        imageUrl: z
          .string()
          .optional()
          .describe(
            'One image for every channel: the URL of a media already uploaded to Postiz (uploadFromUrlTool or the media library). Leave it out for a text-only post'
          ),
        date: z
          .string()
          .describe(
            'When the post publishes once approved, ISO 8601 in UTC, for example 2030-05-06T14:30:00Z'
          ),
        channels: z
          .array(
            z.object({
              integrationId: z
                .string()
                .describe('The id of the integration (not internal id)'),
            })
          )
          .describe('The channels of the post, 1 to 20, each once'),
      }),
      outputSchema: z.union([
        z.object({ errors: z.string() }),
        z.object({
          campaign: z.object({
            id: z.string(),
            name: z.string(),
            publishDate: z.string().describe('UTC'),
            status: z.string(),
            channels: z.array(
              z.object({
                integrationId: z.string(),
                name: z.string(),
                platform: z.string(),
              })
            ),
          }),
          approvalsUrl: z.string(),
        }),
      ]),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const { organizationId } = toolSession(context);

        // every channel publishes at the time of the date, in UTC
        const date = new Date(inputData.date);
        const time = isNaN(date.getTime())
          ? ''
          : date.toISOString().slice(11, 16);

        const input = await brandInput(CreateCampaignDto, {
          name: inputData.name,
          publishDate: inputData.date,
          version: {
            copy: inputData.text,
            imageUrl: inputData.imageUrl,
            budgetCents: 0,
            channels: inputData.channels.map(
              ({ integrationId }: { integrationId: string }) => ({
                integrationId,
                kind: 'POST',
                time,
              })
            ),
          },
        });
        if ('error' in input) {
          return { errors: input.error };
        }

        // the queue takes only what approving it later can schedule
        const problems = await this._campaignsService.channelProblems(
          organizationId,
          input.body
        );
        if (problems.length) {
          return {
            errors: `Nothing was sent to the Approvals queue:\n${problems
              .map(({ integrationId, name, problem, reason }) =>
                problem === 'DISCONNECTED'
                  ? `- ${
                      name || 'Channel'
                    } (${integrationId}): not a connected channel of this organization (missing, deleted, disabled or waiting to be reconnected). Reconnect it in Postiz or leave it out.`
                  : `- ${name} (${integrationId}): ${reason}. An awaiting post holds one text and one image with no channel settings: save it as a draft with integrationSchedulePostTool (a draft waits in Approvals with its settings), have an admin connected with OAuth approve it now with integrationSchedulePostTool, or fix the post or leave the channel out.`
              )
              .join('\n')}`,
          };
        }

        const campaign = await this._campaignsService.create(
          organizationId,
          input.body
        );

        return {
          campaign: {
            id: campaign.id,
            name: campaign.name,
            publishDate: campaign.publishDate,
            status: campaign.status,
            channels: campaign.channels.map(
              ({ integrationId, name, providerIdentifier }) => ({
                integrationId,
                name,
                platform: providerIdentifier,
              })
            ),
          },
          approvalsUrl: `${process.env.FRONTEND_URL}/approvals`,
        };
      },
    });
  }
}
