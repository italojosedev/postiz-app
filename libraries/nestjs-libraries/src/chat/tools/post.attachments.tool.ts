import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import {
  checkAuth,
  toolSession,
} from '@gitroom/nestjs-libraries/chat/auth.context';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import { McpConfirmationService } from '@gitroom/nestjs-libraries/chat/mcp.confirmation.service';
import {
  attachment,
  toMedia,
} from '@gitroom/nestjs-libraries/chat/tools/integration.schedule.post';

@Injectable()
export class PostAttachmentsTool implements AgentToolInterface {
  constructor(
    private _postsService: PostsService,
    private _campaignsService: CampaignsService,
    private _mcpConfirmationService: McpConfirmationService
  ) {}
  name = 'postAttachmentsTool';
  destructive = true;
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'postAttachmentsTool',
      mcp: {
        annotations: {
          title: 'Update Post Attachments',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      description: `
Replace the attachments (media) of an existing post (scheduled or draft) that was NOT published yet.
Only the attachments change - the content, the settings and the publish date stay exactly as they are.
Find the post first (list your posts) and pass its "id" here.
The attachments you pass REPLACE all the existing ones: pass the full list the post should have, anything you don't pass is removed, and an empty list removes all the attachments.
Only the attachments of the main post are changed, the attachments of its comments stay as they are.
If validation fails, the result contains output.errors describing what to fix; the call can be retried with corrected parameters.

Changing a scheduled post on MCP connections:
- A draft can be changed on the first call, on any connection.
- A post that is not a draft (scheduled) can only be changed by an admin of this organization connected with OAuth, with a second confirmation. An API-key connection or a member who is not an admin cannot change it.
- Call this tool once without confirmationToken: nothing changes, the result is output.confirmation with a token and a preview of the change. Show the preview to the client and ask them to confirm explicitly ("Confirm changing the media of this scheduled post?").
- Only after they confirm, call this tool again with the same id and attachments and confirmationToken set to the token. The token is used once and expires in 10 minutes; any change to the attachments needs a new preview and a new token.
`,
      inputSchema: z.object({
        id: z
          .string()
          .describe('The "id" of the post to replace its attachments'),
        attachments: z
          .array(attachment)
          .describe(
            'The full new list of media of the post, an empty list removes all of it: either an uploaded media URL string, or { path, alt?, thumbnail?, thumbnailTimestamp? } where path is the uploaded media URL, alt is its alt text, thumbnail is the path of an uploaded jpeg/png (returned by uploadFromUrlTool) used as the video thumbnail / cover, and thumbnailTimestamp is the video frame to use as the cover, in milliseconds'
          ),
        confirmationToken: z
          .string()
          .optional()
          .describe(
            'The token from output.confirmation of the previous call, sent only after the client confirmed the preview. Leave it out to get the preview'
          ),
      }),
      outputSchema: z.object({
        output: z
          .object({
            postId: z.string(),
            publishDate: z.string(),
          })
          .or(z.object({ errors: z.string() }))
          .or(
            z.object({
              confirmation: z.object({
                token: z.string(),
                expiresInSeconds: z.number(),
                preview: z.object({
                  postId: z.string(),
                  channel: z.string(),
                  platform: z.string(),
                  publishDate: z.string().describe('UTC'),
                  media: z.array(z.string()),
                }),
              }),
            })
          ),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const { organizationId, userId } = toolSession(context);
        const attachments = (inputData.attachments || []).map((a: any) =>
          toMedia(a)
        );

        // On the MCP, changing a post that is not a draft needs an approver
        // who confirms it twice. Drafts and the in-app chat keep working as
        // before
        if ((context?.requestContext as any)?.get('ui') !== 'true') {
          const [post] = await this._postsService.getPostsRecursively(
            inputData.id,
            true,
            organizationId,
            true
          );

          if (post && post.state !== 'DRAFT') {
            if (
              !(userId &&
                (await this._campaignsService.isDecider(
                  userId,
                  organizationId
                )))
            ) {
              return {
                output: {
                  errors:
                    'Only an admin of this organization connected with OAuth can change a scheduled post. Drafts can still be changed.',
                },
              };
            }

            const scope = { organizationId, userId, action: 'editPost' };
            const payload = { id: inputData.id, attachments };

            if (!inputData.confirmationToken) {
              const { token, expiresInSeconds } =
                await this._mcpConfirmationService.issue(scope, payload);
              const integration = (post as any).integration;

              return {
                output: {
                  confirmation: {
                    token,
                    expiresInSeconds,
                    preview: {
                      postId: post.id,
                      channel: integration.customName || integration.name,
                      platform: integration.providerIdentifier,
                      publishDate: post.publishDate.toISOString(),
                      media: attachments.map((a: any) => a.path),
                    },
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
                    'The confirmation token is invalid, expired, already used, or the attachments changed since the preview. Call postAttachmentsTool again without confirmationToken to get a new preview, and ask the client to confirm it.',
                },
              };
            }
          }
        }

        try {
          const output = await this._postsService.updatePostAttachments(
            organizationId,
            inputData.id,
            attachments.map((a: any) => ({ id: makeId(10), ...a })),
            'MCP'
          );

          return { output };
        } catch (err: any) {
          return {
            output: {
              errors: err?.message || 'Failed to update the post attachments',
            },
          };
        }
      },
    });
  }
}
