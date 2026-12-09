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
const mutate = vi.hoisted(() => vi.fn());
const openModal = vi.hoisted(() => vi.fn());
const actions = vi.hoisted(() => ({
  editProposal: vi.fn(),
  rewriteProposal: vi.fn(),
  approveProposal: vi.fn(),
}));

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
  deleteDialog: vi.fn(),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal }),
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ id: 'u1', name: 'Lena Park' }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => false,
  useAdActions: () => actions,
  useAdLimits: () => ({ data: undefined as any }),
  useAdMedia: () => ({ data: undefined as any }),
}));

import { ProposalEdit } from '@gitroom/frontend/components/ads/proposal/proposal.edit';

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

const copy = (name: string, text: string, change: string): any => ({
  id: `p-${name}`,
  name,
  text,
  author: 'AI',
  authorName: null,
  originalAiText: text,
  change,
  from:
    change === 'NEW'
      ? null
      : { id: `v1-${name}`, name, text: change === 'KEPT' ? text : 'Old' },
});

const proposal: any = {
  id: 'p1',
  campaignId: 'c1',
  version: 2,
  fromVersion: 1,
  status: 'READY',
  startedAt: '2026-11-29T19:04:00.000Z',
  startedBy: { id: 'u1', name: 'Lena Park' },
  updatedAt: '2026-11-29T19:20:00.000Z',
  steps: [],
  failure: null,
  results: null,
  findings: [],
  copies: [
    copy('Short', 'Engine 2.0 is here.', 'KEPT'),
    copy('Long', 'Engine 2.0 is out.', 'REWRITTEN'),
    copy('Proof', 'Watch a full project rebuild, live and uncut.', 'NEW'),
  ],
  assets: [
    {
      id: 'p-a',
      label: 'Video A',
      mediaId: 'm-a',
      name: 'engine-trailer-20s.mp4',
      path: '/a',
      thumbnail: null,
      kind: 'VIDEO',
      change: 'KEPT',
      from: null,
      cutSeconds: null,
    },
  ],
  removed: [],
  dailyBudgetCents: 3000,
  agentDailyBudgetCents: 3000,
  fromDailyBudgetCents: 4000,
  budgetChange: 'LOWERED',
  cut: null,
  editedBy: [],
  variants: [],
  turnedOffBy: { id: 'u1', name: 'Lena Park' },
  turnedOffAt: '2026-11-29T19:04:00.000Z',
  notOff: [],
};

const texts = () =>
  screen.getAllByLabelText('Copy text') as HTMLTextAreaElement[];
const edits = () => screen.getByTestId('ads-proposal-edits');

