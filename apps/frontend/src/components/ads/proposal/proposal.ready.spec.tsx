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
  discardProposal: vi.fn(),
  approveProposal: vi.fn(),
}));
const state = vi.hoisted(() => ({ mobile: false }));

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
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ id: 'u1', name: 'Lena Park' }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
  useAdActions: () => actions,
  useAdLimits: () => ({ data: undefined as any }),
}));

import { ProposalReady } from '@gitroom/frontend/components/ads/proposal/proposal.ready';

// Local times, so the labels read the same in every time zone
const at = (day: number, hour: number, minute: number) =>
  new Date(2026, 10, day, hour, minute).toISOString();

const campaign: any = {
  id: 'c1',
  organization: { id: 'o1', name: 'Gamelo' },
  currency: 'USD',
  name: 'Engine 2.0 launch',
  objective: 'SALES',
  status: 'PAUSED',
  platforms: ['META', 'GOOGLE_ADS'],
  audience: { ageMin: 18, ageMax: 35, interests: [] },
  dailyBudgetCents: 4000,
  version: 1,
  createdByAi: true,
  createdBy: null,
  editedBy: [],
  copies: [],
  assets: [],
  variants: [],
  deployments: [],
  connectedPlatforms: ['META', 'GOOGLE_ADS'],
  losingMoney: null,
  proposal: { id: 'p1', status: 'READY', version: 2 },
};

const step = (key: string, stepState: string, over: any = {}): any => ({
  key,
  platform: null,
  state: stepState,
  at: at(29, 19, 4),
  tries: 0,
  params: {},
  ...over,
});

const copy = (
  name: string,
  text: string,
  change: string,
  from: any = null
): any => ({
  id: `p-${name}`,
  name,
  text,
  author: 'AI',
  authorName: null,
  originalAiText: text,
  change,
  from,
});

const asset = (
  label: string,
  name: string,
  change: string,
  over: any = {}
) => ({
  id: `p-${label}`,
  label,
  mediaId: `m-${name}`,
  name,
  path: `/${name}`,
  thumbnail: null as any,
  kind: 'VIDEO',
  change,
  from: null as any,
  cutSeconds: null as any,
  ...over,
});

const proposal = (over: any = {}): any => ({
  id: 'p1',
  campaignId: 'c1',
  version: 2,
  fromVersion: 1,
  status: 'READY',
  startedAt: at(29, 19, 4),
  startedBy: { id: 'u1', name: 'Lena Park' },
  updatedAt: at(29, 19, 20),
  steps: [
    step('OFF', 'DONE', { platform: 'META' }),
    step('OFF', 'DONE', { platform: 'GOOGLE_ADS' }),
    step('READ', 'DONE'),
    step('COPIES', 'DONE'),
    step('CUT', 'DONE'),
    step('LIMITS', 'DONE', { params: { over: 0 } }),
  ],
  failure: null,
  results: {
    from: at(24, 9, 0),
    to: at(29, 19, 0),
    days: 6,
    variants: 6,
    platforms: 2,
    spentCents: 21240,
    revenueCents: 14870,
    purchases: 6,
    roas: 0.7,
  },
  findings: [
    {
      title: 'Video A beat Image B with every copy',
      body: 'The same text always sold more next to the video.',
      evidence: 'ROAS 1.4 · 0.8 against 0.9 · 0.5',
    },
    {
      title: 'The Aggressive copy sold nothing',
      body: 'Its clicks were also the most expensive.',
      evidence: 'v-05, v-06 · $67.10 spent · 0 purchases',
    },
  ],
  copies: [
    copy('Short', 'Engine 2.0 is here.', 'KEPT', {
      id: 'v1-Short',
      name: 'Short',
      text: 'Engine 2.0 is here.',
    }),
    copy('Long', 'Engine 2.0 is out.', 'REWRITTEN', {
      id: 'v1-Long',
      name: 'Long',
      text: 'Engine 2.0 lands Friday.',
    }),
    copy('Proof', 'Watch a full project rebuild.', 'REPLACED', {
      id: 'v1-Aggressive',
      name: 'Aggressive',
      text: 'Still waiting on builds?',
    }),
  ],
  assets: [
    asset('Video A', 'engine-trailer-20s.mp4', 'KEPT', {
      from: {
        id: 'v1-a',
        label: 'Video A',
        name: 'engine-trailer-20s.mp4',
        path: '/a',
        thumbnail: null,
      },
    }),
    asset('Video C', 'engine-trailer-10s.mp4', 'REPLACED', {
      from: {
        id: 'v1-b',
        label: 'Image B',
        name: 'mascot-lighting.png',
        path: '/b',
        thumbnail: null,
      },
      cutSeconds: 10,
    }),
  ],
  removed: [],
  dailyBudgetCents: 3000,
  agentDailyBudgetCents: 3000,
  fromDailyBudgetCents: 4000,
  budgetChange: 'LOWERED',
  cut: { fromLabel: 'Video A', label: 'Video C', seconds: 10, state: 'DONE' },
  editedBy: [],
  variants: ['Short', 'Long', 'Proof'].flatMap((name, index) =>
    ['Video A', 'Video C'].map((label, a) => ({
      code: `v2-0${index * 2 + a + 1}`,
      copyId: `p-${name}`,
      assetId: `p-${label}`,
      carried: index === 0 && a === 0,
    }))
  ),
  turnedOffBy: { id: 'u1', name: 'Lena Park' },
  turnedOffAt: at(29, 19, 4),
  notOff: [],
  ...over,
});

