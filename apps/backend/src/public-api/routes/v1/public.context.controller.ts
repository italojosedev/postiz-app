import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Logger,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { BrandContextService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import {
  ORG_THROTTLE,
  ThrottlerOrgGuard,
} from '@gitroom/nestjs-libraries/throttler/throttler.provider';

@ApiTags('Public API')
@Controller('/public/v1/context')
export class PublicContextController {
  private readonly _logger = new Logger(PublicContextController.name);

  constructor(private _brandContextService: BrandContextService) {}

  @Get('/export')
  @UseGuards(ThrottlerOrgGuard)
  @Throttle({ default: ORG_THROTTLE })
  @ApiOperation({
    summary: 'Export the brand context',
    description:
      'Returns the brand context of the Organization that owns the API key or OAuth token (Brand Voice, Positioning, Visual Identity and Active Products) as one Markdown file. Apps you authorize with OAuth can read it. Pass download=1 to receive it as brand-context.md.',
  })
  async exportContext(
    @GetOrgFromRequest() org: Organization,
    @Res({ passthrough: false }) res: Response,
    @Query('download') download?: string
  ) {
    // OAuth tokens can still point to a deleted Organization
    if (org.deletedAt) {
      this.log(org.id, HttpStatus.UNAUTHORIZED, 0);
      throw new HttpException(
        { msg: 'Organization not found' },
        HttpStatus.UNAUTHORIZED
      );
    }

    let markdown: string;
    try {
      markdown = await this._brandContextService.build(org.id);
    } catch (err) {
      this.log(org.id, HttpStatus.INTERNAL_SERVER_ERROR, 0);
      throw err;
    }

    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Authorization');
    if (download === '1') {
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="brand-context.md"'
      );
    }

    this.log(org.id, HttpStatus.OK, Buffer.byteLength(markdown, 'utf8'));
    res.status(HttpStatus.OK).send(markdown);
  }

  // Never the content or the credential
  private log(orgId: string, status: number, bytes: number) {
    this._logger.log(
      `Brand context export org=${orgId} channel=endpoint status=${status} bytes=${bytes}`
    );
  }
}
