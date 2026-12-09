import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsDraftService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.draft.service';
import { AdsMetricsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.service';
import { AdsLimitService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.limit.service';
import { AdsRoasService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.roas.service';
import {
  AdApprovalsQueryDto,
  AdApproveDto,
  AdChangesApproveDto,
  AdCopyWriteDto,
  AdDraftDto,
  AdDraftStartDto,
  AdLandingDto,
  AdLimitsDto,
  AdListQueryDto,
  AdLosingMoneyChoiceDto,
  AdMediaQueryDto,
  AdRangeQueryDto,
  AdRedraftDto,
  AdRunningEditDto,
} from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

// An absent or empty filter means every organization the user administers
const orgIdsOf = (orgs?: string) => (orgs ? orgs.split(',') : undefined);

@ApiTags('Ads')
@Controller('/ads')
export class AdsController {
  constructor(
    private _adsService: AdsService,
    private _adsDraftService: AdsDraftService,
    private _adsLimitService: AdsLimitService,
    private _adsMetricsService: AdsMetricsService,
    private _adsRoasService: AdsRoasService
  ) {}

  @Get('/organizations')
  async organizations(@GetUserFromRequest() user: User) {
    return this._adsService.organizations(user.id);
  }

  @Get('/counts')
  async counts(
    @GetUserFromRequest() user: User,
    @Query('orgs') orgs?: string,
    @Query('madeBy') madeBy?: 'AI' | 'HUMAN'
  ) {
    return this._adsService.counts(user.id, orgIdsOf(orgs), madeBy);
  }

  @Get('/limits')
  async limits(@GetUserFromRequest() user: User, @Query('orgs') orgs?: string) {
    return this._adsService.limits(user.id, orgIdsOf(orgs));
  }

  @Put('/limits')
  async saveLimits(
    @GetUserFromRequest() user: User,
    @Body() body: AdLimitsDto
  ) {
    return this._adsLimitService.saveLimits(user.id, body);
  }

  @Get('/media')
  async media(
    @GetUserFromRequest() user: User,
    @Query() query: AdMediaQueryDto
  ) {
    return this._adsService.media(user.id, query.org, query.page || 1);
  }

  @Post('/check-landing')
  async checkLanding(
    @GetUserFromRequest() user: User,
    @Body() body: AdLandingDto
  ) {
    return this._adsService.landing(user.id, body);
  }

  // The agent drafts a new campaign from the brief, in the background
  @Post('/draft')
  async draft(@GetUserFromRequest() user: User, @Body() body: AdDraftStartDto) {
    return this._adsDraftService.draft(user.id, body);
  }

  // One copy written with AI for the form: nothing is saved
  @Post('/copies/write')
  async writeCopy(
    @GetUserFromRequest() user: User,
    @Body() body: AdCopyWriteDto
  ) {
    return this._adsDraftService.writeCopy(user.id, body);
  }

  @Get('/')
  async list(@GetUserFromRequest() user: User, @Query() query: AdListQueryDto) {
    return this._adsService.list(user.id, query);
  }

  @Post('/')
  async create(@GetUserFromRequest() user: User, @Body() body: AdDraftDto) {
    return this._adsService.create(user.id, body);
  }

  // Before /:id, or it takes "summary" for an id
  @Get('/summary')
  async summary(
    @GetUserFromRequest() user: User,
    @Query() query: AdRangeQueryDto,
    @Query('orgs') orgs?: string
  ) {
    return this._adsMetricsService.summary(
      user.id,
      orgIdsOf(orgs),
      query.range ?? '7d'
    );
  }

  // C6-1: what waits for an admin's decision, for Approvals. Before /:id
  @Get('/approvals')
  async approvals(
    @GetUserFromRequest() user: User,
    @Query() query: AdApprovalsQueryDto
  ) {
    return this._adsService.approvals(user.id, orgIdsOf(query.orgs));
  }

  @Get('/:id')
  async get(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsService.get(user.id, id);
  }

  @Get('/:id/metrics')
  async metrics(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Query() query: AdRangeQueryDto
  ) {
    return this._adsMetricsService.campaign(user.id, id, query.range ?? '7d');
  }

  @Get('/:id/checks')
  async checks(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsService.campaignChecks(user.id, id);
  }

  @Put('/:id')
  async update(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: AdDraftDto
  ) {
    return this._adsService.update(user.id, id, body);
  }

  @Put('/:id/running')
  async saveRunning(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: AdRunningEditDto
  ) {
    return this._adsService.saveRunning(user.id, id, body);
  }

  @Post('/:id/send')
  async send(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsService.send(user.id, id);
  }

  @Post('/:id/approve')
  async approve(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: AdApproveDto
  ) {
    return this._adsService.approve(user.id, id, body.expectedUpdatedAt);
  }

  // Approved campaigns go out to their connected platforms
  @Post('/:id/start')
  async start(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsService.start(user.id, id);
  }

  @Post('/:id/back-to-draft')
  async backToDraft(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsService.backToDraft(user.id, id);
  }

  @Post('/:id/pause')
  async pause(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsService.pause(user.id, id);
  }

  @Post('/:id/resume')
  async resume(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsService.resume(user.id, id);
  }

  @Post('/:id/end')
  async end(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsService.end(user.id, id);
  }

  // C3-12: "Keep running" or "Turn off only" on the loss alert
  @Post('/:id/losing-money')
  async losingMoney(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: AdLosingMoneyChoiceDto
  ) {
    return this._adsRoasService.choose(user.id, id, body.choice);
  }

  @Post('/:id/changes/approve')
  async approveChanges(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: AdChangesApproveDto
  ) {
    return this._adsService.approveChanges(user.id, id, body.expectedUpdatedAt);
  }

  @Post('/:id/changes/discard')
  async discardChanges(
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    return this._adsService.discardChanges(user.id, id);
  }

  @Post('/:id/draft/stop')
  async stopDraft(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsDraftService.stopDraft(user.id, id);
  }

  @Post('/:id/draft/retry')
  async retryDraft(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsDraftService.retryDraft(user.id, id);
  }

  @Post('/:id/draft/again')
  async draftAgain(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: AdRedraftDto
  ) {
    return this._adsDraftService.draftAgain(user.id, id, body);
  }
}
