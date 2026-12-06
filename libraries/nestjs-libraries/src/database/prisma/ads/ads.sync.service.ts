import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { TemporalService } from 'nestjs-temporal-core';
import {
  TypedSearchAttributes,
  WorkflowNotFoundError,
} from '@temporalio/common';
import {
  AdAccountStatus,
  AdCampaignStatus,
  AdPlatform,
  AdSyncStatus,
  Prisma,
} from '@prisma/client';
import {
  AD_SPENDING_STATUSES,
  AdAudience,
  AdSyncCampaign,
  AdsRepository,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import {
  AdDeployedInterest,
  AdDeployedText,
  AdSyncErrorReason,
  AdWantedStatus,
  AdsAuthExpiredError,
  AdsSyncError,
  AdsSyncInput,
  AdsSyncState,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';
import { organizationId } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';
import { AD_AGE_MAX } from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

export type AdSyncResult = 'synced' | 'failed' | 'expired' | 'skipped';

// An audience without an age runs for adults: ads to minors are restricted
const SYNC_AGE_MIN = 18;

// Temporal tries these again; any other refusal needs a person
const RETRIED: AdSyncErrorReason[] = ['RATE_LIMITED', 'ERROR'];

type AdSyncDeployment = AdSyncCampaign['deployments'][number];

const workflowIdOf = (campaignId: string) => `ad_sync_${campaignId}`;

// A deployment runs on its platform only through an account that is still
// connected
const reachable = ({ adAccount }: AdSyncDeployment) =>
  !adAccount.deletedAt && adAccount.status === AdAccountStatus.CONNECTED;

// C1-8: the daily budget split equally across the platforms that run, the
// remainder cents to the first platform in AdPlatform order
export const budgetShares = (dailyCents: number, platforms: AdPlatform[]) => {
  const ordered = Object.values(AdPlatform).filter((platform) =>
    platforms.includes(platform)
  );
  const share = Math.floor(dailyCents / ordered.length);
  const remainder = dailyCents - share * ordered.length;

  return Object.fromEntries(
    ordered.map((platform, index) => [
      platform,
      share + (index === 0 ? remainder : 0),
    ])
  ) as Partial<Record<AdPlatform, number>>;
};

const stateData = (state: AdsSyncState) => ({
  nativeType: state.nativeType,
  externalIds: state.externalIds as Prisma.InputJsonValue,
  texts: state.texts as unknown as Prisma.InputJsonValue,
  interests: state.interests as unknown as Prisma.InputJsonValue,
});

// Every change of a started campaign reaches its platforms through
// adSyncWorkflow, one run at a time per campaign
@Injectable()
export class AdsSyncService {
  private readonly _logger = new Logger(AdsSyncService.name);

  constructor(
    private _adsRepository: AdsRepository,
    private _adsAccountsService: AdsAccountsService,
    private _adsProviderManager: AdsProviderManager,
    private _temporalService: TemporalService
  ) {}

  // A running workflow is told to sync again once it is done, so two passes
  // never overlap; otherwise a new one starts. A campaign that was never
  // started has nothing to sync. Never throws: the status change that asked
  // is already written
  async request(campaignId: string) {
    try {
      const campaign = await this._adsRepository.deploymentPlatforms(
        campaignId
      );
      if (!campaign?.deployments.length) {
        return;
      }

      const client = this._temporalService.client.getRawClient();
      if (!client) {
        throw new Error('Temporal is not available.');
      }

      await client.workflow.signalWithStart('adSyncWorkflow', {
        workflowId: workflowIdOf(campaignId),
        taskQueue: 'main',
        signal: 'adSyncAgain',
        signalArgs: [],
        workflowIdConflictPolicy: 'USE_EXISTING',
        args: [{ campaignId }],
        typedSearchAttributes: new TypedSearchAttributes([
          { key: organizationId, value: campaign.organizationId },
        ]),
      });
    } catch (err) {
      this._logger.error(`Ad sync ${campaignId} could not start: ${err}`);
    }
  }

  // The platforms a pass of the workflow syncs, read again for each pass
  async platforms(campaignId: string) {
    const campaign = await this._adsRepository.deploymentPlatforms(campaignId);

    return (campaign?.deployments ?? []).map(({ platform }) => platform);
  }

  // The platform made like the campaign: a refusal that needs a person is
  // stored and answered; a rate limit or an unknown error is stored and
  // thrown, so Temporal tries again
  async syncPlatform(
    campaignId: string,
    platform: AdPlatform
  ): Promise<AdSyncResult> {
    const campaign = await this._adsRepository.syncCampaign(campaignId);
    const deployment = campaign?.deployments.find(
      (row) => row.platform === platform
    );
    if (!campaign || !deployment || !reachable(deployment)) {
      return 'skipped';
    }

    try {
      await this._push(campaign, deployment, this._wanted(campaign));

      return 'synced';
    } catch (err) {
      if (err instanceof AdsAuthExpiredError) {
        await this._adsAccountsService.markExpired(deployment.adAccountId);
        await this._failed(campaignId, deployment, 'ACCOUNT_EXPIRED');

        return 'expired';
      }

      const reason = err instanceof AdsSyncError ? err.reason : 'ERROR';
      await this._failed(campaignId, deployment, reason);
      if (RETRIED.includes(reason)) {
        throw err;
      }

      return 'failed';
    }
  }

  // C1-11: a Started campaign turns ACTIVE once a platform runs it, never
  // while it runs nowhere
  async finish(campaignId: string) {
    const campaign = await this._adsRepository.syncCampaign(campaignId);
    if (
      campaign?.status === AdCampaignStatus.APPROVED &&
      campaign.deployments.some(
        (deployment) =>
          deployment.syncStatus === AdSyncStatus.SYNCED && reachable(deployment)
      )
    ) {
      await this._adsRepository.transition(
        campaignId,
        [AdCampaignStatus.APPROVED],
        { status: AdCampaignStatus.ACTIVE }
      );
    }
  }

  // Before an account goes, every campaign on it is turned off there, now.
  // Nothing is paused while a sync of one of them runs, so the two never
  // overlap. A platform that refuses keeps the account; a campaign that ran
  // only there is PAUSED, and its other platforms follow
  async pauseAccount(accountId: string) {
    const rows = await this._adsRepository.accountDeployments(accountId);
    for (const { adCampaign } of rows) {
      await this._assertIdle(adCampaign.id, adCampaign.name);
    }

    for (const { platform, adCampaign } of rows) {
      const campaign = await this._adsRepository.syncCampaign(adCampaign.id);
      const deployment = campaign?.deployments.find(
        (row) => row.platform === platform
      );
      // nothing was created there, so there is nothing to turn off
      if (
        !campaign ||
        !deployment ||
        !Object.keys(deployment.externalIds as object).length
      ) {
        continue;
      }

      try {
        await this._push(campaign, deployment, 'PAUSED');
      } catch (err) {
        this._logger.warn(
          `Ad account ${accountId} could not pause campaign ${campaign.id}: ${err}`
        );
        const name = this._adsProviderManager.get(platform).name;
        if (err instanceof AdsAuthExpiredError) {
          throw new ConflictException(
            `${name} access expired, so Postiz cannot turn off ${campaign.name} there. Reconnect the account first, then disconnect it.`
          );
        }
        const reason =
          err instanceof AdsSyncError
            ? err.message
            : 'the platform did not answer';
        throw new ConflictException(
          `Could not turn off ${campaign.name} on ${name}: ${reason}. Try again.`
        );
      }
    }

    const running = rows.filter(({ adCampaign }) =>
      AD_SPENDING_STATUSES.includes(adCampaign.status)
    );
    const elsewhere = await this._adsRepository.syncedElsewhere(
      running.map(({ adCampaign }) => adCampaign.id),
      accountId
    );
    for (const { adCampaign } of running) {
      if (elsewhere.has(adCampaign.id)) {
        continue;
      }
      if (
        await this._adsRepository.transition(
          adCampaign.id,
          AD_SPENDING_STATUSES,
          { status: AdCampaignStatus.PAUSED }
        )
      ) {
        await this.request(adCampaign.id);
      }
    }

    return true;
  }

  // Ruling P-1: the campaigns go off first, then the account goes
  async disconnect(userId: string, id: string) {
    await this._adsAccountsService.owned(userId, id);
    await this.pauseAccount(id);

    return this._adsAccountsService.disconnect(userId, id);
  }

  // A sync in flight could turn on what the inline pause turns off. A
  // workflow that never ran or is done is fine; one that cannot be asked
  // about is not
  private async _assertIdle(campaignId: string, campaignName: string) {
    let status: string;
    try {
      const workflow = await this._temporalService.client.getWorkflowHandle(
        workflowIdOf(campaignId)
      );
      status = (await workflow.describe()).status.name;
    } catch (err) {
      if (err instanceof WorkflowNotFoundError) {
        return;
      }
      this._logger.warn(
        `Ad sync ${campaignId} could not be checked before a disconnect: ${err}`
      );
      throw new ConflictException(
        `Postiz could not check the sync of ${campaignName}, try again in a minute.`
      );
    }

    if (status === 'RUNNING') {
      throw new ConflictException(
        `A sync is running for ${campaignName}, try again in a minute.`
      );
    }
  }

  private _wanted(campaign: AdSyncCampaign): AdWantedStatus {
    return !campaign.deletedAt && AD_SPENDING_STATUSES.includes(campaign.status)
      ? 'ACTIVE'
      : 'PAUSED';
  }

  // One sync of one platform: what the platform creates is saved as it goes,
  // the deployment is SYNCED when it is done. Errors are the caller's
  private async _push(
    campaign: AdSyncCampaign,
    deployment: AdSyncDeployment,
    wanted: AdWantedStatus
  ) {
    const account = await this._adsAccountsService.forSync(
      deployment.adAccountId
    );
    const audience = campaign.audience as unknown as AdAudience;
    const dailyBudgetCents = budgetShares(
      campaign.dailyBudgetCents,
      campaign.deployments.map(({ platform }) => platform)
    )[deployment.platform]!;

    const input: AdsSyncInput = {
      account,
      campaign: {
        name: campaign.name,
        objective: campaign.objective!,
        trackingKey: campaign.trackingKey,
        landingUrl: campaign.landingUrl,
        ageMin: audience.ageMin ?? SYNC_AGE_MIN,
        ageMax: audience.ageMax ?? AD_AGE_MAX,
        interests: audience.interests.map(({ label }) => label),
        wanted,
      },
      dailyBudgetCents,
      currency: campaign.organization.adsCurrency,
      variants: this._variants(campaign),
      state: {
        nativeType: deployment.nativeType,
        externalIds: deployment.externalIds as Record<string, unknown>,
        texts: deployment.texts as unknown as AdDeployedText[],
        interests: deployment.interests as unknown as AdDeployedInterest[],
      },
      save: async (state) => {
        await this._adsRepository.updateDeployment(
          deployment.id,
          stateData(state)
        );
      },
    };

    const state = await this._adsProviderManager
      .get(deployment.platform)
      .sync(input);
    await this._adsRepository.updateDeployment(deployment.id, {
      ...stateData(state),
      dailyBudgetCents,
      syncStatus: AdSyncStatus.SYNCED,
      syncError: null,
      syncedAt: new Date(),
    });
  }

  // The variants that run: the ones of an enabled copy and an enabled asset
  // that both ran through an approval
  private _variants(campaign: AdSyncCampaign): AdsSyncInput['variants'] {
    return campaign.variants.flatMap(({ code, copyId, assetId }) => {
      const copy = campaign.copies.find(
        ({ id, enabled, pending }) => id === copyId && enabled && !pending
      );
      const asset = campaign.assets.find(
        ({ id, enabled, pending }) => id === assetId && enabled && !pending
      );

      return copy && asset
        ? [
            {
              code,
              copyName: copy.name,
              copyText: copy.text,
              asset: {
                kind: asset.kind,
                url: asset.media.path,
                name: asset.media.name,
              },
            },
          ]
        : [];
    });
  }

  private async _failed(
    campaignId: string,
    deployment: AdSyncDeployment,
    reason: AdSyncErrorReason
  ) {
    this._logger.warn(
      `Ad sync ${campaignId} on ${deployment.platform} failed: ${reason}`
    );
    await this._adsRepository.updateDeployment(deployment.id, {
      syncStatus: AdSyncStatus.FAILED,
      syncError: reason,
    });
  }
}
