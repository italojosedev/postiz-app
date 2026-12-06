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
  mobile: false,
  role: 'ADMIN',
  company: undefined as any,
}));
const toast = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());
const setCnpj = vi.hoisted(() => vi.fn());
const refreshCompany = vi.hoisted(() => vi.fn());
const deleteCompany = vi.hoisted(() => vi.fn());
const deleteContact = vi.hoisted(() => vi.fn());
const reload = vi.hoisted(() => vi.fn());

vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: confirm,
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ role: state.role, salesEnabled: true }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
}));
vi.mock('@gitroom/frontend/components/sales/sales.layout', () => ({
  SalesLayout: ({ children }: any) => <div>{children}</div>,
}));
vi.mock('next/link', () => ({
  default: ({ children, href }: any) => <a href={href}>{children}</a>,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/sales/sales.hooks', async (original) => ({
  ...(await original<
    typeof import('@gitroom/frontend/components/sales/sales.hooks')
  >()),
  useSalesCompany: () => ({
    data: state.company,
    error: undefined as any,
    mutate: reload,
  }),
  useSalesPlans: () => ({ data: [] as any[] }),
  useSalesActions: () => ({
    setCnpj,
    refreshCompany,
    deleteCompany,
    deleteContact,
  }),
}));

import { CompanyDetail } from '@gitroom/frontend/components/sales/company/company.detail';

const company = (over: any = {}) => ({
  id: 'c1',
  name: 'Clínica Sorriso',
  legalName: 'Sorriso Odontologia Ltda',
  cnpj: null as any,
  address: 'R. Domingos de Morais, 2187',
  city: 'São Paulo',
  phone: '(11) 3571-2290',
  website: null as any,
  rating: 4.6,
  reviewsCount: 23,
  categories: [] as string[],
  cnae: null as any,
  openedAt: null as any,
  signals: {
    noWebsite: true,
    siteDown: false,
    notHttps: false,
    rating: 4.6,
    reviewsCount: 23,
    openedMonthsAgo: null,
    hasPhone: true,
    hasEmail: false,
  },
  source: 'google',
  sourceRef: 'place-x7Q',
  sourceFetchedAt: '2026-12-03T09:14:00.000Z',
  legalBasis: 'LEGITIMATE_INTEREST',
  suppressed: false,
  createdAt: '2026-12-03T09:14:00.000Z',
  updatedAt: '2026-12-03T09:14:00.000Z',
  contacts: [
    {
      id: 'k1',
      name: 'Dra. Renata Lopes',
      role: 'Owner',
      email: 'renata@sorriso.com.br',
      emailStatus: null as any,
      phone: null as any,
      whatsappOptInAt: null as any,
      whatsappOptInSource: null as any,
      source: 'google',
      legalBasis: 'LEGITIMATE_INTEREST',
    },
  ],
  deals: [
    {
      id: 'd1',
      pipeline: 'NEW_BUSINESS',
      stage: 'NEW',
      winBackStage: null as any,
      valueCents: 120000,
      fitScore: 84,
      stageChangedAt: '2026-12-03T09:14:00.000Z',
    },
    {
      id: 'd2',
      pipeline: 'WIN_BACK',
      stage: null as any,
      winBackStage: 'ELIGIBLE',
      valueCents: null as any,
      fitScore: 60,
      stageChangedAt: '2026-12-03T09:14:00.000Z',
    },
  ],
  activities: [
    {
      id: 'a1',
      kind: 'NOTE',
      body: 'Called the owner',
      meta: null as any,
      byId: null as any,
      at: '2026-12-04T10:00:00.000Z',
    },
  ],
  ...over,
});

