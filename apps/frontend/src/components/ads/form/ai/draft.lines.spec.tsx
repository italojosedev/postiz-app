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

const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const mutate = vi.hoisted(() => vi.fn());
const actions = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  send: vi.fn(),
  checkLanding: vi.fn(),
  draft: vi.fn(),
  stopDraft: vi.fn(),
  retryDraft: vi.fn(),
  draftAgain: vi.fn(),
}));
const state = vi.hoisted(() => ({
  campaign: { data: undefined as any, error: undefined as any },
}));

vi.mock('swr', () => ({
  useSWRConfig: () => ({ mutate }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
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
  useIsMobile: () => false,
  useAdOrganizations: () => ({
    data: [{ id: 'o1', name: 'Gamelo', adsCurrency: 'USD' }],
  }),
  useAdSalesSources: () => ({ data: [] as any[] }),
  useAdLeadSources: () => ({ data: [] as any[] }),
  useAdLimits: () => ({ data: undefined as any }),
  useAdMedia: () => ({ data: undefined as any }),
  useAdActions: () => actions,
  useAdCampaign: () => state.campaign,
}));

import {
  AdsEditRoute,
  AdsForm,
} from '@gitroom/frontend/components/ads/form/ads.form';

const line = (key: string, value: any, over: any = {}) => ({
  key,
  author: 'AI',
  value,
  originalAi: value,
  rationale: '',
  note: null as any,
  editedById: null as any,
  editedBy: null as any,
  writtenAt: new Date().toISOString(),
  ...over,
});

const copy = (id: string, name: string, text: string, over: any = {}) => ({
  id,
  name,
  text,
  author: 'AI',
  authorName: null as any,
  originalAiText: text,
  enabled: true,
  pending: false,
  locked: false,
  ...over,
});

const audience = {
  ageMin: 18,
  ageMax: 24,
  interests: [{ label: 'Students' }],
};

const allLines = () => [
  line('name', 'Engine 2.0 student plan'),
  line('objective', 'LEAD_GENERATION', {
    rationale: 'You said sign-ups matter more than sales.',
  }),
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
  pendingDailyBudgetCents: null,
  version: 1,
  createdByAi: true,
  createdBy: null,
  editedBy: [],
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
  hasPendingChanges: false,
  brief: 'Promote the free student plan of Engine 2.0.',
  draft: {
    startedAt: new Date().toISOString(),
    from: 1,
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

const drafting = () =>
  campaign({
    status: 'DRAFTING',
    name: '',
    objective: null,
    landingUrl: '',
    platforms: [],
    audience: { ageMin: null, ageMax: null, interests: [] },
    dailyBudgetCents: 2500,
    copies: [],
    assets: [],
    draft: {
      ...campaign().draft,
      lines: allLines().slice(0, 4),
    },
  });

const stopped = (reason: string, key = 'audience', n = 5) =>
  campaign({
    draft: {
      ...campaign().draft,
      lines: allLines().slice(0, n - 1),
      failure: { line: n, key, reason },
    },
  });

const rows = (rowState: string) =>
  document.querySelectorAll(`[data-line][data-state="${rowState}"]`).length;

const row = (key: string) =>
  document.querySelector(`[data-line="${key}"]`) as HTMLElement;

beforeEach(() => {
  state.campaign = { data: undefined, error: undefined };
  actions.checkLanding.mockResolvedValue({
    ok: true,
    data: { ok: true, status: 200 },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AI mode', () => {
  it('renders 4 done, 1 current, 5 waiting with "4 of 10 lines"', () => {
    render(<AdsForm campaign={drafting()} />);
    expect(rows('done')).toBe(4);
    expect(rows('current')).toBe(1);
    expect(rows('waiting')).toBe(5);
    expect(screen.getByText('4 of 10 lines')).toBeTruthy();
    expect(row('audience').textContent).toContain(
      'Reading the Brand Hub profile of Gamelo'
    );
    // the lines arrive from the server, nothing is "edited" yet
    expect(screen.queryByText('Edited by you')).toBeNull();
    expect(row('name').textContent).toContain('Engine 2.0 student plan');
  });

  // Draft again keeps the lines of the last run until it rewrites them: only
  // what this run wrote, and what a person wrote, counts as written
  const rerun = (from: number, writtenNow: string[] = []) => {
    const before = new Date(Date.now() - 600000).toISOString();
    const startedAt = new Date(Date.now() - 1000).toISOString();
    const human = { author: 'HUMAN', editedById: 'u2', writtenAt: before };
    return campaign({
      status: 'DRAFTING',
      draft: {
        ...campaign().draft,
        startedAt,
        from,
        lines: allLines().map((item) =>
          ['audience', 'copyShort'].includes(item.key)
            ? { ...item, ...human }
            : {
                ...item,
                writtenAt: writtenNow.includes(item.key)
                  ? new Date().toISOString()
                  : before,
              }
        ),
      },
    });
  };

  it('Draft again starts the progress at line 1, the lines a person wrote done', () => {
    render(<AdsForm campaign={rerun(1)} />);
    expect(rows('done')).toBe(2);
    expect(row('audience').getAttribute('data-state')).toBe('done');
    expect(row('copyShort').getAttribute('data-state')).toBe('done');
    expect(row('name').getAttribute('data-state')).toBe('current');
    expect(row('name').textContent).toContain('Naming the campaign');
    expect(rows('waiting')).toBe(7);
    expect(screen.getByText('2 of 10 lines')).toBeTruthy();
    expect(screen.getByText('Media, next')).toBeTruthy();
    cleanup();

    render(<AdsForm campaign={rerun(1, ['name', 'objective'])} />);
    expect(rows('done')).toBe(4);
    expect(row('dailyBudget').getAttribute('data-state')).toBe('current');
    expect(screen.getByText('4 of 10 lines')).toBeTruthy();
  });

  it('Try again starts the progress at the line it retries', () => {
    render(<AdsForm campaign={rerun(5)} />);
    expect(rows('done')).toBe(6);
    expect(row('name').getAttribute('data-state')).toBe('done');
    // the audience is a person's: the agent goes on at the platforms
    expect(row('platforms').getAttribute('data-state')).toBe('current');
    expect(rows('waiting')).toBe(3);
    expect(screen.getByText('6 of 10 lines')).toBeTruthy();
  });

  it('Stop calls stopDraft', async () => {
    actions.stopDraft.mockResolvedValue({ ok: true, data: campaign() });
    render(<AdsForm campaign={drafting()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(actions.stopDraft).toHaveBeenCalledWith('c1'));
    await waitFor(() => expect(mutate).toHaveBeenCalled());
  });

  it('Save and Send are disabled while DRAFTING', () => {
    render(<AdsForm campaign={drafting()} />);
    expect(
      (screen.getByRole('button', { name: 'Save draft' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (
        screen.getByRole('button', {
          name: 'Send for approval',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(screen.getByText('You can leave this page.')).toBeTruthy();
  });

  it('shows the failure banner with the right Brand Hub link per reason', () => {
    const links: Record<string, string | null> = {
      NO_AUDIENCE: '/brand?tab=audience',
      NO_LANDING: '/brand?tab=products',
      NO_MEDIA: '/media',
      LIMIT_FULL: null,
      TIMEOUT: null,
      ERROR: null,
    };
    for (const [reason, href] of Object.entries(links)) {
      render(<AdsForm campaign={stopped(reason)} />);
      expect(screen.getByRole('alert').textContent).toContain(
        'The agent stopped at line 5 of 10'
      );
      const link = screen.queryByRole('link', {
        name: reason === 'NO_MEDIA' ? 'Open Media' : 'Open the Brand Hub',
      });
      expect(link?.getAttribute('href') ?? null).toBe(href);
      expect(row('audience').getAttribute('data-state')).toBe('failed');
      expect(row('audience').textContent).toContain('Could not be written');
      expect(rows('empty')).toBe(5);
      cleanup();
    }
  });

  it('Try again calls retryDraft', async () => {
    actions.retryDraft.mockResolvedValue({ ok: true, data: drafting() });
    render(<AdsForm campaign={stopped('TIMEOUT')} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(actions.retryDraft).toHaveBeenCalledWith('c1'));
    expect(mutate).toHaveBeenCalled();
  });

  it('Continue by hand switches to Write it yourself', () => {
    render(<AdsForm campaign={stopped('NO_AUDIENCE')} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue by hand' }));
    expect(screen.getByLabelText('Campaign name')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('spaces around a value are not an edit, as the server trims them', () => {
    render(<AdsForm campaign={campaign()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Write it yourself' }));
    fireEvent.change(screen.getByLabelText('Campaign name'), {
      target: { value: ' Engine 2.0 student plan ' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Draft with the AI agent' })
    );

    expect(row('name').textContent).not.toContain('Edited by you');
    expect(screen.queryByText('1 edited by you')).toBeNull();
  });

  it('a line differing from the server shows Edited by you and Restore puts the agent text back', () => {
    render(<AdsForm campaign={campaign()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Write it yourself' }));
    fireEvent.change(screen.getByLabelText('Campaign name'), {
      target: { value: 'My plan' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Draft with the AI agent' })
    );

    expect(row('name').textContent).toContain('My plan');
    expect(row('name').textContent).toContain('Edited by you');
    expect(row('name').textContent).toContain(
      'The agent wrote: “Engine 2.0 student plan”'
    );
    expect(screen.getByText('1 edited by you')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(row('name').textContent).toContain('Engine 2.0 student plan');
    expect(row('name').textContent).not.toContain('Edited by you');

    fireEvent.click(screen.getByRole('button', { name: 'Write it yourself' }));
    expect(
      (screen.getByLabelText('Campaign name') as HTMLInputElement).value
    ).toBe('Engine 2.0 student plan');
  });

  it('a line a person changed shows their name and Restore for its copy', async () => {
    const lines = allLines();
    lines[6] = line('copyShort', 'Verify once, build all year.', {
      copyId: 'k1',
      author: 'HUMAN',
      originalAi: 'Free for students.',
      editedById: 'u1',
      editedBy: { id: 'u1', name: 'Lena Park' },
    });
    actions.update.mockResolvedValue({ ok: true, data: campaign() });
    render(
      <AdsForm
        campaign={campaign({
          editedBy: [{ id: 'u1', name: 'Lena Park' }],
          copies: [
            copy('k1', 'Short', 'Verify once, build all year.', {
              author: 'HUMAN',
              authorName: 'Lena Park',
              originalAiText: 'Free for students.',
            }),
            ...campaign().copies.slice(1),
          ],
          draft: { ...campaign().draft, lines },
        })}
      />
    );
    expect(row('copyShort').textContent).toContain('Edited by Lena Park');
    expect(row('copyShort').textContent).toContain(
      'The agent wrote: “Free for students.”'
    );
    expect(screen.getByText('How it will be marked')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(row('copyShort').textContent).toContain('Free for students.');
    expect(row('copyShort').textContent).not.toContain('Edited by');

    // Ruling T5-d: an existing copy is sent as { id, name, text } only
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(actions.update).toHaveBeenCalled());
    expect(actions.update.mock.calls[0][1].copies[0]).toEqual({
      id: 'k1',
      name: 'Short',
      text: 'Free for students.',
    });
  });

  it('clicking a line switches to Write it yourself and focuses ads-field-<key>', async () => {
    render(<AdsForm campaign={campaign()} />);
    fireEvent.click(row('landingUrl'));
    await waitFor(() =>
      expect(document.activeElement?.id).toBe('ads-field-landingUrl')
    );
    expect(screen.getByLabelText('Campaign name')).toBeTruthy();

    fireEvent.click(
      screen.getByRole('button', { name: 'Draft with the AI agent' })
    );
    fireEvent.click(row('copyLong'));
    await waitFor(() =>
      expect(document.activeElement?.id).toBe('ads-field-copyLong')
    );
    expect((document.activeElement as HTMLTextAreaElement).value).toBe(
      'Learning game dev? Engine 2.0 is free.'
    );
  });

  it('a failed line opens its field with Write it here', async () => {
    render(<AdsForm campaign={stopped('NO_AUDIENCE')} />);
    fireEvent.click(screen.getByRole('button', { name: 'Write it here' }));
    await waitFor(() =>
      expect(document.activeElement?.id).toBe('ads-field-audience')
    );
  });

  it('shows the chips of what the agent read, and Media, next while writing', () => {
    const { unmount } = render(<AdsForm campaign={campaign()} />);
    expect(screen.getByText('Product · Engine 2.0')).toBeTruthy();
    expect(screen.getByText('Media · 14 files')).toBeTruthy();
    unmount();
    render(<AdsForm campaign={drafting()} />);
    expect(screen.getByText('Media, next')).toBeTruthy();
  });

  it('a manual campaign shows no segment', () => {
    render(
      <AdsForm campaign={campaign({ createdByAi: false, draft: null })} />
    );
    expect(
      screen.queryByRole('button', { name: 'Draft with the AI agent' })
    ).toBeNull();
    expect(screen.getByLabelText('Campaign name')).toBeTruthy();
  });

  it('a new campaign drafts from the brief and opens its page', async () => {
    actions.draft.mockResolvedValue({ ok: true, data: drafting() });
    render(<AdsForm />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Draft with the AI agent' })
    );
    fireEvent.change(screen.getByLabelText('What do you want to advertise?'), {
      target: { value: 'Promote the student plan' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Write the draft' }));
    await waitFor(() =>
      expect(actions.draft).toHaveBeenCalledWith({
        organizationId: 'o1',
        brief: 'Promote the student plan',
      })
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/ads/c1/edit'));
  });

  it('Draft again sends the brief', async () => {
    actions.draftAgain.mockResolvedValue({ ok: true, data: drafting() });
    render(<AdsForm campaign={campaign()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Draft again' }));
    await waitFor(() =>
      expect(actions.draftAgain).toHaveBeenCalledWith(
        'c1',
        'Promote the free student plan of Engine 2.0.'
      )
    );
  });

  it('every !ok shows a toast and 409 revalidates', async () => {
    actions.stopDraft.mockResolvedValueOnce({ ok: false, status: 409 });
    render(<AdsForm campaign={drafting()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'The campaign changed, open it again.',
        'warning'
      )
    );
    expect(mutate).toHaveBeenCalled();
    cleanup();
    vi.clearAllMocks();

    actions.retryDraft.mockResolvedValueOnce({ ok: false, status: 0 });
    render(<AdsForm campaign={stopped('ERROR')} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls[0][1]).toBe('warning');
    expect(mutate).not.toHaveBeenCalled();
  });

  it('Draft again saves unsaved edits first', async () => {
    const order: string[] = [];
    actions.update.mockImplementation(async () => {
      order.push('update');
      return { ok: true, data: campaign() };
    });
    actions.draftAgain.mockImplementation(async () => {
      order.push('draftAgain');
      return { ok: true, data: drafting() };
    });
    render(<AdsForm campaign={campaign()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Write it yourself' }));
    fireEvent.change(screen.getByLabelText('Campaign name'), {
      target: { value: 'My plan' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Draft with the AI agent' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Draft again' }));
    await waitFor(() => expect(actions.draftAgain).toHaveBeenCalled());
    expect(order).toEqual(['update', 'draftAgain']);
    expect(actions.update.mock.calls[0][1].name).toBe('My plan');
  });

  it('Draft again does not save when nothing changed', async () => {
    actions.draftAgain.mockResolvedValue({ ok: true, data: drafting() });
    render(<AdsForm campaign={campaign()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Draft again' }));
    await waitFor(() => expect(actions.draftAgain).toHaveBeenCalled());
    expect(actions.update).not.toHaveBeenCalled();
  });

  it('Try again saves unsaved edits first', async () => {
    const order: string[] = [];
    actions.update.mockImplementation(async () => {
      order.push('update');
      return { ok: true, data: stopped('NO_AUDIENCE') };
    });
    actions.retryDraft.mockImplementation(async () => {
      order.push('retryDraft');
      return { ok: true, data: drafting() };
    });
    render(<AdsForm campaign={stopped('NO_AUDIENCE')} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue by hand' }));
    fireEvent.change(screen.getByLabelText('Campaign name'), {
      target: { value: 'My plan' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Draft with the AI agent' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(actions.retryDraft).toHaveBeenCalledWith('c1'));
    expect(order).toEqual(['update', 'retryDraft']);
    expect(actions.update.mock.calls[0][1].name).toBe('My plan');
  });

  it('Draft again does not run when the save fails', async () => {
    actions.update.mockResolvedValue({ ok: false, status: 409 });
    render(<AdsForm campaign={campaign()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Write it yourself' }));
    fireEvent.change(screen.getByLabelText('Campaign name'), {
      target: { value: 'My plan' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Draft with the AI agent' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Draft again' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'The campaign changed, open it again.',
        'warning'
      )
    );
    expect(actions.draftAgain).not.toHaveBeenCalled();
  });

  it('Send is disabled while the draft failure is shown', () => {
    render(<AdsForm campaign={stopped('NO_AUDIENCE')} />);
    const send = () =>
      screen.getByRole('button', {
        name: 'Send for approval',
      }) as HTMLButtonElement;
    expect(send().disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Save draft' }) as HTMLButtonElement)
        .disabled
    ).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Continue by hand' }));
    expect(send().disabled).toBe(false);
  });

  it('a send blocked by checks shows the banner in AI mode', async () => {
    actions.update.mockResolvedValue({ ok: true, data: campaign() });
    actions.send.mockResolvedValue({
      ok: true,
      data: {
        ok: false,
        checks: [{ key: 'name', ok: false, blocking: true }],
        campaign: campaign(),
      },
    });
    render(<AdsForm campaign={campaign()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        '1 thing to fix before this can be sent for approval'
      )
    );
    // still the AI view
    expect(row('name')).toBeTruthy();
  });

  it('the edit route opens the form for a DRAFTING campaign', () => {
    state.campaign = { data: drafting(), error: undefined };
    render(<AdsEditRoute />);
    expect(screen.getByText('4 of 10 lines')).toBeTruthy();
  });
});
