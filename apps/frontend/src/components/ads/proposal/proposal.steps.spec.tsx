// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());
const mutate = vi.hoisted(() => vi.fn());
const actions = vi.hoisted(() => ({
  cancelProposal: vi.fn(),
  retryProposal: vi.fn(),
  skipCut: vi.fn(),
  finishProposal: vi.fn(),
}));
const state = vi.hoisted(() => ({ mobile: false, limits: undefined as any }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('swr', () => ({ useSWRConfig: () => ({ mutate }) }));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: confirm,
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
  useAdActions: () => actions,
  useAdLimits: () => ({ data: state.limits }),
}));

import { ProposalSteps } from '@gitroom/frontend/components/ads/proposal/proposal.steps';

// Local times, so the labels read the same in every time zone
const at = (hour: number, minute: number) =>
  new Date(2026, 11, 8, hour, minute).toISOString();

const deployment = (platform: string, dailyBudgetCents: number) => ({
  platform,
  account: { id: `a-${platform}`, name: 'Ads', status: 'CONNECTED' },
  dailyBudgetCents,
  nativeType: platform === 'META' ? 'OUTCOME_SALES' : 'SEARCH',
  texts: [] as any[],
  interests: [] as any[],
  syncStatus: 'SYNCED',
  syncError: null as any,
  syncedAt: null as any,
});

const campaign = (over: any = {}): any => ({
  id: 'c1',
  organization: { id: 'o1', name: 'Gamelo' },
  currency: 'USD',
  name: 'Engine 2.0 launch',
  objective: 'SALES',
  status: 'PAUSED',
  platforms: ['META', 'GOOGLE_ADS'],
  dailyBudgetCents: 3600,
  version: 1,
  createdByAi: true,
  createdBy: null,
  editedBy: [],
  copies: [],
  assets: [],
  variants: [],
  hasPendingChanges: false,
  deployments: [deployment('META', 2000), deployment('GOOGLE_ADS', 1600)],
  connectedPlatforms: ['META', 'GOOGLE_ADS'],
  losingMoney: null,
  proposal: { id: 'p1', status: 'WORKING', version: 2 },
  ...over,
});

const step = (key: string, stepState: string, over: any = {}): any => ({
  key,
  platform: null,
  state: stepState,
  at: null,
  tries: 0,
  params: {},
  ...over,
});

const copy = (name: string, change: string, from: string | null = null) => ({
  id: `p-${name}`,
  name,
  text: `${name} text`,
  author: 'AI',
  authorName: null as any,
  originalAiText: `${name} text`,
  change,
  from: from ? { id: `v1-${from}`, name: from, text: `${from} text` } : null,
});

const proposal = (over: any = {}): any => ({
  id: 'p1',
  campaignId: 'c1',
  version: 2,
  fromVersion: 1,
  status: 'WORKING',
  startedAt: at(19, 4),
  startedBy: { id: 'u1', name: 'Lena Park' },
  updatedAt: at(19, 6),
  steps: [
    step('OFF', 'DONE', {
      platform: 'META',
      at: at(19, 4),
      params: { nativeType: 'OUTCOME_SALES' },
    }),
    step('OFF', 'DONE', {
      platform: 'GOOGLE_ADS',
      at: at(19, 4),
      params: { nativeType: 'SEARCH' },
    }),
    step('READ', 'DONE', { at: at(19, 5) }),
    step('COPIES', 'RUNNING', {
      at: at(19, 6),
      params: { written: 2, total: 3 },
    }),
    step('CUT', 'NEXT'),
    step('LIMITS', 'NEXT'),
  ],
  failure: null,
  results: {
    from: at(9, 0),
    to: at(19, 0),
    days: 6,
    variants: 6,
    platforms: 2,
    spentCents: 21240,
    revenueCents: 14870,
    purchases: 6,
    roas: 0.7,
  },
  findings: [],
  copies: [],
  assets: [],
  removed: [],
  dailyBudgetCents: 3600,
  agentDailyBudgetCents: 3600,
  fromDailyBudgetCents: 3600,
  budgetChange: 'KEPT',
  cut: {
    fromLabel: 'Video A',
    label: 'Video C',
    seconds: 15,
    state: 'WAITING',
  },
  editedBy: [],
  variants: [],
  turnedOffBy: { id: 'u1', name: 'Lena Park' },
  turnedOffAt: at(19, 4),
  notOff: [],
  ...over,
});

const row = (key: string, index = 0) =>
  document.querySelectorAll(`[data-step="${key}"]`)[index] as HTMLElement;

