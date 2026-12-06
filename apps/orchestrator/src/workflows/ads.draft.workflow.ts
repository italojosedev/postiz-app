import { proxyActivities } from '@temporalio/workflow';
import { AdsActivity } from '@gitroom/orchestrator/activities/ads.activity';
import { AD_DRAFT_LINES } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.draft.lines';

// A line's agent call gives up after a minute; the 3 minutes cover that call
// plus its reads and writes. It is never retried: a line that fails is shown
// to the person, who decides to try again
const { adDraftStart, adDraftLine } = proxyActivities<AdsActivity>({
  startToCloseTimeout: '3 minutes',
  taskQueue: 'main',
  retry: {
    maximumAttempts: 1,
  },
});

// Finishing and failing are guarded status changes, so running one again is
// harmless, and giving up on one would leave the campaign DRAFTING
const { adDraftFinish, adDraftFail } = proxyActivities<AdsActivity>({
  startToCloseTimeout: '1 minute',
  taskQueue: 'main',
  retry: {
    maximumAttempts: 5,
    backoffCoefficient: 2,
    initialInterval: '5 seconds',
  },
});

// from is the 1-based line to start at: 1 for a new draft and Draft again,
// the line that failed for Try again. A stopped or failed step ends the run:
// the campaign is already a DRAFT
export async function adDraftWorkflow({
  campaignId,
  from,
}: {
  campaignId: string;
  from: number;
}) {
  let key = AD_DRAFT_LINES[0];

  try {
    if (from === 1 && (await adDraftStart(campaignId)) !== 'started') {
      return;
    }

    for (key of AD_DRAFT_LINES.slice(from - 1)) {
      const step = await adDraftLine(campaignId, key);
      if (step === 'stopped' || step === 'failed') {
        return;
      }
    }

    await adDraftFinish(campaignId);
  } catch (err) {
    // a timeout, a worker that went away or a database error: the line that
    // was being written is the one that failed
    await adDraftFail(campaignId, key, 'TIMEOUT');
  }
}
