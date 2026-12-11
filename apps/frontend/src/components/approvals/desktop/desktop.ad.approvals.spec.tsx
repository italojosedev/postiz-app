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

const mutate = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const show = vi.hoisted(() => vi.fn());
const openModal = vi.hoisted(() => vi.fn());
const fetch = vi.hoisted(() => vi.fn());
// the ad list's own mutate: answers the list as fetched again
const adsMutate = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({
  rows: [] as any[],
  ads: [] as any[],
  // the real useAdApprovals, through the real SWR, reads the mocked fetch
  realAds: false,
  // the same array, as SWR keeps its data between renders
  drafts: [] as any[],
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
// The ad decisions are the real hook, so the requests it sends are checked
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetch,
}));
vi.mock(
  '@gitroom/frontend/components/approvals/approvals.hooks',
  async (importOriginal) => {
    const actual = await importOriginal<any>();
    return {
      ...actual,
      useProviderNames: () => ({ data: { x: 'X' } }),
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
          PASSED: 4,
          FAILED: 1,
        },
      }),
      useAdApprovals: (orgIds: string[] | null) =>
        state.realAds
          ? actual.useAdApprovals(orgIds)
          : { data: state.ads, mutate: adsMutate },
      useDraftApprovals: () => ({ data: state.drafts }),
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

const select = (name: string) => fireEvent.click(screen.getByText(name));

// decided elsewhere: the list fetched again no longer has it
const leavesTheList = (key: string) =>
  adsMutate.mockImplementationOnce(
    async () => (state.ads = state.ads.filter((item) => item.key !== key))
  );

// The modal opened last, rendered with a close that does nothing
const renderModal = () => {
  const { children } = openModal.mock.calls.at(-1)[0];
  return render(<>{children(vi.fn())}</>);
};

