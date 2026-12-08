import {
  ActivityFailure,
  CancellationScope,
  continueAsNew,
  proxyActivities,
} from '@temporalio/workflow';
import { SalesTasksActivity } from '@gitroom/orchestrator/activities/sales.activity';

// A retried batch erases nothing twice: each one re-reads what is left
const { eraseSalesBatch, finishSalesErasure, failSalesErasure } =
  proxyActivities<SalesTasksActivity>({
    startToCloseTimeout: '5 minute',
    taskQueue: 'main',
    retry: {
      maximumAttempts: 3,
      backoffCoefficient: 2,
      initialInterval: '30 seconds',
    },
  });

const MAX_LOOPS = 500;

// The workflow only sees the activity failure wrapper; the reason is its
// cause. failSalesErasure logs it and never shows it
const reason = (err: any) => {
  const cause = err instanceof ActivityFailure ? err.cause : err;
  return cause?.message || 'The erasure failed';
};

// One per erasure of the soft-deleted rows or of all the sales data
export async function salesPrivacyEraseWorkflow({
  erasureId,
}: {
  erasureId: string;
}) {
  try {
    for (let loops = 0; loops < MAX_LOOPS; loops++) {
      const { done } = await eraseSalesBatch({ erasureId });
      if (done) {
        await finishSalesErasure({ erasureId });
        return;
      }
    }
  } catch (err: any) {
    // a cancelled erasure is still closed, so another one can start
    await CancellationScope.nonCancellable(() =>
      failSalesErasure({ erasureId, reason: reason(err) })
    );
    return;
  }

  // Keep the history small; the new run goes on from what is left
  return await continueAsNew<typeof salesPrivacyEraseWorkflow>({ erasureId });
}
