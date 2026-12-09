import { condition, proxyActivities, setHandler } from '@temporalio/workflow';
import { AdsActivity } from '@gitroom/orchestrator/activities/ads.activity';
import {
  adProposalAgainSignal,
  adProposalCutSignal,
} from '@gitroom/orchestrator/signals/ads.proposal.signal';

// C5-4: a platform that limits the calls or does not answer is tried 3
// times; a refusal that needs a person is returned, not thrown. Each attempt
// reads the campaign, which is PAUSED, so it pushes PAUSED
const OFF_TRIES = 3;
const { adProposalTurnOff } = proxyActivities<AdsActivity>({
  startToCloseTimeout: '5 minutes',
  taskQueue: 'main',
  retry: {
    maximumAttempts: OFF_TRIES,
    initialInterval: '10 seconds',
    backoffCoefficient: 2,
  },
});

// A read, writes guarded on the run and alerts written once, so running them
// again is harmless
const {
  adProposalRun,
  adProposalHold,
  adProposalOffDone,
  adProposalStop,
  adProposalRequestCut,
  adProposalCutState,
  adProposalLimits,
  adProposalFinishRun,
  adDeliverAlerts,
} = proxyActivities<AdsActivity>({
  startToCloseTimeout: '1 minute',
  taskQueue: 'main',
  retry: {
    maximumAttempts: 3,
  },
});

// C5-5, C5-6: the agent asks the model twice at most in one call, and a
// call is not tried again: it stops the proposal itself when the model
// fails, and Try again starts a new run
const { adProposalRead, adProposalCopy } = proxyActivities<AdsActivity>({
  startToCloseTimeout: '3 minutes',
  taskQueue: 'main',
  retry: {
    maximumAttempts: 1,
  },
});

// C5-4: a platform that refuses is tried again every hour for 7 days
const HOLD_FOR = 7 * 24 * 60 * 60 * 1000;

// C5-8: a cut is tried twice. A try waits for the render worker's answer,
// read every minute (or at once on its signal) for 15 minutes
const CUT_TRIES = 2;
const CUT_POLLS = 15;

