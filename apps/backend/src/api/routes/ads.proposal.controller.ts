import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { AdsProposalService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.service';
import {
  AdProposalApproveDto,
  AdProposalEditDto,
  AdProposalRewriteDto,
} from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

// C5-10: the V2 proposal of a campaign, for its admins
@ApiTags('Ads')
@Controller('/ads')
export class AdsProposalController {
  constructor(private _adsProposalService: AdsProposalService) {}

  @Get('/:id/proposal')
  async view(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsProposalService.view(user.id, id);
  }

  // The editor saves the READY proposal (409 when it changed meanwhile)
  @Put('/:id/proposal')
  async edit(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: AdProposalEditDto
  ) {
    return this._adsProposalService.edit(user.id, id, body);
  }

  // "Approve and launch V2": the campaign runs the proposed version, as it
  // was reviewed (409 when it changed meanwhile)
  @Post('/:id/proposal/approve')
  async approve(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: AdProposalApproveDto
  ) {
    return this._adsProposalService.approve(user.id, id, body);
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

  // C5-8 "Propose without {{label}}": stopped at the cut, it goes on
  // without it
  @Post('/:id/proposal/skip-cut')
  async skipCut(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsProposalService.skipCut(user.id, id);
  }

  // C5-6: the agent writes the copies again with the note
  @Post('/:id/proposal/rewrite')
  async rewrite(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: AdProposalRewriteDto
  ) {
    return this._adsProposalService.rewrite(user.id, id, body.note);
  }

  // "Write V2 yourself": ready with the copies already written
  @Post('/:id/proposal/finish')
  async finish(@GetUserFromRequest() user: User, @Param('id') id: string) {
    return this._adsProposalService.finish(user.id, id);
  }
}
