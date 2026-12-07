import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { SalesEnabledGuard } from '@gitroom/backend/services/auth/sales.enabled.guard';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { SalesMailboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.mailbox.service';
import { SalesSequenceService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.sequence.service';
import { SalesOutboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outbox.service';
import { SalesReplyService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.reply.service';
import { SalesPrivacyService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.privacy.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import {
  SalesCnpjProviderDto,
  SalesGoogleKeyDto,
  SalesScraperDto,
  SalesSettingsDto,
} from '@gitroom/nestjs-libraries/dtos/sales/sales.settings.dto';
import {
  ProspectEstimateDto,
  ProspectSearchDto,
} from '@gitroom/nestjs-libraries/dtos/sales/prospect.search.dto';
import {
  ProspectAcceptDto,
  ProspectCandidatesQueryDto,
  ProspectDiscardDto,
} from '@gitroom/nestjs-libraries/dtos/sales/prospect.review.dto';
import {
  SalesCnpjDto,
  SalesDealQueryDto,
  SalesDealUpdateDto,
  SalesManualDto,
  SalesNoteDto,
  SalesStageDto,
} from '@gitroom/nestjs-libraries/dtos/sales/sales.deal.dto';
import {
  SalesImportDto,
  SalesSuppressionDto,
} from '@gitroom/nestjs-libraries/dtos/sales/sales.import.dto';
import { SalesPlanDto } from '@gitroom/nestjs-libraries/dtos/sales/sales.plan.dto';
import { SalesSequenceDto } from '@gitroom/nestjs-libraries/dtos/sales/sales.sequence.dto';
import {
  SalesMailboxDto,
  SalesMailboxPauseDto,
  SalesMailboxUpdateDto,
} from '@gitroom/nestjs-libraries/dtos/sales/sales.mailbox.dto';
import {
  SalesOutboxEditDto,
  SalesOutboxIdsDto,
  SalesOutboxQueryDto,
} from '@gitroom/nestjs-libraries/dtos/sales/sales.outbox.dto';
import {
  SalesReplyClassifyDto,
  SalesReplyLinkDto,
  SalesReplyQueryDto,
} from '@gitroom/nestjs-libraries/dtos/sales/sales.reply.dto';
import {
  SalesEnrollDto,
  SalesEnrollmentStopDto,
  SalesIbgeQueryDto,
  SalesSequencePreviewQueryDto,
  SalesSequenceQueryDto,
} from '@gitroom/nestjs-libraries/dtos/sales/sales.enroll.dto';
import {
  SalesPrivacyEraseDto,
  SalesPrivacyLookupDto,
} from '@gitroom/nestjs-libraries/dtos/sales/sales.privacy.dto';

@ApiTags('Sales')
@Controller('/sales')
@UseGuards(SalesEnabledGuard)
export class SalesController {
  constructor(
    private _salesService: SalesService,
    private _prospectService: ProspectService,
    private _mailboxService: SalesMailboxService,
    private _sequenceService: SalesSequenceService,
    private _outboxService: SalesOutboxService,
    private _replyService: SalesReplyService,
    private _privacyService: SalesPrivacyService,
    private _ibgeDirectory: IbgeDirectory
  ) {}

  // The Google key, the settings, the opt-out list and deletes stay with the
  // admins of the organization
  private adminOnly(org: Organization) {
    // @ts-ignore
    if (!['ADMIN', 'SUPERADMIN'].includes(org?.users?.[0]?.role)) {
      throw new HttpException(
        'Only an admin of this organization can do this.',
        403
      );
    }
  }

  // ---- Sources and settings ----

  @Get('/sources')
  async sources(@GetOrgFromRequest() org: Organization) {
    return this._prospectService.sources(org.id);
  }

  @Put('/sources/google')
  async saveGoogleKey(
    @GetOrgFromRequest() org: Organization,
    @Body() body: SalesGoogleKeyDto
  ) {
    this.adminOnly(org);
    return this._prospectService.saveGoogleKey(org.id, body.apiKey);
  }

  @Post('/sources/google/test')
  async testGoogleKey(@GetOrgFromRequest() org: Organization) {
    this.adminOnly(org);
    return this._prospectService.testGoogleKey(org.id);
  }

  @Delete('/sources/google')
  async removeGoogleKey(@GetOrgFromRequest() org: Organization) {
    this.adminOnly(org);
    return this._prospectService.removeGoogleKey(org.id);
  }

  @Put('/sources/scraper')
  async setScraper(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesScraperDto
  ) {
    this.adminOnly(org);
    return this._prospectService.setScraper(org.id, user.id, body.on);
  }

  // The "keys/" segment keeps these clear of the Google and scraper routes
  @Put('/sources/keys/:provider')
  async saveSourceKey(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('provider') provider: string,
    @Body() body: SalesGoogleKeyDto
  ) {
    this.adminOnly(org);
    return this._prospectService.saveSourceKey(
      org.id,
      user.id,
      provider,
      body.apiKey
    );
  }

  @Post('/sources/keys/:provider/test')
  async testSourceKey(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('provider') provider: string
  ) {
    this.adminOnly(org);
    return this._prospectService.testSourceKey(org.id, user.id, provider);
  }

  @Delete('/sources/keys/:provider')
  async removeSourceKey(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('provider') provider: string
  ) {
    this.adminOnly(org);
    return this._prospectService.removeSourceKey(org.id, user.id, provider);
  }

  @Get('/ibge/municipalities')
  async ibgeMunicipalities(@Query() query: SalesIbgeQueryDto) {
    return this._ibgeDirectory.municipalities(query.q);
  }

  @Get('/ibge/cnaes')
  async ibgeCnaes(@Query() query: SalesIbgeQueryDto) {
    return this._ibgeDirectory.cnaes(query.q);
  }

  @Get('/settings')
  async settings(@GetOrgFromRequest() org: Organization) {
    return this._prospectService.settings(org.id);
  }

  @Put('/settings')
  async saveSettings(
    @GetOrgFromRequest() org: Organization,
    @Body() body: SalesSettingsDto
  ) {
    this.adminOnly(org);
    return this._prospectService.saveSettings(org.id, body);
  }

  @Put('/settings/cnpj-provider')
  async setCnpjProvider(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesCnpjProviderDto
  ) {
    this.adminOnly(org);
    return this._prospectService.setCnpjProvider(
      org.id,
      user.id,
      body.provider
    );
  }

  // ---- Searches and candidates ----

  @Post('/searches/estimate')
  async estimate(
    @GetOrgFromRequest() org: Organization,
    @Body() body: ProspectEstimateDto
  ) {
    return this._prospectService.estimate(org.id, body.limit, body.provider);
  }

  @Post('/searches')
  async startSearch(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: ProspectSearchDto
  ) {
    return this._prospectService.startSearch(org.id, user.id, body);
  }

  @Get('/searches')
  async searches(@GetOrgFromRequest() org: Organization) {
    return this._prospectService.searches(org.id);
  }

  @Get('/searches/:id')
  async search(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    return this._prospectService.getSearch(org.id, id);
  }

  @Get('/searches/:id/candidates')
  async candidates(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Query() query: ProspectCandidatesQueryDto
  ) {
    return this._prospectService.candidates(
      org.id,
      id,
      query.show || 'pending'
    );
  }

  @Post('/candidates/accept')
  async accept(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: ProspectAcceptDto
  ) {
    return this._prospectService.accept(org.id, user.id, body);
  }

  @Post('/candidates/discard')
  async discard(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: ProspectDiscardDto
  ) {
    return this._prospectService.discard(org.id, user.id, body);
  }

  // ---- Deals ----

  @Get('/members')
  async members(@GetOrgFromRequest() org: Organization) {
    return this._salesService.members(org.id);
  }

  @Get('/deals')
  async deals(
    @GetOrgFromRequest() org: Organization,
    @Query() query: SalesDealQueryDto
  ) {
    return this._salesService.deals(org.id, query);
  }

  @Post('/deals')
  async createDeal(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesManualDto
  ) {
    return this._salesService.createManual(org.id, user.id, body);
  }

  @Get('/deals/:id')
  async deal(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._salesService.deal(org.id, id);
  }

  @Put('/deals/:id')
  async updateDeal(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: SalesDealUpdateDto
  ) {
    return this._salesService.updateDeal(org.id, user.id, id, body);
  }

  @Post('/deals/:id/stage')
  async moveStage(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: SalesStageDto
  ) {
    return this._salesService.moveStage(org.id, user.id, id, body);
  }

  @Post('/deals/:id/notes')
  async addNote(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: SalesNoteDto
  ) {
    return this._salesService.addNote(org.id, user.id, id, body);
  }

  @Post('/deals/:id/win-back')
  async addToWinBack(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    return this._salesService.addToWinBack(org.id, user.id, id);
  }

  @Post('/deals/:id/reopen')
  async reopen(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    return this._salesService.reopen(org.id, user.id, id);
  }

  // ---- Companies and contacts ----

  @Get('/companies/:id')
  async company(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    return this._salesService.company(org.id, id);
  }

  @Post('/companies/:id/refresh')
  async refreshCompany(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    return this._salesService.refreshCompany(org.id, user.id, id);
  }

  @Put('/companies/:id/cnpj')
  async setCnpj(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: SalesCnpjDto
  ) {
    return this._salesService.setCnpj(org.id, id, body.cnpj);
  }

  @Delete('/companies/:id')
  async deleteCompany(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    this.adminOnly(org);
    return this._salesService.deleteCompany(org.id, user.id, id);
  }

  @Delete('/contacts/:id')
  async deleteContact(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    this.adminOnly(org);
    return this._salesService.deleteContact(org.id, user.id, id);
  }

  // ---- Import ----

  @Post('/import/preview')
  async previewImport(
    @GetOrgFromRequest() org: Organization,
    @Body() body: SalesImportDto
  ) {
    return this._salesService.previewImport(org.id, body);
  }

  @Post('/import')
  async import(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesImportDto
  ) {
    return this._salesService.import(org.id, user.id, body);
  }

  // ---- Opt-out list ----

  @Get('/suppression')
  async suppression(@GetOrgFromRequest() org: Organization) {
    this.adminOnly(org);
    return this._salesService.suppression(org.id);
  }

  @Post('/suppression')
  async addSuppression(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesSuppressionDto
  ) {
    this.adminOnly(org);
    return this._salesService.addSuppression(org.id, user.id, body);
  }

  // ---- Plans ----

  @Get('/plans')
  async plans(@GetOrgFromRequest() org: Organization) {
    return this._salesService.plans(org.id);
  }

  @Post('/plans')
  async createPlan(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesPlanDto
  ) {
    return this._salesService.createPlan(org.id, user.id, body);
  }

  @Get('/plans/:id')
  async plan(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._salesService.plan(org.id, id);
  }

  @Put('/plans/:id')
  async updatePlan(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: SalesPlanDto
  ) {
    return this._salesService.updatePlan(org.id, id, body);
  }

  @Delete('/plans/:id')
  async deletePlan(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    return this._salesService.deletePlan(org.id, id);
  }

  // ---- Mailboxes ----

  @Get('/mailboxes')
  async mailboxes(@GetOrgFromRequest() org: Organization) {
    return this._mailboxService.mailboxes(org.id);
  }

  // before the /mailboxes/:id routes
  @Get('/mailboxes/summary')
  async mailboxSummary(@GetOrgFromRequest() org: Organization) {
    return this._mailboxService.summary(org.id);
  }

  @Post('/mailboxes')
  async connectMailbox(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesMailboxDto
  ) {
    this.adminOnly(org);
    return this._mailboxService.connect(org.id, user.id, body);
  }

  @Put('/mailboxes/:id')
  async updateMailbox(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: SalesMailboxUpdateDto
  ) {
    this.adminOnly(org);
    return this._mailboxService.update(org.id, id, body);
  }

  @Post('/mailboxes/:id/test')
  async testMailbox(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    this.adminOnly(org);
    return this._mailboxService.test(org.id, id);
  }

  @Post('/mailboxes/:id/dns')
  async checkMailboxDns(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    this.adminOnly(org);
    return this._mailboxService.recheckDns(org.id, id);
  }

  @Post('/mailboxes/:id/pause')
  async pauseMailbox(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: SalesMailboxPauseDto
  ) {
    this.adminOnly(org);
    return this._mailboxService.pause(
      org.id,
      user.id,
      id,
      body.reason || 'Paused by an admin'
    );
  }

  @Post('/mailboxes/:id/resume')
  async resumeMailbox(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    this.adminOnly(org);
    return this._mailboxService.resume(org.id, user.id, id);
  }

  @Delete('/mailboxes/:id')
  async removeMailbox(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    this.adminOnly(org);
    return this._mailboxService.remove(org.id, user.id, id);
  }

  // ---- Sequences and enrollments ----

  @Get('/sequences')
  async sequences(@GetOrgFromRequest() org: Organization) {
    return this._sequenceService.sequences(org.id);
  }

  @Get('/sequences/default')
  defaultSequence(@Query() query: SalesSequenceQueryDto) {
    return this._sequenceService.defaultSteps(query.locale || 'pt');
  }

  @Post('/sequences')
  async createSequence(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesSequenceDto
  ) {
    return this._sequenceService.createSequence(org.id, user.id, body);
  }

  @Get('/sequences/:id')
  async sequence(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    return this._sequenceService.sequence(org.id, id);
  }

  @Put('/sequences/:id')
  async updateSequence(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: SalesSequenceDto
  ) {
    return this._sequenceService.updateSequence(org.id, id, body);
  }

  @Delete('/sequences/:id')
  async deleteSequence(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    return this._sequenceService.deleteSequence(org.id, id);
  }

  @Get('/sequences/:id/preview')
  async previewSequence(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Query() query: SalesSequencePreviewQueryDto
  ) {
    return this._sequenceService.preview(org.id, id, query.dealId);
  }

  @Post('/enrollments')
  async enroll(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesEnrollDto
  ) {
    return this._sequenceService.enroll(org.id, user.id, body);
  }

  @Post('/enrollments/:id/stop')
  async stopEnrollment(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: SalesEnrollmentStopDto
  ) {
    return this._sequenceService.stopEnrollment(
      org.id,
      user.id,
      id,
      body.reason || 'Stopped by a person'
    );
  }

  // ---- Outbox ----

  @Get('/outbox')
  async outbox(
    @GetOrgFromRequest() org: Organization,
    @Query() query: SalesOutboxQueryDto
  ) {
    return this._outboxService.outbox(org.id, query);
  }

  @Post('/outbox/approve')
  async approveOutbox(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesOutboxIdsDto
  ) {
    return this._outboxService.approve(org.id, user.id, body.ids);
  }

  @Post('/outbox/skip')
  async skipOutbox(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesOutboxIdsDto
  ) {
    return this._outboxService.skip(org.id, user.id, body.ids);
  }

  @Put('/outbox/:id')
  async editOutbox(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: SalesOutboxEditDto
  ) {
    return this._outboxService.edit(org.id, user.id, id, body);
  }

  // ---- Replies ----

  @Get('/replies')
  async replies(
    @GetOrgFromRequest() org: Organization,
    @Query() query: SalesReplyQueryDto
  ) {
    return this._replyService.replies(org.id, {
      kind: query.kind,
      days: query.days as number,
    });
  }

  @Get('/replies/:id')
  async reply(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._replyService.reply(org.id, id);
  }

  @Post('/replies/:id/classify')
  async classifyReply(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: SalesReplyClassifyDto
  ) {
    return this._replyService.classify(org.id, user.id, id, body.kind);
  }

  @Post('/replies/:id/link')
  async linkReply(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: SalesReplyLinkDto
  ) {
    return this._replyService.linkToDeal(org.id, user.id, id, body.dealId);
  }

  @Post('/replies/:id/undo-opt-out')
  async undoOptOut(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    this.adminOnly(org);
    return this._replyService.undoOptOut(org.id, user.id, id);
  }

  // ---- Privacy (LGPD) ----

  // A POST, so e-mails and phones never appear in URLs or access logs
  @Post('/privacy/find')
  async privacyFind(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesPrivacyLookupDto
  ) {
    this.adminOnly(org);
    return this._privacyService.find(org.id, user.id, body);
  }

  @Post('/privacy/erase-person')
  async privacyErasePerson(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesPrivacyLookupDto
  ) {
    this.adminOnly(org);
    return this._privacyService.erasePerson(org.id, user.id, body);
  }

  @Post('/privacy/erase')
  async privacyErase(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: SalesPrivacyEraseDto
  ) {
    this.adminOnly(org);
    return this._privacyService.startErase(org.id, user.id, body);
  }

  @Get('/privacy/erasures')
  async privacyErasures(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User
  ) {
    this.adminOnly(org);
    return this._privacyService.erasures(org.id, user.id);
  }
}
