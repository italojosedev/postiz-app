// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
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
// the draft list's own mutate: answers the list as fetched again
const draftsMutate = vi.hoisted(() => vi.fn());
// ads stays the same array, as SWR keeps its data between renders
const state = vi.hoisted(() => ({
  rows: [] as any[],
  ads: [] as any[],
  drafts: [] as any[] | undefined,
}));

vi.mock('swr', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSWRConfig: () => ({ mutate }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
// The draft decisions are the real hook, so the requests it sends are checked
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetch,
}));
vi.mock(
  '@gitroom/frontend/components/approvals/approvals.hooks',
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useProviderNames: () => ({ data: { instagram: 'Instagram' } }),
    useApprovalOrganizations: () => ({
      data: [
        { id: 'o1', name: 'ALYA' },
        { id: 'o2', name: 'Gamelo' },
      ],
    }),
    useCampaigns: () => ({ data: state.rows }),
    useRenderWaitingCampaigns: () => ({ mutate: vi.fn() }),
    useCampaignDecision: () => decisions,
    useAdApprovals: () => ({ data: state.ads, mutate: vi.fn() }),
    useDraftApprovals: () => ({ data: state.drafts, mutate: draftsMutate }),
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

const draft = (over: any = {}) => ({
  id: 'p1',
  organization: { id: 'o2', name: 'Gamelo' },
  publishDate: '2099-01-05T19:00:00.000Z',
  content: '<p>Warm up 38</p><p>Comment the word.</p>',
  media: [{ path: 'https://cdn.test/warm-up.png', thumbnail: null }],
  comments: 0,
  channel: {
    integrationId: 'i1',
    name: 'Gamelo IG',
    picture: null,
    providerIdentifier: 'instagram',
  },
  expectedUpdatedAt: '2026-12-10T12:00:00.000Z',
  ...over,
});

// its time has passed
const lateDraft = () =>
  draft({
    id: 'p2',
    publishDate: '2020-01-05T19:00:00.000Z',
    content: '<p>Late story</p>',
    channel: { ...draft().channel, name: 'Gamelo Stories' },
    expectedUpdatedAt: '2026-12-10T13:00:00.000Z',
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

beforeEach(() => {
  state.rows = [];
  state.drafts = [draft(), lateDraft()];
  fetch.mockResolvedValue(answer({ ok: true }));
  mutate.mockResolvedValue(undefined);
  draftsMutate.mockImplementation(async () => state.drafts);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('MobileApprovals with draft cards', () => {
  it('draft cards count in N left and show the channel and the text', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<MobileApprovals />);
    expect(screen.getByText('2 left')).toBeTruthy();
    expect(card().textContent).toContain('Draft');
    expect(card().textContent).toContain('Gamelo IG');
    expect(card().textContent).toContain('Instagram');
    expect(card().textContent).toContain('Warm up 38');

    fireEvent.click(screen.getByText('Details'));
    expect(open).toHaveBeenCalledWith('/p/p1?share=true', '_blank');
  });

  it('the summary waits for the drafts to load', () => {
    state.drafts = undefined;
    render(<MobileApprovals />);
    expect(screen.queryByText('summary')).toBeNull();
  });

  it('a right swipe approves the draft as it was shown', async () => {
    render(<MobileApprovals />);
    drag(120, 0);
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/campaigns/drafts/p1/approve', {
        method: 'POST',
        body: JSON.stringify({ expectedUpdatedAt: '2026-12-10T12:00:00.000Z' }),
      })
    );
    expect(await screen.findByText('Approved · Gamelo Gamelo IG')).toBeTruthy();
    expect(draftsMutate).toHaveBeenCalled();
    // decided: hidden until the list stops returning it
    expect(screen.getByText('1 left')).toBeTruthy();
    expect(card().textContent).toContain('Gamelo Stories');
  });

  it('a draft whose time has passed is confirmed before it is published', async () => {
    state.drafts = [lateDraft()];
    render(<MobileApprovals />);
    expect(card().textContent).toContain('Its time has passed');
    drag(120, 0);
    expect(await screen.findByText('Publish it now?')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Yes, publish now'));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/campaigns/drafts/p2/approve', {
        method: 'POST',
        body: JSON.stringify({ expectedUpdatedAt: '2026-12-10T13:00:00.000Z' }),
      })
    );
    expect(
      await screen.findByText('The post is being published.')
    ).toBeTruthy();
  });

  it('a left swipe deletes the draft after a confirm', async () => {
    render(<MobileApprovals />);
    drag(-120, 0);
    expect(await screen.findByText('Delete this draft?')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('No, keep it'));
    expect(screen.queryByText('Delete this draft?')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();

    drag(-120, 0);
    fireEvent.click(await screen.findByText('Yes, delete it'));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/campaigns/drafts/p1/pass', {
        method: 'POST',
        body: JSON.stringify({ expectedUpdatedAt: '2026-12-10T12:00:00.000Z' }),
      })
    );
    expect(
      await screen.findByText('Draft deleted · Gamelo Gamelo IG')
    ).toBeTruthy();
    expect(screen.getByText('1 left')).toBeTruthy();
  });

  it('the directions a draft hides do nothing', () => {
    render(<MobileApprovals />);
    drag(0, -120);
    drag(0, 120);
    expect(fetch).not.toHaveBeenCalled();
    expect(card().textContent).toContain('Gamelo IG');
    expect(screen.queryByRole('button', { name: 'Rework' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Boost ×2' })).toBeNull();
  });

  it('a draft can be skipped, and skipping again goes through the deck', () => {
    render(<MobileApprovals />);
    expect(card().textContent).toContain('Gamelo IG');
    fireEvent.click(screen.getByText('Skip for now'));
    expect(card().textContent).toContain('Gamelo Stories');
    expect(screen.getByText('2 left')).toBeTruthy();
    fireEvent.click(screen.getByText('Skip for now'));
    expect(card().textContent).toContain('Gamelo IG');
    fireEvent.click(screen.getByText('Skip for now'));
    expect(card().textContent).toContain('Gamelo Stories');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('the last card left has nothing to skip to', () => {
    state.drafts = [draft()];
    render(<MobileApprovals />);
    expect(screen.queryByText('Skip for now')).toBeNull();
  });

  it('a refused draft card stays on top', async () => {
    fetch.mockResolvedValueOnce(
      answer({
        ok: false,
        problem: 'INVALID_POST',
        reason: 'title is required',
      })
    );
    render(<MobileApprovals />);
    drag(120, 0);
    expect(
      await screen.findByText(
        'This post cannot be scheduled: title is required'
      )
    ).toBeTruthy();
    expect(screen.getByText('2 left')).toBeTruthy();
    expect(card().textContent).toContain('Gamelo IG');
  });

  it('a draft changed since it was opened is not approved', async () => {
    fetch.mockResolvedValueOnce(answer({ message: 'changed' }, 409));
    render(<MobileApprovals />);
    drag(120, 0);
    expect(
      await screen.findByText(
        'This changed since you opened it. Check it again.'
      )
    ).toBeTruthy();
    expect(card().textContent).toContain('Gamelo IG');
  });
});
