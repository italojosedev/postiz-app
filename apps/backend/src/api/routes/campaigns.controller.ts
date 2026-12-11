import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CampaignStatus, Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import {
  ApproveCampaignDto,
  DraftDecisionDto,
  CampaignListQueryDto,
  CampaignSummaryQueryDto,
  CampaignVersionDto,
  CreateCampaignDto,
  DraftApprovalsQueryDto,
  PassCampaignDto,
  ReworkCampaignDto,
} from '@gitroom/nestjs-libraries/dtos/campaigns/campaign.dto';
import { RequireLoadedOrg } from '@gitroom/backend/services/auth/loaded.org.guard';

// An absent or empty filter means every organization the user decides for
const orgIdsOf = (orgs?: string) => (orgs ? orgs.split(',') : undefined);

@ApiTags('Campaigns')
@Controller('/campaigns')
export class CampaignsController {
  constructor(private _campaignsService: CampaignsService) {}

  @Get('/organizations')
  async organizations(@GetUserFromRequest() user: User) {
    return this._campaignsService.organizations(user.id);
  }

  @Get('/')
  async list(
    @GetUserFromRequest() user: User,
    @Query() query: CampaignListQueryDto
  ) {
    return this._campaignsService.list(
      user.id,
      query.status.split(',') as CampaignStatus[],
      orgIdsOf(query.orgs),
      query.renderWaiting === 'true'
    );
  }

  @Get('/counts')
  async counts(
    @GetUserFromRequest() user: User,
    @Query('orgs') orgs?: string
  ) {
    return this._campaignsService.counts(user.id, orgIdsOf(orgs));
  }

  @Get('/summary')
  async summary(
    @GetUserFromRequest() user: User,
    @Query() query: CampaignSummaryQueryDto
  ) {
    return this._campaignsService.summary(
      user.id,
      new Date(query.from),
      new Date(query.to),
      orgIdsOf(query.orgs)
    );
  }

  // The draft posts waiting for a decision, for Approvals
  @Get('/drafts')
  async drafts(
    @GetUserFromRequest() user: User,
    @Query() query: DraftApprovalsQueryDto
  ) {
    return this._campaignsService.drafts(user.id, orgIdsOf(query.orgs));
  }

  @Post('/drafts/:id/approve')
  async approveDraft(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: DraftDecisionDto
  ) {
    return this._campaignsService.approveDraft(user.id, id, body);
  }

  @Post('/drafts/:id/pass')
  async passDraft(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: DraftDecisionDto
  ) {
    return this._campaignsService.passDraft(user.id, id, body);
  }

  @Post('/')
  @RequireLoadedOrg()
  async create(
    @GetOrgFromRequest() org: Organization,
    @Body() body: CreateCampaignDto
  ) {
    return this._campaignsService.create(org.id, body);
  }

  @Post('/:id/versions')
  @RequireLoadedOrg()
  async addVersion(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: CampaignVersionDto
  ) {
    return this._campaignsService.addVersion(org.id, id, body);
  }

  @Post('/:id/approve')
  async approve(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: ApproveCampaignDto
  ) {
    return this._campaignsService.approve(user.id, id, body, false);
  }

  @Post('/:id/boost')
  async boost(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: ApproveCampaignDto
  ) {
    return this._campaignsService.approve(user.id, id, body, true);
  }

  @Post('/:id/pass')
  async pass(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: PassCampaignDto
  ) {
    return this._campaignsService.pass(user.id, id, body);
  }

  @Post('/:id/rework')
  async rework(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: ReworkCampaignDto
  ) {
    return this._campaignsService.rework(user.id, id, body);
  }
}
