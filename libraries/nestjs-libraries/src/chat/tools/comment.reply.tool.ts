import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { HttpException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  checkAuth,
  toolSession,
} from '@gitroom/nestjs-libraries/chat/auth.context';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';
import { toCommentResult } from '@gitroom/nestjs-libraries/chat/tools/comments.list.tool';

@Injectable()
export class CommentReplyTool implements AgentToolInterface {
  constructor(private _commentsService: CommentsService) {}
  name = 'commentReplyTool';
  destructive = true;
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'commentReplyTool',
      mcp: {
        annotations: {
          title: 'Reply to a Comment',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: true,
        },
      },
      description: `
Reply to a comment of commentsListTool on its channel (Instagram or YouTube).
Load brandContextTool first and follow its "Comment replies" section: the instructions of the brand, and never answer a tone it says to skip.
The reply is public and goes out at once, there is no second confirmation, so write it with care.
People the organization blocked are refused by the server, and so is a comment that is already answered or being answered.
The result is { replied } with the comment as it is now, or { error } explaining why nothing was sent.
`,
      inputSchema: z.object({
        commentId: z.string().describe('The "id" of the comment'),
        text: z
          .string()
          .trim()
          .min(1)
          .max(2200)
          .describe('The reply, at most 2200 characters'),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const { organizationId, userId } = toolSession(context);

        try {
          const comment = await this._commentsService.reply(
            organizationId,
            inputData.commentId,
            inputData.text,
            'MCP',
            userId
          );
          return { replied: toCommentResult(comment) };
        } catch (err) {
          if (!(err instanceof HttpException)) {
            throw err;
          }
          return { error: err.message };
        }
      },
    });
  }
}
