import {
  Controller,
  HttpCode,
  Param,
  Post,
  Query,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AdsOrdersService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.orders.service';
import { AdsHookRequest } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';
import { AdsTelegramService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.telegram.service';

// A repeated header or query parameter arrives as an array: the first one
// counts, anything that is not text is left out
const firstValues = (values: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => {
      const first = Array.isArray(value) ? value[0] : value;
      return [key, typeof first === 'string' ? first : undefined];
    })
  );

const hookRequest = (
  req: RawBodyRequest<Request>,
  query: Record<string, unknown>
): AdsHookRequest => ({
  rawBody: req.rawBody,
  body: req.body,
  headers: firstValues(req.headers),
  query: firstValues(query),
});

// Called by the gateways, the lead sources and the ads Telegram bot, without a
// session: the token in the URL (or the bot's secret header) says who it is.
// Always 200, so nobody learns which tokens exist and a sender does not retry
// what Postiz cannot read
@ApiTags('Ads hooks')
@Controller('/ads-hooks')
export class AdsHooksController {
  constructor(
    private _adsOrdersService: AdsOrdersService,
    private _adsTelegramService: AdsTelegramService
  ) {}

  @Post('/sales/:token')
  @HttpCode(200)
  async sales(
    @Param('token') token: string,
    @Req() req: RawBodyRequest<Request>,
    @Query() query: Record<string, unknown>
  ) {
    return {
      received: await this._adsOrdersService.receiveSales(
        token,
        hookRequest(req, query)
      ),
    };
  }

  @Post('/leads/:token')
  @HttpCode(200)
  async leads(
    @Param('token') token: string,
    @Req() req: RawBodyRequest<Request>,
    @Query() query: Record<string, unknown>
  ) {
    return {
      received: await this._adsOrdersService.receiveLead(
        token,
        hookRequest(req, query)
      ),
    };
  }

  @Post('/telegram')
  @HttpCode(200)
  async telegram(@Req() req: RawBodyRequest<Request>) {
    return this._adsTelegramService.update(
      req.body,
      firstValues(req.headers)['x-telegram-bot-api-secret-token']
    );
  }
}
