// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

vi.mock('@gitroom/frontend/components/approvals/approvals.hooks', () => ({
  useProviderNames: () => ({
    data: { x: 'X', facebook: 'Meta', listmonk: 'E-mail' },
  }),
}));

import {
  channelLabels,
  formatMoney,
  formatRender,
  whatGetsMade,
} from '@gitroom/frontend/components/approvals/campaign.format';
import { CampaignCard } from '@gitroom/frontend/components/approvals/campaign.card';
import type { CampaignView } from '@gitroom/frontend/components/approvals/approvals.hooks';

const channel = (
  id: string,
  name: string,
  kind: any,
  providerIdentifier: string
) => ({
  integrationId: id,
  kind,
  time: '2026-12-01T10:00:00',
  name,
  picture: null as string | null,
  providerIdentifier,
  scheduledAt: '2026-12-01T10:00:00',
});

const campaign = (over: Partial<CampaignView> = {}): CampaignView => ({
  id: 'c1',
  organization: { id: 'o1', name: 'ALYA' },
  name: 'Holiday Drop',
  status: 'AWAITING',
  publishDate: '2026-12-01T10:00:00',
  version: 1,
  copy: 'The Holiday Drop is live.',
  imagePrompt: 'a box',
  imageUrl: null,
  budgetCents: 5000,
  videoSeconds: 20,
  renderMinutes: 45,
  channels: [
    channel('i1', 'Acme Official', 'POST_AND_AD', 'x'),
    channel('i2', 'Acme Store Page', 'POST', 'facebook'),
    channel('i3', 'Acme Newsletter', 'NEWSLETTER', 'listmonk'),
  ],
  changes: [],
  reworkNote: null,
  passReason: null,
  decidedAt: null,
  failure: null,
  currency: 'USD',
  remainingCents: 12570,
  renderPosition: null,
  workerLastSeenAt: null,
  renderWaiting: false,
  ...over,
});

describe('campaign.format', () => {
  it('formats money', () => {
    expect(formatMoney(5000)).toBe('$50');
    expect(formatMoney(12570)).toBe('$125.70');
  });

  it('formats the render time', () => {
    expect(formatRender(t, null)).toBe('No video');
    expect(formatRender(t, 45)).toBe('45 min');
    expect(formatRender(t, 120)).toBe('2 h');
    expect(formatRender(t, 70)).toBe('1 h 10');
  });

  it('says what gets made', () => {
    expect(whatGetsMade(t, campaign())).toBe(
      '3 posts · 1 image · 1 video, 20 s'
    );
    expect(
      whatGetsMade(
        t,
        campaign({ imagePrompt: null, imageUrl: null, videoSeconds: null })
      )
    ).toBe('3 posts');
  });

  it('lists the platforms, not the account names', () => {
    const names = { x: 'X', facebook: 'Meta', listmonk: 'E-mail' };
    expect(channelLabels(t, campaign(), names)).toBe('X · Meta · E-mail');
    expect(channelLabels(t, campaign(), {})).toBe('X · Facebook · Listmonk');
  });
});

describe('CampaignCard', () => {
  afterEach(() => cleanup());

  it('hides the "left this month" line when remainingCents is null', () => {
    render(<CampaignCard campaign={campaign({ remainingCents: null })} />);
    expect(screen.queryByText(/left this month/)).toBeNull();
    cleanup();
    render(<CampaignCard campaign={campaign()} />);
    expect(screen.getByText('of $125.70 left this month')).toBeTruthy();
  });

  it('shows the overspend for a negative remainder', () => {
    render(<CampaignCard campaign={campaign({ remainingCents: -2000 })} />);
    expect(screen.getByText("$20 over this month's limit")).toBeTruthy();
  });

  it('shows "Version 2" and the changes box for version 2', () => {
    render(
      <CampaignCard
        campaign={campaign({
          version: 2,
          reworkNote: 'Make it punchier',
          changes: [{ label: 'Tone', from: 'Playful', to: 'Urgency removed' }],
        })}
      />
    );
    expect(screen.getByText('Version 2')).toBeTruthy();
    expect(
      screen.getByText('Changed from version 1, after your note')
    ).toBeTruthy();
    expect(screen.getByText('Tone')).toBeTruthy();
    expect(screen.getByText('Playful')).toBeTruthy();
    fireEvent.click(screen.getByText('See note'));
    expect(screen.getByText('Make it punchier')).toBeTruthy();
  });

  it('shows no changes box for version 1', () => {
    render(<CampaignCard campaign={campaign()} />);
    expect(screen.queryByText(/Changed from version/)).toBeNull();
  });

  it('shows "No video" for renderMinutes null', () => {
    render(
      <CampaignCard
        campaign={campaign({ renderMinutes: null, videoSeconds: null })}
      />
    );
    expect(screen.getByText('No video')).toBeTruthy();
  });
});
