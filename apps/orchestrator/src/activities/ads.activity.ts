import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import {
  AdDraftFailureReason,
  AdDraftLineKey,
  AdsDraftService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.draft.service';

// The agent that drafts an ad campaign, one line per call
@Injectable()
@Activity()
export class AdsActivity {
  constructor(private _adsDraftService: AdsDraftService) {}

  @ActivityMethod()
  async adDraftStart(campaignId: string) {
    return this._adsDraftService.start(campaignId);
  }

  @ActivityMethod()
  async adDraftLine(campaignId: string, key: string) {
    return this._adsDraftService.writeLine(campaignId, key as AdDraftLineKey);
  }

  @ActivityMethod()
  async adDraftFinish(campaignId: string) {
    return this._adsDraftService.finish(campaignId);
  }

  @ActivityMethod()
  async adDraftFail(campaignId: string, key: string, reason: string) {
    return this._adsDraftService.fail(
      campaignId,
      key as AdDraftLineKey,
      reason as AdDraftFailureReason
    );
  }
}
