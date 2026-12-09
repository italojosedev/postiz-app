import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Organization } from '@prisma/client';
import { ApiKeyOnlyGuard } from '@gitroom/backend/services/auth/api.key.only.guard';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { AdsProposalService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.service';
import { AdRenderCutFailedDto } from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';
import { streamUploadOptions } from '@gitroom/nestjs-libraries/upload/multer.stream.engine';
import {
  ORG_THROTTLE,
  ThrottlerOrgGuard,
} from '@gitroom/nestjs-libraries/throttler/throttler.provider';

const WORKER_ONLINE =
  'Call the heartbeat of /public/v1/campaigns/render-worker about once a minute; cuts wait for a worker seen in the last 10 minutes.';

// C5-8: the videos the local render worker cuts for a V2 proposal. Like the
// render queue: organization API key only, no OAuth app and no organization
// override
@ApiTags('Public API')
@Controller('/public/v1/ads')
@UseGuards(ApiKeyOnlyGuard, ThrottlerOrgGuard)
@Throttle({ default: ORG_THROTTLE })
export class PublicAdsController {
  constructor(private _adsProposalService: AdsProposalService) {}

  @Get('/render-cuts')
  @ApiOperation({
    summary: 'List the videos waiting to be cut (organization API key only)',
    description: WORKER_ONLINE,
  })
  renderCuts(@GetOrgFromRequest() org: Organization) {
    return this._adsProposalService.cutsFor(org.id);
  }

  @Post('/render-cuts/:id')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', streamUploadOptions()))
  @ApiOperation({
    summary: 'Upload a cut video (organization API key only)',
    description: `Multipart field file. It is saved in the Media library like POST /public/v1/upload, and only an .mp4 video is taken (400 otherwise). Responds with 404 when the cut is not waiting. ${WORKER_ONLINE}`,
  })
  async cutDone(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @UploadedFile('file') file: Express.Multer.File
  ) {
    if (!file) {
      throw new HttpException({ msg: 'No file provided' }, 400);
    }
    await this._adsProposalService.cutDone(org.id, id, file);

    return { ok: true };
  }

  @Post('/render-cuts/:id/failed')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Report that a video could not be cut (organization API key only)',
    description: `Responds with 404 when the cut is not waiting. ${WORKER_ONLINE}`,
  })
  async cutFailed(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: AdRenderCutFailedDto
  ) {
    await this._adsProposalService.cutFailed(org.id, id, body.reason);

    return { ok: true };
  }
}
