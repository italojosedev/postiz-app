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

const state = vi.hoisted(() => ({
  sequence: undefined as any,
  defaults: [] as any[],
  sequences: [] as any[],
  deals: [] as any[],
  mailboxes: [] as any[],
  preview: undefined as any,
  deal: {} as any,
}));
const saveSequence = vi.hoisted(() => vi.fn());
const enroll = vi.hoisted(() => vi.fn());
const stopEnrollment = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const openModal = vi.hoisted(() => vi.fn());

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: vi.fn() }),
}));
vi.mock('swr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('swr')>()),
  useSWRConfig: () => ({ mutate: vi.fn().mockResolvedValue(undefined) }),
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal, closeCurrent: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ role: 'ADMIN', salesEnabled: true }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => false,
}));
vi.mock('@gitroom/frontend/components/sales/sales.layout', () => ({
  SalesLayout: ({ children, filters }: any) => (
    <div>
      {filters}
      {children}
    </div>
  ),
}));
vi.mock('@gitroom/frontend/components/sales/sales.hooks', async (original) => ({
  ...(await original<
    typeof import('@gitroom/frontend/components/sales/sales.hooks')
  >()),
  useSequences: () => ({ data: state.sequences }),
  useSequence: () => ({ data: state.sequence }),
  useDefaultSequence: () => ({ data: state.defaults }),
  useSequencePreview: () => ({ data: state.preview }),
  useSalesDeals: () => ({ data: state.deals }),
  useSalesDeal: () => ({ data: state.deal }),
  useSalesPlans: () => ({ data: [{ id: 'p1', name: 'Clinics' }] }),
  useSalesMembers: () => ({ data: [] as any[] }),
  useSalesSettings: () => ({ data: { currency: 'BRL', staleDays: {} } }),
  useMailboxes: () => ({ data: state.mailboxes }),
  useSalesActions: () => ({ saveSequence, enroll, stopEnrollment }),
}));

// The products of the Brand the "Import from Brand" menu offers
const brandProducts = vi.hoisted(() => ({
  data: [
    {
      id: 'b1',
      name: 'Diagnóstico grátis',
      description: 'Uma auditoria do Instagram\nem 48 horas',
      valueProposition:
        '## Mais clientes\n**sem** aumentar o orçamento, 24/7 & frete',
      landingUrl: 'https://example.com/diagnostico',
      active: true,
    },
    {
      id: 'b2',
      name: 'Old offer',
      description: 'Retired',
      valueProposition: '',
      landingUrl: null,
      active: false,
    },
  ] as any[],
}));
vi.mock('@gitroom/frontend/components/brand-hub/brand-hub.hooks', () => ({
  useBrandProducts: () => brandProducts,
}));

import { SequenceEditor } from '@gitroom/frontend/components/sales/sequences/sequence.editor';
import { SequencesList } from '@gitroom/frontend/components/sales/sequences/sequences.list';
import { EnrollDialog } from '@gitroom/frontend/components/sales/sequences/enroll.dialog';
import { DealPanel } from '@gitroom/frontend/components/sales/deal/deal.panel';

const defaults = [
  {
    kind: 'EMAIL',
    dayOffset: 0,
    subject: 'Uma ideia para a {{company}}',
    body: 'Olá , tudo bem',
    asReply: false,
  },
  {
    kind: 'TASK',
    dayOffset: 2,
    subject: null,
    body: 'Ligar para {{name}}',
    asReply: false,
  },
  {
    kind: 'EMAIL',
    dayOffset: 4,
    subject: null,
    body: 'Só retomando',
    asReply: true,
  },
  {
    kind: 'EMAIL',
    dayOffset: 8,
    subject: 'Fechar o arquivo?',
    body: 'Última mensagem',
    asReply: false,
  },
];

const deal = (id: string, name: string, over: any = {}) => ({
  id,
  pipeline: 'NEW_BUSINESS',
  stage: 'NEW',
  winBackStage: null,
  company: { id: `c-${id}`, name, city: null, signals: {} },
  contact: { id: `k-${id}`, name: 'Ana', email: `${id}@x.com`, phone: null },
  plan: null,
  ...over,
});

