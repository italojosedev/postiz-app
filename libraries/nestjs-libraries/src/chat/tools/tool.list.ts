import { IntegrationValidationTool } from '@gitroom/nestjs-libraries/chat/tools/integration.validation.tool';
import { IntegrationTriggerTool } from '@gitroom/nestjs-libraries/chat/tools/integration.trigger.tool';
import { IntegrationSchedulePostTool } from './integration.schedule.post';
import { PostToApprovalQueueTool } from '@gitroom/nestjs-libraries/chat/tools/post.to.approval.queue.tool';
import { ApprovalsListTool } from '@gitroom/nestjs-libraries/chat/tools/approvals.list.tool';
import { ApprovalApproveTool } from '@gitroom/nestjs-libraries/chat/tools/approval.approve.tool';
import { GenerateVideoOptionsTool } from '@gitroom/nestjs-libraries/chat/tools/generate.video.options.tool';
import { VideoFunctionTool } from '@gitroom/nestjs-libraries/chat/tools/video.function.tool';
import { GenerateVideoTool } from '@gitroom/nestjs-libraries/chat/tools/generate.video.tool';
import { VideoStatusTool } from '@gitroom/nestjs-libraries/chat/tools/video.status.tool';
import { ClippingTool } from '@gitroom/nestjs-libraries/chat/tools/clipping.tool';
import { ClippingStatusTool } from '@gitroom/nestjs-libraries/chat/tools/clipping.status.tool';
import { ClippingWidgetTicketTool } from '@gitroom/nestjs-libraries/chat/tools/clipping.widget.ticket.tool';
import { GenerateImageTool } from '@gitroom/nestjs-libraries/chat/tools/generate.image.tool';
import { IntegrationListTool } from '@gitroom/nestjs-libraries/chat/tools/integration.list.tool';
import { GroupListTool } from '@gitroom/nestjs-libraries/chat/tools/group.list.tool';
import { IntegrationConnectTool } from '@gitroom/nestjs-libraries/chat/tools/integration.connect.tool';
import { UploadFromUrlTool } from '@gitroom/nestjs-libraries/chat/tools/upload.from.url.tool';
import { MediaListTool } from '@gitroom/nestjs-libraries/chat/tools/media.list.tool';
import { MediaStatusTool } from '@gitroom/nestjs-libraries/chat/tools/media.status.tool';
import { PostsListTool } from '@gitroom/nestjs-libraries/chat/tools/posts.list.tool';
import { PostSettingsTool } from '@gitroom/nestjs-libraries/chat/tools/post.settings.tool';
import { PostAttachmentsTool } from '@gitroom/nestjs-libraries/chat/tools/post.attachments.tool';
import { DeletePostTool } from '@gitroom/nestjs-libraries/chat/tools/delete.post.tool';
import { IntegrationAnalyticsTool } from '@gitroom/nestjs-libraries/chat/tools/integration.analytics.tool';
import { PostAnalyticsTool } from '@gitroom/nestjs-libraries/chat/tools/post.analytics.tool';
import { UploadWidgetTool } from '@gitroom/nestjs-libraries/chat/tools/upload.widget.tool';
import { UploadWidgetTicketTool } from '@gitroom/nestjs-libraries/chat/tools/upload.widget.ticket.tool';
import { UploadWidgetStatusTool } from '@gitroom/nestjs-libraries/chat/tools/upload.widget.status.tool';
import { BrandContextTool } from '@gitroom/nestjs-libraries/chat/tools/brand.context.tool';
import { SetupStatusTool } from '@gitroom/nestjs-libraries/chat/tools/setup.status.tool';
import { AdAccountsTool } from '@gitroom/nestjs-libraries/chat/tools/ad.accounts.tool';
import { BrandVoiceWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.voice.write.tool';
import { BrandPositioningWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.positioning.write.tool';
import { BrandAudienceWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.audience.write.tool';
import { BrandVisualIdentityWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.visual.identity.write.tool';
import { BrandProductWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.product.write.tool';
import { BrandCommentRepliesWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.comment.replies.write.tool';
import { CommentsListTool } from '@gitroom/nestjs-libraries/chat/tools/comments.list.tool';
import { CommentReplyTool } from '@gitroom/nestjs-libraries/chat/tools/comment.reply.tool';
import { SalesContextTool } from '@gitroom/nestjs-libraries/chat/tools/sales.context.tool';
import { SalesDealsListTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deals.list.tool';
import { SalesDealTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deal.tool';
import { SalesOutboxListTool } from '@gitroom/nestjs-libraries/chat/tools/sales.outbox.list.tool';
import { SalesRepliesListTool } from '@gitroom/nestjs-libraries/chat/tools/sales.replies.list.tool';
import { SalesSearchesListTool } from '@gitroom/nestjs-libraries/chat/tools/sales.searches.list.tool';
import { SalesDealUpdateTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deal.update.tool';
import { SalesDealNoteTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deal.note.tool';
import { SalesCandidatesReviewTool } from '@gitroom/nestjs-libraries/chat/tools/sales.candidates.review.tool';
import { SalesEnrollTool } from '@gitroom/nestjs-libraries/chat/tools/sales.enroll.tool';
import { SalesOutboxEditTool } from '@gitroom/nestjs-libraries/chat/tools/sales.outbox.edit.tool';
import { SalesReplyTool } from '@gitroom/nestjs-libraries/chat/tools/sales.reply.tool';
import { SalesOutboxApproveTool } from '@gitroom/nestjs-libraries/chat/tools/sales.outbox.approve.tool';
import { SalesDealStageTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deal.stage.tool';
import { SalesSearchStartTool } from '@gitroom/nestjs-libraries/chat/tools/sales.search.start.tool';

export const toolList = [
  IntegrationListTool,
  GroupListTool,
  IntegrationConnectTool,
  IntegrationValidationTool,
  IntegrationTriggerTool,
  IntegrationSchedulePostTool,
  PostToApprovalQueueTool,
  ApprovalsListTool,
  ApprovalApproveTool,
  PostsListTool,
  PostSettingsTool,
  PostAttachmentsTool,
  DeletePostTool,
  IntegrationAnalyticsTool,
  PostAnalyticsTool,
  BrandContextTool,
  BrandVoiceWriteTool,
  BrandPositioningWriteTool,
  BrandAudienceWriteTool,
  BrandVisualIdentityWriteTool,
  BrandProductWriteTool,
  BrandCommentRepliesWriteTool,
  CommentsListTool,
  CommentReplyTool,
  SalesContextTool,
  SalesDealsListTool,
  SalesDealTool,
  SalesOutboxListTool,
  SalesRepliesListTool,
  SalesSearchesListTool,
  SalesDealUpdateTool,
  SalesDealNoteTool,
  SalesCandidatesReviewTool,
  SalesEnrollTool,
  SalesOutboxEditTool,
  SalesReplyTool,
  SalesOutboxApproveTool,
  SalesDealStageTool,
  SalesSearchStartTool,
  SetupStatusTool,
  AdAccountsTool,
  GenerateVideoOptionsTool,
  VideoFunctionTool,
  GenerateVideoTool,
  VideoStatusTool,
  ClippingTool,
  ClippingStatusTool,
  ClippingWidgetTicketTool,
  GenerateImageTool,
  UploadFromUrlTool,
  MediaListTool,
  MediaStatusTool,
  UploadWidgetTool,
  UploadWidgetTicketTool,
  UploadWidgetStatusTool,
];
