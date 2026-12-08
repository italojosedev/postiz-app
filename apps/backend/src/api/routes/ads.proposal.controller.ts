import { Controller, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { AdsProposalService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.service';

// C5-10: the V2 proposal of a campaign, for its admins
@ApiTags('Ads')
@Controller('/ads')
export class AdsProposalController {
  constructor(private _adsProposalService: AdsProposalService) {}

  @Get('/:id/proposal')
  async view(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsProposalService.view(user.id, id);
  }

  @Post('/:id/proposal/cancel')
  async cancel(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsProposalService.cancel(user.id, id);
  }

  @Post('/:id/proposal/discard')
  async discard(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsProposalService.discard(user.id, id);
  }

  @Post('/:id/proposal/retry')
  async retry(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsProposalService.retry(user.id, id);
  }
}
