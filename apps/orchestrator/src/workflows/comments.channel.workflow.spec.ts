import { beforeEach, describe, expect, it, vi } from 'vitest';

// No Temporal: the workflow runs as a plain function against stub activities
const activities = vi.hoisted(() => ({
  pollComments: vi.fn(),
  processComment: vi.fn(),
}));
const temporal = vi.hoisted(() => ({
  sleep: vi.fn(async () => undefined),
  continueAsNew: vi.fn(async () => 'continued'),
  workflowInfo: vi.fn(() => ({ historyLength: 10 })),
}));
vi.mock('@temporalio/workflow', () => ({
  proxyActivities: () => activities,
  ...temporal,
}));

import { commentsChannelWorkflow } from '@gitroom/orchestrator/workflows/comments.channel.workflow';

const tick = (over: Record<string, unknown> = {}) => ({
  stop: false,
  commentIds: [] as string[],
  waitMinutes: 10,
  ...over,
});

describe('commentsChannelWorkflow', () => {
  beforeEach(() => {
    activities.pollComments.mockReset();
    activities.processComment.mockReset();
    temporal.sleep.mockClear();
    temporal.continueAsNew.mockClear();
    temporal.workflowInfo.mockReturnValue({ historyLength: 10 });
  });

  it('returns when poll says stop', async () => {
    activities.pollComments.mockResolvedValue(tick({ stop: true }));

    await commentsChannelWorkflow({ monitorId: 'm1' });

    expect(activities.pollComments).toHaveBeenCalledTimes(1);
    expect(activities.pollComments).toHaveBeenCalledWith({ monitorId: 'm1' });
    expect(temporal.sleep).not.toHaveBeenCalled();
  });

  it('processes every returned comment and survives a failing one', async () => {
    activities.pollComments
      .mockResolvedValueOnce(tick({ commentIds: ['a', 'b', 'c'] }))
      .mockResolvedValueOnce(tick({ stop: true }));
    activities.processComment
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(undefined);

    await commentsChannelWorkflow({ monitorId: 'm1' });

    expect(activities.processComment.mock.calls).toEqual([
      [{ commentId: 'a' }],
      [{ commentId: 'b' }],
      [{ commentId: 'c' }],
    ]);
    expect(activities.pollComments).toHaveBeenCalledTimes(2);
  });

  it('sleeps the provider wait', async () => {
    activities.pollComments
      .mockResolvedValueOnce(tick({ waitMinutes: 30 }))
      .mockResolvedValueOnce(tick({ stop: true }));

    await commentsChannelWorkflow({ monitorId: 'm1' });

    expect(temporal.sleep).toHaveBeenCalledWith(30 * 60_000);
  });

  it('sleeps 1 minute when the tick failed', async () => {
    activities.pollComments
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce(tick({ stop: true }));

    await commentsChannelWorkflow({ monitorId: 'm1' });

    expect(temporal.sleep).toHaveBeenCalledWith('1 minute');
  });

  it('continues as new after 200 loops', async () => {
    activities.pollComments.mockResolvedValue(tick({ waitMinutes: 1 }));

    const result = await commentsChannelWorkflow({ monitorId: 'm1' });

    expect(activities.pollComments).toHaveBeenCalledTimes(200);
    expect(temporal.continueAsNew).toHaveBeenCalledWith({ monitorId: 'm1' });
    expect(result).toBe('continued');
  });

  it('continues as new when the history is long', async () => {
    temporal.workflowInfo.mockReturnValue({ historyLength: 2001 });
    activities.pollComments.mockResolvedValue(tick());

    await commentsChannelWorkflow({ monitorId: 'm1' });

    expect(activities.pollComments).toHaveBeenCalledTimes(1);
    expect(temporal.continueAsNew).toHaveBeenCalledTimes(1);
  });
});
