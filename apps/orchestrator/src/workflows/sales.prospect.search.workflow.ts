import {
  ActivityFailure,
  ApplicationFailure,
  CancellationScope,
  proxyActivities,
} from '@temporalio/workflow';
import { SalesTasksActivity } from '@gitroom/orchestrator/activities/sales.activity';

// A reason that can't change (the source refused, the monthly limit is
// reached) is thrown as non retryable and skips the retries
const {
  searchProspects,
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

// The workflow only sees the activity failure wrapper; the reason is its
// cause. Only a "prospect_search_stop" was written for the customer, anything
// else (a database error, a timeout) is logged and shown as "The search
// failed". failProspectSearch truncates it with truncateForTemporal, which the
// workflow can't import (its module pulls sharp and fs into the sandbox)
const reason = (err: any) => {
  const cause = err instanceof ActivityFailure ? err.cause : err;
  return {
    reason: cause?.message || 'The search failed',
    customer:
      cause instanceof ApplicationFailure &&
      cause.type === 'prospect_search_stop',
  };
};

export async function salesProspectSearchWorkflow({
  searchId,
}: {
  searchId: string;
}) {
  try {
    const { candidateIds } = await searchProspects({ searchId });

    // A candidate that could not be enriched keeps what the search found and
    // no Fit; the other candidates and the search go on. A stop (the source
    // refused the key, the monthly limit) ends the whole search with its reason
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
