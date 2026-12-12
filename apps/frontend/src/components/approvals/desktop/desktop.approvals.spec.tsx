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
const show = vi.hoisted(() => vi.fn());
const openModal = vi.hoisted(() => vi.fn());
const useCampaigns = vi.hoisted(() => vi.fn());
const checkWorker = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({
  rows: [] as any[],
  waiting: [] as any[],
}));

vi.mock('swr', () => ({ useSWRConfig: () => ({ mutate }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show }),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal }),
}));
vi.mock('@gitroom/frontend/components/approvals/approvals.hooks', () => ({
  useProviderNames: () => ({ data: { x: 'X', facebook: 'Meta' } }),
  useApprovalOrganizations: () => ({
    data: [
      { id: 'o1', name: 'ALYA' },
      { id: 'o2', name: 'Gamelo' },
    ],
  }),
  useCampaigns,
  useRenderWaitingCampaigns: () => ({
    data: state.waiting,
    mutate: checkWorker,
  }),
  useCampaignCounts: () => ({
    data: {
      AWAITING: 2,
      REWORKING: 1,
      APPROVED: 12,
      BOOSTED: 2,
      PASSED: 4,
      FAILED: 1,
    },
  }),
  useCampaignDecision: () => decisions,
  useAdApprovals: () => ({ data: [] as any[] }),
  useAdApprovalDecision: () => ({}),
  useDraftApprovals: () => ({ data: [] as any[] }),
  useDraftApprovalDecision: () => ({}),
}));

import { DesktopApprovals } from '@gitroom/frontend/components/approvals/desktop/desktop.approvals';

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
  copy: 'Copy of the drop',
  imagePrompt: null,
  imageUrl: null,
  budgetCents: 5000,
  videoSeconds: null,
  renderMinutes: 45,
  channels: [
    channel('i1', 'Acme X', 'x'),
    channel('i2', 'Acme Meta', 'facebook'),
  ],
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

const two = () => [
  campaign(),
  campaign({
    id: 'c2',
    name: 'City services',
    organization: { id: 'o2', name: 'Gamelo' },
  }),
];

