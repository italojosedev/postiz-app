import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  checkAuth,
  toolSession,
} from '@gitroom/nestjs-libraries/chat/auth.context';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';

export const commentSchema = z.object({
  id: z.string(),
  integrationId: z.string(),
  providerIdentifier: z.string(),
  channelName: z.string(),
  postUrl: z.string().nullable(),
  authorHandle: z.string(),
  authorName: z.string().nullable(),
  text: z.string(),
  commentedAt: z.string().describe('UTC'),
  status: z
    .string()
    .describe('NEW, PENDING, REPLYING, REPLIED, SKIPPED or FAILED'),
  reason: z.string().nullable(),
  detail: z.string().nullable(),
  tone: z.string().nullable(),
  replyText: z.string().nullable(),
  repliedVia: z.string().nullable(),
  repliedBy: z.string().nullable().describe('The name of the member, if any'),
  repliedAt: z.string().nullable().describe('UTC'),
});

// A comment of the service as the client gets it: dates as UTC strings
export const toCommentResult = (
  comment: Awaited<ReturnType<CommentsService['reply']>>
) => ({
  ...comment,
  commentedAt: new Date(comment.commentedAt).toISOString(),
  repliedAt: comment.repliedAt
    ? new Date(comment.repliedAt).toISOString()
    : null,
});

@Injectable()
export class CommentsListTool implements AgentToolInterface {
  constructor(private _commentsService: CommentsService) {}
  name = 'commentsListTool';
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'commentsListTool',
      mcp: {
        annotations: {
          title: 'List Comments',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      description: `
List the new top-level comments collected from the monitored Instagram and YouTube channels of this organization, newest first, 30 per page.
Each item has its "id" (use it with commentReplyTool), channel, author, text, status, tone and the reply if there is one.
Filter by channel ("integrationId") or by status; "page" starts at 0 and "hasMore" tells when there is another page.
`,
      inputSchema: z.object({
        integrationId: z
          .string()
          .optional()
          .describe('Only the comments of this channel'),
        status: z
          .enum(['NEW', 'PENDING', 'REPLYING', 'REPLIED', 'SKIPPED', 'FAILED'])
          .optional(),
        page: z.number().int().min(0).optional().describe('0-based, default 0'),
      }),
      outputSchema: z.object({
        output: z.object({
          comments: z.array(commentSchema),
          hasMore: z.boolean(),
        }),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const { organizationId } = toolSession(context);

        const { comments, hasMore } = await this._commentsService.list(
          organizationId,
          {
            integrationId: inputData.integrationId,
            status: inputData.status,
            page: inputData.page ?? 0,
          }
        );

        return {
          output: { comments: comments.map(toCommentResult), hasMore },
        };
      },
    });
  }
}
