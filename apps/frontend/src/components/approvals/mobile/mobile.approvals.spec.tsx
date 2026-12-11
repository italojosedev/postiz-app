// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

const decisions = vi.hoisted(() => ({
  approve: vi.fn(),
  boost: vi.fn(),
  pass: vi.fn(),
  rework: vi.fn(),
}));
const mutate = vi.hoisted(() => vi.fn());
const recheckWorker = vi.hoisted(() => vi.fn());
// ads stays the same array, as SWR keeps its data between renders
const state = vi.hoisted(() => ({
  rows: [] as any[],
  ads: [] as any[],
  drafts: [] as any[],
}));

vi.mock('swr', () => ({
  useSWRConfig: () => ({ mutate }),
}));

vi.mock('@gitroom/frontend/components/approvals/approvals.hooks', () => ({
  useProviderNames: () => ({ data: { x: 'X', facebook: 'Meta' } }),
  useApprovalOrganizations: () => ({
    data: [
      { id: 'o1', name: 'ALYA' },
      { id: 'o2', name: 'Gamelo' },
    ],
  }),
  useCampaigns: () => ({ data: state.rows }),
  useRenderWaitingCampaigns: () => ({ mutate: recheckWorker }),
  useCampaignDecision: () => decisions,
  useAdApprovals: () => ({ data: state.ads }),
  useAdApprovalDecision: () => ({}),
  useDraftApprovals: () => ({ data: state.drafts }),
  useDraftApprovalDecision: () => ({}),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock('@gitroom/frontend/components/approvals/mobile/pass.sheet', () => ({
  PassSheet: () => <div>pass-sheet</div>,
}));
vi.mock('@gitroom/frontend/components/approvals/mobile/rework.sheet', () => ({
  ReworkSheet: () => <div>rework-sheet</div>,
}));
vi.mock('@gitroom/frontend/components/approvals/mobile/details.sheet', () => ({
  DetailsSheet: () => <div>details-sheet</div>,
}));
vi.mock('@gitroom/frontend/components/approvals/mobile/mobile.summary', () => ({
  MobileSummary: () => <div>summary</div>,
}));

import { MobileApprovals } from '@gitroom/frontend/components/approvals/mobile/mobile.approvals';

// jsdom has no PointerEvent
class TestPointerEvent extends MouseEvent {
  pointerId: number;
  constructor(type: string, init: any = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
  }
}
(globalThis as any).PointerEvent = TestPointerEvent;

const channel = (id: string, name: string, provider: string) => ({
  integrationId: id,
  kind: 'POST' as const,
  time: '10:00',
  name,
  picture: null as string | null,
  providerIdentifier: provider,
  scheduledAt: '2026-12-01T10:00:00',
});

const campaign = (over: any = {}) => ({
  id: 'c1',
  organization: { id: 'o1', name: 'ALYA' },
  name: 'Holiday Drop',
  status: 'AWAITING',
  publishDate: '2026-12-01T10:00:00',
  version: 1,
  copy: 'The Holiday Drop is live.',
  imagePrompt: null,
  imageUrl: null,
  budgetCents: 5000,
  videoSeconds: null,
  renderMinutes: null,
  channels: [
    channel('i1', 'Acme Official', 'x'),
    channel('i2', 'Acme Page', 'facebook'),
  ],
  changes: [],
  reworkNote: null,
  passReason: null,
  decidedAt: null,
  failure: null,
  remainingCents: null,
  renderPosition: null,
  workerLastSeenAt: null,
  renderWaiting: false,
  ...over,
});

const drag = (dx: number, dy: number) => {
  const card = screen.getByTestId('campaign-deck-card');
  fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
  fireEvent.pointerMove(card, {
    clientX: 100 + dx,
    clientY: 100 + dy,
    pointerId: 1,
    buttons: 1,
  });
  fireEvent.pointerUp(card, {
    clientX: 100 + dx,
    clientY: 100 + dy,
    pointerId: 1,
  });
};

beforeEach(() => {
  state.rows = [campaign(), campaign({ id: 'c2', name: 'Second' })];
  mutate.mockResolvedValue(undefined);
  decisions.approve.mockResolvedValue({
    ok: true,
    campaign: campaign({ status: 'APPROVED' }),
  });
  decisions.boost.mockResolvedValue({
    ok: true,
    campaign: campaign({ status: 'BOOSTED' }),
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('MobileApprovals', () => {
  it('a 40px drag releases without deciding', async () => {
    render(<MobileApprovals />);
    drag(40, 0);
    await act(async () => {});
    expect(decisions.approve).not.toHaveBeenCalled();
    expect(screen.queryByText('pass-sheet')).toBeNull();
  });

  it('a 120px right drag calls approve', async () => {
    render(<MobileApprovals />);
    drag(120, 0);
    await waitFor(() =>
      expect(decisions.approve).toHaveBeenCalledWith('c1', undefined)
    );
    expect(await screen.findByText('Approved · ALYA Holiday Drop')).toBeTruthy();
  });

  it('an up drag calls boost', async () => {
    render(<MobileApprovals />);
    drag(0, -120);
    await waitFor(() =>
      expect(decisions.boost).toHaveBeenCalledWith('c1')
    );
  });

  it('a left drag opens the pass sheet without calling pass', async () => {
    render(<MobileApprovals />);
    drag(-120, 0);
    expect(await screen.findByText('pass-sheet')).toBeTruthy();
    expect(decisions.pass).not.toHaveBeenCalled();
  });

  describe('failed campaign', () => {
    const failed = () =>
      campaign({
        status: 'FAILED',
        failure: {
          at: '2026-12-01T09:00:00Z',
          channels: [
            { integrationId: 'i1', problem: 'DISCONNECTED' },
            { integrationId: 'i2', problem: 'HELD_BACK' },
          ],
        },
      });

    it('a FAILED result shows Try again and Approve without X', async () => {
      decisions.approve.mockResolvedValue({ ok: true, campaign: failed() });
      render(<MobileApprovals />);
      drag(120, 0);
      expect(await screen.findByText('Try again')).toBeTruthy();
      expect(screen.getByText('Approve without X')).toBeTruthy();
      expect(screen.getByText('Skip for now')).toBeTruthy();
    });

    it('a failure without a disconnected channel names no channel', async () => {
      state.rows = [
        campaign({
          status: 'FAILED',
          failure: {
            at: '2026-12-01T09:00:00Z',
            channels: [{ integrationId: 'i1', problem: 'HELD_BACK' }],
          },
        }),
      ];
      render(<MobileApprovals />);
      expect(
        screen.getByText(
          'Nothing was scheduled and no budget was spent. The card is back in your queue.'
        )
      ).toBeTruthy();
      expect(screen.queryByText(/Approve without/)).toBeNull();
      expect(screen.queryByText(/disconnected/)).toBeNull();
    });

    it("Approve without X calls approve with X's integration id", async () => {
      state.rows = [failed()];
      render(<MobileApprovals />);
      fireEvent.click(screen.getByText('Approve without X'));
      await waitFor(() =>
        expect(decisions.approve).toHaveBeenCalledWith('c1', ['i1'])
      );
    });
  });

  it('a 409 removes the card and revalidates', async () => {
    decisions.approve.mockResolvedValue({ ok: false, status: 409 });
    render(<MobileApprovals />);
    expect(screen.getByText('2 left')).toBeTruthy();
    drag(120, 0);
    await waitFor(() => expect(screen.getByText('1 left')).toBeTruthy());
    expect(mutate).toHaveBeenCalled();
    const matcher = mutate.mock.calls[0][0];
    expect(matcher('campaigns-/campaigns?status=AWAITING')).toBe(true);
    expect(matcher('other')).toBe(false);
  });

  it('approve with renderWaiting shows the amber worker toast', async () => {
    const lastSeen = new Date(Date.now() - 40 * 60 * 1000).toISOString();
    decisions.approve.mockResolvedValue({
      ok: true,
      campaign: campaign({
        status: 'APPROVED',
        videoSeconds: 30,
        renderWaiting: true,
        workerLastSeenAt: lastSeen,
      }),
    });
    recheckWorker.mockResolvedValue([campaign({ id: 'c1' })]);
    render(<MobileApprovals />);
    drag(120, 0);

    expect(
      await screen.findByText('Approved, but the video is not queued')
    ).toBeTruthy();
    expect(
      screen.getByText(
        'ALYA Holiday Drop: the local render worker has not checked in for 40 minutes.'
      )
    ).toBeTruthy();
    expect(screen.getByText('2 posts scheduled for Tue, Dec 1')).toBeTruthy();
    expect(screen.getByText('Video render waiting for the worker')).toBeTruthy();
    expect(screen.queryByText('Approved · ALYA Holiday Drop')).toBeNull();

    // still waiting: the toast stays
    fireEvent.click(screen.getByText('Check again'));
    await waitFor(() => expect(recheckWorker).toHaveBeenCalled());
    expect(screen.getByText('Approved, but the video is not queued')).toBeTruthy();

    fireEvent.click(screen.getByText('Dismiss'));
    expect(screen.queryByText('Approved, but the video is not queued')).toBeNull();
  });

  it('Check again closes the worker toast once the video is no longer waiting', async () => {
    decisions.approve.mockResolvedValue({
      ok: true,
      campaign: campaign({ status: 'APPROVED', renderWaiting: true }),
    });
    recheckWorker.mockResolvedValue([]);
    render(<MobileApprovals />);
    drag(120, 0);
    expect(
      await screen.findByText(
        'ALYA Holiday Drop: the local render worker has never checked in.'
      )
    ).toBeTruthy();

    fireEvent.click(screen.getByText('Check again'));

    await waitFor(() =>
      expect(screen.queryByText('Approved, but the video is not queued')).toBeNull()
    );
  });

  it('a move without a pressed button drops the gesture', async () => {
    render(<MobileApprovals />);
    const card = screen.getByTestId('campaign-deck-card');
    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(card, { clientX: 130, clientY: 100, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(card, { clientX: 260, clientY: 100, pointerId: 1, buttons: 0 });
    fireEvent.pointerUp(card, { clientX: 260, clientY: 100, pointerId: 1 });
    await act(async () => {});
    expect(decisions.approve).not.toHaveBeenCalled();
    expect(card.style.transform).toContain('translate(0px, 0px)');
  });

  it('ignores the pointers of a second finger', async () => {
    render(<MobileApprovals />);
    const card = screen.getByTestId('campaign-deck-card');
    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 300, clientY: 100, pointerId: 2, buttons: 1 });
    fireEvent.pointerUp(card, { clientX: 300, clientY: 100, pointerId: 2 });
    await act(async () => {});
    expect(decisions.approve).not.toHaveBeenCalled();
    fireEvent.pointerMove(card, { clientX: 220, clientY: 100, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(card, { clientX: 220, clientY: 100, pointerId: 1 });
    await waitFor(() => expect(decisions.approve).toHaveBeenCalled());
  });

  it('Approve without X counts only the scheduled posts in the toast', async () => {
    state.rows = [
      campaign({
        status: 'FAILED',
        failure: {
          at: '2026-12-01T09:00:00Z',
          channels: [{ integrationId: 'i1', problem: 'DISCONNECTED' }],
        },
      }),
    ];
    render(<MobileApprovals />);
    fireEvent.click(screen.getByText('Approve without X'));
    expect(
      await screen.findByText('1 post is on the calendar for Tue, Dec 1.')
    ).toBeTruthy();
  });

  it('a deleted channel is named Disconnected channel and has no icon', () => {
    state.rows = [
      campaign({
        status: 'FAILED',
        channels: [{ ...channel('i1', 'Disconnected channel', ''), providerIdentifier: '' }],
        failure: {
          at: '2026-12-01T09:00:00Z',
          channels: [{ integrationId: 'i1', problem: 'DISCONNECTED' }],
        },
      }),
    ];
    const { container } = render(<MobileApprovals />);
    expect(screen.getByText('Approve without Disconnected channel')).toBeTruthy();
    expect(container.querySelector('img[src="/icons/platforms/.png"]')).toBeNull();
  });

  it('the boost preview hides the queue position before approval', () => {
    state.rows = [campaign({ videoSeconds: 30 })];
    render(<MobileApprovals />);
    const card = screen.getByTestId('campaign-deck-card');
    fireEvent.pointerDown(card, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 100, clientY: 20, pointerId: 1, buttons: 1 });
    expect(screen.getByText('First in queue')).toBeTruthy();
    expect(screen.queryByText(/^#.* in queue$/)).toBeNull();
  });
});