beforeEach(() => {
  state.rows = two();
  state.waiting = [];
  useCampaigns.mockImplementation(() => ({ data: state.rows }));
  decisions.approve.mockResolvedValue({
    ok: true,
    campaign: campaign({ status: 'APPROVED' }),
  });
  mutate.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('DesktopApprovals', () => {
  it('tabs show counts and switch the status filter', () => {
    render(<DesktopApprovals />);
    expect(useCampaigns).toHaveBeenLastCalledWith(['AWAITING'], null);
    expect(screen.getByText('12')).toBeTruthy();
    fireEvent.click(screen.getByText('Boosted'));
    expect(useCampaigns).toHaveBeenLastCalledWith(['BOOSTED'], null);
    expect(
      screen.queryByText('Arrow keys decide the selected campaign')
    ).toBeNull();
  });

  it('unchecking an organization removes it from the hook filter', () => {
    render(<DesktopApprovals />);
    fireEvent.click(screen.getByLabelText('ALYA'));
    expect(useCampaigns).toHaveBeenLastCalledWith(['AWAITING'], ['o2']);
    fireEvent.click(screen.getByLabelText('Gamelo'));
    expect(useCampaigns).toHaveBeenLastCalledWith(['AWAITING'], []);
  });

  it('unchecking every organization shows the empty state', () => {
    render(<DesktopApprovals />);
    expect(screen.getAllByText('Holiday Drop').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText('ALYA'));
    fireEvent.click(screen.getByLabelText('Gamelo'));
    expect(screen.getByText('No campaigns here.')).toBeTruthy();
    expect(screen.queryByText('Holiday Drop')).toBeNull();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(decisions.approve).not.toHaveBeenCalled();
  });

  it('arrow keys with a modifier or a key repeat do not decide', () => {
    render(<DesktopApprovals />);
    fireEvent.keyDown(window, { key: 'ArrowUp', metaKey: true });
    fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true });
    fireEvent.keyDown(window, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(window, { key: 'ArrowRight', repeat: true });
    expect(decisions.approve).not.toHaveBeenCalled();
    expect(decisions.boost).not.toHaveBeenCalled();
  });

  it('ArrowUp boosts and the toast says Boosted', async () => {
    decisions.boost.mockResolvedValue({
      ok: true,
      campaign: campaign({ status: 'BOOSTED' }),
    });
    render(<DesktopApprovals />);
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Boosted · ALYA Holiday Drop',
        'success'
      )
    );
  });

  it('a deleted channel is named Disconnected channel and has no icon', () => {
    state.rows = [
      campaign({
        status: 'FAILED',
        decidedAt: '2026-12-01T09:42:00',
        channels: [
          {
            ...channel('i1', 'Disconnected channel', ''),
            providerIdentifier: '',
          },
        ],
        failure: {
          at: '2026-12-01T09:42:00',
          channels: [{ integrationId: 'i1', problem: 'DISCONNECTED' }],
        },
      }),
    ];
    const { container } = render(<DesktopApprovals />);
    expect(
      screen.getByText('Approve without Disconnected channel')
    ).toBeTruthy();
    expect(screen.getByText('Reconnect Disconnected channel')).toBeTruthy();
    expect(
      container.querySelector('img[src="/icons/platforms/.png"]')
    ).toBeNull();
  });

  it('ArrowRight approves the selected campaign and selects the next', async () => {
    render(<DesktopApprovals />);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(decisions.approve).toHaveBeenCalledWith('c1', undefined)
    );
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Approved · ALYA Holiday Drop',
        'success'
      )
    );
    expect(mutate).toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(decisions.approve).toHaveBeenLastCalledWith('c2', undefined)
    );
  });

  it('a 409 toasts, revalidates and selects the next row', async () => {
    decisions.approve.mockResolvedValueOnce({ ok: false, status: 409 });
    render(<DesktopApprovals />);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'This campaign was already decided.',
        'warning'
      )
    );
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(decisions.approve).toHaveBeenLastCalledWith('c2', undefined)
    );
  });

  it('a 409 on a retry clears the failure view', async () => {
    state.rows = [campaign()];
    decisions.approve.mockResolvedValueOnce({
      ok: true,
      campaign: campaign({
        status: 'FAILED',
        decidedAt: '2026-12-01T09:42:00',
        failure: {
          at: '2026-12-01T09:42:00',
          channels: [{ integrationId: 'i1', problem: 'DISCONNECTED' }],
        },
      }),
    });
    decisions.approve.mockResolvedValueOnce({ ok: false, status: 409 });
    render(<DesktopApprovals />);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await screen.findByText('Could not approve this campaign');
    fireEvent.click(screen.getByText('Try again'));
    await waitFor(() =>
      expect(screen.queryByText('Could not approve this campaign')).toBeNull()
    );
  });

  it('shows the error toast and re-enables the buttons when the request throws', async () => {
    decisions.approve.mockRejectedValueOnce(new Error('network'));
    render(<DesktopApprovals />);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Could not save your decision',
        'warning'
      )
    );
    await waitFor(() =>
      expect(
        (screen.getByText('Approve').closest('button') as HTMLButtonElement)
          .disabled
      ).toBe(false)
    );
  });

  it('ignores arrow keys while a request is in flight', async () => {
    let release: (value: any) => void = () => undefined;
    decisions.approve.mockReturnValueOnce(
      new Promise((resolve) => (release = resolve))
    );
    render(<DesktopApprovals />);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(
        (screen.getByText('Approve').closest('button') as HTMLButtonElement)
          .disabled
      ).toBe(true)
    );
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(decisions.approve).toHaveBeenCalledTimes(1);
    release({ ok: true, campaign: campaign({ status: 'APPROVED' }) });
    await waitFor(() => expect(show).toHaveBeenCalled());
  });

  it('ignores arrow keys while a modal is open', () => {
    render(<DesktopApprovals />);
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(openModal).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(decisions.approve).not.toHaveBeenCalled();
  });

  it('a FAILED answer keeps the row and a successful retry clears the failure view', async () => {
    state.rows = [campaign()];
    decisions.approve.mockResolvedValueOnce({
      ok: true,
      campaign: campaign({
        status: 'FAILED',
        decidedAt: '2026-12-01T09:42:00',
        failure: {
          at: '2026-12-01T09:42:00',
          channels: [{ integrationId: 'i1', problem: 'DISCONNECTED' }],
        },
      }),
    });
    render(<DesktopApprovals />);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await screen.findByText('Could not approve this campaign');
    expect(screen.getByText('Reconnect X')).toBeTruthy();
    fireEvent.click(screen.getByText('Try again'));
    await waitFor(() => expect(decisions.approve).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByText('Could not approve this campaign')).toBeNull()
    );
  });

  it('shows the error toast when the request is rejected', async () => {
    decisions.approve.mockResolvedValueOnce({ ok: false, status: 500 });
    render(<DesktopApprovals />);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(show).toHaveBeenCalledWith(
        'Could not save your decision',
        'warning'
      )
    );
  });

  it('ignores arrow keys on tabs that cannot be decided', () => {
    render(<DesktopApprovals />);
    fireEvent.click(screen.getByText('Boosted'));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(decisions.approve).not.toHaveBeenCalled();
  });

  it('ArrowLeft opens the pass modal', () => {
    render(<DesktopApprovals />);
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(openModal).toHaveBeenCalledTimes(1);
    expect(decisions.pass).not.toHaveBeenCalled();
  });

  it('arrow keys do nothing while typing in an input', () => {
    render(<DesktopApprovals />);
    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: 'ArrowRight' });
    expect(decisions.approve).not.toHaveBeenCalled();
    input.remove();
  });

  it('a FAILED campaign shows Approve without X and Reconnect X', () => {
    state.rows = [
      campaign({
        status: 'FAILED',
        decidedAt: '2026-12-01T09:42:00',
        failure: {
          at: '2026-12-01T09:42:00',
          channels: [
            { integrationId: 'i1', problem: 'DISCONNECTED' },
            { integrationId: 'i2', problem: 'HELD_BACK' },
          ],
        },
      }),
    ];
    render(<DesktopApprovals />);
    fireEvent.click(screen.getByText('Approve without X'));
    expect(decisions.approve).toHaveBeenCalledWith('c1', ['i1']);
    fireEvent.click(screen.getByText('Reconnect X'));
    expect(push).toHaveBeenCalledWith('/launches');
    expect(screen.getByText('Channel disconnected')).toBeTruthy();
    expect(screen.getByText('Held back')).toBeTruthy();
  });

  it('Failed tab shows the worker banner and the Render waiting pill', () => {
    const lastSeen = new Date(Date.now() - 40 * 60 * 1000).toISOString();
    state.rows = [
      campaign({ id: 'f1', name: 'Holiday Drop', status: 'FAILED' }),
    ];
    state.waiting = [
      campaign({
        id: 'w1',
        name: 'Mascot sticker pack',
        status: 'APPROVED',
        videoSeconds: 30,
        renderWaiting: true,
        workerLastSeenAt: lastSeen,
      }),
    ];
    render(<DesktopApprovals />);
    expect(screen.queryByText('Render waiting')).toBeNull();

    fireEvent.click(screen.getByText('Failed'));

    expect(
      screen.getByText('The local render worker is offline.')
    ).toBeTruthy();
    expect(
      screen.getByText(
        /It last checked in 40 minutes ago\. 1 video is waiting; approvals still schedule the posts\./
      )
    ).toBeTruthy();
    expect(screen.getByText('Not scheduled')).toBeTruthy();
    expect(screen.getAllByText('Render waiting').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('Check again'));
    expect(checkWorker).toHaveBeenCalled();

    // an already decided campaign offers no decision buttons
    fireEvent.click(screen.getByText('Mascot sticker pack'));
    expect(screen.queryByText('Boost ×2')).toBeNull();
  });
});
