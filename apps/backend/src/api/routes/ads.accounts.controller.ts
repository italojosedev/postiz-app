import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import {
  AdAccountAuthDto,
  AdAccountCallbackDto,
  AdAccountConnectDto,
} from '@gitroom/nestjs-libraries/dtos/ads/ad.account.dto';

@ApiTags('Ads')
@Controller('/ads/accounts')
export class AdsAccountsController {
  constructor(
    private _adsAccountsService: AdsAccountsService,
    private _adsSyncService: AdsSyncService
  ) {}

  @Get('/')
  async list(@GetUserFromRequest() user: User) {
    return this._adsAccountsService.list(user.id);
  }

  @Get('/platforms')
  async platforms(@GetUserFromRequest() user: User) {
    return this._adsAccountsService.platforms(user.id);
  }

  @Post('/:platform/auth')
  async auth(
    @GetUserFromRequest() user: User,
    @Param('platform') platform: string,
    @Body() body: AdAccountAuthDto
  ) {
    return this._adsAccountsService.authUrl(
      user.id,
      platform,
      body.reconnectId
    );
  }

  @Post('/:platform/callback')
  async callback(
    @GetUserFromRequest() user: User,
    @Param('platform') platform: string,
    @Body() body: AdAccountCallbackDto
  ) {
    return this._adsAccountsService.callback(
      user.id,
      platform,
      body.code,
      body.state
    );
  }

  @Post('/')
  async connect(
    @GetUserFromRequest() user: User,
    @Body() body: AdAccountConnectDto
  ) {
    return this._adsAccountsService.connect(user.id, body);
  }

  // The campaigns on the account are turned off there first
  @Delete('/:id')
  async disconnect(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsSyncService.disconnect(user.id, id);
  }
}
