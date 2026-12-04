import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Organization } from '@prisma/client';
import { ApiKeyOnlyGuard } from '@gitroom/backend/services/auth/api.key.only.guard';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { CampaignsService } from '@gitroom/nestjs-libraries/database/prisma/campaigns/campaigns.service';
import {
  ORG_THROTTLE,
  ThrottlerOrgGuard,
} from '@gitroom/nestjs-libraries/throttler/throttler.provider';

// The contract of the local render worker: organization API key only, no OAuth app
// and no organization override
@ApiTags('Public API')
@Controller('/public/v1/campaigns')
@UseGuards(ApiKeyOnlyGuard, ThrottlerOrgGuard)
@Throttle({ default: ORG_THROTTLE })
export class PublicCampaignsController {
  constructor(private _campaignsService: CampaignsService) {}

  @Post('/render-worker/heartbeat')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Report that the local render worker is running (organization API key only)',
    description:
      'Call it about once a minute. A worker that has not checked in for 10 minutes is shown as offline.',
  })
  async heartbeat(@GetOrgFromRequest() org: Organization) {
    await this._campaignsService.heartbeat(org.id);

    return { ok: true };
  }

  @Get('/render-queue')
  @ApiOperation({
    summary: 'List the videos waiting to be rendered (organization API key only)',
    description:
      'The approved campaigns with a video that is not rendered yet, boosted first, then oldest first.',
  })
  renderQueue(@GetOrgFromRequest() org: Organization) {
    return this._campaignsService.renderQueue(org.id);
  }

  @Post('/:id/rendered')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Mark the video of a campaign as rendered (organization API key only)',
    description:
      'Responds with 404 when the campaign is not in the render queue.',
  })
  async rendered(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string
  ) {
    await this._campaignsService.markRendered(org.id, id);

    return { ok: true };
  }
}
