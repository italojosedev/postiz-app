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

const toast = vi.hoisted(() => vi.fn());
const actions = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  send: vi.fn(),
  checkLanding: vi.fn(),
  writeCopy: vi.fn(),
}));

vi.mock('swr', () => ({
  useSWRConfig: () => ({ mutate: vi.fn() }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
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
  useAdCampaign: () => ({ data: undefined as any, error: undefined as any }),
}));

import { AdsForm } from '@gitroom/frontend/components/ads/form/ads.form';
import { VariantsCard } from '@gitroom/frontend/components/ads/form/variants.card';

const copy = (id: string, name: string, text: string, author = 'HUMAN') => ({
  id,
  name,
  text,
  author,
  authorName: author === 'AI' ? null : 'Lena Park',
  originalAiText: author === 'AI' ? text : null,
  enabled: true,
  pending: false,
  locked: false,
});

const campaign = (over: any = {}): any => ({
  id: 'c1',
  organization: { id: 'o1', name: 'Gamelo' },
  currency: 'USD',
  name: 'Engine 2.0 student plan',
  objective: 'LEAD_GENERATION',
  status: 'DRAFT',
  trackingKey: 'engine',
  landingUrl: 'https://gamelo.dev/students',
  platforms: ['META'],
  audience: {
    ageMin: 18,
    ageMax: 24,
    interests: [{ label: 'Students' }, { label: 'Game development' }],
  },
  dailyBudgetCents: 2500,
  version: 1,
  createdByAi: false,
  createdBy: { id: 'u1', name: 'Lena Park' },
  editedBy: [],
  copies: [
    copy('k1', 'Short', 'Engine 2.0, free for students.'),
    copy('k2', 'Aggressive', 'Get it before the semester ends.', 'AI'),
  ],
  assets: [],
  variants: [],
  brief: null,
  draft: null,
  deployments: [],
  connectedPlatforms: [],
  ...over,
});

const card = (name: string) =>
  screen
    .getAllByLabelText('Copy name')
    .map((input) => input.closest('[data-copy]') as HTMLElement)
    .find(
      (el) => (el.querySelector('input') as HTMLInputElement).value === name
    )!;

const textOf = (el: HTMLElement) =>
  (within(el).getByLabelText('Copy text') as HTMLTextAreaElement).value;

const written = (text: string, name = 'Copy 3') => ({
  ok: true,
  data: { name, text, author: 'AI', originalAiText: text },
});

beforeEach(() => {
  actions.checkLanding.mockResolvedValue({
    ok: true,
    data: { ok: true, status: 200 },
  });
  actions.update.mockImplementation(async (_id: string, body: any) => ({
    ok: true,
    data: campaign({
      copies: body.copies.map((c: any, i: number) => ({
        ...copy(c.id || `n${i}`, c.name, c.text, c.author || 'HUMAN'),
      })),
    }),
  }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Writing copies with the AI agent', () => {
  it('Write another adds an AI copy named by the agent', async () => {
    actions.writeCopy.mockResolvedValue(
      written('Ship your first game this semester.', 'Urgent')
    );
    render(<AdsForm campaign={campaign()} />);

    fireEvent.click(
      within(card('Aggressive')).getByRole('button', { name: 'Write another' })
    );

    await waitFor(() => expect(card('Urgent')).toBeTruthy());
    expect(actions.writeCopy).toHaveBeenCalledWith({
      organizationId: 'o1',
      name: 'Copy 3',
      context: {
        name: 'Engine 2.0 student plan',
        objective: 'LEAD_GENERATION',
        landingUrl: 'https://gamelo.dev/students',
        interests: ['Students', 'Game development'],
        otherCopies: [
          'Engine 2.0, free for students.',
          'Get it before the semester ends.',
        ],
      },
    });
    expect(textOf(card('Urgent'))).toBe('Ship your first game this semester.');
    expect(card('Urgent').textContent).toContain('AI agent');

    // Saved as AI: the text is still what the agent wrote
    fireEvent.click(screen.getByText('Save draft'));
    await waitFor(() => expect(actions.update).toHaveBeenCalled());
    expect(actions.update.mock.calls[0][1].copies).toEqual([
      { id: 'k1', name: 'Short', text: 'Engine 2.0, free for students.' },
      {
        id: 'k2',
        name: 'Aggressive',
        text: 'Get it before the semester ends.',
      },
      {
        id: undefined,
        name: 'Urgent',
        text: 'Ship your first game this semester.',
        author: 'AI',
        originalAiText: 'Ship your first game this semester.',
      },
    ]);
  });

  it('Rewrite with AI replaces the text and marks it AI', async () => {
    actions.writeCopy.mockResolvedValue(
      written('Free for students, all year.', 'Something else')
    );
    render(<AdsForm campaign={campaign()} />);
    const short = card('Short');
    expect(
      within(card('Aggressive')).queryByRole('button', {
        name: 'Rewrite with AI',
      })
    ).toBeNull();

    fireEvent.click(
      within(short).getByRole('button', { name: 'Rewrite with AI' })
    );

    await waitFor(() =>
      expect(textOf(card('Short'))).toBe('Free for students, all year.')
    );
    expect(actions.writeCopy).toHaveBeenCalledWith({
      organizationId: 'o1',
      name: 'Short',
      rewrite: 'Engine 2.0, free for students.',
      context: expect.objectContaining({
        otherCopies: ['Get it before the semester ends.'],
      }),
    });
    // keeps its name, the pill turns AI
    expect(card('Short').textContent).toContain('AI agent');
    expect(card('Short').textContent).not.toContain('Lena Park');

    fireEvent.click(screen.getByText('Save draft'));
    await waitFor(() => expect(actions.update).toHaveBeenCalled());
    expect(actions.update.mock.calls[0][1].copies[0]).toEqual({
      id: 'k1',
      name: 'Short',
      text: 'Free for students, all year.',
      author: 'AI',
      originalAiText: 'Free for students, all year.',
    });
  });

  it('editing a copy the agent just wrote makes it a person’s copy again', async () => {
    actions.writeCopy.mockResolvedValue(written('Free for students.'));
    render(<AdsForm campaign={campaign()} />);
    fireEvent.click(
      within(card('Short')).getByRole('button', { name: 'Rewrite with AI' })
    );
    await waitFor(() =>
      expect(textOf(card('Short'))).toBe('Free for students.')
    );

    fireEvent.change(within(card('Short')).getByLabelText('Copy text'), {
      target: { value: 'Free for students. Really.' },
    });
    expect(card('Short').textContent).toContain('Lena Park');

    fireEvent.click(screen.getByText('Save draft'));
    await waitFor(() => expect(actions.update).toHaveBeenCalled());
    expect(actions.update.mock.calls[0][1].copies[0]).toEqual({
      id: 'k1',
      name: 'Short',
      text: 'Free for students. Really.',
    });
  });

  it('while the agent writes a copy, the mode cannot change', async () => {
    actions.writeCopy.mockReturnValue(new Promise(() => undefined));
    render(
      <AdsForm
        campaign={campaign({
          createdByAi: true,
          createdBy: null,
          draft: {
            startedAt: null,
            from: 1,
            sources: null,
            lines: [],
            failure: null,
          },
        })}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Write it yourself' }));
    const ai = screen.getByRole('button', {
      name: 'Draft with the AI agent',
    }) as HTMLButtonElement;
    expect(ai.disabled).toBe(false);

    fireEvent.click(
      within(card('Short')).getByRole('button', { name: 'Rewrite with AI' })
    );

    await waitFor(() => expect(ai.disabled).toBe(true));
  });

  it('while the agent writes, that copy is read-only and the others stay editable', async () => {
    let finish: (value: any) => void = () => undefined;
    actions.writeCopy.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    render(<AdsForm campaign={campaign()} />);
    const rewrite = within(card('Short')).getByRole('button', {
      name: 'Rewrite with AI',
    });
    fireEvent.click(rewrite);

    await waitFor(() =>
      expect(
        (
          within(card('Short')).getByLabelText(
            'Copy text'
          ) as HTMLTextAreaElement
        ).readOnly
      ).toBe(true)
    );
    expect(rewrite.getAttribute('aria-busy')).toBe('true');
    expect(
      (
        within(card('Aggressive')).getByLabelText(
          'Copy text'
        ) as HTMLTextAreaElement
      ).readOnly
    ).toBe(false);
    fireEvent.change(within(card('Aggressive')).getByLabelText('Copy text'), {
      target: { value: 'Edited meanwhile' },
    });
    expect((screen.getByText('Save draft') as HTMLButtonElement).disabled).toBe(
      true
    );

    finish(written('New short text.'));
    await waitFor(() => expect(textOf(card('Short'))).toBe('New short text.'));
    expect(textOf(card('Aggressive'))).toBe('Edited meanwhile');
    expect(
      (within(card('Short')).getByLabelText('Copy text') as HTMLTextAreaElement)
        .readOnly
    ).toBe(false);
  });

  it('a 504 shows the timeout toast and keeps the text', async () => {
    actions.writeCopy.mockResolvedValue({
      ok: false,
      status: 504,
      body: { reason: 'TIMEOUT' },
    });
    render(<AdsForm campaign={campaign()} />);
    fireEvent.click(
      within(card('Short')).getByRole('button', { name: 'Rewrite with AI' })
    );

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'The agent took too long. Try again.',
        'warning'
      )
    );
    expect(textOf(card('Short'))).toBe('Engine 2.0, free for students.');
    expect(card('Short').textContent).toContain('Lena Park');
  });

  it('any other failure shows the agent error toast', async () => {
    actions.writeCopy.mockResolvedValue({ ok: false, status: 502 });
    render(<AdsForm campaign={campaign()} />);
    fireEvent.click(
      within(card('Aggressive')).getByRole('button', { name: 'Write another' })
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Could not reach the agent. Try again.',
        'warning'
      )
    );
    expect(screen.getAllByLabelText('Copy name').length).toBe(2);
  });

  it('a blank copy is written fresh by the agent', async () => {
    actions.writeCopy.mockResolvedValue(written('Brand new text.', 'Fresh'));
    render(<AdsForm campaign={campaign({ copies: [] })} />);
    fireEvent.click(screen.getByText('Add a copy'));
    fireEvent.click(screen.getByRole('button', { name: 'Write with AI' }));
    await waitFor(() =>
      expect(
        (screen.getByLabelText('Copy text') as HTMLTextAreaElement).value
      ).toBe('Brand new text.')
    );
    expect(actions.writeCopy.mock.calls[0][0]).not.toHaveProperty('rewrite');
    expect(actions.writeCopy.mock.calls[0][0].name).toBe('Copy 1');
  });

  it('the running edit shows no AI buttons', () => {
    render(
      <VariantsCard
        copies={[
          { ...copy('k1', 'Short', 'x'), authorName: 'Lena Park' } as any,
          { ...copy('k2', 'Long', 'y', 'AI') } as any,
        ]}
        assets={[]}
        counter=""
        failed={false}
        running
        onCopies={vi.fn()}
        onAssets={vi.fn()}
        onPickAssets={vi.fn()}
      />
    );
    expect(screen.queryByText('Rewrite with AI')).toBeNull();
    expect(screen.queryByText('Write another')).toBeNull();
  });
});
