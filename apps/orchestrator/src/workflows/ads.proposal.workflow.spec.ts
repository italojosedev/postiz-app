import { beforeEach, describe, expect, it, vi } from 'vitest';

// No Temporal: the workflow runs as a plain function against stub
// activities, so what it does on a failure can be checked
const activities = vi.hoisted(() => ({
  adProposalRun: vi.fn(),
  adProposalTurnOff: vi.fn(),
  adProposalHold: vi.fn(),
  adProposalOffDone: vi.fn(),
  adProposalStop: vi.fn(),
  adProposalRead: vi.fn(),
  adProposalCopy: vi.fn(),
  adProposalRequestCut: vi.fn(),
  adProposalCutState: vi.fn(),
  adProposalLimits: vi.fn(),
  adProposalFinishRun: vi.fn(),
  adDeliverAlerts: vi.fn(),
}));
vi.mock('@temporalio/workflow', () => ({
  proxyActivities: () => activities,
  condition: vi.fn(async () => true),
  setHandler: vi.fn(),
  defineSignal: vi.fn((name: string) => name),
}));

import { condition, setHandler } from '@temporalio/workflow';
import { adProposalWorkflow } from '@gitroom/orchestrator/workflows/ads.proposal.workflow';

const step = (key: string, platform: string | null, state = 'NEXT') => ({
  key,
  platform,
  state,
});

// A new proposal on Meta and Google Ads, as adProposalRun reads it
const fresh = (from = 1) => ({
  runId: 'run-1',
  from,
  copies: 2,
  steps: [
    step('OFF', 'META'),
    step('OFF', 'GOOGLE_ADS'),
    step('READ', null),
    step('COPIES', null),
    step('CUT', null),
    step('LIMITS', null),
  ],
});

