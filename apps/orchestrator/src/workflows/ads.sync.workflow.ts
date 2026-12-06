import { proxyActivities, setHandler } from '@temporalio/workflow';
import { AdsActivity } from '@gitroom/orchestrator/activities/ads.activity';
import { adSyncAgainSignal } from '@gitroom/orchestrator/signals/ads.sync.signal';

// A platform that is slow, limits the calls or is still processing a video
// is tried again until it lands, for up to 6 hours: each attempt reads what
// the campaign wants then, so a Pause during an outage still reaches it. A
// refusal that needs a person is stored on the deployment and returned, not
// thrown, so it is never tried again
const { adSyncPlatform } = proxyActivities<AdsActivity>({
  startToCloseTimeout: '5 minutes',
  scheduleToCloseTimeout: '6 hours',
  taskQueue: 'main',
  // no maximumAttempts: unlimited, bounded by scheduleToCloseTimeout (this
  // SDK refuses 0 as a value)
  retry: {
    initialInterval: '10 seconds',
    backoffCoefficient: 2,
    maximumInterval: '10 minutes',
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

    // side by side, so the retries of one platform never hold back the
    // other; a deployment is FAILED after its last attempt
    await Promise.allSettled(
      platforms.map((platform) => adSyncPlatform(campaignId, platform))
    );

    // inside the loop, so a change that arrives while it runs is not lost
    try {
      await adSyncFinish(campaignId);
    } catch (err) {
      // the campaign stays APPROVED until a next pass finishes
    }
  }
}
