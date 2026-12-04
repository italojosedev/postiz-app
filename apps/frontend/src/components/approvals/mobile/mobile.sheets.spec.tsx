// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const t: any = (_key: string, value: string, vars: any = {}) =>
  value.replace(/{{(\w+)}}/g, (_m, name) => String(vars[name]));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => t,
}));

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

const state = vi.hoisted(() => ({ rows: [] as any[] }));
vi.mock('@gitroom/frontend/components/approvals/approvals.hooks', () => ({
  useProviderNames: () => ({ data: { x: 'X', facebook: 'Meta' } }),
  useCampaignSummary: () => ({ data: state.rows }),
}));

import { PassSheet } from '@gitroom/frontend/components/approvals/mobile/pass.sheet';
import { ReworkSheet } from '@gitroom/frontend/components/approvals/mobile/rework.sheet';
import { DetailsSheet } from '@gitroom/frontend/components/approvals/mobile/details.sheet';
import { MobileSummary } from '@gitroom/frontend/components/approvals/mobile/mobile.summary';

const campaign = (over: any = {}) => ({
  id: 'c1',
  organization: { id: 'o1', name: 'ALYA' },
  name: 'Holiday Drop',
  status: 'AWAITING',
  publishDate: '2026-12-01T10:00:00.000Z',
  version: 1,
  copy: 'Line one\n\nLine two',
  imagePrompt: 'Gift box',
  imageUrl: null,
  budgetCents: 5000,
  videoSeconds: 20,
  renderMinutes: 45,
  channels: [
    {
      integrationId: 'i1',
      kind: 'POST_AND_AD',
      time: '10:00',
      name: 'Brand',
      picture: null,
      providerIdentifier: 'facebook',
      scheduledAt: '2026-12-01T10:00:00.000Z',
    },
  ],
  changes: [],
  reworkNote: null,
  passReason: null,
  decidedAt: null,
  failure: null,
  remainingCents: null,
  renderPosition: null,
  ...over,
});

afterEach(() => {
  cleanup();
  state.rows = [];
  push.mockReset();
});

describe('mobile sheets', () => {
  it('pass sheet calls onPick with BUDGET_TOO_HIGH', () => {
    const onPick = vi.fn();
    render(
      <PassSheet campaign={campaign() as any} onPick={onPick} onUndo={vi.fn()} />
    );
    fireEvent.click(screen.getByText('Budget is too high'));
    expect(onPick).toHaveBeenCalledWith('BUDGET_TOO_HIGH');
  });

  it('rework sheet keeps Send disabled for whitespace', () => {
    const onSend = vi.fn();
    render(
      <ReworkSheet
        campaign={campaign() as any}
        onSend={onSend}
        onCancel={vi.fn()}
      />
    );
    const send = screen.getByText('Send for rework') as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } });
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: ' Less urgent ' },
    });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    expect(onSend).toHaveBeenCalledWith('Less urgent');
  });

  it('details sheet shows "$100 with Boost" for a $50 budget', () => {
    render(
      <DetailsSheet
        campaign={campaign() as any}
        onClose={vi.fn()}
        onDecide={vi.fn()}
      />
    );
    expect(screen.getByText('$100 with Boost')).toBeTruthy();
    expect(screen.getByText(/^Post and ad · \d{1,2}:\d{2} [AP]M$/)).toBeTruthy();
    expect(screen.getByText('Local render, 1 video of 20 s')).toBeTruthy();
  });

  it('details sheet hides the render line without video', () => {
    render(
      <DetailsSheet
        campaign={campaign({ videoSeconds: null, renderMinutes: null }) as any}
        onClose={vi.fn()}
        onDecide={vi.fn()}
      />
    );
    expect(screen.queryByText(/Local render/)).toBeNull();
  });

  it('summary counts each status once and labels a passed row with its reason', () => {
    state.rows = [
      campaign({ id: 'a', status: 'APPROVED' }),
      campaign({ id: 'b', status: 'BOOSTED' }),
      campaign({ id: 'c', status: 'REWORKING', version: 1 }),
      campaign({
        id: 'd',
        name: 'Flash sale',
        status: 'PASSED',
        passReason: 'BUDGET_TOO_HIGH',
      }),
    ];
    render(<MobileSummary orgIds={null} />);
    for (const label of ['Approved', 'Boosted', 'Reworked', 'Passed']) {
      const counter = screen.getByTestId(`campaign-counter-${label}`);
      expect(counter.textContent).toBe(`${label}1`);
    }
    expect(screen.getByText('ALYA · $100 · 45 min')).toBeTruthy();
    expect(screen.getByText('ALYA · $50 · 45 min')).toBeTruthy();
    expect(screen.getByText('ALYA · Budget is too high')).toBeTruthy();
    expect(screen.getByText('ALYA · version 2 is being prepared')).toBeTruthy();
    fireEvent.click(screen.getByText('Open the calendar'));
    expect(push).toHaveBeenCalledWith('/launches');
  });
});
