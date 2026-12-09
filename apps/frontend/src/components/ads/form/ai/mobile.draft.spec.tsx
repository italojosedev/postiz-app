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

const replace = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const actions = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  send: vi.fn(),
  checkLanding: vi.fn(),
  draft: vi.fn(),
  stopDraft: vi.fn(),
  retryDraft: vi.fn(),
  draftAgain: vi.fn(),
  writeCopy: vi.fn(),
}));

vi.mock('swr', () => ({
  useSWRConfig: () => ({ mutate: vi.fn() }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace }),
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
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: vi.fn(),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeCurrent: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ id: 'u1', name: 'Lena Park' }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => true,
  useAdOrganizations: () => ({
    data: [{ id: 'o1', name: 'Gamelo', adsCurrency: 'USD' }],
  }),
  useAdSalesSources: () => ({ data: [] as any[] }),
  useAdLeadSources: () => ({ data: [] as any[] }),
  useAdLimits: () => ({
    data: [
      {
        organization: { id: 'o1', name: 'Gamelo' },
        currency: 'USD',
        limitCents: 60000,
        warnPercent: 80,
        spentCents: 41260,
        committedDailyCents: 4000,
        runningCount: 2,
        daysLeft: 2,
        resetsOn: '2026-12-01T00:00:00.000Z',
        currencyLocked: true,
      },
    ],
  }),
  useAdMedia: () => ({ data: undefined as any }),
  useAdActions: () => actions,
  useAdCampaign: () => ({ data: undefined as any, error: undefined as any }),
}));

import { AdsForm } from '@gitroom/frontend/components/ads/form/ads.form';

const line = (key: string, value: any, over: any = {}) => ({
  key,
  author: 'AI',
  value,
  originalAi: value,
  rationale: '',
  note: null as any,
  editedById: null as any,
  editedBy: null as any,
  ...over,
});

const copy = (id: string, name: string, text: string) => ({
  id,
  name,
  text,
  author: 'AI',
  authorName: null as any,
  originalAiText: text,
  enabled: true,
  pending: false,
  locked: false,
});

const audience = {
  ageMin: 18,
  ageMax: 24,
  interests: [{ label: 'Students' }],
};

const allLines = () => [
  line('name', 'Engine 2.0 student plan'),
  line('objective', 'LEAD_GENERATION'),
  line('dailyBudget', 2500, { note: 'BUDGET_MINIMUM' }),
  line('landingUrl', 'https://gamelo.dev/students', { note: 'BRIEF_URL' }),
  line('audience', audience),
  line('platforms', ['META', 'GOOGLE_ADS'], { note: 'PLATFORMS_ALL' }),
  line('copyShort', 'Free for students.', { copyId: 'k1' }),
  line('copyLong', 'Learning game dev? Engine 2.0 is free.', { copyId: 'k2' }),
  line('copyAggressive', 'Get it before the semester ends.', {
    copyId: 'k3',
  }),
  line('assets', ['m-i1'], { note: 'ASSETS_NEWEST' }),
];

const campaign = (over: any = {}): any => ({
  id: 'c1',
  organization: { id: 'o1', name: 'Gamelo' },
  currency: 'USD',
  name: 'Engine 2.0 student plan',
  objective: 'LEAD_GENERATION',
  status: 'DRAFT',
  trackingKey: 'engine',
  landingUrl: 'https://gamelo.dev/students',
  platforms: ['META', 'GOOGLE_ADS'],
  audience,
  dailyBudgetCents: 2500,
  version: 1,
  createdByAi: true,
  createdBy: null,
  editedBy: [{ id: 'u1', name: 'Lena Park' }],
  copies: [
    copy('k1', 'Short', 'Free for students.'),
    copy('k2', 'Long', 'Learning game dev? Engine 2.0 is free.'),
    copy('k3', 'Aggressive', 'Get it before the semester ends.'),
  ],
  assets: [
    {
      id: 'a1',
      label: 'A',
      mediaId: 'm-i1',
      name: 'student.png',
      path: '/student.png',
      thumbnail: null,
      kind: 'IMAGE',
      enabled: true,
      pending: false,
    },
  ],
  variants: [],
  brief: 'Promote the free student plan of Engine 2.0.',
  draft: {
    startedAt: new Date().toISOString(),
    sources: {
      brandVoice: true,
      positioning: true,
      productId: 'p1',
      productName: 'Engine 2.0',
      mediaCount: 14,
    },
    lines: allLines(),
    failure: null,
  },
  deployments: [],
  connectedPlatforms: [],
  ...over,
});

