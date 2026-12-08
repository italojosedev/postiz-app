// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

const replace = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({
  campaign: { data: undefined as any, error: undefined as any },
  proposal: { data: undefined as any, error: undefined as any },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useParams: () => ({ id: 'c1' }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@gitroom/frontend/components/layout/loading', () => ({
  LoadingComponent: () => <div>loading</div>,
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useAdCampaign: () => state.campaign,
  useAdProposal: () => state.proposal,
}));
vi.mock('@gitroom/frontend/components/ads/proposal/proposal.steps', () => ({
  ProposalSteps: ({ proposal }: any) => <div>steps {proposal.status}</div>,
}));
vi.mock('@gitroom/frontend/components/ads/proposal/proposal.ready', () => ({
  ProposalReady: () => <div>ready</div>,
}));
vi.mock('@gitroom/frontend/components/ads/proposal/proposal.edit', () => ({
  ProposalEdit: () => <div>editing</div>,
}));

import {
  ProposalEditRoute,
  ProposalRoute,
} from '@gitroom/frontend/components/ads/proposal/proposal.route';

const campaign = {
  id: 'c1',
  name: 'Engine 2.0 launch',
  organization: { id: 'o1', name: 'Gamelo' },
  version: 1,
};

beforeEach(() => {
  state.campaign = { data: campaign, error: undefined };
  state.proposal = { data: undefined, error: undefined };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ProposalRoute', () => {
  it('picks the screen by the status of the proposal', () => {
    const { rerender } = render(<ProposalRoute />);
    expect(screen.getByText('loading')).toBeTruthy();

    for (const status of ['WORKING', 'ON_HOLD', 'STOPPED']) {
      state.proposal = { data: { id: 'p1', status }, error: undefined };
      rerender(<ProposalRoute />);
      expect(screen.getByText(`steps ${status}`)).toBeTruthy();
    }

    state.proposal = { data: { id: 'p1', status: 'READY' }, error: undefined };
    rerender(<ProposalRoute />);
    expect(screen.getByText('ready')).toBeTruthy();

    state.proposal = { data: null, error: undefined };
    rerender(<ProposalRoute />);
    expect(
      screen.getByText('This campaign has no open proposal.')
    ).toBeTruthy();
    expect(
      screen.getByText('‹ Engine 2.0 launch').closest('a')?.getAttribute('href')
    ).toBe('/ads/c1');
  });

  it('a campaign that fails to load is not found', () => {
    state.campaign = { data: undefined, error: new Error('404') };
    render(<ProposalRoute />);
    expect(screen.getByText('This campaign was not found.')).toBeTruthy();
  });

  it('a failed refresh keeps what was loaded on screen', () => {
    // SWR keeps the last data when a revalidation (on focus, a poll) fails
    state.proposal = {
      data: { id: 'p1', status: 'READY' },
      error: new Error('network'),
    };
    const { unmount } = render(<ProposalEditRoute />);
    expect(screen.getByText('editing')).toBeTruthy();
    expect(screen.queryByText('This campaign was not found.')).toBeNull();
    unmount();

    state.campaign = { data: campaign, error: new Error('network') };
    state.proposal = {
      data: { id: 'p1', status: 'WORKING' },
      error: undefined,
    };
    render(<ProposalRoute />);
    expect(screen.getByText('steps WORKING')).toBeTruthy();
    expect(screen.queryByText('This campaign was not found.')).toBeNull();
  });

  it('the editor opens a ready proposal', () => {
    state.proposal = { data: { id: 'p1', status: 'READY' }, error: undefined };
    render(<ProposalEditRoute />);
    expect(screen.getByText('editing')).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it('the editor sends a proposal that is not ready back to it', async () => {
    state.proposal = {
      data: { id: 'p1', status: 'WORKING' },
      error: undefined,
    };
    render(<ProposalEditRoute />);
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('/ads/c1/proposal')
    );
  });
});