beforeEach(() => {
  state.rows = [campaign()];
  state.ads = [adItem(), proposalItem(), changesItem()];
  state.realAds = false;
  fetch.mockResolvedValue(answer({ ok: true, campaign: {} }));
  mutate.mockResolvedValue(undefined);
  adsMutate.mockImplementation(async () => state.ads);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('DesktopApprovals with ad items', () => {
  it('the awaiting tab lists ad items after the campaigns with their kind', () => {
    const { container } = render(<DesktopApprovals />);
    const text = container.textContent || '';
    expect(text.indexOf('Holiday Drop')).toBeLessThan(
      text.indexOf('Spring sale')
    );
    expect(text.indexOf('Spring sale')).toBeLessThan(
      text.indexOf('Winter drop')
    );
    expect(text.indexOf('Winter drop')).toBeLessThan(text.indexOf('Evergreen'));
    expect(screen.getByText('Ad campaign')).toBeTruthy();
    expect(screen.getByText('V2 proposal')).toBeTruthy();
    expect(screen.getByText('Ad changes')).toBeTruthy();
    expect(screen.getByText('Awaiting approval (4)')).toBeTruthy();

    // other tabs stay post campaigns only
    fireEvent.click(screen.getByText('Boosted'));
    expect(screen.queryByText('Spring sale')).toBeNull();
  });

  it('the rail count adds the ad items', () => {
    render(<DesktopApprovals />);
    // 2 awaiting post campaigns and 3 ad items
    expect(screen.getByText('5')).toBeTruthy();
  });

  it('approving an ad calls the ads approve', async () => {
    render(<DesktopApprovals />);
    select('Spring sale');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/ads/a1/approve', {
        method: 'POST',
        body: JSON.stringify({ expectedUpdatedAt: '2026-12-08T09:00:00.000Z' }),
      })
    );
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Approved · ALYA Spring sale',
        'success'
      )
    );
    expect(mutate).toHaveBeenCalled();

    select('Evergreen');
    fireEvent.click(screen.getByText('Approve'));
    await waitFor(() =>
      expect(fetch).toHaveBeenLastCalledWith('/ads/a3/changes/approve', {
        method: 'POST',
        body: JSON.stringify({ expectedUpdatedAt: '2026-12-08T09:00:00.000Z' }),
      })
    );
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Changes approved · Gamelo Evergreen',
        'success'
      )
    );
  });

  it('approving a proposal sends the version it showed', async () => {
    render(<DesktopApprovals />);
    select('Winter drop');
    fireEvent.click(screen.getByText('Approve'));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/ads/a2/proposal/approve', {
        method: 'POST',
        body: JSON.stringify({ expectedUpdatedAt: '2026-12-08T10:15:00.000Z' }),
      })
    );
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'V2 approved · ALYA Winter drop',
        'success'
      )
    );
  });

  it('an ad over the limit stays with the max-fits toast', async () => {
    fetch.mockResolvedValueOnce(
      answer({ ok: false, reason: 'OVER_LIMIT', maxDailyCents: 3000 })
    );
    render(<DesktopApprovals />);
    select('Spring sale');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'This budget does not fit the spending limit. The most that fits is $30.00 a day.',
        'warning'
      )
    );
    await waitFor(() => expect(mutate).toHaveBeenCalled());
    // still selected: the next arrow decides the same item
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(fetch).toHaveBeenLastCalledWith('/ads/a1/approve', {
      method: 'POST',
      body: JSON.stringify({ expectedUpdatedAt: '2026-12-08T09:00:00.000Z' }),
    });
  });

  it('failing checks and a missing account keep the item with the Ads copy', async () => {
    fetch.mockResolvedValueOnce(
      answer({
        ok: false,
        campaign: {},
        checks: [
          { key: 'landing', ok: false, blocking: true },
          { key: 'variants', ok: false, blocking: true },
          { key: 'name', ok: true, blocking: true },
        ],
      })
    );
    fetch.mockResolvedValueOnce(answer({ ok: false, reason: 'NO_ACCOUNT' }));
    render(<DesktopApprovals />);
    select('Spring sale');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        '2 things to fix before it goes out.',
        'warning'
      )
    );
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Connect an ad account first',
        'warning'
      )
    );
    expect(fetch).toHaveBeenLastCalledWith('/ads/a1/approve', {
      method: 'POST',
      body: JSON.stringify({ expectedUpdatedAt: '2026-12-08T09:00:00.000Z' }),
    });
  });

  it('a 409 on an ad item that left the list drops it as already decided', async () => {
    fetch.mockResolvedValueOnce(answer({ message: 'changed' }, 409));
    leavesTheList('PROPOSAL:a2');
    render(<DesktopApprovals />);
    select('Winter drop');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'This campaign was already decided.',
        'warning'
      )
    );
    expect(adsMutate).toHaveBeenCalled();
    expect(screen.queryByText('Winter drop')).toBeNull();
    // the next item is selected
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(fetch).toHaveBeenLastCalledWith(
        '/ads/a3/changes/approve',
        expect.anything()
      )
    );
  });

  it('a 409 on an ad item still listed says it changed and keeps it selected', async () => {
    fetch.mockResolvedValueOnce(answer({ message: 'changed' }, 409));
    render(<DesktopApprovals />);
    select('Winter drop');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'This changed since you opened it. Check it again.',
        'warning'
      )
    );
    expect(show).not.toHaveBeenCalledWith(
      'This campaign was already decided.',
      'warning'
    );
    expect(screen.getByText('Awaiting approval (4)')).toBeTruthy();
    // still selected: the next arrow decides the same item
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(fetch).toHaveBeenLastCalledWith(
      '/ads/a2/proposal/approve',
      expect.anything()
    );
  });

  it('a 500 or a failed request on an ad keeps it with the failure toast', async () => {
    fetch.mockResolvedValueOnce(answer({ message: 'boom' }, 500));
    fetch.mockRejectedValueOnce(new Error('offline'));
    render(<DesktopApprovals />);
    select('Winter drop');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Could not save your decision',
        'warning'
      )
    );
    await waitFor(() => expect(adsMutate).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => expect(show).toHaveBeenCalledTimes(2));
    expect(show).toHaveBeenLastCalledWith(
      'Could not save your decision',
      'warning'
    );
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/ads/a2/proposal/approve',
      '/ads/a2/proposal/approve',
    ]);
    expect(screen.getByText('Awaiting approval (4)')).toBeTruthy();
  });

  it('a V2 approved but refused to start says so once it left the list', async () => {
    fetch.mockResolvedValueOnce(answer({ ok: false, reason: 'NO_ACCOUNT' }));
    leavesTheList('PROPOSAL:a2');
    render(<DesktopApprovals />);
    select('Winter drop');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'V2 is approved but did not start. Open it in Ads to start it.',
        'warning'
      )
    );
    expect(show).not.toHaveBeenCalledWith(
      'Connect an ad account first',
      'warning'
    );
  });

  it('a refused V2 still listed keeps the refusal toast', async () => {
    fetch.mockResolvedValueOnce(answer({ ok: false, reason: 'NO_ACCOUNT' }));
    render(<DesktopApprovals />);
    select('Winter drop');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Connect an ad account first',
        'warning'
      )
    );
  });

  it('pass on an ad asks first, then sends it back to draft', async () => {
    render(<DesktopApprovals />);
    select('Spring sale');
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(openModal).toHaveBeenCalledTimes(1);
    expect(openModal.mock.calls[0][0].title).toBe('Back to draft');
    expect(fetch).not.toHaveBeenCalled();

    renderModal();
    expect(
      screen.getByText(
        'Send Spring sale back to draft? It leaves Approvals until it is sent again.'
      )
    ).toBeTruthy();
    fireEvent.click(screen.getAllByText('Back to draft').at(-1) as HTMLElement);
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/ads/a1/back-to-draft', {
        method: 'POST',
      })
    );
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Back to draft · ALYA Spring sale',
        'success'
      )
    );
  });

  it('pass on a proposal or on changes discards them after the Ads confirm', async () => {
    render(<DesktopApprovals />);
    select('Winter drop');
    fireEvent.click(screen.getByText('Pass'));
    expect(openModal.mock.calls[0][0].title).toBe('Discard the V2 proposal?');
    renderModal();
    expect(
      screen.getByText(
        'What the agent wrote for V2 is discarded. V1 stays off; turn it back on from the campaign page.'
      )
    ).toBeTruthy();
    fireEvent.click(screen.getByText('Yes, discard it'));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/ads/a2/proposal/discard', {
        method: 'POST',
      })
    );
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'V2 discarded · ALYA Winter drop',
        'success'
      )
    );
    cleanup();

    render(<DesktopApprovals />);
    select('Evergreen');
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    renderModal();
    expect(
      screen.getByText(
        'Discard the changes waiting for approval? What is running stays as it is.'
      )
    ).toBeTruthy();
    fireEvent.click(
      screen.getAllByText('Discard changes').at(-1) as HTMLElement
    );
    await waitFor(() =>
      expect(fetch).toHaveBeenLastCalledWith('/ads/a3/changes/discard', {
        method: 'POST',
      })
    );
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Changes discarded · Gamelo Evergreen',
        'success'
      )
    );
  });

  it('rework is offered only on a proposal and sends the note', async () => {
    render(<DesktopApprovals />);
    select('Spring sale');
    expect(screen.queryByText('Rework')).toBeNull();
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(openModal).not.toHaveBeenCalled();

    select('Winter drop');
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(openModal).toHaveBeenCalledTimes(1);
    renderModal();
    fireEvent.change(document.querySelector('textarea') as HTMLElement, {
      target: { value: 'Keep the old budget' },
    });
    fireEvent.click(screen.getByText('Send for rework'));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/ads/a2/proposal/rewrite', {
        method: 'POST',
        body: JSON.stringify({ note: 'Keep the old budget' }),
      })
    );
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Sent for rework · ALYA Winter drop',
        'success'
      )
    );
  });

  it('the up arrow does nothing on an ad', () => {
    render(<DesktopApprovals />);
    for (const name of ['Spring sale', 'Winter drop', 'Evergreen']) {
      select(name);
      expect(screen.queryByText('Boost ×2')).toBeNull();
      fireEvent.keyDown(window, { key: 'ArrowUp' });
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(openModal).not.toHaveBeenCalled();
  });

  it('details open the campaign or the proposal in Ads', () => {
    render(<DesktopApprovals />);
    select('Spring sale');
    fireEvent.click(screen.getByText('Open in Ads'));
    expect(push).toHaveBeenLastCalledWith('/ads/a1');
    select('Winter drop');
    fireEvent.click(screen.getByText('Open in Ads'));
    expect(push).toHaveBeenLastCalledWith('/ads/a2/proposal');
    select('Evergreen');
    fireEvent.click(screen.getByText('Open in Ads'));
    expect(push).toHaveBeenLastCalledWith('/ads/a3');
  });

  it('a proposal shows the budget and counts it changes; changes without rows show none', () => {
    render(<DesktopApprovals />);
    select('Winter drop');
    expect(screen.getByText('Changed from V1')).toBeTruthy();
    expect(screen.getByText('$50.00')).toBeTruthy();
    expect(screen.getAllByText('$40.00').length).toBeGreaterThan(0);
    expect(screen.getByText('Copies')).toBeTruthy();
    select('Evergreen');
    expect(screen.queryByText('Copies')).toBeNull();
    expect(screen.getAllByText('Evergreen').length).toBe(2);
  });

  it("the limit line is formatted in the organization's currency", () => {
    state.rows = [
      campaign({ currency: 'BRL', remainingCents: 12570 }),
      campaign({ id: 'c2', name: 'City services', remainingCents: -2000 }),
    ];
    state.ads = [adItem({ currency: 'BRL', remainingCents: 30000 })];
    render(<DesktopApprovals />);
    // the post campaign's own budget stays in dollars
    expect(screen.getAllByText('$50').length).toBeGreaterThan(0);
    // the table row and the panel
    expect(
      screen.getAllByText(/^of R\$\s125,70 left this month$/)
    ).toHaveLength(2);

    select('City services');
    expect(screen.getAllByText("$20 over this month's limit")).toHaveLength(2);

    select('Spring sale');
    expect(screen.getAllByText(/^R\$\s40,00$/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/^of R\$\s300 left this month$/)).toHaveLength(
      2
    );
  });

  it('a negative remainder reads as over the limit in the rows', () => {
    state.rows = [campaign({ remainingCents: -2000 })];
    state.ads = [adItem({ remainingCents: -1550 })];
    const { container } = render(<DesktopApprovals />);
    // the campaign is selected: its row and its panel
    expect(screen.getAllByText("$20 over this month's limit")).toHaveLength(2);
    // the ad item is not: only its row
    expect(screen.getByText("$15.50 over this month's limit")).toBeTruthy();
    expect(container.textContent).not.toMatch(/of -|-\$/);
  });

  it('a single failing check reads as one thing', async () => {
    fetch.mockResolvedValueOnce(
      answer({
        ok: false,
        campaign: {},
        checks: [{ key: 'landing', ok: false, blocking: true }],
      })
    );
    render(<DesktopApprovals />);
    select('Spring sale');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        '1 thing to fix before it goes out.',
        'warning'
      )
    );
  });

  it('a hidden arrow on an ad is left to the page', () => {
    render(<DesktopApprovals />);
    select('Spring sale');
    // fireEvent answers false when the handler called preventDefault
    expect(fireEvent.keyDown(window, { key: 'ArrowUp' })).toBe(true);
    expect(fireEvent.keyDown(window, { key: 'ArrowDown' })).toBe(true);
    select('Winter drop');
    expect(fireEvent.keyDown(window, { key: 'ArrowUp' })).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    expect(openModal).not.toHaveBeenCalled();
  });

  it('/ads/approvals answering 500 still lists the post campaigns with a numeric count', async () => {
    state.realAds = true;
    fetch.mockImplementation(async (url: string) =>
      url.startsWith('/ads/approvals')
        ? answer({ statusCode: 500, message: 'Internal server error' }, 500)
        : answer({ ok: true, campaign: {} })
    );
    render(<DesktopApprovals />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/ads/approvals'));
    // let SWR settle the failed answer
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getAllByText('Holiday Drop').length).toBeGreaterThan(0);
    expect(screen.getByText('Awaiting approval (1)')).toBeTruthy();
    // the rail shows the post campaigns' 2, not NaN
    expect(screen.getByText('2')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN|undefined/);
  });
});
