import {
  continueAsNew,
  proxyActivities,
  sleep,
  workflowInfo,
} from '@temporalio/workflow';
import { SalesTasksActivity } from '@gitroom/orchestrator/activities/sales.activity';

// A retried send sends nothing twice: the send claims the message
// (APPROVED -> SENDING) before the SMTP call, and a second claim gets 0 rows
const { dueSalesMessages, sendSalesMessage, pollSalesReplies } =
  proxyActivities<SalesTasksActivity>({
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

// One per mailbox, started on connect. The waits between sends and between
// reply polls come from dueSalesMessages (the service owns the times); an
// activity that fails is skipped for this tick and never ends the loop.
// It returns once the mailbox is removed
export async function salesMailboxWorkflow({
  mailboxId,
}: {
  mailboxId: string;
}) {
  let loops = 0;
  while (true) {
    const due = await dueSalesMessages({ mailboxId }).catch(() => null);
    if (due?.stop) {
      return;
    }

    for (const [i, messageId] of (due?.messageIds ?? []).entries()) {
      await sendSalesMessage({ messageId }).catch(() => undefined);
      await sleep((due?.gapSeconds[i] ?? 0) * 1000);
    }

    await pollSalesReplies({ mailboxId }).catch(() => undefined);
    await sleep(due ? due.pollMinutes * 60_000 : FAILED_TICK_WAIT);

    // Keep the history small; the new run starts with a fresh tick
    if (++loops >= 200 || workflowInfo().historyLength > 2000) {
      return await continueAsNew<typeof salesMailboxWorkflow>({ mailboxId });
    }
  }
}
