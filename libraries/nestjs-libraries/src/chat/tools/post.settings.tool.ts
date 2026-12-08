import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import {
  checkAuth,
  toolSession,
} from '@gitroom/nestjs-libraries/chat/auth.context';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import { McpConfirmationService } from '@gitroom/nestjs-libraries/chat/mcp.confirmation.service';

@Injectable()
export class PostSettingsTool implements AgentToolInterface {
  constructor(
    private _postsService: PostsService,
    private _campaignsService: CampaignsService,
    private _mcpConfirmationService: McpConfirmationService
  ) {}
  name = 'postSettingsTool';
  destructive = true;

  run() {
    return createTool({
      id: 'postSettingsTool',
      mcp: {
        annotations: {
          title: 'Update Post Settings',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      description: `
Update the provider settings of an existing post (scheduled or draft) that was NOT published yet.
Only the settings change - the content and the publish date stay exactly as they are.
Find the post first (list your posts) and pass its "id" here.
The settings are merged into the existing ones, so only pass the keys you want to change; anything you don't pass stays as it is.
This relies on the integrationSchema tool [input:settings] to know which keys exist for the platform.
If validation fails, the result contains output.errors describing what to fix; the call can be retried with corrected parameters.

Changing a scheduled post on MCP connections:
- A draft can be changed on the first call, on any connection.
- A post that is not a draft (scheduled) can only be changed by an admin of this organization connected with OAuth, with a second confirmation. An API-key connection or a member who is not an admin cannot change it.
- Call this tool once without confirmationToken: nothing changes, the result is output.confirmation with a token and a preview of the change. Show the preview to the client and ask them to confirm explicitly ("Confirm changing the settings of this scheduled post?").
- Only after they confirm, call this tool again with the same id and settings and confirmationToken set to the token. The token is used once and expires in 10 minutes; any change to the settings needs a new preview and a new token.
`,
      inputSchema: z.object({
        id: z
          .string()
          .describe('The "id" of the post to update its settings'),
        settings: z
          .array(
            z.object({
              key: z.string().describe('Name of the settings key to change'),
              value: z
                .any()
                .describe(
                  'New value of the key, always prefer the id then label if possible. When the settings schema says a field is an id, pass the id returned by the channel tools, never the display label'
                ),
            })
          )
          .describe(
            'Settings keys to change, merged into the existing settings. This relies on the integrationSchema tool [input:settings]'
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
                  settings: z.array(
                    z.object({ key: z.string(), value: z.any() })
                  ),
                }),
              }),
            })
          ),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const { organizationId, userId } = toolSession(context);

        const settings = (inputData.settings || []).reduce(
          (acc: Record<string, any>, s: { key: string; value: any }) => ({
            ...acc,
            [s.key]: s.value,
          }),
          {} as Record<string, any>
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
            const payload = { id: inputData.id, settings };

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
                      settings: Object.entries(settings).map(
                        ([key, value]) => ({ key, value })
                      ),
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
                    'The confirmation token is invalid, expired, already used, or the settings changed since the preview. Call postSettingsTool again without confirmationToken to get a new preview, and ask the client to confirm it.',
                },
              };
            }
          }
        }

        try {
          const output = await this._postsService.updatePostSettings(
            organizationId,
            inputData.id,
            settings,
            'MCP'
          );

          return { output };
        } catch (err: any) {
          return {
            output: {
              errors: err?.message || 'Failed to update the post settings',
            },
          };
        }
      },
    });
  }
}
