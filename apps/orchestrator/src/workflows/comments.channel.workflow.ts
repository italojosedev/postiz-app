import {
  continueAsNew,
  proxyActivities,
  sleep,
  workflowInfo,
} from '@temporalio/workflow';
import { CommentsActivity } from '@gitroom/orchestrator/activities/comments.activity';

// A retried reply sends nothing twice: the send claims the comment
// (-> REPLYING) before the network call, and a second claim gets 0 rows
const { pollComments, processComment } = proxyActivities<CommentsActivity>({
  startToCloseTimeout: '5 minute',
  taskQueue: 'main',
  retry: {
    maximumAttempts: 3,
    backoffCoefficient: 2,
    initialInterval: '30 seconds',
  },
});

// Only when the tick itself failed, so there is no wait from the service
const FAILED_TICK_WAIT = '1 minute';

// One per monitored channel, started when the monitor is switched on. The
// wait between polls comes from pollComments (the provider owns it); a
// comment that fails is skipped for this tick and never ends the loop. It
// returns once the monitor is gone, switched off or its channel deleted
export async function commentsChannelWorkflow({
  monitorId,
}: {
  monitorId: string;
}) {
  let loops = 0;
  while (true) {
    const tick = await pollComments({ monitorId }).catch(() => null);
    if (tick?.stop) {
      return;
    }

    for (const commentId of tick?.commentIds ?? []) {
      await processComment({ commentId }).catch(() => undefined);
    }

    await sleep(tick ? tick.waitMinutes * 60_000 : FAILED_TICK_WAIT);

    // Keep the history small; the new run starts with a fresh tick
    if (++loops >= 200 || workflowInfo().historyLength > 2000) {
      return await continueAsNew<typeof commentsChannelWorkflow>({ monitorId });
    }
  }
}
