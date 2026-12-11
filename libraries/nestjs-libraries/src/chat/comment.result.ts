import { z } from 'zod';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';

// What the comment tools share: a comment as Claude gets it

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

// A comment of the service as the client gets it: dates as UTC strings, and
// without the updatedAt only the Comments screen uses
export const toCommentResult = ({
  updatedAt,
  ...comment
}: Awaited<ReturnType<CommentsService['reply']>>) => ({
  ...comment,
  commentedAt: new Date(comment.commentedAt).toISOString(),
  repliedAt: comment.repliedAt
    ? new Date(comment.repliedAt).toISOString()
    : null,
});