beforeEach(() => {
  mutate.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ProposalEdit', () => {
  it("editing a copy shows the agent's text with restore", () => {
    render(<ProposalEdit campaign={campaign} proposal={proposal} />);
    expect(screen.getByText('Kept from V1')).toBeTruthy();
    expect(screen.getByText('Rewritten for V2')).toBeTruthy();
    expect(screen.getByText('New in V2')).toBeTruthy();
    expect(screen.queryByText('Restore')).toBeNull();

    fireEvent.change(texts()[2], {
      target: { value: 'Watch a full project rebuild in one take.' },
    });

    expect(
      screen.getByText(
        'The agent wrote: “Watch a full project rebuild, live and uncut.”'
      )
    ).toBeTruthy();
    fireEvent.click(screen.getByText('Restore'));

    expect(texts()[2].value).toBe(
      'Watch a full project rebuild, live and uncut.'
    );
    expect(screen.queryByText(/The agent wrote/)).toBeNull();
  });

  it('says the Approvals card is updated on save', () => {
    render(<ProposalEdit campaign={campaign} proposal={proposal} />);
    expect(
      screen.getByText(
        'The card in Approvals is updated when you save, so anyone reviewing it there sees the same version.'
      )
    ).toBeTruthy();
  });

  it('your edits can be undone one by one', () => {
    render(<ProposalEdit campaign={campaign} proposal={proposal} />);
    expect(within(edits()).getByText('No changes yet')).toBeTruthy();

    fireEvent.change(texts()[1], { target: { value: 'Engine 2.0 ships.' } });
    fireEvent.change(screen.getByLabelText('Daily budget'), {
      target: { value: '35.00' },
    });

    expect(
      within(edits()).getByText(
        "2 changes to the agent's proposal, not saved yet"
      )
    ).toBeTruthy();
    expect(within(edits()).getByText('Copy · Long')).toBeTruthy();
    expect(within(edits()).getByText('$30.00 became $35.00.')).toBeTruthy();

    fireEvent.click(within(edits()).getAllByText('Undo')[0]);
    expect(texts()[1].value).toBe('Engine 2.0 is out.');
    expect(within(edits()).queryByText('Copy · Long')).toBeNull();
    expect(within(edits()).getByText('$30.00 became $35.00.')).toBeTruthy();

    fireEvent.click(within(edits()).getByText('Undo'));
    expect(
      (screen.getByLabelText('Daily budget') as HTMLInputElement).value
    ).toBe('30.00');
    expect(within(edits()).getByText('No changes yet')).toBeTruthy();
  });

  it('rewrite sends the note', async () => {
    actions.rewriteProposal.mockResolvedValue({
      ok: true,
      data: { ...proposal, status: 'WORKING' },
    });
    render(<ProposalEdit campaign={campaign} proposal={proposal} />);
    const rewrite = screen.getByText('Rewrite proposal') as HTMLButtonElement;
    expect(rewrite.disabled).toBe(true);

    fireEvent.change(
      screen.getByLabelText('Or tell the agent what to change'),
      {
        target: { value: 'Talk about build times instead of lighting.' },
      }
    );
    fireEvent.click(rewrite);

    await waitFor(() => expect(push).toHaveBeenCalledWith('/ads/c1/proposal'));
    expect(actions.rewriteProposal).toHaveBeenCalledWith(
      'c1',
      'Talk about build times instead of lighting.'
    );
    expect(actions.editProposal).not.toHaveBeenCalled();
  });

  it('approve saves the edits first', async () => {
    actions.editProposal.mockResolvedValue({
      ok: true,
      data: { ...proposal, updatedAt: '2026-11-29T19:25:00.000Z' },
    });
    actions.approveProposal.mockResolvedValue({
      ok: true,
      data: { ok: true, campaign },
    });
    render(<ProposalEdit campaign={campaign} proposal={proposal} />);

    fireEvent.change(texts()[1], { target: { value: 'Engine 2.0 ships.' } });
    fireEvent.click(screen.getByText('Approve and launch V2'));

    await waitFor(() => expect(push).toHaveBeenCalledWith('/ads/c1'));
    expect(actions.editProposal).toHaveBeenCalledWith('c1', {
      expectedUpdatedAt: '2026-11-29T19:20:00.000Z',
      dailyBudgetCents: 3000,
      copies: [
        { id: 'p-Short', name: 'Short', text: 'Engine 2.0 is here.' },
        { id: 'p-Long', name: 'Long', text: 'Engine 2.0 ships.' },
        {
          id: 'p-Proof',
          name: 'Proof',
          text: 'Watch a full project rebuild, live and uncut.',
        },
      ],
      assets: [{ id: 'p-a', mediaId: 'm-a' }],
    });
    // the version just saved is the one approved
    expect(actions.approveProposal).toHaveBeenCalledWith(
      'c1',
      '2026-11-29T19:25:00.000Z'
    );
  });

  it('approve without edits approves the proposal as it was opened', async () => {
    actions.approveProposal.mockResolvedValue({
      ok: true,
      data: { ok: true, campaign },
    });
    render(<ProposalEdit campaign={campaign} proposal={proposal} />);

    fireEvent.click(screen.getByText('Approve and launch V2'));

    await waitFor(() => expect(push).toHaveBeenCalledWith('/ads/c1'));
    expect(actions.editProposal).not.toHaveBeenCalled();
    expect(actions.approveProposal).toHaveBeenCalledWith(
      'c1',
      '2026-11-29T19:20:00.000Z'
    );
  });

  it('a save that stays on the editor starts again from the saved rows', async () => {
    const added = copy('Proof B', 'Watch it build in one take.', 'NEW');
    const saved = {
      ...proposal,
      updatedAt: '2026-11-29T19:30:00.000Z',
      copies: [...proposal.copies, { ...added, author: 'HUMAN', id: 'p-new' }],
    };
    actions.editProposal.mockResolvedValue({ ok: true, data: saved });
    actions.approveProposal.mockResolvedValue({
      ok: true,
      data: { ok: false, reason: 'OVER_LIMIT', maxDailyCents: 2000 },
    });
    render(<ProposalEdit campaign={campaign} proposal={proposal} />);

    fireEvent.click(screen.getByText('Add a copy'));
    fireEvent.change(screen.getAllByLabelText('Copy name')[3], {
      target: { value: 'Proof B' },
    });
    fireEvent.change(texts()[3], {
      target: { value: 'Watch it build in one take.' },
    });
    fireEvent.click(screen.getByText('Approve and launch V2'));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'This budget does not fit the spending limit. The most that fits is $20.00 a day.',
        'warning'
      )
    );
    expect(push).not.toHaveBeenCalled();
    expect(within(edits()).getByText('No changes yet')).toBeTruthy();
    expect(
      (screen.getByText('Save changes') as HTMLButtonElement).disabled
    ).toBe(true);

    fireEvent.change(texts()[0], { target: { value: 'Engine 2.0 is live.' } });
    fireEvent.click(screen.getByText('Approve and launch V2'));

    await waitFor(() => expect(actions.editProposal).toHaveBeenCalledTimes(2));
    expect(actions.editProposal).toHaveBeenLastCalledWith('c1', {
      expectedUpdatedAt: '2026-11-29T19:30:00.000Z',
      dailyBudgetCents: 3000,
      copies: [
        { id: 'p-Short', name: 'Short', text: 'Engine 2.0 is live.' },
        { id: 'p-Long', name: 'Long', text: 'Engine 2.0 is out.' },
        {
          id: 'p-Proof',
          name: 'Proof',
          text: 'Watch a full project rebuild, live and uncut.',
        },
        { id: 'p-new', name: 'Proof B', text: 'Watch it build in one take.' },
      ],
      assets: [{ id: 'p-a', mediaId: 'm-a' }],
    });
  });

  it('a stale save says the proposal changed', async () => {
    actions.editProposal.mockResolvedValue({ ok: false, status: 409 });
    render(<ProposalEdit campaign={campaign} proposal={proposal} />);

    fireEvent.change(texts()[1], { target: { value: 'Engine 2.0 ships.' } });
    fireEvent.click(screen.getByText('Save changes'));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'The proposal changed, open it again.',
        'warning'
      )
    );
    expect(mutate).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});
