import { Injectable, Logger } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { Context } from '@temporalio/activity';
import { AdPlatform } from '@prisma/client';
import {
  AdDraftFailureReason,
  AdDraftLineKey,
  AdsDraftService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.draft.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { AdsMetricsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.service';
import { AdsLimitService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.limit.service';
import { AdsRoasService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.roas.service';
import { AdsAlertsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.alerts.service';
import { AdsProposalService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.service';
import { AdProposalFailReason } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.repository';

// The agent that drafts an ad campaign, one line per call, the sync of a
// started campaign with its platforms, one platform per call, the hourly
// pull of what they spent, one deployment per call, and the spending limit
// and the loss alert checked after it, one organization per call, and the
// alerts they wrote delivered last. A V2 proposal turns V1 off, one platform
// per call, then the agent reads V1 and writes V2, one copy per call, and
// the render worker cuts its video
@Injectable()
@Activity()
export class AdsActivity {
  private readonly _logger = new Logger(AdsActivity.name);

  constructor(
    private _adsDraftService: AdsDraftService,
    private _adsSyncService: AdsSyncService,
    private _adsMetricsService: AdsMetricsService,
    private _adsLimitService: AdsLimitService,
    private _adsRoasService: AdsRoasService,
    private _adsAlertsService: AdsAlertsService,
    private _adsProposalService: AdsProposalService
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

  @ActivityMethod()
  async adSalesOrgs() {
    return this._adsRoasService.orgs();
  }

  // C3-11: a check that fails is run again next hour
  @ActivityMethod()
  async adLosingMoneyCheck(orgId: string) {
    try {
      await this._adsRoasService.check(orgId);
    } catch (err) {
      this._logger.error(`Ad losing money check of ${orgId} failed: ${err}`);
    }
  }

  // C4-5: an alert that is not delivered now is delivered next hour
  @ActivityMethod()
  async adDeliverAlerts(): Promise<void> {
    try {
      await this._adsAlertsService.deliver();
    } catch (err) {
      this._logger.error(`Ad alert delivery failed: ${err}`);
    }
  }

  @ActivityMethod()
  async adProposalRun(proposalId: string) {
    return this._adsProposalService.run(proposalId);
  }

  // C5-4: throws a rate limit or an unknown error, so Temporal tries again;
  // each attempt is counted as a try of the step
  @ActivityMethod()
  async adProposalTurnOff(proposalId: string, runId: string, platform: string) {
    return this._adsProposalService.turnOff(
      proposalId,
      runId,
      platform as AdPlatform,
      Context.current().info.attempt
    );
  }

  @ActivityMethod()
  async adProposalHold(
    proposalId: string,
    runId: string,
    platform: string,
    reason: string,
    tries: number
  ) {
    return this._adsProposalService.hold(
      proposalId,
      runId,
      platform as AdPlatform,
      reason as AdProposalFailReason,
      tries
    );
  }

  @ActivityMethod()
  async adProposalOffDone(proposalId: string, runId: string) {
    return this._adsProposalService.offDone(proposalId, runId);
  }

  @ActivityMethod()
  async adProposalStop(
    proposalId: string,
    runId: string,
    step: number,
    reason: string
  ) {
    return this._adsProposalService.stop(
      proposalId,
      runId,
      step,
      reason as AdProposalFailReason
    );
  }

  // C5-5: never throws; a plan the model does not give stops the proposal
  @ActivityMethod()
  async adProposalRead(proposalId: string, runId: string) {
    return this._adsProposalService.read(proposalId, runId);
  }

  // C5-6: one copy of the plan per call, never throws
  @ActivityMethod()
  async adProposalCopy(proposalId: string, runId: string, index: number) {
    return this._adsProposalService.writeCopy(proposalId, runId, index);
  }

  // C5-8: the cut is asked of the render worker, then read until it arrives
  @ActivityMethod()
  async adProposalRequestCut(proposalId: string, runId: string) {
    return this._adsProposalService.requestCut(proposalId, runId);
  }

  @ActivityMethod()
  async adProposalCutState(proposalId: string, runId: string) {
    return this._adsProposalService.cutState(proposalId, runId);
  }

  @ActivityMethod()
  async adProposalLimits(proposalId: string, runId: string) {
    return this._adsProposalService.limits(proposalId, runId);
  }

  @ActivityMethod()
  async adProposalFinishRun(proposalId: string, runId: string) {
    return this._adsProposalService.finishRun(proposalId, runId);
  }
}
