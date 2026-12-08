import {
  continueAsNew,
  patched,
  proxyActivities,
  sleep,
  workflowInfo,
} from '@temporalio/workflow';
import { AdsActivity } from '@gitroom/orchestrator/activities/ads.activity';

// Reads, a limit check whose writes are guarded and whose alerts are
// written once, the C3-11 loss check whose alerts are written once, and the
// C4-5 delivery that claims each alert before sending it, so running them
// again is harmless
const {
  adMetricsTargets,
  adLimitOrgs,
  adLimitCheck,
  adSalesOrgs,
  adLosingMoneyCheck,
  adDeliverAlerts,
} = proxyActivities<AdsActivity>({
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

// One attempt: the limit check waits for every pull, so retries of a
// platform that keeps failing would delay the check of every organization.
// A pull that fails waits for the next hour, which reads the same 3 days
// (C2-1), so nothing is lost
const { adMetricsPull } = proxyActivities<AdsActivity>({
  startToCloseTimeout: '2 minutes',
  taskQueue: 'main',
  retry: {
    maximumAttempts: 1,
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

  // C3-11: the ROAS of the Sales campaigns, against what was just pulled.
  // Patched, so the runs already going replay their history
  if (patched('ads-losing-money')) {
    let sales: string[] = [];
    try {
      sales = await adSalesOrgs();
    } catch (err) {
      // checked next hour
    }
    await Promise.allSettled(sales.map((orgId) => adLosingMoneyCheck(orgId)));
  }

  // C4-5: the alerts the checks above wrote reach the app and Telegram.
  // Patched like the loss check
  if (patched('ads-alert-delivery')) {
    try {
      await adDeliverAlerts();
    } catch (err) {
      // delivered next hour
    }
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
