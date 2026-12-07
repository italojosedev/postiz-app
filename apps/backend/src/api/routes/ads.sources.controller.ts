import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { AdsSourcesService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sources.service';
import {
  AdLeadSourceConnectDto,
  AdSalesSourceConnectDto,
} from '@gitroom/nestjs-libraries/dtos/ads/ad.sources.dto';
import { AdRangeQueryDto } from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

@ApiTags('Ads')
@Controller('/ads')
export class AdsSourcesController {
  constructor(private _adsSourcesService: AdsSourcesService) {}

  @Get('/sales-gateways')
  async gateways(@GetUserFromRequest() user: User) {
    return this._adsSourcesService.gateways(user.id);
  }

  @Get('/sales-sources')
  async list(@GetUserFromRequest() user: User) {
    return this._adsSourcesService.list(user.id);
  }

  @Post('/sales-sources')
  async connect(
    @GetUserFromRequest() user: User,
    @Body() body: AdSalesSourceConnectDto
  ) {
    return this._adsSourcesService.connect(user.id, body);
  }

  @Delete('/sales-sources/:id')
  async disconnect(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsSourcesService.disconnect(user.id, id);
  }

  @Get('/sales-sources/:id/orders')
  async orders(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Query() query: AdRangeQueryDto
  ) {
    return this._adsSourcesService.orders(user.id, id, query.range ?? '30d');
  }

  @Get('/lead-sources')
  async listLeads(@GetUserFromRequest() user: User) {
    return this._adsSourcesService.listLeads(user.id);
  }

  @Post('/lead-sources')
  async connectLead(
    @GetUserFromRequest() user: User,
    @Body() body: AdLeadSourceConnectDto
  ) {
    return this._adsSourcesService.connectLead(user.id, body);
  }

  @Delete('/lead-sources/:id')
  async disconnectLead(
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    return this._adsSourcesService.disconnectLead(user.id, id);
  }
}
