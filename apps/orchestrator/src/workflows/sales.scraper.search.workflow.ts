import {
  ActivityFailure,
  ApplicationFailure,
  CancellationScope,
  proxyActivities,
  sleep,
} from '@temporalio/workflow';
import { SalesTasksActivity } from '@gitroom/orchestrator/activities/sales.activity';

const {
  startScraperSearch,
  checkScraperSearch,
  collectScraperSearch,
  enrichProspect,
  finishProspectSearch,
  failProspectSearch,
} = proxyActivities<SalesTasksActivity>({
  startToCloseTimeout: '2 minute',
  taskQueue: 'main',
  retry: {
    maximumAttempts: 3,
    backoffCoefficient: 2,
    initialInterval: '10 seconds',
  },
});

const ENRICH_AT_ONCE = 5;
// 40 checks 30 seconds apart: the scraper job itself stops after 10 minutes
const MAX_CHECKS = 40;

// Same as salesProspectSearchWorkflow: only a "prospect_search_stop" was
// written for the customer, anything else is shown as "The search failed"
const reason = (err: any) => {
  const cause = err instanceof ActivityFailure ? err.cause : err;
  return {
    reason: cause?.message || 'The search failed',
    customer:
      cause instanceof ApplicationFailure &&
      cause.type === 'prospect_search_stop',
  };
};

export async function salesScraperSearchWorkflow({
  searchId,
}: {
  searchId: string;
}) {
  try {
    await startScraperSearch({ searchId });

    let done = false;
    for (let check = 0; check < MAX_CHECKS && !done; check++) {
      done = (await checkScraperSearch({ searchId })).status === 'done';
      if (!done) {
        await sleep('30 seconds');
      }
    }

    if (!done) {
      throw ApplicationFailure.nonRetryable(
        'The scraper did not finish',
        'prospect_search_stop'
      );
    }

    const { candidateIds } = await collectScraperSearch({ searchId });

    for (let i = 0; i < candidateIds.length; i += ENRICH_AT_ONCE) {
      await Promise.all(
        candidateIds.slice(i, i + ENRICH_AT_ONCE).map((candidateId) =>
          enrichProspect({ candidateId }).catch((err) => {
            if (reason(err).customer) {
              throw err;
            }
          })
        )
      );
    }

    await finishProspectSearch({ searchId });
  } catch (err: any) {
    // a cancelled search is still closed, so the page stops polling
    await CancellationScope.nonCancellable(() =>
      failProspectSearch({ searchId, ...reason(err) })
    );
  }
}