beforeEach(() => {
  state.mobile = false;
  mutate.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ProposalReady', () => {
  it('the ready proposal shows findings, changes and variants', () => {
    render(<ProposalReady campaign={campaign} proposal={proposal()} />);

    expect(screen.getByText('V1 is off on Meta and Google Ads')).toBeTruthy();
    expect(
      screen.getByText(
        'Turned off by Lena Park on Nov 29 at 7:04 PM. Final result: $212.40 spent, $148.70 back, ROAS 0.7. Nothing is being spent, and V2 does not start until someone approves it.'
      )
    ).toBeTruthy();
    expect(
      screen.getByText('Open V1 telemetry').closest('a')?.getAttribute('href')
    ).toBe('/ads/c1?tab=telemetry');

    expect(screen.getByText('What the agent read in V1')).toBeTruthy();
    expect(
      screen.getByText('Video A beat Image B with every copy')
    ).toBeTruthy();
    expect(screen.getByText('ROAS 1.4 · 0.8 against 0.9 · 0.5')).toBeTruthy();

    expect(screen.getByText('What changes in V2')).toBeTruthy();
    expect(
      screen.getByText('2 kept · 1 rewritten · 2 replaced · 1 lowered')
    ).toBeTruthy();
    const long = screen.getByText('Copy · Long').closest('tr') as HTMLElement;
    expect(within(long).getByText('Rewritten')).toBeTruthy();
    expect(within(long).getByText('Engine 2.0 lands Friday.')).toBeTruthy();
    const replaced = screen
      .getByText('Copy · Aggressive')
      .closest('tr') as HTMLElement;
    expect(within(replaced).getByText('Replaced')).toBeTruthy();
    expect(within(replaced).getByText('Proof.')).toBeTruthy();
    const cut = screen
      .getByText('Asset · Image B')
      .closest('tr') as HTMLElement;
    expect(
      within(cut).getByText('A 10 second cut of Video A, rendered locally.')
    ).toBeTruthy();
    const budget = screen.getByText('Daily budget', { selector: 'td *' });
    expect(
      within(budget.closest('tr') as HTMLElement).getByText('Lowered')
    ).toBeTruthy();

    expect(screen.getByText('V2 variants')).toBeTruthy();
    expect(screen.getByText('3 copies × 2 assets = 6 variants')).toBeTruthy();
    expect(screen.getAllByText('Carried over')).toHaveLength(1);
    expect(screen.getAllByText('New')).toHaveLength(5);
    expect(
      screen.getByText(
        'v2-01 carried over from V1. Results start again from zero.'
      )
    ).toBeTruthy();
    expect(screen.getByText('You, Lena Park')).toBeTruthy();
  });

  it('says the proposal also waits as a card in Approvals', () => {
    render(<ProposalReady campaign={campaign} proposal={proposal()} />);
    expect(
      screen.getByText(
        'This proposal is also waiting as a card in Approvals. Approving it in either place launches V2.'
      )
    ).toBeTruthy();
  });

  it('a ready proposal finished without its cut shows no failed cut', () => {
    render(
      <ProposalReady
        campaign={campaign}
        proposal={proposal({
          steps: [
            step('OFF', 'DONE', { platform: 'META' }),
            step('READ', 'DONE'),
            step('COPIES', 'DONE'),
            step('CUT', 'FAILED'),
            step('LIMITS', 'DONE', { params: { over: 0 } }),
          ],
          cut: {
            fromLabel: 'Video A',
            label: 'Video C',
            seconds: 10,
            state: 'FAILED',
          },
          assets: [asset('Video A', 'engine-trailer-20s.mp4', 'KEPT')],
        })}
      />
    );

    expect(document.body.textContent).not.toMatch(/could not be cut|Video C/);
  });

  it('approve launches V2 and opens the campaign', async () => {
    actions.approveProposal.mockResolvedValue({
      ok: true,
      data: { ok: true, campaign },
    });
    render(<ProposalReady campaign={campaign} proposal={proposal()} />);

    fireEvent.click(screen.getByText('Approve and launch V2'));

    await waitFor(() => expect(push).toHaveBeenCalledWith('/ads/c1'));
    // the proposal as it is on screen
    expect(actions.approveProposal).toHaveBeenCalledWith(
      'c1',
      proposal().updatedAt
    );
    expect(toast).toHaveBeenCalledWith(
      'V2 approved. Starting it on its platforms',
      'success'
    );
    expect(mutate).toHaveBeenCalled();
  });

  it('approve over the limit says so', async () => {
    actions.approveProposal.mockResolvedValue({
      ok: true,
      data: { ok: false, reason: 'OVER_LIMIT', maxDailyCents: 2000 },
    });
    render(<ProposalReady campaign={campaign} proposal={proposal()} />);

    fireEvent.click(screen.getByText('Approve and launch V2'));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'This budget does not fit the spending limit. The most that fits is $20.00 a day.',
        'warning'
      )
    );
    expect(push).not.toHaveBeenCalled();
  });

  it('discard asks and goes back to the campaign', async () => {
    confirm.mockResolvedValueOnce(false);
    render(<ProposalReady campaign={campaign} proposal={proposal()} />);

    fireEvent.click(screen.getByText('Discard proposal'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(actions.discardProposal).not.toHaveBeenCalled();

    confirm.mockResolvedValueOnce(true);
    actions.discardProposal.mockResolvedValue({ ok: true, data: campaign });
    fireEvent.click(screen.getByText('Discard proposal'));

    await waitFor(() => expect(push).toHaveBeenCalledWith('/ads/c1'));
    expect(actions.discardProposal).toHaveBeenCalledWith('c1');
    expect(toast).toHaveBeenCalledWith('Proposal discarded', 'success');
  });

  it('mobile puts the actions in the footer', () => {
    state.mobile = true;
    render(<ProposalReady campaign={campaign} proposal={proposal()} />);

    const footer = screen.getByTestId('ads-proposal-footer');
    expect(within(footer).getByText('Discard proposal')).toBeTruthy();
    expect(within(footer).getByText('Edit V2')).toBeTruthy();
    expect(within(footer).getByText('Approve and launch V2')).toBeTruthy();
    expect(screen.getByText('What changes in V2')).toBeTruthy();

    fireEvent.click(within(footer).getByText('Edit V2'));
    expect(push).toHaveBeenCalledWith('/ads/c1/proposal/edit');
  });
});
