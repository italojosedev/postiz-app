// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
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

const mutate = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const show = vi.hoisted(() => vi.fn());
const openModal = vi.hoisted(() => vi.fn());
const fetch = vi.hoisted(() => vi.fn());
// the draft list's own mutate: answers the list as fetched again
const draftsMutate = vi.hoisted(() => vi.fn());
// ads stays the same array, as SWR keeps its data between renders
const state = vi.hoisted(() => ({
  rows: [] as any[],
  ads: [] as any[],
  drafts: [] as any[],
  // the real useDraftApprovals, through the real SWR, reads the mocked fetch
  realDrafts: false,
}));

vi.mock('swr', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSWRConfig: () => ({ mutate }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show }),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal }),
}));
// The draft decisions are the real hook, so the requests it sends are checked
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetch,
}));
vi.mock(
  '@gitroom/frontend/components/approvals/approvals.hooks',
  async (importOriginal) => {
    const actual = await importOriginal<any>();
    return {
      ...actual,
      useProviderNames: () => ({ data: { instagram: 'Instagram' } }),
      useApprovalOrganizations: () => ({
        data: [
          { id: 'o1', name: 'ALYA' },
          { id: 'o2', name: 'Gamelo' },
        ],
      }),
      useCampaigns: () => ({ data: state.rows }),
      useRenderWaitingCampaigns: () => ({ data: [] as any[], mutate: vi.fn() }),
      useCampaignCounts: () => ({
        data: {
          AWAITING: 2,
          REWORKING: 1,
          APPROVED: 12,
          BOOSTED: 7,
          PASSED: 9,
          FAILED: 1,
        },
      }),
      useAdApprovals: () => ({ data: state.ads, mutate: vi.fn() }),
      useDraftApprovals: (orgIds: string[] | null) =>
        state.realDrafts
          ? actual.useDraftApprovals(orgIds)
          : { data: state.drafts, mutate: draftsMutate },
    };
  }
);

import { DesktopApprovals } from '@gitroom/frontend/components/approvals/desktop/desktop.approvals';

const campaign = (over: any = {}) => ({
  id: 'c1',
  organization: { id: 'o1', name: 'ALYA' },
  name: 'Holiday Drop',
  status: 'AWAITING',
  publishDate: '2026-12-01T10:00:00',
  version: 1,
  copy: 'Copy of the drop',
  imagePrompt: null,
  imageUrl: null,
  budgetCents: 5000,
  videoSeconds: null,
  renderMinutes: 45,
  channels: [],
  changes: [],
  reworkNote: null,
  passReason: null,
  decidedAt: null,
  failure: null,
  currency: 'USD',
  remainingCents: 12000,
  renderPosition: null,
  workerLastSeenAt: null,
  renderWaiting: false,
  ...over,
});

const draft = (over: any = {}) => ({
  id: 'p1',
  organization: { id: 'o2', name: 'Gamelo' },
  publishDate: '2099-01-05T19:00:00.000Z',
  content: '<p>Warm up 38</p><p>Comment the word &amp; win.</p>',
  media: [{ path: 'https://cdn.test/warm-up.png', thumbnail: null }],
  comments: 1,
  channel: {
    integrationId: 'i1',
    name: 'Gamelo IG',
    picture: null,
    providerIdentifier: 'instagram',
  },
  expectedUpdatedAt: '2026-12-10T12:00:00.000Z',
  ...over,
});

// its time has passed, and it has no text
const lateDraft = () =>
  draft({
    id: 'p2',
    publishDate: '2020-01-05T19:00:00.000Z',
    content: '<p></p>',
    channel: { ...draft().channel, name: 'Gamelo Stories' },
    expectedUpdatedAt: '2026-12-10T13:00:00.000Z',
  });

const answer = (body: any, status = 200) => ({
  ok: status < 300,
  status,
  json: async () => body,
});

const select = (name: string) => fireEvent.click(screen.getByText(name));

// decided elsewhere: the list fetched again no longer has it
const leavesTheList = (id: string) =>
  draftsMutate.mockImplementationOnce(
    async () => (state.drafts = state.drafts.filter((item) => item.id !== id))
  );

// The modal opened last, rendered with a close that does nothing
const renderModal = () => {
  const { children } = openModal.mock.calls.at(-1)[0];
  return render(<>{children(vi.fn())}</>);
};

