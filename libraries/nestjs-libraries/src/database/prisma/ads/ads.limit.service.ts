import { Injectable, Logger } from '@nestjs/common';
import { AdAlertKind } from '@prisma/client';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { AdLimitsDto } from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

export type AdLimitCheck = 'ok' | 'warned' | 'cut' | 'released';

// C2-4: measured spend arrives late, so an organization is turned off when
// two more hours at the budgets that run would reach its limit
const MARGIN_HOURS = 2;

// C2-9: a sync still waiting after this long is asked for again; an ended
// campaign is followed for as many days as its spend is pulled
const PENDING_FOR = 15 * 60 * 1000;
const ENDED_FOR = 3 * 24 * 60 * 60 * 1000;

// "2026-12", in the server time zone like the month of the limit
const monthOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

// The hard spending limit of an organization: checked every hour after the
// pull, it turns the running campaigns off before the limit and brings them
// back on the 1st or when the limit is raised. Alerts are stored here and
// delivered in C4
@Injectable()
export class AdsLimitService {
  private readonly _logger = new Logger(AdsLimitService.name);

  constructor(
    private _adsService: AdsService,
    private _adsRepository: AdsRepository,
    private _adsSyncService: AdsSyncService
  ) {}

  // The organizations checked this hour
  orgs() {
    return this._adsRepository.limitOrgs();
  }

  async check(orgId: string): Promise<AdLimitCheck> {
    const result = await this._limit(orgId);

    // C2-8: a platform that could not turn an off campaign off, once per cut
    for (const failed of await this._adsRepository.failedWhileOff(orgId)) {
      await this._adsRepository.saveAlert({
        organizationId: orgId,
        adCampaignId: failed.campaignId,
        kind: AdAlertKind.TURN_OFF_FAILED,
        key: `turn-off-failed:${
          failed.deploymentId
        }:${failed.offLimitAt.toISOString()}`,
        data: { platform: failed.platform },
      });
    }

    return result;
  }

  // C2-6: the OFF_LIMIT campaigns come back one by one, the oldest started
  // first, while each still fits; the others stay off. The limit is read
  // again for each one, so what another release brought back meanwhile
  // counts. The number back
  async release(orgId: string) {
    let released = 0;
    for (const campaign of await this._adsRepository.offLimit(orgId)) {
      const view = await this._adsService.limitView(orgId);
      if (!this._adsService.fits(view, campaign.dailyBudgetCents).fits) {
        continue;
      }
      if (!(await this._adsRepository.release(campaign.id))) {
        continue;
      }

      // a sync that cannot be asked for now is asked again by reconcile
      await this._adsSyncService.request(campaign.id);
      released++;
    }

    return released;
  }

  // A raised limit brings back what fits at once, and a lowered one cuts at
  // once instead of at the next hourly check
  async saveLimits(userId: string, body: AdLimitsDto) {
    await this._adsService.saveLimits(userId, body);
    for (const row of body.rows) {
      await this.release(row.organizationId);
      // the limits are saved: a check that fails is run again next hour
      try {
        await this.check(row.organizationId);
      } catch (err) {
        this._logger.error(
          `Ad limit check of ${row.organizationId} failed after a save: ${err}`
        );
      }
    }

    return this._adsService.limits(
      userId,
      body.rows.map(({ organizationId }) => organizationId)
    );
  }

  // C2-9: every hour, the syncs that failed to turn a campaign off or never
  // finished are asked for again
  async reconcile() {
    const now = Date.now();
    const ids = await this._adsRepository.toReconcile(
      new Date(now - PENDING_FOR),
      new Date(now - ENDED_FOR)
    );
    for (const id of ids) {
      await this._adsSyncService.request(id);
    }

    return ids.length;
  }

  private async _limit(orgId: string): Promise<AdLimitCheck> {
    const view = await this._adsService.limitView(orgId);
    if (view.limitCents === null) {
      return (await this.release(orgId)) ? 'released' : 'ok';
    }

    // C2-6: the first check of a new month finds campaigns cut last month
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const off = await this._adsRepository.offLimit(orgId);
    if (off.some(({ offLimitAt }) => offLimitAt && offLimitAt < monthStart)) {
      if (await this.release(orgId)) {
        return 'released';
      }
    }

    const month = monthOf(now);
    const reached = (campaigns: number) =>
      this._adsRepository.saveAlert({
        organizationId: orgId,
        kind: AdAlertKind.LIMIT_REACHED,
        key: `limit-reached:${orgId}:${month}:${view.limitCents}`,
        data: {
          limitCents: view.limitCents,
          spentCents: view.spentCents,
          campaigns,
        },
      });
    if (
      view.spentCents + (MARGIN_HOURS * view.activeDailyCents) / 24 >=
      view.limitCents
    ) {
      const ids = await this._adsRepository.cutForLimit(orgId, now);
      if (ids.length) {
        // before the syncs, so an attempt that stops after the cut still
        // has its alert
        await reached(ids.length);
        for (const id of ids) {
          // a sync that cannot be asked for now is asked again by reconcile
          await this._adsSyncService.request(id);
        }

        return 'cut';
      }
    }

    // a cut of this month without its alert (the attempt stopped in
    // between): the next check writes it, and no warning
    const cutThisMonth = off.filter(
      ({ offLimitAt }) => offLimitAt && offLimitAt >= monthStart
    ).length;
    if (!view.reached && cutThisMonth) {
      await reached(cutThisMonth);

      return 'cut';
    }

    // no warning once the limit was reached this month
    if (
      !view.reached &&
      view.spentCents * 100 >= view.limitCents * view.warnPercent
    ) {
      await this._adsRepository.saveAlert({
        organizationId: orgId,
        kind: AdAlertKind.LIMIT_WARNING,
        key: `limit-warning:${orgId}:${month}:${view.limitCents}`,
        data: {
          limitCents: view.limitCents,
          spentCents: view.spentCents,
          warnPercent: view.warnPercent,
          // C4-10: what the ACTIVE campaigns spend a day
          dailyCents: view.activeDailyCents,
        },
      });

      return 'warned';
    }

    return 'ok';
  }
}
