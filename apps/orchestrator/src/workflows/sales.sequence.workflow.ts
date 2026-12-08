import {
  condition,
  continueAsNew,
  defineSignal,
  proxyActivities,
  setHandler,
} from '@temporalio/workflow';
import { SalesTasksActivity } from '@gitroom/orchestrator/activities/sales.activity';

// Sent when a message of the enrollment is approved, skipped or sent, or the
// enrollment stops: the next tick runs now instead of after the wait
const salesEnrollmentPoke = defineSignal('salesEnrollmentPoke');

// A retried tick starts no step twice: the outbox message is unique per
// (enrollment, step) and the enrollment moves on only from its position
const { advanceSalesEnrollment } = proxyActivities<SalesTasksActivity>({
  startToCloseTimeout: '5 minute',
  taskQueue: 'main',
  retry: {
    maximumAttempts: 3,
    backoffCoefficient: 2,
    initialInterval: '30 seconds',
  },
});

// Only when the tick itself failed, so there is no wait from the service
const FAILED_TICK_WAIT = '1 hour';

// One per enrollment, started on enroll. Every due time comes from
// advanceSalesEnrollment (the service owns the times); the workflow only
// waits for it or for a poke. It returns once the enrollment is done,
// stopped or erased
export async function salesSequenceWorkflow({
  enrollmentId,
}: {
  enrollmentId: string;
}) {
  let poked = false;
  setHandler(salesEnrollmentPoke, () => {
    poked = true;
  });

  for (let loops = 0; loops < 50; loops++) {
    // a poke during the tick is not lost: it ends the wait right after
    poked = false;
    const next = await advanceSalesEnrollment({ enrollmentId }).catch(
      () => null
    );
    if (next?.next === 'done') {
      return;
    }

    await condition(
      () => poked,
      next?.next === 'wait' ? next.ms : FAILED_TICK_WAIT
    );
  }

  // Keep the history small; the new run starts with a fresh tick
  return await continueAsNew<typeof salesSequenceWorkflow>({ enrollmentId });
}
