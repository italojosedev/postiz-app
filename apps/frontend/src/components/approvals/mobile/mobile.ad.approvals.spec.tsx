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
const push = vi.hoisted(() => vi.fn());
const fetch = vi.hoisted(() => vi.fn());
// the ad list's own mutate: answers the list as fetched again
const adsMutate = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({
  rows: [] as any[],
  ads: [] as any[] | undefined,
  // the same array, as SWR keeps its data between renders
  drafts: [] as any[],
}));

vi.mock('swr', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSWRConfig: () => ({ mutate }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
// The ad decisions are the real hook, so the requests it sends are checked
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetch,
}));
vi.mock(
  '@gitroom/frontend/components/approvals/approvals.hooks',
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useProviderNames: () => ({ data: { x: 'X' } }),
    useApprovalOrganizations: () => ({
      data: [
        { id: 'o1', name: 'ALYA' },
        { id: 'o2', name: 'Gamelo' },
      ],
    }),
    useCampaigns: () => ({ data: state.rows }),
    useRenderWaitingCampaigns: () => ({ mutate: vi.fn() }),
    useCampaignDecision: () => decisions,
    useAdApprovals: () => ({ data: state.ads, mutate: adsMutate }),
    useDraftApprovals: () => ({ data: state.drafts }),
  })
);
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
  channels: [],
  changes: [],
  reworkNote: null,
  passReason: null,
  decidedAt: null,
  failure: null,
  currency: 'USD',
  remainingCents: null,
  renderPosition: null,
  workerLastSeenAt: null,
  renderWaiting: false,
  ...over,
});

const adItem = (over: any = {}) => ({
  kind: 'CAMPAIGN',
  key: 'CAMPAIGN:a1',
  id: 'a1',
  organization: { id: 'o1', name: 'ALYA' },
  name: 'Spring sale',
  currency: 'USD',
  objective: 'SALES',
  platforms: ['META'],
  createdByAi: true,
  version: 1,
  dailyBudgetCents: 4000,
  copy: 'Spring is here',
  image: null,
  copies: 2,
  assets: 1,
  changes: [],
  remainingCents: 50000,
  waitingSince: '2026-12-08T09:00:00.000Z',
  expectedUpdatedAt: '2026-12-08T09:00:00.000Z',
  ...over,
});

const proposalItem = () =>
  adItem({
    kind: 'PROPOSAL',
    key: 'PROPOSAL:a2',
    id: 'a2',
    name: 'Winter drop',
    version: 2,
    changes: [
      { key: 'budget', from: 5000, to: 4000 },
      { key: 'copies', from: 2, to: 3 },
    ],
    expectedUpdatedAt: '2026-12-08T10:15:00.000Z',
  });

const changesItem = () =>
  adItem({
    kind: 'CHANGES',
    key: 'CHANGES:a3',
    id: 'a3',
    name: 'Evergreen',
    organization: { id: 'o2', name: 'Gamelo' },
    changes: [],
  });

const answer = (body: any, status = 200) => ({
  ok: status < 300,
  status,
  json: async () => body,
});

const card = () => screen.getByTestId('campaign-deck-card');

const drag = (dx: number, dy: number) => {
  fireEvent.pointerDown(card(), { clientX: 100, clientY: 100, pointerId: 1 });
  fireEvent.pointerMove(card(), {
    clientX: 100 + dx,
    clientY: 100 + dy,
    pointerId: 1,
    buttons: 1,
  });
  fireEvent.pointerUp(card(), {
    clientX: 100 + dx,
    clientY: 100 + dy,
    pointerId: 1,
  });
};

const button = (name: string) => screen.queryByRole('button', { name });

// decided elsewhere: the list fetched again no longer has it
const leavesTheList = (key: string) =>
  adsMutate.mockImplementationOnce(
    async () =>
      (state.ads = (state.ads || []).filter((item) => item.key !== key))
  );