beforeEach(() => {
  state.rows = [campaign()];
  state.drafts = [draft(), lateDraft()];
  state.realDrafts = false;
  fetch.mockResolvedValue(answer({ ok: true }));
  mutate.mockResolvedValue(undefined);
  draftsMutate.mockImplementation(async () => state.drafts);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('DesktopApprovals with draft posts', () => {
  it('the awaiting tab lists the drafts after the campaigns', () => {
    const { container } = render(<DesktopApprovals />);
    const text = container.textContent || '';
    expect(text.indexOf('Holiday Drop')).toBeLessThan(
      text.indexOf('Warm up 38')
    );
    // a draft without text still has a row
    expect(screen.getByText('Post without text')).toBeTruthy();
    expect(screen.getAllByText('Draft')).toHaveLength(2);
    expect(screen.getByText('Awaiting approval (3)')).toBeTruthy();
    // 2 awaiting post campaigns and 2 drafts
    expect(screen.getByText('4')).toBeTruthy();

    // other tabs stay post campaigns only
    fireEvent.click(screen.getByText('Boosted'));
    expect(screen.queryByText('Warm up 38')).toBeNull();
  });

  it('the panel shows the channel, the text and the comments of the draft', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<DesktopApprovals />);
    select('Warm up 38');
    expect(screen.getByRole('heading', { name: 'Gamelo IG' })).toBeTruthy();
    expect(
      screen.getByText(/Warm up 38\s+Comment the word & win\./)
    ).toBeTruthy();
    expect(screen.queryByText('Its time has passed')).toBeNull();
    // only approve and pass are offered
    expect(screen.queryByText('Rework')).toBeNull();
    expect(screen.queryByText('Boost ×2')).toBeNull();

    fireEvent.click(screen.getByText('Open preview'));
    expect(open).toHaveBeenCalledWith('/p/p1?share=true', '_blank');
  });

  it('approving a draft schedules it as it was shown', async () => {
    render(<DesktopApprovals />);
    select('Warm up 38');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/campaigns/drafts/p1/approve', {
        method: 'POST',
        body: JSON.stringify({ expectedUpdatedAt: '2026-12-10T12:00:00.000Z' }),
      })
    );
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Approved · Gamelo Gamelo IG',
        'success'
      )
    );
    expect(openModal).not.toHaveBeenCalled();
    // the draft list through its own mutate
    expect(draftsMutate).toHaveBeenCalled();
  });

  it('a draft whose time has passed is confirmed before it is published', async () => {
    render(<DesktopApprovals />);
    select('Post without text');
    expect(screen.getByText('Its time has passed')).toBeTruthy();
    fireEvent.click(screen.getByText('Approve'));
    expect(fetch).not.toHaveBeenCalled();
    expect(openModal.mock.calls[0][0].title).toBe('Publish it now?');

    const modal = renderModal();
    fireEvent.click(modal.getByText('Yes, publish now'));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/campaigns/drafts/p2/approve', {
        method: 'POST',
        body: JSON.stringify({ expectedUpdatedAt: '2026-12-10T13:00:00.000Z' }),
      })
    );
  });

  it('passing a draft deletes it after a confirm', async () => {
    render(<DesktopApprovals />);
    select('Warm up 38');
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(fetch).not.toHaveBeenCalled();
    expect(openModal.mock.calls[0][0].title).toBe('Delete this draft?');

    const modal = renderModal();
    fireEvent.click(modal.getByText('Yes, delete it'));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/campaigns/drafts/p1/pass', {
        method: 'POST',
        body: JSON.stringify({ expectedUpdatedAt: '2026-12-10T12:00:00.000Z' }),
      })
    );
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Draft deleted · Gamelo Gamelo IG',
        'success'
      )
    );
  });

  it('the arrows a draft hides do nothing', () => {
    render(<DesktopApprovals />);
    select('Warm up 38');
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(fetch).not.toHaveBeenCalled();
    expect(openModal).not.toHaveBeenCalled();
  });

  it('a refused approve says why and keeps the draft selected', async () => {
    fetch.mockResolvedValueOnce(
      answer({
        ok: false,
        problem: 'INVALID_POST',
        reason: 'title is required',
      })
    );
    render(<DesktopApprovals />);
    select('Warm up 38');
    fireEvent.click(screen.getByText('Approve'));
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'This post cannot be scheduled: title is required',
        'warning'
      )
    );
    expect(screen.getByRole('heading', { name: 'Gamelo IG' })).toBeTruthy();

    fetch.mockResolvedValueOnce(
      answer({ ok: false, problem: 'DISCONNECTED', reason: null })
    );
    fireEvent.click(screen.getByText('Approve'));
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Reconnect Gamelo IG before approving this post.',
        'warning'
      )
    );
  });

  it('a draft changed since it was opened is not approved', async () => {
    fetch.mockResolvedValueOnce(answer({ message: 'changed' }, 409));
    render(<DesktopApprovals />);
    select('Warm up 38');
    fireEvent.click(screen.getByText('Approve'));
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'This changed since you opened it. Check it again.',
        'warning'
      )
    );
    expect(screen.getByRole('heading', { name: 'Gamelo IG' })).toBeTruthy();
  });

  it('a draft decided elsewhere leaves the list', async () => {
    fetch.mockResolvedValueOnce(answer({ message: 'gone' }, 404));
    leavesTheList('p1');
    const { rerender } = render(<DesktopApprovals />);
    select('Warm up 38');
    fireEvent.click(screen.getByText('Approve'));
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'This draft was already decided.',
        'warning'
      )
    );
    rerender(<DesktopApprovals />);
    expect(screen.queryByText('Warm up 38')).toBeNull();
  });

  it('the drafts are fetched from /campaigns/drafts for the checked organizations', async () => {
    state.realDrafts = true;
    fetch.mockResolvedValue(answer([draft()]));
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <DesktopApprovals />
      </SWRConfig>
    );
    expect(await screen.findByText('Warm up 38')).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith('/campaigns/drafts');

    fireEvent.click(screen.getByLabelText('ALYA'));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/campaigns/drafts?orgs=o2')
    );
  });

  it('/campaigns/drafts answering 500 still lists the post campaigns', async () => {
    state.realDrafts = true;
    fetch.mockResolvedValue(answer({ message: 'boom' }, 500));
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <DesktopApprovals />
      </SWRConfig>
    );
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    // let SWR settle the failed answer
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getAllByText('Holiday Drop').length).toBeGreaterThan(0);
    expect(screen.getByText('Awaiting approval (1)')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN|undefined/);
  });
});
