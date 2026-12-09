import { Controller, Delete, Get, HttpException, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { AdsTelegramService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.telegram.service';

// C4-11: the Telegram chat of the user, where the ads alerts go
@ApiTags('Ads')
@Controller('/ads/telegram')
export class AdsTelegramController {
  constructor(private _adsTelegramService: AdsTelegramService) {}

  @Get('/')
  async status(@GetUserFromRequest() user: User) {
    return this._adsTelegramService.status(user.id);
  }

  @Post('/link')
  async link(@GetUserFromRequest() user: User) {
    const result = await this._adsTelegramService.link(user.id);
    if ('reason' in result) {
      throw new HttpException({ reason: result.reason }, 400);
    }

    return result;
  }

  @Delete('/')
  async unlink(@GetUserFromRequest() user: User) {
    return this._adsTelegramService.unlink(user.id);
  }
}
