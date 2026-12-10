import {
  Body,
  Controller,
  Get,
  HttpException,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';
import {
  CommentMonitorDto,
  CommentReplyDto,
  CommentResolveDto,
  CommentsListQueryDto,
} from '@gitroom/nestjs-libraries/dtos/comments/comments.dto';
import { RequireLoadedOrg } from '@gitroom/backend/services/auth/loaded.org.guard';

@ApiTags('Comments')
@Controller('/comments')
export class CommentsController {
  constructor(private _commentsService: CommentsService) {}

  // The policies are not checked on an instance without billing, and the
  // monitors spend the quota of the channel, so only admins switch them
  private adminOnly(org: Organization) {
    // @ts-ignore
    if (!['ADMIN', 'SUPERADMIN'].includes(org?.users?.[0]?.role)) {
      throw new HttpException(
        'Only an admin of this organization can do this.',
        403
      );
    }
  }

  @Get('/monitors')
  async monitors(@GetOrgFromRequest() org: Organization) {
    return this._commentsService.monitors(org.id);
  }

  @Put('/monitors/:integrationId')
  @RequireLoadedOrg()
  async setMonitor(
    @GetOrgFromRequest() org: Organization,
    @Param('integrationId') integrationId: string,
    @Body() body: CommentMonitorDto
  ) {
    this.adminOnly(org);
    await this._commentsService.setMonitor(org.id, integrationId, body.enabled);
    return { success: true };
  }

  @Get('/')
  async list(
    @GetOrgFromRequest() org: Organization,
    @Query() query: CommentsListQueryDto
  ) {
    return this._commentsService.list(org.id, query);
  }

  @Post('/:id/reply')
  @RequireLoadedOrg()
  async reply(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: CommentReplyDto
  ) {
    return this._commentsService.reply(org.id, id, body.text, 'APP', user.id);
  }

  @Post('/:id/ignore')
  @RequireLoadedOrg()
  async ignore(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    return this._commentsService.ignore(org.id, id, user.id);
  }

  @Post('/:id/retry')
  @RequireLoadedOrg()
  async retry(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._commentsService.retry(org.id, id);
  }

  @Post('/:id/suggest')
  @RequireLoadedOrg()
  async suggest(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    return this._commentsService.suggest(org.id, id);
  }

  @Post('/:id/resolve')
  @RequireLoadedOrg()
  async resolve(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: CommentResolveDto
  ) {
    return this._commentsService.resolve(org.id, id, body.status);
  }
}