beforeEach(() => {
  state.rows = [];
  state.ads = [adItem(), proposalItem(), changesItem()];
  fetch.mockResolvedValue(answer({ ok: true, campaign: {} }));
  mutate.mockResolvedValue(undefined);
  adsMutate.mockImplementation(async () => state.ads);
  decisions.approve.mockResolvedValue({
    ok: true,
    campaign: campaign({ status: 'APPROVED' }),
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('MobileApprovals with ad cards', () => {
  it('ad cards follow the campaigns and count in N left', async () => {
    state.rows = [
      campaign({
        id: 'c0',
        name: 'Broken drop',
        status: 'FAILED',
        failure: { at: '2026-12-01T09:00:00Z', channels: [] },
      }),
      campaign(),
    ];
    render(<MobileApprovals />);
    expect(screen.getByText('5 left')).toBeTruthy();
    expect(card().textContent).not.toContain('Spring sale');

    // the failed one goes to the back, behind the ad cards too
    fireEvent.click(screen.getByText('Skip for now'));
    expect(card().textContent).not.toContain('Spring sale');
    drag(120, 0);
    await waitFor(() =>
      expect(decisions.approve).toHaveBeenCalledWith('c1', undefined)
    );
    await waitFor(() => expect(card().textContent).toContain('Spring sale'));
    expect(screen.getByText('4 left')).toBeTruthy();
    expect(card().textContent).toContain('Ad campaign');
    expect(card().textContent).toContain('ALYA');
    expect(card().textContent).toContain('Spring is here');
    expect(card().textContent).toContain('$40.00');
    expect(card().textContent).toContain('of $500 left this month');
  });

  it('a right swipe approves the ad', async () => {
    render(<MobileApprovals />);
    expect(screen.getByText('3 left')).toBeTruthy();
    drag(120, 0);
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/ads/a1/approve', {
        method: 'POST',
        body: JSON.stringify({ expectedUpdatedAt: '2026-12-08T09:00:00.000Z' }),
      })
    );
    expect(await screen.findByText('Approved · ALYA Spring sale')).toBeTruthy();
    // the ad list through its own mutate, the other campaign lists once
    expect(adsMutate).toHaveBeenCalled();
    expect(
      mutate.mock.calls[0][0]('campaigns-/campaigns?status=AWAITING')
    ).toBe(true);
    expect(mutate.mock.calls[0][0]('campaigns-ads-/ads/approvals')).toBe(false);
    // decided: hidden until the list stops returning it
    expect(screen.getByText('2 left')).toBeTruthy();
    expect(card().textContent).toContain('Winter drop');

    drag(120, 0);
    await waitFor(() =>
      expect(fetch).toHaveBeenLastCalledWith('/ads/a2/proposal/approve', {
        method: 'POST',
        body: JSON.stringify({ expectedUpdatedAt: '2026-12-08T10:15:00.000Z' }),
      })
    );
    expect(
      await screen.findByText('V2 approved · ALYA Winter drop')
    ).toBeTruthy();
  });

  it('a refused ad card stays on top', async () => {
    fetch.mockResolvedValueOnce(
      answer({ ok: false, reason: 'OVER_LIMIT', maxDailyCents: 3000 })
    );
    render(<MobileApprovals />);
    drag(120, 0);
    expect(
      await screen.findByText(
        'This budget does not fit the spending limit. The most that fits is $30.00 a day.'
      )
    ).toBeTruthy();
    await waitFor(() => expect(mutate).toHaveBeenCalled());
    expect(screen.getByText('3 left')).toBeTruthy();
    expect(card().textContent).toContain('Spring sale');

    // failing checks: the toast offers Ads, and the card still stays
    fetch.mockResolvedValueOnce(
      answer({
        ok: false,
        campaign: {},
        checks: [
          { key: 'landing', ok: false, blocking: true },
          { key: 'variants', ok: false, blocking: true },
        ],
      })
    );
    drag(120, 0);
    expect(
      await screen.findByText('2 things to fix before it goes out.')
    ).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith('/ads/a1/approve', {
      method: 'POST',
      body: JSON.stringify({ expectedUpdatedAt: '2026-12-08T09:00:00.000Z' }),
    });
    expect(card().textContent).toContain('Spring sale');
    fireEvent.click(screen.getByText('Open in Ads'));
    expect(push).toHaveBeenCalledWith('/ads/a1');
  });

  it('a 409 on an ad that left the list drops it as already decided', async () => {
    fetch.mockResolvedValueOnce(answer({ message: 'changed' }, 409));
    leavesTheList('CAMPAIGN:a1');
    render(<MobileApprovals />);
    drag(120, 0);
    expect(
      await screen.findByText('This campaign was already decided.')
    ).toBeTruthy();
    expect(adsMutate).toHaveBeenCalled();
    expect(screen.getByText('2 left')).toBeTruthy();
    expect(card().textContent).toContain('Winter drop');
  });

  it('a 409 on an ad still listed says it changed and keeps the card', async () => {
    fetch.mockResolvedValueOnce(answer({ message: 'changed' }, 409));
    render(<MobileApprovals />);
    drag(120, 0);
    expect(
      await screen.findByText(
        'This changed since you opened it. Check it again.'
      )
    ).toBeTruthy();
    expect(screen.queryByText('This campaign was already decided.')).toBeNull();
    expect(screen.getByText('3 left')).toBeTruthy();
    expect(card().textContent).toContain('Spring sale');
  });

  it('a 500 or a failed request keeps the ad card with the failure toast', async () => {
    fetch.mockResolvedValueOnce(answer({ message: 'boom' }, 500));
    render(<MobileApprovals />);
    drag(120, 0);
    expect(
      await screen.findByText('Could not save your decision')
    ).toBeTruthy();
    expect(screen.getByText('3 left')).toBeTruthy();
    expect(card().textContent).toContain('Spring sale');
    await waitFor(() => expect(adsMutate).toHaveBeenCalledTimes(1));

    fetch.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByText('Could not save your decision'));
    drag(120, 0);
    await waitFor(() => expect(adsMutate).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Could not save your decision')).toBeTruthy();
    expect(screen.getByText('Nothing changed. Try again.')).toBeTruthy();
    expect(screen.getByText('3 left')).toBeTruthy();
    expect(card().textContent).toContain('Spring sale');
  });

  it('a V2 approved but refused to start says so and opens Ads', async () => {
    state.ads = [proposalItem(), adItem()];
    fetch.mockResolvedValueOnce(answer({ ok: false, reason: 'NO_ACCOUNT' }));
    leavesTheList('PROPOSAL:a2');
    render(<MobileApprovals />);
    drag(120, 0);
    expect(
      await screen.findByText(
        'V2 is approved but did not start. Open it in Ads to start it.'
      )
    ).toBeTruthy();
    expect(screen.queryByText('Connect an ad account first')).toBeNull();
    fireEvent.click(screen.getByText('Open in Ads'));
    expect(push).toHaveBeenCalledWith('/ads/a2');
  });

  it('a refused V2 still listed keeps the refusal toast', async () => {
    state.ads = [proposalItem()];
    fetch.mockResolvedValueOnce(answer({ ok: false, reason: 'NO_ACCOUNT' }));
    render(<MobileApprovals />);
    drag(120, 0);
    expect(await screen.findByText('Connect an ad account first')).toBeTruthy();
    expect(card().textContent).toContain('Winter drop');
  });

  it('an open ad confirm closes when a post campaign comes on top', async () => {
    state.ads = [adItem()];
    const { rerender } = render(<MobileApprovals />);
    drag(-120, 0);
    const confirm =
      'Send Spring sale back to draft? It leaves Approvals until it is sent again.';
    expect(await screen.findByText(confirm)).toBeTruthy();

    // a revalidation brings a post campaign in front of it
    state.rows = [campaign()];
    rerender(<MobileApprovals />);
    expect(card().textContent).toContain('Holiday Drop');
    expect(screen.queryByText(confirm)).toBeNull();
    expect(screen.queryByText('Why are you passing?')).toBeNull();

    // the ad on top again: the confirm stays closed, nothing was sent
    state.rows = [];
    rerender(<MobileApprovals />);
    expect(card().textContent).toContain('Spring sale');
    expect(screen.queryByText(confirm)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(decisions.pass).not.toHaveBeenCalled();
  });

  it('the summary waits for the ads list', () => {
    state.ads = undefined;
    const { rerender } = render(<MobileApprovals />);
    expect(screen.queryByText('summary')).toBeNull();

    state.ads = [adItem()];
    rerender(<MobileApprovals />);
    expect(screen.queryByText('summary')).toBeNull();
    expect(card().textContent).toContain('Spring sale');
  });

  it('a left swipe on an ad asks before discarding', async () => {
    state.ads = [proposalItem(), adItem()];
    render(<MobileApprovals />);
    drag(-120, 0);
    expect(await screen.findByText('Discard the V2 proposal?')).toBeTruthy();
    expect(
      screen.getByText(
        'What the agent wrote for V2 is discarded. V1 stays off; turn it back on from the campaign page.'
      )
    ).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();

    // no: the card stays and nothing is sent
    fireEvent.click(screen.getByText('No, keep it'));
    expect(screen.queryByText('Discard the V2 proposal?')).toBeNull();
    expect(card().textContent).toContain('Winter drop');
    expect(fetch).not.toHaveBeenCalled();

    fireEvent.click(button('Pass') as HTMLElement);
    fireEvent.click(screen.getByText('Yes, discard it'));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/ads/a2/proposal/discard', {
        method: 'POST',
      })
    );
    expect(
      await screen.findByText('V2 discarded · ALYA Winter drop')
    ).toBeTruthy();

    // an ad campaign goes back to draft, after its own confirm
    await waitFor(() => expect(card().textContent).toContain('Spring sale'));
    drag(-120, 0);
    expect(
      await screen.findByText(
        'Send Spring sale back to draft? It leaves Approvals until it is sent again.'
      )
    ).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByText('Back to draft').at(-1) as HTMLElement);
    await waitFor(() =>
      expect(fetch).toHaveBeenLastCalledWith('/ads/a1/back-to-draft', {
        method: 'POST',
      })
    );
  });

  it('up is not offered and an up swipe snaps back', async () => {
    render(<MobileApprovals />);
    // an ad campaign: approve and pass only
    expect(button('Approve')).toBeTruthy();
    expect(button('Pass')).toBeTruthy();
    expect(button('Boost ×2')).toBeNull();
    expect(button('Rework')).toBeNull();

    drag(0, -120);
    drag(0, 120);
    await act(async () => {});
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.queryByText('What should be changed?')).toBeNull();
    expect(card().style.transform).toContain('translate(0px, 0px)');
    expect(card().textContent).toContain('Spring sale');

    // no BOOST stamp while dragging up
    fireEvent.pointerDown(card(), { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(card(), {
      clientX: 100,
      clientY: 20,
      pointerId: 1,
      buttons: 1,
    });
    expect(screen.queryByText('BOOST ×2')).toBeNull();
  });

  it('down on a proposal sends the note to rewrite', async () => {
    state.ads = [proposalItem()];
    render(<MobileApprovals />);
    expect(button('Rework')).toBeTruthy();
    expect(button('Boost ×2')).toBeNull();
    drag(0, 120);
    expect(await screen.findByText('What should be changed?')).toBeTruthy();
    const note = document.querySelector('textarea') as HTMLTextAreaElement;
    expect(note.maxLength).toBe(2000);
    fireEvent.change(note, { target: { value: 'Keep the old budget' } });
    fireEvent.click(screen.getByText('Send for rework'));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/ads/a2/proposal/rewrite', {
        method: 'POST',
        body: JSON.stringify({ note: 'Keep the old budget' }),
      })
    );
    expect(
      await screen.findByText('Sent for rework · ALYA Winter drop')
    ).toBeTruthy();
    expect(
      screen.getByText('The agent is rewriting V2 from your note.')
    ).toBeTruthy();
  });

  it('details open Ads', () => {
    state.ads = [proposalItem(), adItem()];
    render(<MobileApprovals />);
    fireEvent.click(screen.getByText('Details'));
    expect(push).toHaveBeenLastCalledWith('/ads/a2/proposal');
    cleanup();

    state.ads = [changesItem()];
    render(<MobileApprovals />);
    fireEvent.click(screen.getByText('Details'));
    expect(push).toHaveBeenLastCalledWith('/ads/a3');
  });

  it('a proposal card shows its change rows; changes without rows show no box', () => {
    state.ads = [proposalItem()];
    render(<MobileApprovals />);
    expect(card().textContent).toContain('Changed from V1');
    expect(card().textContent).toContain('$50.00');
    expect(card().textContent).toContain('Copies');
    expect(card().textContent).toContain('V2 proposal');
    cleanup();

    state.ads = [changesItem()];
    render(<MobileApprovals />);
    expect(card().textContent).toContain('Ad changes');
    expect(card().textContent).not.toContain('Changes waiting for approval');
    expect(card().textContent).not.toContain('Copies');
  });
});