describe('adProposalWorkflow', () => {
  beforeEach(() => {
    for (const activity of Object.values(activities)) {
      activity.mockReset();
    }
    vi.mocked(condition).mockClear();
    activities.adProposalRun.mockResolvedValue(fresh());
    activities.adProposalTurnOff.mockResolvedValue('done');
    activities.adProposalOffDone.mockResolvedValue('done');
    activities.adProposalRead.mockResolvedValue('done');
    activities.adProposalCopy.mockResolvedValue('written');
    activities.adProposalRequestCut.mockResolvedValue('skipped');
    activities.adProposalCutState.mockResolvedValue('done');
    activities.adProposalLimits.mockResolvedValue('done');
    activities.adProposalFinishRun.mockResolvedValue('done');
    activities.adProposalStop.mockResolvedValue('done');
  });

  it('runs every step of a new proposal in order', async () => {
    await adProposalWorkflow({ proposalId: 'p', from: 1, runId: 'run-1' });

    expect(activities.adProposalTurnOff).toHaveBeenCalledTimes(2);
    expect(activities.adProposalRead).toHaveBeenCalledWith('p', 'run-1');
    expect(activities.adProposalCopy.mock.calls).toEqual([
      ['p', 'run-1', 0],
      ['p', 'run-1', 1],
    ]);
    expect(activities.adProposalLimits).toHaveBeenCalledWith('p', 'run-1');
    expect(activities.adProposalFinishRun).toHaveBeenCalledWith('p', 'run-1');
    expect(activities.adProposalStop).not.toHaveBeenCalled();
  });

  it('a copy that times out stops the proposal at COPIES, not at an OFF step', async () => {
    activities.adProposalCopy.mockRejectedValue(new Error('timed out'));

    await adProposalWorkflow({ proposalId: 'p', from: 1, runId: 'run-1' });

    expect(activities.adProposalStop).toHaveBeenCalledTimes(1);
    expect(activities.adProposalStop).toHaveBeenCalledWith(
      'p',
      'run-1',
      4,
      'TIMEOUT'
    );
    expect(activities.adDeliverAlerts).toHaveBeenCalled();
    expect(activities.adProposalLimits).not.toHaveBeenCalled();
  });

  it('a failure stops the proposal at the step being done', async () => {
    // READ
    activities.adProposalRead.mockRejectedValueOnce(new Error('worker lost'));
    await adProposalWorkflow({ proposalId: 'p', from: 1, runId: 'run-1' });
    expect(activities.adProposalStop).toHaveBeenLastCalledWith(
      'p',
      'run-1',
      3,
      'TIMEOUT'
    );

    // after every OFF, before the agent: not an OFF step
    activities.adProposalOffDone.mockRejectedValueOnce(new Error('db'));
    await adProposalWorkflow({ proposalId: 'p', from: 1, runId: 'run-1' });
    expect(activities.adProposalStop).toHaveBeenLastCalledWith(
      'p',
      'run-1',
      3,
      'TIMEOUT'
    );

    // LIMITS, and READY at the last step
    activities.adProposalLimits.mockRejectedValueOnce(new Error('db'));
    await adProposalWorkflow({ proposalId: 'p', from: 1, runId: 'run-1' });
    expect(activities.adProposalStop).toHaveBeenLastCalledWith(
      'p',
      'run-1',
      6,
      'TIMEOUT'
    );
    activities.adProposalFinishRun.mockRejectedValueOnce(new Error('db'));
    await adProposalWorkflow({ proposalId: 'p', from: 1, runId: 'run-1' });
    expect(activities.adProposalStop).toHaveBeenLastCalledWith(
      'p',
      'run-1',
      6,
      'TIMEOUT'
    );
  });

  it('a turn-off that fails stops at the first platform not off yet', async () => {
    // Meta is already off: Google is the step being done
    activities.adProposalRun.mockResolvedValue({
      ...fresh(),
      from: 2,
      steps: [step('OFF', 'META', 'DONE'), ...fresh().steps.slice(1)],
    });
    activities.adProposalTurnOff.mockResolvedValue('failed');
    activities.adProposalHold.mockRejectedValue(new Error('db'));

    await adProposalWorkflow({ proposalId: 'p', from: 2, runId: 'run-1' });

    expect(activities.adProposalStop).toHaveBeenCalledWith(
      'p',
      'run-1',
      2,
      'TIMEOUT'
    );
  });

  it('a run that cannot be read stops at the step it was started for', async () => {
    activities.adProposalRun.mockRejectedValue(new Error('db'));

    await adProposalWorkflow({ proposalId: 'p', from: 4, runId: 'run-2' });

    expect(activities.adProposalStop).toHaveBeenCalledWith(
      'p',
      'run-2',
      4,
      'TIMEOUT'
    );
    expect(activities.adDeliverAlerts).toHaveBeenCalled();
  });

  it('a workflow of a run that was replaced does nothing', async () => {
    await adProposalWorkflow({ proposalId: 'p', from: 1, runId: 'run-0' });

    expect(activities.adProposalTurnOff).not.toHaveBeenCalled();
    expect(activities.adProposalStop).not.toHaveBeenCalled();
  });

  it('an offline worker stops the proposal after two tries', async () => {
    activities.adProposalRequestCut.mockResolvedValue('offline');

    await adProposalWorkflow({ proposalId: 'p', from: 1, runId: 'run-1' });

    // the second try comes an hour later
    expect(activities.adProposalRequestCut).toHaveBeenCalledTimes(2);
    expect(condition).toHaveBeenCalledWith(expect.any(Function), '1 hour');
    expect(activities.adProposalCutState).not.toHaveBeenCalled();
    expect(activities.adProposalStop).toHaveBeenCalledWith(
      'p',
      'run-1',
      5,
      'WORKER_OFFLINE'
    );
    expect(activities.adDeliverAlerts).toHaveBeenCalled();
    expect(activities.adProposalLimits).not.toHaveBeenCalled();
    expect(activities.adProposalFinishRun).not.toHaveBeenCalled();
  });

  it('a cut the worker fails, then never sends, stops after two tries', async () => {
    activities.adProposalRequestCut.mockResolvedValue('waiting');
    activities.adProposalCutState
      .mockResolvedValueOnce('failed')
      .mockResolvedValue('waiting');

    await adProposalWorkflow({ proposalId: 'p', from: 1, runId: 'run-1' });

    // tried again at once, then read every minute for 15 minutes
    expect(activities.adProposalRequestCut).toHaveBeenCalledTimes(2);
    expect(activities.adProposalCutState).toHaveBeenCalledTimes(1 + 16);
    expect(condition).toHaveBeenCalledWith(expect.any(Function), '1 minute');
    expect(condition).not.toHaveBeenCalledWith(expect.any(Function), '1 hour');
    expect(activities.adProposalStop).toHaveBeenCalledWith(
      'p',
      'run-1',
      5,
      'TIMEOUT'
    );
    expect(activities.adProposalLimits).not.toHaveBeenCalled();
  });

  it('try again pressed while a turn-off round runs is not lost', async () => {
    // Meta refuses once; the admin presses Try again while that round of
    // tries is still running
    vi.mocked(setHandler).mockClear();
    activities.adProposalTurnOff.mockImplementation(
      async (_: string, __: string, platform: string) => {
        if (
          platform === 'META' &&
          activities.adProposalTurnOff.mock.calls.length <= 2
        ) {
          const again = vi
            .mocked(setHandler)
            .mock.calls.find(
              ([signal]) => (signal as unknown) === 'adProposalAgain'
            );
          (again![1] as () => void)();
          return 'failed';
        }
        return 'done';
      }
    );
    activities.adProposalHold.mockResolvedValue('done');
    const waited: boolean[] = [];
    vi.mocked(condition).mockImplementationOnce(
      async (until: () => boolean) => {
        waited.push(until());
      }
    );

    await adProposalWorkflow({ proposalId: 'p', from: 1, runId: 'run-1' });

    // the hour's wait ends at once: Meta is tried again now
    expect(waited[0]).toBe(true);
    expect(activities.adProposalTurnOff).toHaveBeenCalledTimes(3);
    expect(activities.adProposalRead).toHaveBeenCalled();
  });

  it('a cut that arrives goes on to the limits', async () => {
    activities.adProposalRequestCut.mockResolvedValue('waiting');
    activities.adProposalCutState
      .mockResolvedValueOnce('waiting')
      .mockResolvedValue('done');

    await adProposalWorkflow({ proposalId: 'p', from: 1, runId: 'run-1' });

    expect(activities.adProposalRequestCut).toHaveBeenCalledTimes(1);
    expect(activities.adProposalCutState).toHaveBeenCalledTimes(2);
    expect(activities.adProposalLimits).toHaveBeenCalledWith('p', 'run-1');
    expect(activities.adProposalFinishRun).toHaveBeenCalled();
    expect(activities.adProposalStop).not.toHaveBeenCalled();
  });
});
