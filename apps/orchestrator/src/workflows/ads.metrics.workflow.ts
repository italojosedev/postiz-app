import {
  continueAsNew,
  proxyActivities,
  sleep,
  workflowInfo,
} from '@temporalio/workflow';
import { AdsActivity } from '@gitroom/orchestrator/activities/ads.activity';

// Reads, and a limit check whose writes are guarded and whose alerts are
// written once, so running them again is harmless
const { adMetricsTargets, adLimitOrgs, adLimitCheck } =
  proxyActivities<AdsActivity>({
    startToCloseTimeout: '1 minute',
    taskQueue: 'main',
    retry: {
      maximumAttempts: 3,
    },
  });

// Asking for a sync again is harmless: a running one only runs once more
const { adReconcile } = proxyActivities<AdsActivity>({
  startToCloseTimeout: '2 minutes',
  taskQueue: 'main',
  retry: {
    maximumAttempts: 3,
  },
});

// A platform that is slow or limits the calls is tried again a few times; a
// pull that still fails waits for the next hour, which reads the same days
const { adMetricsPull } = proxyActivities<AdsActivity>({
  startToCloseTimeout: '2 minutes',
  taskQueue: 'main',
  retry: {
    maximumAttempts: 3,
    initialInterval: '30 seconds',
    backoffCoefficient: 2,
  },
});

// Pulls side by side, a few at a time, so the platforms are not flooded
const PULLS_AT_ONCE = 5;

// One hour: every step is caught, so a failure never ends the loop
const hour = async () => {
  let ids: string[] = [];
  try {
    ids = await adMetricsTargets();
  } catch (err) {
    // nothing is pulled this hour
  }

  for (let start = 0; start < ids.length; start += PULLS_AT_ONCE) {
    // a deployment whose pull fails keeps its last numbers, the others
    // still land
    await Promise.allSettled(
      ids
        .slice(start, start + PULLS_AT_ONCE)
        .map((deploymentId) => adMetricsPull(deploymentId))
    );
  }

  // The limit is checked against what was just pulled; an organization whose
  // check fails is checked again next hour
  let orgs: string[] = [];
  try {
    orgs = await adLimitOrgs();
  } catch (err) {
    // no organization is checked this hour
  }
  await Promise.allSettled(orgs.map((orgId) => adLimitCheck(orgId)));

  // C2-9: after the check, so the syncs it asked for are not asked twice
  try {
    await adReconcile();
  } catch (err) {
    // asked again next hour
  }
};

// One run for the whole system (ads-metrics), started with the other
// infinite workflows
export async function adsMetricsWorkflow() {
  let loops = 0;
  await hour();
  while (true) {
    await sleep('1 hour');

    // Keep the history small, the new run pulls immediately so the hourly
    // cadence is kept
    if (++loops >= 24 || workflowInfo().historyLength > 1000) {
      return await continueAsNew<typeof adsMetricsWorkflow>();
    }

    await hour();
  }
}