const onHold = () =>
  proposal({
    status: 'ON_HOLD',
    steps: [
      step('OFF', 'DONE', {
        platform: 'META',
        at: at(19, 4),
        params: { nativeType: 'OUTCOME_SALES' },
      }),
      step('OFF', 'FAILED', {
        platform: 'GOOGLE_ADS',
        at: at(19, 6),
        tries: 3,
        params: { reason: 'ACCOUNT_EXPIRED', tries: 3 },
      }),
      step('READ', 'NEXT'),
      step('COPIES', 'NEXT'),
      step('CUT', 'NEXT'),
      step('LIMITS', 'NEXT'),
    ],
    failure: {
      step: 2,
      key: 'OFF',
      platform: 'GOOGLE_ADS',
      reason: 'ACCOUNT_EXPIRED',
      at: at(19, 6),
    },
    results: null,
    cut: null,
    notOff: ['GOOGLE_ADS'],
  });

const stoppedAtCut = (over: any = {}) =>
  proposal({
    status: 'STOPPED',
    steps: [
      step('OFF', 'DONE', {
        platform: 'META',
        at: at(19, 4),
        params: { nativeType: 'OUTCOME_SALES' },
      }),
      step('OFF', 'DONE', {
        platform: 'GOOGLE_ADS',
        at: at(19, 4),
        params: { nativeType: 'SEARCH' },
      }),
      step('READ', 'DONE', { at: at(19, 5) }),
      step('COPIES', 'DONE', {
        at: at(19, 7),
        params: { written: 3, total: 3 },
      }),
      step('CUT', 'FAILED', { at: at(19, 12), tries: 4 }),
      step('LIMITS', 'NEXT'),
    ],
    failure: {
      step: 5,
      key: 'CUT',
      platform: null,
      reason: 'TIMEOUT',
      at: at(19, 12),
    },
    copies: [
      copy('Short', 'KEPT', 'Short'),
      copy('Long', 'REWRITTEN', 'Long'),
      copy('Proof', 'REPLACED', 'Aggressive'),
    ],
    assets: [
      {
        id: 'p-a1',
        label: 'Video A',
        mediaId: 'm1',
        name: 'a.mp4',
        path: '/a.mp4',
        thumbnail: null,
        kind: 'VIDEO',
        change: 'KEPT',
        from: null,
        cutSeconds: null,
      },
    ],
    cut: {
      fromLabel: 'Video A',
      label: 'Video C',
      seconds: 15,
      state: 'FAILED',
    },
    ...over,
  });

const ok = (data: any = {}) => ({ ok: true, data });

