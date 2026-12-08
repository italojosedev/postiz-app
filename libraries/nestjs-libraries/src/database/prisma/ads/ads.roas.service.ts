import { Injectable } from '@nestjs/common';
import { AdAlertKind, AdCampaignStatus } from '@prisma/client';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AdsMetricsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.repository';
import { AdsSalesRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sales.repository';
import { adRoas } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.service';
import { AdsProposalService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.service';
import { AdLosingMoneyChoice } from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

// C3-11: what the loss alert watches, and how long a choice silences it
const HOUR = 60 * 60 * 1000;
const WINDOW = 48 * HOUR;

export type AdLosingMoneyResult =
  | { ok: true }
  | { ok: false; reason: 'NO_ALERT' };

// The ROAS of the running Sales campaigns: checked every hour after the
// spending limit, it raises the LOSING_MONEY alert and records what a person
// chose about it. Alerts are delivered in C4
@Injectable()
export class AdsRoasService {
  constructor(
    private _adsService: AdsService,
    private _adsRepository: AdsRepository,
    private _adsMetricsRepository: AdsMetricsRepository,
    private _adsSalesRepository: AdsSalesRepository,
    private _adsProposalService: AdsProposalService
  ) {}

  // The organizations checked this hour
  orgs() {
    return this._adsRepository.salesOrgs();
  }

  // C3-11: every ACTIVE Sales campaign started 48 hours ago or more whose
  // revenue over the last 48 hours is below what it spent in them
  async check(orgId: string): Promise<{ alerted: string[] }> {
    const alerted: string[] = [];
    // C4-9: an open alert of a campaign no longer ACTIVE is closed, and all
    // of them once the source is disconnected (C3-15 stops the alert)
    const source = await this._adsSalesRepository.activeSource(orgId);
    for (const open of await this._adsRepository.openLosingMoney(orgId)) {
      if (!source || open.campaignStatus !== AdCampaignStatus.ACTIVE) {
        await this._adsRepository.closeAlert(open.id, 'OFF');
      }
    }
    if (!source) {
      return { alerted };
    }

    // 48 whole hours, like the ROAS chart: the hour still running is
    // counted next hour, so spend and revenue cover the same hours
    const to = new Date(Math.floor(Date.now() / HOUR) * HOUR);
    const from = new Date(to.getTime() - WINDOW);
    const campaigns = await this._adsRepository.salesCampaigns(orgId, from);
    if (!campaigns.length) {
      return { alerted };
    }

    const ids = campaigns.map(({ id }) => id);
    const spent = await this._adsMetricsRepository.campaignTotals(
      ids,
      from,
      to
    );
    const confirmed = await this._adsSalesRepository.confirmed(ids, from, to);
    const alerts = await this._adsRepository.losingMoneyAlerts(ids);
    for (const campaign of campaigns) {
      const spentCents = spent[campaign.id]?.spendCents ?? 0;
      const revenueCents = confirmed[campaign.id]?.revenueCents ?? 0;
      const losing = !!spentCents && revenueCents < spentCents;
      const data = {
        roas: adRoas(revenueCents, spentCents),
        spentCents,
        revenueCents,
        currency: campaign.organization.adsCurrency,
      };

      // C4-9: the alert waiting for a choice shows this window, or closes
      // once the campaign makes back what it spends
      const last = alerts[campaign.id];
      if (last && !last.choice) {
        if (losing) {
          await this._adsRepository.refreshAlert(last.id, data);
        } else {
          await this._adsRepository.closeAlert(last.id, 'RECOVERED');
        }
        continue;
      }

      // none while the last one was chosen or closed less than 48 hours ago
      if (last?.choiceAt && last.choiceAt > from) {
        continue;
      }
      if (!losing) {
        continue;
      }

      // the key says the hour, so a check run again writes nothing
      const saved = await this._adsRepository.saveAlert({
        organizationId: orgId,
        adCampaignId: campaign.id,
        kind: AdAlertKind.LOSING_MONEY,
        key: `losing-money:${campaign.id}:${to.toISOString().slice(0, 13)}`,
        data,
      });
      if (saved) {
        alerted.push(campaign.id);
      }
    }

    return { alerted };
  }

  // C3-12: the choice is recorded with the person and the time; "Turn off
  // only" is the Pause button. C5-3: "Turn off and propose V2" starts the
  // proposal after the choice, so two presses make one
  async choose(
    userId: string,
    campaignId: string,
    choice: AdLosingMoneyChoice
  ): Promise<AdLosingMoneyResult> {
    // not found unless the user administers its organization
    const view = await this._adsService.get(userId, campaignId);
    const alert = (await this._adsRepository.losingMoneyAlerts([campaignId]))[
      campaignId
    ];
    if (
      view.status !== AdCampaignStatus.ACTIVE ||
      !alert ||
      alert.choice ||
      !(await this._adsRepository.chooseAlert(alert.id, choice, userId))
    ) {
      return { ok: false, reason: 'NO_ALERT' };
    }

    if (choice === 'TURN_OFF') {
      await this._adsService.pause(userId, campaignId);
    }
    if (choice === 'V2') {
      await this._adsProposalService.start(userId, campaignId);
    }

    return { ok: true };
  }
}