describe('CompanyDetail', () => {
  beforeEach(() => {
    state.mobile = false;
    state.role = 'ADMIN';
    state.company = company();
    reload.mockResolvedValue(undefined);
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows each data row with its source and fetch date, and deals linking to their panel', () => {
    render(<CompanyDetail id="c1" />);
    const rows = screen.getAllByTestId('data-row');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].textContent).toContain('fetched Dec 3, 2026');
    expect(rows[0].querySelector('[data-source="google"]')).toBeTruthy();
    expect(screen.getByText('Called the owner')).toBeTruthy();
    expect(screen.getByText('Dra. Renata Lopes')).toBeTruthy();
    expect(screen.getByText('New').closest('a')!.getAttribute('href')).toBe(
      '/sales?deal=d1'
    );
    expect(
      screen.getByText('Eligible').closest('a')!.getAttribute('href')
    ).toBe('/sales/win-back?deal=d2');
  });

  it('a suppressed company shows the banner', () => {
    state.company = company({ suppressed: true });
    render(<CompanyDetail id="c1" />);
    expect(
      screen.getByText(
        'This company is on the opt-out list. It stays for your records; nothing can be sent.'
      )
    ).toBeTruthy();
    cleanup();
    state.company = company();
    render(<CompanyDetail id="c1" />);
    expect(screen.queryByText(/on the opt-out list/)).toBeNull();
  });

  it('Enrich with an invalid CNPJ shows This CNPJ is not valid.', async () => {
    setCnpj.mockResolvedValue({
      ok: false,
      status: 400,
      body: { message: 'This CNPJ is not valid.' },
    });
    render(<CompanyDetail id="c1" />);
    fireEvent.change(screen.getByLabelText('CNPJ'), {
      target: { value: '123' },
    });
    fireEvent.click(screen.getByText('Enrich'));
    await screen.findByText('This CNPJ is not valid.');
    expect(refreshCompany).not.toHaveBeenCalled();
  });

  it('Enrich saves the CNPJ, then refreshes the company', async () => {
    setCnpj.mockResolvedValue({ ok: true, data: { id: 'c1', cnpj: '1' } });
    refreshCompany.mockResolvedValue({ ok: true, data: { id: 'c1' } });
    render(<CompanyDetail id="c1" />);
    fireEvent.change(screen.getByLabelText('CNPJ'), {
      target: { value: '41.287.903/0001-62' },
    });
    fireEvent.click(screen.getByText('Enrich'));
    await waitFor(() => expect(refreshCompany).toHaveBeenCalledWith('c1'));
    expect(setCnpj).toHaveBeenCalledWith('c1', '41.287.903/0001-62');
    expect(reload).toHaveBeenCalled();
  });

  it('Enrich shows a refused refresh and still reloads the company', async () => {
    setCnpj.mockResolvedValue({ ok: true, data: { id: 'c1', cnpj: '1' } });
    refreshCompany.mockResolvedValue({
      ok: false,
      status: 502,
      body: { message: 'The CNPJ lookup is not available.' },
    });
    render(<CompanyDetail id="c1" />);
    fireEvent.change(screen.getByLabelText('CNPJ'), {
      target: { value: '41.287.903/0001-62' },
    });
    fireEvent.click(screen.getByText('Enrich'));
    await screen.findByText('The CNPJ lookup is not available.');
    expect(reload).toHaveBeenCalled();
  });

  it('Refresh shows a spinner while it runs', async () => {
    let finish: (value: unknown) => void = () => undefined;
    refreshCompany.mockReturnValue(
      new Promise((resolve) => (finish = resolve))
    );
    render(<CompanyDetail id="c1" />);
    fireEvent.click(screen.getByText('Refresh'));
    expect(await screen.findByTestId('refresh-spinner')).toBeTruthy();
    finish({ ok: true, data: { id: 'c1' } });
    await waitFor(() =>
      expect(screen.queryByTestId('refresh-spinner')).toBeNull()
    );
  });

  it('Delete is hidden for a USER', () => {
    state.role = 'USER';
    render(<CompanyDetail id="c1" />);
    expect(screen.queryByText('Delete (LGPD request)')).toBeNull();
    expect(screen.queryByText('Delete contact')).toBeNull();
  });

  it('an admin deletes behind the confirmation', async () => {
    confirm.mockResolvedValue(true);
    deleteCompany.mockResolvedValue({ ok: true, data: undefined });
    render(<CompanyDetail id="c1" />);
    fireEvent.click(screen.getByText('Delete (LGPD request)'));
    await waitFor(() => expect(deleteCompany).toHaveBeenCalledWith('c1'));
    expect(confirm.mock.calls[0][0]).toBe(
      'Delete this company? Its e-mail and phone go on the opt-out list so they are never added again.'
    );
    expect(push).toHaveBeenCalledWith('/sales');
  });

  it('keeps the company when the confirmation is refused', async () => {
    confirm.mockResolvedValue(false);
    render(<CompanyDetail id="c1" />);
    fireEvent.click(screen.getByText('Delete (LGPD request)'));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(deleteCompany).not.toHaveBeenCalled();
  });

  it('renders on mobile too', () => {
    state.mobile = true;
    render(<CompanyDetail id="c1" />);
    expect(screen.getByText('Clínica Sorriso')).toBeTruthy();
    expect(screen.getByText('Contacts')).toBeTruthy();
  });
});
