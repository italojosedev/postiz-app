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
import {
  SalesGoogleKeyDto,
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

@ApiTags('Sales')
@Controller('/sales')
@UseGuards(SalesEnabledGuard)
export class SalesController {
  constructor(
    private _salesService: SalesService,
    private _prospectService: ProspectService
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

  // ---- Searches and candidates ----

  @Post('/searches/estimate')
  async estimate(
    @GetOrgFromRequest() org: Organization,
    @Body() body: ProspectEstimateDto
  ) {
    return this._prospectService.estimate(org.id, body.limit);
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
}