describe('sequences', () => {
  beforeEach(() => {
    state.sequence = undefined;
    state.defaults = defaults;
    state.sequences = [
      {
        id: 's1',
        name: 'Clinics',
        locale: 'pt',
        planId: null,
        steps: 4,
        activeEnrollments: 14,
        replies: 3,
      },
    ];
    state.deals = [deal('d1', 'Pet Shop'), deal('d2', 'Padaria')];
    state.mailboxes = [
      { id: 'm1', address: 'lena@postiz.com.br', status: 'ACTIVE' },
      { id: 'm2', address: 'old@postiz.com.br', status: 'PAUSED' },
    ];
    state.preview = undefined;
    saveSequence.mockResolvedValue({ ok: true, data: { id: 's9' } });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('a new sequence starts from the four default steps', () => {
    render(<SequenceEditor id="new" />);
    expect(screen.getAllByLabelText('Step type')).toHaveLength(4);
    expect(
      (screen.getAllByLabelText('Message')[0] as HTMLTextAreaElement).value
    ).toBe('Olá , tudo bem');
    expect(
      screen.getByText('Only for contacts with opt-in · Group C')
    ).toBeTruthy();
  });

  it('inserting a variable adds {{first_name}} at the cursor', () => {
    render(<SequenceEditor id="new" />);
    const body = screen.getAllByLabelText('Message')[0] as HTMLTextAreaElement;
    body.setSelectionRange(4, 4);
    fireEvent.select(body);
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Insert variable' })[0]
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'first_name' }));
    expect(
      (screen.getAllByLabelText('Message')[0] as HTMLTextAreaElement).value
    ).toBe('Olá {{first_name}}, tudo bem');
    expect(
      screen.queryByRole('menuitem', { name: 'days_since_post' })
    ).toBeNull();
  });

  it('importing a product of the Brand never splits the line of the cursor', () => {
    render(<SequenceEditor id="new" />);
    const body = screen.getAllByLabelText('Message')[0] as HTMLTextAreaElement;
    body.setSelectionRange(4, 4);
    fireEvent.select(body);
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Import from Brand' })[0]
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: /Diagnóstico grátis/ })
    );
    expect(
      (screen.getAllByLabelText('Message')[0] as HTMLTextAreaElement).value
    ).toBe(
      'Olá , tudo bem\n\n' +
        'Mais clientes sem aumentar o orçamento, 24/7 & frete\nhttps://example.com/diagnostico'
    );
  });

  it('importing a product of the Brand puts its pitch and link at the cursor', () => {
    render(<SequenceEditor id="new" />);
    const body = screen.getAllByLabelText('Message')[0] as HTMLTextAreaElement;
    body.setSelectionRange(14, 14);
    fireEvent.select(body);
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Import from Brand' })[0]
    );
    fireEvent.click(
      screen.getByRole('menuitem', { name: /Diagnóstico grátis/ })
    );
    expect(
      (screen.getAllByLabelText('Message')[0] as HTMLTextAreaElement).value
    ).toBe(
      'Olá , tudo bem\n\n' +
        'Mais clientes sem aumentar o orçamento, 24/7 & frete\nhttps://example.com/diagnostico'
    );
  });

  it('the preview shows the missing variable warning', () => {
    state.sequence = {
      id: 's1',
      name: 'Clinics',
      locale: 'pt',
      planId: null,
      steps: defaults.map((step, position) => ({
        ...step,
        id: `st${position}`,
        position,
      })),
      warning: null,
    };
    state.preview = [
      {
        position: 0,
        kind: 'EMAIL',
        dayOffset: 0,
        asReply: false,
        subject: 'Uma ideia para a Pet Shop',
        body: 'Olá , vi a Pet Shop',
        links: [],
        missing: ['first_name'],
      },
    ];
    render(<SequenceEditor id="s1" />);
    expect(screen.getByText('Missing variable: first_name.')).toBeTruthy();
  });

  it('the footer cannot be edited', () => {
    render(<SequenceEditor id="new" />);
    const footers = screen.getAllByText(/Encontramos sua empresa em/);
    // one under each e-mail, never an input of any kind
    expect(footers).toHaveLength(3);
    footers.forEach((footer) => {
      expect(footer.closest('textarea,input')).toBeNull();
      expect(footer.getAttribute('contenteditable')).toBeNull();
    });
    expect(screen.getAllByLabelText('Message')).toHaveLength(4);
  });

  it('saving a new sequence posts the steps and opens it', async () => {
    render(<SequenceEditor id="new" />);
    fireEvent.change(screen.getByLabelText('Sequence name'), {
      target: { value: 'Clinics' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveSequence).toHaveBeenCalled());
    const [body, id] = saveSequence.mock.calls[0];
    expect(id).toBeUndefined();
    expect(body.name).toBe('Clinics');
    expect(body.steps).toHaveLength(4);
    // a reply has no subject, a task neither
    expect(body.steps[1]).not.toHaveProperty('subject');
    expect(body.steps[2]).not.toHaveProperty('subject');
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith('/sales/sequences/s9')
    );
  });

  it('Enroll deals is enabled after saving a TASK step that had a subject', () => {
    const sequenceOf = (task: object) => ({
      id: 's1',
      name: 'Clinics',
      locale: 'pt',
      planId: null as string | null,
      warning: null as string | null,
      steps: defaults.map((step, position) => ({
        ...step,
        ...(step.kind === 'TASK' ? task : {}),
        id: `st${position}`,
        position,
      })),
    });
    // what the person had when saving: a subject on the task
    state.sequence = sequenceOf({ subject: 'Call ' });
    const { rerender } = render(<SequenceEditor id="s1" />);
    // the server saved it normalized: no subject on a task
    state.sequence = sequenceOf({ subject: null });
    rerender(<SequenceEditor id="s1" />);
    const enrollButton = screen.getByRole('button', {
      name: 'Enroll deals',
    }) as HTMLButtonElement;
    expect(enrollButton.disabled).toBe(false);
  });

  it('adds steps up to seven and no more', () => {
    render(<SequenceEditor id="new" />);
    const add = screen.getByRole('button', { name: 'Add a step' });
    fireEvent.click(add);
    fireEvent.click(add);
    fireEvent.click(add);
    expect(screen.getAllByLabelText('Step type')).toHaveLength(7);
    expect((add as HTMLButtonElement).disabled).toBe(true);
  });

  it('the list shows each sequence with its counts', () => {
    render(<SequencesList />);
    expect(screen.getByText('Clinics')).toBeTruthy();
    expect(screen.getByText(/4 steps/)).toBeTruthy();
    expect(screen.getByText(/14 enrolled/)).toBeTruthy();
    expect(screen.getByText(/3 replies/)).toBeTruthy();
  });

  it('enroll shows skipped deals with their reasons', async () => {
    enroll.mockResolvedValue({
      ok: true,
      data: {
        enrolled: ['d1'],
        skipped: [{ dealId: 'd2', reason: 'NO_EMAIL' }],
      },
    });
    render(<EnrollDialog sequenceId="s1" close={vi.fn()} />);
    fireEvent.click(screen.getByLabelText('Pet Shop'));
    fireEvent.click(screen.getByLabelText('Padaria'));
    fireEvent.click(screen.getByRole('button', { name: 'Enroll 2 deals' }));
    await waitFor(() =>
      expect(enroll).toHaveBeenCalledWith({
        sequenceId: 's1',
        dealIds: ['d1', 'd2'],
      })
    );
    expect(await screen.findByText('1 deal enrolled.')).toBeTruthy();
    expect(screen.getByText('Padaria')).toBeTruthy();
    expect(screen.getByText('No e-mail address')).toBeTruthy();
  });

  it('enroll sends the chosen mailbox, spread leaves it out', async () => {
    enroll.mockResolvedValue({
      ok: true,
      data: { enrolled: ['d1'], skipped: [] },
    });
    render(<EnrollDialog sequenceId="s1" close={vi.fn()} />);
    // a paused mailbox is not offered
    expect(screen.queryByText('old@postiz.com.br')).toBeNull();
    fireEvent.click(screen.getByLabelText('Pet Shop'));
    fireEvent.change(screen.getByLabelText('Send from'), {
      target: { value: 'm1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enroll 1 deal' }));
    await waitFor(() =>
      expect(enroll).toHaveBeenCalledWith({
        sequenceId: 's1',
        dealIds: ['d1'],
        mailboxId: 'm1',
      })
    );
  });
});

