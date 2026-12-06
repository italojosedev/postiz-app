import { proxyActivities, setHandler } from '@temporalio/workflow';
import { AdsActivity } from '@gitroom/orchestrator/activities/ads.activity';
import { adSyncAgainSignal } from '@gitroom/orchestrator/signals/ads.sync.signal';

// A platform that is slow or limits the calls is tried again; a refusal that
// needs a person is stored on the deployment and not thrown
const { adSyncPlatform } = proxyActivities<AdsActivity>({
  startToCloseTimeout: '5 minutes',
  taskQueue: 'main',
  retry: {
    maximumAttempts: 3,
    initialInterval: '10 seconds',
    backoffCoefficient: 2,
  },
});

// A read and a guarded status change, so running them again is harmless
const { adSyncPlatforms, adSyncFinish } = proxyActivities<AdsActivity>({
  startToCloseTimeout: '1 minute',
  taskQueue: 'main',
  retry: {
    maximumAttempts: 5,
    backoffCoefficient: 2,
    initialInterval: '5 seconds',
  },
});

// One run per campaign (ad_sync_<campaignId>): a change while it runs is a
// signal, so it syncs again after the pass in flight instead of next to it.
// Each pass reads the campaign and its platforms as they are then
export async function adSyncWorkflow({ campaignId }: { campaignId: string }) {
  let again = true;
  setHandler(adSyncAgainSignal, () => {
    again = true;
  });

  while (again) {
    again = false;

    let platforms: string[] = [];
    try {
      platforms = await adSyncPlatforms(campaignId);
    } catch (err) {
      // nothing to sync in this pass
    }

    for (const platform of platforms) {
      try {
        await adSyncPlatform(campaignId, platform);
      } catch (err) {
        // the deployment is FAILED after the last attempt; the other
        // platform still runs
      }
    }

    // inside the loop, so a change that arrives while it runs is not lost
    try {
      await adSyncFinish(campaignId);
    } catch (err) {
      // the campaign stays APPROVED until a next pass finishes
    }
  }
}
