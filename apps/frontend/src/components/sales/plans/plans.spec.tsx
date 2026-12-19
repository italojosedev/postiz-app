// @vitest-environment jsdom
import React from 'react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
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

const state = vi.hoisted(() => ({
  plan: {} as any,
  plans: [] as any[],
  error: undefined as any,
}));
const createPlan = vi.hoisted(() => vi.fn());
const updatePlan = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: vi.fn() }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: vi.fn().mockResolvedValue(false),
}));
vi.mock('swr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('swr')>()),
  useSWRConfig: () => ({ mutate: vi.fn().mockResolvedValue(undefined) }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => false,
}));
vi.mock('@gitroom/frontend/components/sales/sales.layout', () => ({
  SalesLayout: ({ children }: any) => <div>{children}</div>,
}));
vi.mock('@gitroom/frontend/components/sales/sales.hooks', async (original) => ({
  ...(await original<
    typeof import('@gitroom/frontend/components/sales/sales.hooks')
  >()),
  useSalesPlan: () => ({
    data: state.error ? undefined : state.plan,
    error: state.error,
  }),
  useSalesPlans: () => ({
    data: state.error ? undefined : state.plans,
    error: state.error,
  }),
  useSalesSettings: () => ({ data: { currency: 'BRL' } }),
  useSalesActions: () => ({
    createPlan,
    updatePlan,
    deletePlan: vi.fn(),
  }),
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

import {
  markdownToTree,
  MindMap,
} from '@gitroom/frontend/components/sales/plans/mind.map';
import { Funnel } from '@gitroom/frontend/components/sales/plans/funnel';
import { PlanEditor } from '@gitroom/frontend/components/sales/plans/plan.editor';
import { PlansList } from '@gitroom/frontend/components/sales/plans/plans.list';
import { MobilePlanOutline } from '@gitroom/frontend/components/sales/plans/mobile.plan.outline';
import { reverseFunnel } from '@gitroom/frontend/components/sales/sales.format';

const MARKDOWN = [
  'Starting values — replace with your own after 30 days.',
  '## Offers',
  '- Free audit',
  '- Sample feed',
  '- Monthly pack',
  '## Cadence',
  '- D1 e-mail',
].join('\n');

const plan = (over: any = {}) => ({
  id: 'p1',
  name: 'Clinics',
  preset: null as any,
  goalCents: 600000,
  ticketCents: 120000,
  currency: 'BRL',
  period: 'MONTH',
  cycleDays: 21,
  rates: { reply: 10, meeting: 50, proposal: 35, won: 50 },
  icp: { categories: ['Dental clinic'], city: 'Pinheiros', exclude: [] },
  markdown: MARKDOWN,
  updatedAt: new Date().toISOString(),
  actual: { contacts: 612, replies: 41, meetings: 6, proposals: 6, won: 3 },
  ...over,
});

describe('plans', () => {
  beforeEach(() => {
    state.plan = plan();
    state.plans = [];
    state.error = undefined;
    createPlan.mockResolvedValue({ ok: true, data: { id: 'new1' } });
    updatePlan.mockResolvedValue({ ok: true, data: plan() });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('markdownToTree nests ## under # and list items under their heading', () => {
    const tree = markdownToTree(
      ['# A', 'some text', '## B', '- one', '  - nested', '# C', '- two'].join(
        '\n'
      )
    );
    expect(tree).toEqual([
      {
        label: 'A',
        line: 0,
        children: [
          {
            label: 'B',
            line: 2,
            children: [
              {
                label: 'one',
                line: 3,
                children: [{ label: 'nested', line: 4, children: [] }],
              },
            ],
          },
        ],
      },
      {
        label: 'C',
        line: 5,
        children: [{ label: 'two', line: 6, children: [] }],
      },
    ]);
  });

  it('editing a branch replaces only that line', () => {
    render(<PlanEditor id="p1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Free audit' }));
    const input = screen.getByDisplayValue('Free audit');
    fireEvent.change(input, { target: { value: 'Free Instagram audit' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(screen.getByRole('tab', { name: 'Markdown' }));
    expect(
      (screen.getByRole('textbox', { name: 'Markdown' }) as any).value
    ).toBe(MARKDOWN.replace('- Free audit', '- Free Instagram audit'));
  });

  it('collapsing a branch shows +3 for three children', () => {
    render(
      <MindMap
        root="Clinics"
        fields={[]}
        markdown={MARKDOWN}
        onMarkdown={vi.fn()}
        onFocusField={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Offers' }));
    expect(screen.getByText('+3')).toBeTruthy();
    expect(screen.queryByText('Sample feed')).toBeNull();
  });

  it('clicking the ICP field branch focuses the categories input', () => {
    render(<PlanEditor id="p1" />);
    fireEvent.click(screen.getByRole('button', { name: 'ICP' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Categories'));
  });

  it('importing a product of the Brand names the plan and adds its branch', async () => {
    render(<PlanEditor id="p1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Import from Brand' }));
    // the inactive product is not offered
    expect(screen.queryByRole('menuitem', { name: /Old offer/ })).toBeNull();
    fireEvent.click(
      screen.getByRole('menuitem', { name: /Diagnóstico grátis/ })
    );
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe(
      'Diagnóstico grátis'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }));
    await waitFor(() => expect(updatePlan).toHaveBeenCalled());
    const body = updatePlan.mock.calls[0][1];
    expect(body.name).toBe('Diagnóstico grátis');
    expect(body.markdown).toBe(
      [
        MARKDOWN,
        '## Diagnóstico grátis',
        '- Uma auditoria do Instagram em 48 horas',
        '- Value proposition: Mais clientes sem aumentar o orçamento, 24/7 & frete',
        '- https://example.com/diagnostico',
      ].join('\n')
    );
  });

  it('without products the menu points to the Brand', () => {
    const products = brandProducts.data;
    brandProducts.data = [];
    onTestFinished(() => {
      brandProducts.data = products;
    });
    render(<PlanEditor id="p1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Import from Brand' }));
    expect(screen.getByText('No products in the Brand yet.')).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: 'Add one in Brand' })
        .getAttribute('href')
    ).toBe('/brand');
  });

  it('Funnel marks meetings behind when 6 of 29 are done halfway through the month', () => {
    const funnel = reverseFunnel(
      600000,
      120000,
      { reply: 10, meeting: 50, proposal: 35, won: 50 },
      'MONTH'
    );
    render(
      <Funnel
        funnel={funnel}
        actual={{
          contacts: 612,
          replies: 41,
          meetings: 6,
          proposals: 6,
          won: 3,
        }}
        elapsed={0.5}
        rates={{ reply: '10', meeting: '50', proposal: '35', won: '50' }}
        onRate={vi.fn()}
      />
    );
    const meetings = screen.getByTestId('funnel-meetings');
    expect(meetings.getAttribute('data-status')).toBe('behind');
    expect(within(meetings).getByText('29')).toBeTruthy();
    expect(
      screen.getByTestId('funnel-contacts').getAttribute('data-status')
    ).toBe('ahead');
  });

  it('Use this preset creates a plan with its rates', async () => {
    render(<PlansList />);
    const card = screen.getByTestId('preset-physical_services');
    fireEvent.click(
      within(card).getByRole('button', { name: 'Use this preset' })
    );
    await waitFor(() => expect(createPlan).toHaveBeenCalled());
    const body = createPlan.mock.calls[0][0];
    expect(body.preset).toBe('physical_services');
    expect(body.rates).toEqual({
      reply: expect.any(Number),
      meeting: expect.any(Number),
      proposal: expect.any(Number),
      won: expect.any(Number),
    });
    expect(
      body.markdown.startsWith(
        'Starting values — replace with your own after 30 days.'
      )
    ).toBe(true);
    await waitFor(() => expect(push).toHaveBeenCalledWith('/sales/plans/new1'));
  });

  it('a plan that fails to load shows the error and a link back, not Loading', () => {
    state.error = new Error('404');
    render(<PlanEditor id="missing" />);
    expect(screen.getByText('This plan could not be loaded.')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Sales plans' }).getAttribute('href')
    ).toBe('/sales/plans');
    expect(screen.queryByText('Loading')).toBeNull();
  });

  it('a plans list that fails to load shows the error, not the presets', () => {
    state.error = new Error('500');
    render(<PlansList />);
    expect(screen.getByText('The plans could not be loaded.')).toBeTruthy();
    expect(screen.queryByTestId('preset-physical_services')).toBeNull();
  });

  it('the mobile outline renders the funnel line of frame 20', () => {
    const p = plan();
    render(
      <MobilePlanOutline
        values={p as any}
        markdown={p.markdown}
        onMarkdown={vi.fn()}
        onFocusField={vi.fn()}
      />
    );
    expect(
      screen.getByText(
        '5 won ← 10 proposals ← 29 meetings ← 58 replies ← 580 contacts · 145 / week'
      )
    ).toBeTruthy();
  });
});