// One run per proposal (ad_proposal_<proposalId>); a new run of the same
// proposal ends the one before. from is the 1-based step to start at: 1 for
// a new proposal, the step that failed for Try again; runId is the run the
// proposal was given for this workflow. Every step reads the proposal first
// and changes nothing once it was cancelled or run again
export async function adProposalWorkflow({
  proposalId,
  from,
  runId,
}: {
  proposalId: string;
  from: number;
  runId: string;
}) {
  let again = false;
  setHandler(adProposalAgainSignal, () => {
    again = true;
  });
  let answered = false;
  setHandler(adProposalCutSignal, () => {
    answered = true;
  });

  // the 1-based step being done: a run that fails stops the proposal there
  let current = from;
  try {
    const run = await adProposalRun(proposalId);
    // not WORKING, or another run (Try again, Rewrite) took over
    if (run?.runId !== runId) {
      return;
    }
    const { steps } = run;
    const start = Math.max(from, run.from);
    current = start;
    const at = (key: string) => steps.findIndex((step) => step.key === key) + 1;
    const stepOf = (platform: string) =>
      steps.findIndex(
        (step) => step.key === 'OFF' && step.platform === platform
      ) + 1;

    // The platforms that still refuse, side by side so the retries of one
    // never hold back the other; null once the proposal is not this run's
    const turnOff = async (platforms: string[]) => {
      const results = await Promise.all(
        platforms.map(async (platform) => {
          let tries = 1;
          try {
            const result = await adProposalTurnOff(proposalId, runId, platform);
            if (result !== 'failed') {
              return result;
            }
          } catch (err) {
            // the last of its attempts threw
            tries = OFF_TRIES;
          }

          return (await adProposalHold(
            proposalId,
            runId,
            platform,
            'ERROR',
            tries
          )) === 'done'
            ? 'failed'
            : 'stopped';
        })
      );
      if (results.includes('stopped')) {
        return null;
      }

      const refused = platforms.filter(
        (_, index) => results[index] === 'failed'
      );
      if (refused.length) {
        // C5-11: the admins hear about it within the minute
        await adDeliverAlerts();
      }

      return refused;
    };

    // every platform not off yet, wherever the run starts: V1 must be off
    // everywhere before the agent reads its results
    const offs = steps.flatMap(({ key, platform, state }) =>
      key === 'OFF' && platform && state !== 'DONE' ? [platform] : []
    );
    if (offs.length) {
      // C5-4 ON_HOLD: the steps after the OFF wait until every platform is
      // off, tried again every hour or on Try again. What fails here is the
      // first platform not off yet
      current = stepOf(offs[0]);
      let refused = await turnOff(offs);
      const until = Date.now() + HOLD_FOR;
      while (refused?.length) {
        current = stepOf(refused[0]);
        if (Date.now() >= until) {
          // stopped for the reason it was held for
          await adProposalStop(proposalId, runId, current, 'ERROR');
          await adDeliverAlerts();
          return;
        }
        // a Try again pressed while the last round ran ends the wait at
        // once: it is reset only once the wait is over
        await condition(() => again, '1 hour');
        again = false;
        refused = await turnOff(refused);
      }
      if (!refused) {
        return;
      }
      // V1 is off everywhere: what fails next is the agent's
      current = Math.max(
        start,
        steps.findIndex(({ key }) => key !== 'OFF') + 1
      );
      if ((await adProposalOffDone(proposalId, runId)) !== 'done') {
        return;
      }
      await adDeliverAlerts();
    }

    // C5-5 to C5-9: the agent reads V1 and writes V2, from the step the run
    // starts at. A step that stopped the proposal (failed) wrote its alert;
    // one of another run or status (stopped) ends the run quietly
    const ended = async (result: string) => {
      if (result === 'failed') {
        await adDeliverAlerts();
      }
    };
    if (start <= at('READ')) {
      current = at('READ');
      const read = await adProposalRead(proposalId, runId);
      if (read !== 'done') {
        return ended(read);
      }
    }
    if (start <= at('COPIES')) {
      current = at('COPIES');
      // the copies of the plan READ stored, one per call
      const planned = await adProposalRun(proposalId);
      if (planned?.runId !== runId) {
        return;
      }
      for (let index = 0; index < planned.copies; index++) {
        const copy = await adProposalCopy(proposalId, runId, index);
        if (copy !== 'written' && copy !== 'kept') {
          return ended(copy);
        }
      }
    }
    // C5-8: the render worker cuts the video of the plan. A try fails at
    // once when the worker is offline, or when it cannot cut it or sends
    // nothing for 15 minutes. A failed try is tried once more (an offline
    // worker after an hour), then the proposal stops at CUT
    if (at('CUT') && start <= at('CUT')) {
      current = at('CUT');
      let failed: string | null = null;
      for (let tries = 0; tries < CUT_TRIES; tries++) {
        if (failed === 'WORKER_OFFLINE') {
          again = false;
          await condition(() => again, '1 hour');
        }
        const requested = await adProposalRequestCut(proposalId, runId);
        if (requested === 'stopped') {
          return;
        }
        if (requested === 'skipped') {
          failed = null;
          break;
        }
        if (requested === 'offline') {
          failed = 'WORKER_OFFLINE';
          continue;
        }

        let state = await adProposalCutState(proposalId, runId);
        for (let poll = 0; poll < CUT_POLLS && state === 'waiting'; poll++) {
          answered = false;
          await condition(() => answered, '1 minute');
          state = await adProposalCutState(proposalId, runId);
        }
        if (state === 'stopped') {
          return;
        }
        if (state === 'done') {
          failed = null;
          break;
        }
        failed = state === 'failed' ? 'WORKER_FAILED' : 'TIMEOUT';
      }
      if (failed) {
        await adProposalStop(proposalId, runId, current, failed);
        await adDeliverAlerts();
        return;
      }
    }
    if (at('LIMITS') && start <= at('LIMITS')) {
      current = at('LIMITS');
      if ((await adProposalLimits(proposalId, runId)) !== 'done') {
        return;
      }
    }
    // READY ends the last step
    current = steps.length;
    if ((await adProposalFinishRun(proposalId, runId)) === 'done') {
      await adDeliverAlerts();
    }
  } catch (err) {
    // a worker that went away, a step that timed out or a database error:
    // the run stops at the step it was doing, and the admins are told
    try {
      await adProposalStop(proposalId, runId, current, 'TIMEOUT');
      await adDeliverAlerts();
    } catch (stopErr) {
      // the proposal stays as it is; Cancel still works
    }
  }
}
