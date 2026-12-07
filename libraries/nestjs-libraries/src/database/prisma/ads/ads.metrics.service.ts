import { Injectable, Logger } from '@nestjs/common';
import { AdAccountStatus } from '@prisma/client';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AdsMetricsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.repository';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import {
  AdDeployedInterest,
  AdDeployedText,
  AdsAuthExpiredError,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

export type AdMetricsPullResult = 'pulled' | 'skipped' | 'expired';

// C2-1: each pull reads the last 3 days again, the platforms correct recent
// numbers; C2-10: an ended campaign is read for as long, so its last hours
// land too
const PULL_DAYS = 3;

const DAY = 24 * 60 * 60 * 1000;

// The hourly pull of what the platforms spent, one deployment per call
@Injectable()
export class AdsMetricsService {
  private readonly _logger = new Logger(AdsMetricsService.name);

  constructor(
    private _adsRepository: AdsRepository,
    private _adsMetricsRepository: AdsMetricsRepository,
    private _adsAccountsService: AdsAccountsService,
    private _adsProviderManager: AdsProviderManager
  ) {}

  // The deployments read this hour
  targets() {
    return this._adsRepository.metricsTargets(
      new Date(Date.now() - PULL_DAYS * DAY)
    );
  }

  // The hours a platform returns replace the stored ones. An expired account
  // is marked and answered; any other failure is thrown, so Temporal tries
  // again, and the deployment keeps its last numbers and pull time
  async pull(deploymentId: string): Promise<AdMetricsPullResult> {
    const deployment = await this._adsRepository.metricsDeployment(
      deploymentId
    );
    if (
      !deployment ||
      deployment.adAccount.deletedAt ||
      deployment.adAccount.status !== AdAccountStatus.CONNECTED
    ) {
      return 'skipped';
    }

    try {
      const account = await this._adsAccountsService.forSync(
        deployment.adAccountId
      );
      const hours = await this._adsProviderManager
        .get(deployment.platform)
        .insights({
          account,
          state: {
            nativeType: deployment.nativeType,
            externalIds: deployment.externalIds as Record<string, unknown>,
            texts: deployment.texts as unknown as AdDeployedText[],
            interests: deployment.interests as unknown as AdDeployedInterest[],
          },
          days: PULL_DAYS,
        });

      await this._adsMetricsRepository.saveHours(
        deployment.adCampaignId,
        deployment.adCampaign.organizationId,
        deployment.platform,
        hours
      );
      await this._adsMetricsRepository.pulled(deployment.id, new Date());

      return 'pulled';
    } catch (err) {
      if (err instanceof AdsAuthExpiredError) {
        this._logger.warn(
          `Ad metrics ${deploymentId} on ${deployment.platform}: the account expired`
        );
        await this._adsAccountsService.markExpired(deployment.adAccountId);

        return 'expired';
      }

      this._logger.warn(
        `Ad metrics ${deploymentId} on ${deployment.platform} failed: ${err}`
      );
      throw err;
    }
  }
}