const stopped = () =>
  campaign({
    editedBy: [],
    draft: {
      ...campaign().draft,
      lines: allLines().slice(0, 4),
      failure: { line: 5, key: 'audience', reason: 'NO_AUDIENCE' },
    },
  });

const row = (key: string) =>
  document.querySelector(`[data-line="${key}"]`) as HTMLElement;

const button = (name: string) =>
  screen.getByRole('button', { name }) as HTMLButtonElement;

beforeEach(() => {
  actions.checkLanding.mockResolvedValue({
    ok: true,
    data: { ok: true, status: 200 },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AI mode on mobile (#20)', () => {
  it('mobile shows the segment, brief, lines and the failure banner', () => {
    const { unmount } = render(<AdsForm campaign={campaign()} />);
    expect(button('Draft with the AI agent').getAttribute('aria-pressed')).toBe(
      'true'
    );
    expect(button('Write it yourself')).toBeTruthy();
    expect(
      (
        screen.getByLabelText(
          'What do you want to advertise?'
        ) as HTMLTextAreaElement
      ).value
    ).toBe('Promote the free student plan of Engine 2.0.');
    expect(screen.getByText('Product · Engine 2.0')).toBeTruthy();
    expect(button('Draft again')).toBeTruthy();
    expect(screen.getByText('Made by AI agent')).toBeTruthy();
    expect(screen.getByText('Edited by Lena Park')).toBeTruthy();
    expect(document.querySelectorAll('[data-line]').length).toBe(10);
    expect(row('name').textContent).toContain('Engine 2.0 student plan');
    expect(screen.getByText(/Tap a line to change it/)).toBeTruthy();
    expect(screen.getByText('Spending limit')).toBeTruthy();
    expect(
      screen.getByText(
        '3 copies × 1 assets = 3 variants. Nothing is spent until the campaign is approved.'
      )
    ).toBeTruthy();
    // the manual form is not behind it
    expect(screen.queryByLabelText('Campaign name')).toBeNull();
    expect(screen.getByTestId('ads-form-footer')).toBeTruthy();
    unmount();

    render(<AdsForm campaign={stopped()} />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('The agent stopped at line 5 of 10');
    expect(
      within(alert)
        .getByRole('link', { name: 'Open the Brand Hub' })
        .getAttribute('href')
    ).toBe('/brand?tab=audience');
    expect(
      within(alert).getByRole('button', { name: 'Try again' })
    ).toBeTruthy();
    expect(row('audience').getAttribute('data-state')).toBe('failed');
    expect(button('Send for approval').disabled).toBe(true);
  });

  it('Continue by hand opens the manual form and enables Send', () => {
    render(<AdsForm campaign={stopped()} />);
    fireEvent.click(button('Continue by hand'));
    expect(screen.getByLabelText('Campaign name')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button('Send for approval').disabled).toBe(false);
  });

  it('Try again calls retryDraft on mobile', async () => {
    actions.retryDraft.mockResolvedValue({ ok: true, data: campaign() });
    render(<AdsForm campaign={stopped()} />);
    fireEvent.click(button('Try again'));
    await waitFor(() => expect(actions.retryDraft).toHaveBeenCalledWith('c1'));
  });

  it('a new campaign is drafted from the brief on mobile', async () => {
    actions.draft.mockResolvedValue({
      ok: true,
      data: campaign({ status: 'DRAFTING' }),
    });
    render(<AdsForm />);
    fireEvent.click(button('Draft with the AI agent'));
    fireEvent.change(screen.getByLabelText('What do you want to advertise?'), {
      target: { value: 'Promote the student plan' },
    });
    fireEvent.click(button('Write the draft'));
    await waitFor(() =>
      expect(actions.draft).toHaveBeenCalledWith({
        organizationId: 'o1',
        brief: 'Promote the student plan',
      })
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/ads/c1/edit'));
  });

  it('while the agent writes, the lines and the leave note show and nothing can be saved', () => {
    render(
      <AdsForm
        campaign={campaign({
          status: 'DRAFTING',
          editedBy: [],
          copies: [],
          assets: [],
          draft: { ...campaign().draft, lines: allLines().slice(0, 4) },
        })}
      />
    );
    expect(screen.getByText('4 of 10 lines')).toBeTruthy();
    expect(screen.getByText('You can leave this page.')).toBeTruthy();
    expect(button('Save draft').disabled).toBe(true);
    expect(button('Send for approval').disabled).toBe(true);
    expect(button('Write it yourself').disabled).toBe(true);
  });

  it('tapping a line opens its field', async () => {
    render(<AdsForm campaign={campaign()} />);
    fireEvent.click(row('landingUrl'));
    await waitFor(() =>
      expect(document.activeElement?.id).toBe('ads-field-landingUrl')
    );
  });
});
