import {
  continueAsNew,
  proxyActivities,
  sleep,
  workflowInfo,
} from '@temporalio/workflow';
import { SalesTasksActivity } from '@gitroom/orchestrator/activities/sales.activity';

const { sweepSalesWinBack } = proxyActivities<SalesTasksActivity>({
  startToCloseTimeout: '10 minute',
  retry: {
    maximumAttempts: 3,
    backoffCoefficient: 1,
    initialInterval: '2 minutes',
  },
});

// A day whose sweep failed even after the retries is skipped, never the
// daily loop: the next day picks its deals up again
const sweep = () => sweepSalesWinBack({}).catch(() => undefined);

export async function salesWinBackSweepWorkflow() {
  let loops = 0;
  await sweep();
  while (true) {
    await sleep('1 day');

    // Keep the history small, the new run sweeps immediately so the daily cadence is kept
    if (++loops >= 30 || workflowInfo().historyLength > 1000) {
      return await continueAsNew<typeof salesWinBackSweepWorkflow>();
    }

    await sweep();
  }
}
