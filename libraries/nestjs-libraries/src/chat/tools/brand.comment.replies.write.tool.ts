import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';
import {
  brandRefusal,
  brandWriter,
} from '@gitroom/nestjs-libraries/chat/brand.write';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import {
  COMMENT_SCOPES,
  CommentRepliesPatchDto,
  CommentTone,
  SKIPPABLE_TONES,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';

const entries = (what: string) => z.array(z.string()).optional().describe(what);

@Injectable()
export class BrandCommentRepliesWriteTool implements AgentToolInterface {
  constructor(private _brandHubService: BrandHubService) {}
  name = 'brandCommentRepliesWriteTool';
  destructive = true;
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'brandCommentRepliesWriteTool',
      mcp: {
        annotations: {
          title: 'Write Brand Comment Reply Rules',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      description: `
Change the rules the organization uses to reply to comments in the Brand Hub: automatic replies on or off, which comments to answer, the instructions, the tones to skip and who is blocked.
A field left out keeps its current value. Blocked handles and e-mails can only be added or removed, never replaced as a list, and they are never shown back: the result only counts them.
Show the client the change and get their agreement before saving it, above all when switching automatic replies on.
Only a member with the Brand Editor right can save them. The result is { saved } with the rules as stored (the blocked lists as counts), or { error } explaining why nothing was saved.
`,
      inputSchema: z.object({
        autoReply: z
          .boolean()
          .optional()
          .describe('Answer new comments automatically'),
        scope: z
          .enum(COMMENT_SCOPES)
          .optional()
          .describe('all comments, or only the questions'),
        instructionsMd: z
          .string()
          .optional()
          .describe('How to reply, in Markdown, at most 5000 characters'),
        skipTones: z
          .array(z.enum(SKIPPABLE_TONES as [CommentTone, ...CommentTone[]]))
          .optional()
          .describe('Tones that are never answered; replaces the whole list'),
        addBlockedHandles: entries('Handles to block, with or without @'),
        removeBlockedHandles: entries('Handles to unblock'),
        addBlockedEmails: entries('E-mails to block'),
        removeBlockedEmails: entries('E-mails to unblock'),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const writer = brandWriter(context);
        if ('error' in writer) {
          return writer;
        }

        // only the fields that were given keep their change
        const patch = Object.fromEntries(
          Object.entries(inputData).filter(([, value]) => value !== undefined)
        ) as CommentRepliesPatchDto;

        try {
          const dna = await this._brandHubService.saveCommentReplies(
            writer.organizationId,
            writer.userId,
            patch
          );
          const rules = dna.commentReplies;
          // the block lists are counted, never returned
          return {
            saved: {
              autoReply: rules.autoReply,
              scope: rules.scope,
              instructionsMd: rules.instructionsMd,
              skipTones: rules.skipTones,
              blockedHandles: rules.blockedHandles.length,
              blockedEmails: rules.blockedEmails.length,
            },
          };
        } catch (err) {
          return brandRefusal(err);
        }
      },
    });
  }
}