const detail = (over: any = {}) => ({
  ...deal('d1', 'Pet Shop', { stage: 'NEW' }),
  valueCents: null,
  currency: 'BRL',
  owner: { id: 'u1', name: 'Lena', picture: null },
  fitScore: 70,
  fitParts: { parts: [], disqualified: null },
  engagement: 10,
  nextAction: null,
  nextActionAt: null,
  stageChangedAt: new Date().toISOString(),
  stale: false,
  ready: false,
  lostReason: null,
  lostNote: null,
  winBackOf: null,
  reopenedFrom: null,
  activities: [],
  enrollment: null,
  ...over,
});

describe('deal panel sequences', () => {
  beforeEach(() => {
    state.deal = detail();
    state.sequences = [{ id: 's1', name: 'Clinics', locale: 'pt', steps: 4 }];
    stopEnrollment.mockResolvedValue({ ok: true, data: { id: 'e1' } });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('offers Enroll when the deal has an e-mail and no sequence', () => {
    render(<DealPanel id="d1" onClose={vi.fn()} onOpen={vi.fn()} />);
    expect(
      screen.getByRole('button', { name: 'Enroll in a sequence' })
    ).toBeTruthy();
  });

  it('no Enroll without an e-mail', () => {
    state.deal = detail({
      contact: { id: 'k', name: 'Ana', email: null, phone: null },
    });
    render(<DealPanel id="d1" onClose={vi.fn()} onOpen={vi.fn()} />);
    expect(
      screen.queryByRole('button', { name: 'Enroll in a sequence' })
    ).toBeNull();
  });

  it('the deal panel hides Enroll while the deal is in a sequence', async () => {
    state.deal = detail({
      enrollment: {
        id: 'e1',
        sequence: { id: 's1', name: 'Clinics' },
        position: 2,
        steps: 4,
      },
    });
    render(<DealPanel id="d1" onClose={vi.fn()} onOpen={vi.fn()} />);
    expect(
      screen.queryByRole('button', { name: 'Enroll in a sequence' })
    ).toBeNull();
    expect(screen.getByText('Clinics · step 2 of 4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(stopEnrollment).toHaveBeenCalledWith('e1'));
  });

  it('the timeline labels every outreach activity, never a raw key', () => {
    const kinds = [
      'EMAIL_SENT',
      'ENROLLED',
      'TASK',
      'OPT_OUT',
      'OPT_OUT_UNDONE',
      'REPLIED',
      'EMAIL_BOUNCED',
      'INTERESTED',
    ];
    state.deal = detail({
      activities: kinds.map((kind, index) => ({
        id: `a${index}`,
        kind,
        body: null,
        meta: null,
        byId: null,
        at: new Date().toISOString(),
      })),
    });
    render(<DealPanel id="d1" onClose={vi.fn()} onOpen={vi.fn()} />);
    kinds.forEach((kind) => expect(screen.queryByText(kind)).toBeNull());
    expect(screen.getByText('E-mail sent')).toBeTruthy();
    expect(screen.getByText('Opt-out undone')).toBeTruthy();
    expect(screen.getByText('E-mail bounced')).toBeTruthy();
  });
});
