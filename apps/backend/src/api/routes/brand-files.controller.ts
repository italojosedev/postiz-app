import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Param,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';

// 32 random bytes in base64url, the only shape a svgToken has
const SVG_TOKEN = /^[A-Za-z0-9_-]{43}$/;

// Public, no session: the unguessable token is the credential. The headers keep
// a browser from running anything inside the file, even when opened directly
@ApiTags('Public')
@Controller('/public/brand-files')
export class BrandFilesController {
  constructor(private _brandHubService: BrandHubService) {}

  @Get('/:token.svg')
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 600, ttl: 60000 } })
  async getSvg(
    @Param('token') token: string,
    @Res({ passthrough: false }) res: Response
  ) {
    if (!SVG_TOKEN.test(token || '')) {
      throw new HttpException({ msg: 'File not found' }, HttpStatus.NOT_FOUND);
    }

    const svg = await this._brandHubService.getSvgFile(token);
    if (svg === null) {
      throw new HttpException({ msg: 'File not found' }, HttpStatus.NOT_FOUND);
    }

    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    );
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(HttpStatus.OK).send(svg);
  }
}
