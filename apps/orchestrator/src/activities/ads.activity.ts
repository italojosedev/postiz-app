import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { AdPlatform } from '@prisma/client';
import {
  AdDraftFailureReason,
  AdDraftLineKey,
  AdsDraftService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.draft.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { AdsMetricsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.service';
import { AdsLimitService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.limit.service';

// The agent that drafts an ad campaign, one line per call, the sync of a
// started campaign with its platforms, one platform per call, the hourly
// pull of what they spent, one deployment per call, and the spending limit
// checked after it, one organization per call
@Injectable()
@Activity()
export class AdsActivity {
  constructor(
    private _adsDraftService: AdsDraftService,
    private _adsSyncService: AdsSyncService,
    private _adsMetricsService: AdsMetricsService,
    private _adsLimitService: AdsLimitService
  ) {}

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

  @ActivityMethod()
  async adSyncPlatforms(campaignId: string) {
    return this._adsSyncService.platforms(campaignId);
  }

  @ActivityMethod()
  async adSyncPlatform(campaignId: string, platform: string) {
    return this._adsSyncService.syncPlatform(
      campaignId,
      platform as AdPlatform
    );
  }

  @ActivityMethod()
  async adSyncFinish(campaignId: string) {
    return this._adsSyncService.finish(campaignId);
  }

  @ActivityMethod()
  async adMetricsTargets() {
    return this._adsMetricsService.targets();
  }

  @ActivityMethod()
  async adMetricsPull(deploymentId: string) {
    return this._adsMetricsService.pull(deploymentId);
  }

  @ActivityMethod()
  async adLimitOrgs() {
    return this._adsLimitService.orgs();
  }

  @ActivityMethod()
  async adLimitCheck(orgId: string) {
    return this._adsLimitService.check(orgId);
  }

  @ActivityMethod()
  async adReconcile() {
    return this._adsLimitService.reconcile();
  }
}
