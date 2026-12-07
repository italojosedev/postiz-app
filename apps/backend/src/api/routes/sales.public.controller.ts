import {
  Controller,
  Get,
  HttpException,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { SalesOutboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outbox.service';

// The links inside a sent e-mail: opened by people who have no account, so
// there is no guard. Each acts only on the message its id names
@ApiTags('Public')
@Controller('/public/sales')
export class SalesPublicController {
  constructor(private _salesOutboxService: SalesOutboxService) {}

  @UseGuards(ThrottlerRealIpGuard)
  @Get('/c/:messageId/:index')
  async click(
    @Param('messageId') messageId: string,
    @Param('index') index: string,
    @Res() res: Response
  ) {
    const url = await this._salesOutboxService.click(messageId, index);
    if (!url) {
      throw new HttpException('Not found', 404);
    }

    res.redirect(302, url);
  }

  @Get('/u/:messageId')
  unsubscribeInfo(@Param('messageId') messageId: string) {
    return this._salesOutboxService.unsubscribeInfo(messageId);
  }

  @Post('/u/:messageId')
  unsubscribe(@Param('messageId') messageId: string) {
    return this._salesOutboxService.unsubscribe(messageId);
  }
}