beforeEach(() => {
  state.mobile = false;
  state.limits = undefined;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ProposalSteps', () => {
  it('the steps show done, now, next and on hold', () => {
    const { rerender } = render(
      <ProposalSteps campaign={campaign()} proposal={proposal()} />
    );
    expect(screen.getByText('Turning V1 off and writing V2')).toBeTruthy();
    expect(
      screen.getByText('3 of 6 steps done · started at 7:04 PM')
    ).toBeTruthy();

    expect(row('OFF').dataset.state).toBe('DONE');
    expect(row('OFF').textContent).toContain('V1 turned off on Meta');
    expect(row('OFF').textContent).toContain(
      'Sales (OUTCOME_SALES) paused. Asked for by Lena Park.'
    );
    expect(row('OFF').textContent).toContain('7:04 PM');
    expect(row('OFF', 1).textContent).toContain('V1 turned off on Google Ads');
    expect(row('READ').textContent).toContain('Results of V1 read');
    expect(row('READ').textContent).toContain(
      '6 days, 6 variants, 2 platforms. Final: $212.40 spent, ROAS 0.7.'
    );
    expect(row('COPIES').dataset.state).toBe('RUNNING');
    expect(row('COPIES').textContent).toContain('Writing the new copies');
    expect(row('COPIES').textContent).toContain(
      '2 of 3 written, using the Brand Voice of Gamelo.'
    );
    expect(row('COPIES').textContent).toContain('now');
    expect(row('CUT').textContent).toContain('Cut Video C from Video A');
    expect(row('CUT').textContent).toContain('next');
    expect(row('LIMITS').textContent).toContain(
      'Check the Google character limits'
    );
    expect(row('LIMITS').textContent).toContain(
      'Headlines 30, descriptions 90.'
    );
    expect(row('LIMITS').textContent).toContain('last');

    // every OFF is done, so nothing is spent whatever happens
    expect(screen.getByText('Nothing is being spent.')).toBeTruthy();
    expect(
      screen.getByText(
        'Cancelling stops the agent and discards what it wrote. V1 stays off; turn it back on from the campaign page.'
      )
    ).toBeTruthy();
    expect(
      (screen.getByText('Approve and launch V2') as HTMLButtonElement).disabled
    ).toBe(true);

    rerender(<ProposalSteps campaign={campaign()} proposal={onHold()} />);
    expect(
      screen.getByText('Stopped at step 2 of 6 · started at 7:04 PM')
    ).toBeTruthy();
    expect(row('OFF', 1).dataset.state).toBe('FAILED');
    expect(row('OFF', 1).textContent).toContain(
      'V1 could not be turned off on Google Ads'
    );
    expect(row('OFF', 1).textContent).toContain(
      'Google Ads answered “access expired”. Tried 3 times, the last at 7:06 PM.'
    );
    expect(row('READ').textContent).toContain('Read the results of V1');
    expect(row('READ').textContent).toContain(
      'Waits until V1 is off everywhere, so the final numbers are final.'
    );
    for (const key of ['READ', 'COPIES', 'CUT', 'LIMITS']) {
      expect(row(key).textContent).toContain('on hold');
    }
    // the cut is not known before the agent reads V1
    expect(row('CUT').textContent).toContain('Cut the new video');
    expect(screen.queryByText('Nothing is being spent.')).toBeNull();
    expect(screen.queryByText('Approve and launch V2')).toBeNull();
  });

  it('while the agent works, the aside names the card in Approvals', () => {
    render(<ProposalSteps campaign={campaign()} proposal={proposal()} />);
    expect(screen.getByText('You can leave this page.')).toBeTruthy();
    expect(
      screen.getByText(
        'When the proposal is ready you get a notification, a message on Telegram and a card in Approvals.'
      )
    ).toBeTruthy();
  });

  it('on hold offers try again and reconnect', async () => {
    state.limits = [
      {
        organization: { id: 'o1', name: 'Gamelo' },
        currency: 'USD',
        limitCents: 60000,
        warnPercent: 80,
        spentCents: 41260,
        committedDailyCents: 0,
        activeDailyCents: 0,
        runningCount: 0,
        daysLeft: 2,
        resetsOn: '2027-01-01',
        currencyLocked: true,
        reached: null,
      },
    ];
    actions.retryProposal.mockResolvedValue(ok(proposal()));
    render(<ProposalSteps campaign={campaign()} proposal={onHold()} />);

    const banner = screen.getByRole('alert');
    expect(banner.textContent).toContain('V1 is still spending on Google Ads');
    expect(banner.textContent).toContain(
      'Meta is off, but Google Ads refused the request: access expired. About $16.00 a day keeps going out until it is turned off.'
    );
    expect(
      within(banner)
        .getByText('Reconnect Google Ads')
        .closest('a')
        ?.getAttribute('href')
    ).toBe('/ads/connections');
    // the share of the platform that still spends, against the limit
    expect(screen.getByText('Spending limit')).toBeTruthy();
    expect(
      screen.getByText(
        'Admins of Gamelo were notified here and on Telegram at 7:06 PM. The proposal continues by itself once Google Ads is off.'
      )
    ).toBeTruthy();
    expect(
      screen
        .getAllByRole('button')
        .map(({ textContent }) => textContent)
        .filter((label) => label?.includes('proposal'))
    ).toEqual(['Cancel proposal']);

    fireEvent.click(within(banner).getByText('Try again'));
    await waitFor(() =>
      expect(actions.retryProposal).toHaveBeenCalledWith('c1')
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith('Trying again now.', 'success')
    );
    expect(mutate).toHaveBeenCalled();
  });

  it('a platform that fails to turn V1 off is blamed, not the agent', () => {
    // the workflow holds with ERROR, or TIMEOUT when the platform is silent
    const failed = (reason: string) => {
      const held = onHold();
      return {
        ...held,
        steps: held.steps.map((item: any) =>
          item.key === 'OFF' && item.state === 'FAILED'
            ? { ...item, params: { reason, tries: 3 } }
            : item
        ),
        failure: { ...held.failure, reason },
      };
    };
    const { rerender } = render(
      <ProposalSteps campaign={campaign()} proposal={failed('ERROR')} />
    );
    expect(screen.getByRole('alert').textContent).toContain(
      'Meta is off, but Google Ads refused the request: it refused the request.'
    );
    expect(row('OFF', 1).textContent).toContain(
      'Google Ads answered “it refused the request”.'
    );

    rerender(
      <ProposalSteps campaign={campaign()} proposal={failed('TIMEOUT')} />
    );
    expect(screen.getByRole('alert').textContent).toContain(
      'Meta is off, but Google Ads refused the request: it did not answer.'
    );
    expect(row('OFF', 1).textContent).toContain(
      'Google Ads answered “it did not answer”.'
    );
    expect(document.body.textContent).not.toContain('could not finish');
  });

  it('stopped at the cut offers propose without it', async () => {
    actions.skipCut.mockResolvedValue(ok(proposal()));
    actions.finishProposal.mockResolvedValue(
      ok(stoppedAtCut({ status: 'READY' }))
    );
    const { rerender } = render(
      <ProposalSteps campaign={campaign()} proposal={stoppedAtCut()} />
    );

    const banner = screen.getByRole('alert');
    expect(banner.textContent).toContain(
      'V1 is off, but the V2 proposal is not ready'
    );
    expect(banner.textContent).toContain(
      'The render machine did not answer, so Video C could not be cut. Nothing is being spent. The 3 new copies are written and kept.'
    );
    expect(row('COPIES').textContent).toContain('New copies written');
    expect(row('COPIES').textContent).toContain(
      'Short kept, Long rewritten, Proof replaces Aggressive.'
    );
    expect(row('CUT').textContent).toContain(
      'Video C could not be cut from Video A'
    );
    // the fixed text, never the lifetime tries of the step
    expect(row('CUT').textContent).toContain(
      'The local render machine did not answer. Tried twice, the last at 7:12 PM.'
    );
    expect(row('LIMITS').textContent).toContain('on hold');
    expect(
      screen.getByText(
        'Once the render machine is back, the agent continues from step 5.'
      )
    ).toBeTruthy();

    fireEvent.click(within(banner).getByText('Propose without Video C'));
    await waitFor(() => expect(actions.skipCut).toHaveBeenCalledWith('c1'));

    fireEvent.click(screen.getByText('Open the editor'));
    await waitFor(() =>
      expect(actions.finishProposal).toHaveBeenCalledWith('c1')
    );
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith('/ads/c1/proposal/edit')
    );
    expect(
      screen.getByText('Go to the campaign').closest('a')?.getAttribute('href')
    ).toBe('/ads/c1');

    // stopped before the cut was stored
    rerender(
      <ProposalSteps
        campaign={campaign()}
        proposal={stoppedAtCut({ cut: null })}
      />
    );
    expect(screen.getByText('Propose without the video')).toBeTruthy();
  });

  it('a stop while V1 still runs somewhere shows the danger banner', () => {
    const stopped = onHold();
    render(
      <ProposalSteps
        campaign={campaign()}
        proposal={{ ...stopped, status: 'STOPPED' }}
      />
    );
    const banner = screen.getByRole('alert');
    expect(banner.textContent).toContain('V1 is still spending on Google Ads');
    expect(banner.textContent).not.toContain('Nothing is being spent.');
    expect(screen.queryByText(/V1 is off, but/)).toBeNull();
  });

  it('cancel asks and discards', async () => {
    confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    actions.cancelProposal.mockResolvedValue(ok(campaign({ proposal: null })));
    render(<ProposalSteps campaign={campaign()} proposal={proposal()} />);

    fireEvent.click(screen.getByText('Cancel proposal'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm).toHaveBeenCalledWith(
      'The agent stops and what it wrote is discarded. V1 stays off; turn it back on from the campaign page.',
      'Yes, cancel it',
      'Cancel the V2 proposal?',
      'No, keep it',
      true
    );
    expect(actions.cancelProposal).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Cancel proposal'));
    await waitFor(() =>
      expect(actions.cancelProposal).toHaveBeenCalledWith('c1')
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith('/ads/c1'));
    expect(toast).toHaveBeenCalledWith('Proposal cancelled', 'success');
    expect(mutate).toHaveBeenCalled();
  });

  it('a proposal that changed meanwhile asks to open it again', async () => {
    actions.retryProposal.mockResolvedValue({ ok: false, status: 409 });
    render(<ProposalSteps campaign={campaign()} proposal={stoppedAtCut()} />);
    fireEvent.click(within(screen.getByRole('alert')).getByText('Try again'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'The proposal changed, open it again.',
        'warning'
      )
    );
    expect(mutate).toHaveBeenCalled();
  });

  it('mobile stacks the cards and keeps the actions in the footer', () => {
    state.mobile = true;
    render(<ProposalSteps campaign={campaign()} proposal={proposal()} />);
    expect(screen.getByTestId('ads-proposal-footer').textContent).toBe(
      'Cancel proposalApprove and launch V2'
    );
  });
});
