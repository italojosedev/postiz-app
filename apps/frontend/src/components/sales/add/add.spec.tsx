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

const state = vi.hoisted(() => ({ mobile: false }));
const toast = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const previewImport = vi.hoisted(() => vi.fn());
const importRows = vi.hoisted(() => vi.fn());
const createDeal = vi.hoisted(() => vi.fn());

vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('@gitroom/frontend/components/ads/ads.hooks', () => ({
  useIsMobile: () => state.mobile,
}));
vi.mock('@gitroom/frontend/components/sales/sales.layout', () => ({
  SalesLayout: ({ children }: any) => <div>{children}</div>,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/sales/sales.hooks', async (original) => ({
  ...(await original<
    typeof import('@gitroom/frontend/components/sales/sales.hooks')
  >()),
  useSalesPlans: () => ({ data: [{ id: 'p1', name: 'Clinics SP' }] }),
  useSalesActions: () => ({ previewImport, importRows, createDeal }),
}));

import { parseCsv } from '@gitroom/frontend/components/sales/add/import.csv';
import { AddCompany } from '@gitroom/frontend/components/sales/add/add.manual';

const CSV =
  '﻿nome_empresa;telefone;e-mail\r\n' +
  '"Padaria ""Boa""";(11) 98765-4321;a@b.com\r\n' +
  '"Linha\nquebrada";;c@d.com\r\n';

const upload = async (text = CSV) => {
  fireEvent.click(screen.getByRole('tab', { name: 'Import CSV' }));
  const input = screen.getByLabelText('CSV file') as HTMLInputElement;
  fireEvent.change(input, {
    target: { files: [new File([text], 'lista.csv', { type: 'text/csv' })] },
  });
  await screen.findByLabelText('Phone');
};

const fillImport = () => {
  fireEvent.change(screen.getByLabelText('Origin of these rows (required)'), {
    target: { value: 'Feira SP' },
  });
  fireEvent.change(screen.getByLabelText('Legal basis (required)'), {
    target: { value: 'LEGITIMATE_INTEREST' },
  });
};

describe('add or import', () => {
  beforeEach(() => {
    state.mobile = false;
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('parseCsv reads a semicolon file with BOM, a quoted field with a line break and "" escapes', () => {
    expect(parseCsv(CSV)).toEqual([
      ['nome_empresa', 'telefone', 'e-mail'],
      ['Padaria "Boa"', '(11) 98765-4321', 'a@b.com'],
      ['Linha\nquebrada', '', 'c@d.com'],
    ]);
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('mapping auto-selects telefone and e-mail', async () => {
    render(<AddCompany />);
    await upload();
    expect((screen.getByLabelText('Phone') as HTMLSelectElement).value).toBe(
      '1'
    );
    expect((screen.getByLabelText('E-mail') as HTMLSelectElement).value).toBe(
      '2'
    );
    expect(
      (screen.getByLabelText('Company name') as HTMLSelectElement).value
    ).toBe('0');
  });

  it('Import is disabled without origin or legal basis', async () => {
    previewImport.mockResolvedValue({
      ok: true,
      data: {
        rows: [{ index: 0, status: 'new' }],
        counts: { new: 1, existing: 0, suppressed: 0, invalid: 0 },
      },
    });
    render(<AddCompany />);
    await upload();
    const preview = screen.getByText('Preview') as HTMLButtonElement;
    expect(preview.disabled).toBe(true);
    fillImport();
    fireEvent.click(preview);
    const send = (await screen.findByText('Import 1')) as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Origin of these rows (required)'), {
      target: { value: '' },
    });
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Origin of these rows (required)'), {
      target: { value: 'Feira SP' },
    });
    fireEvent.change(screen.getByLabelText('Legal basis (required)'), {
      target: { value: '' },
    });
    expect(send.disabled).toBe(true);
  });

  it('preview shows 1 suppressed skipped', async () => {
    previewImport.mockResolvedValue({
      ok: true,
      data: {
        rows: [
          { index: 0, status: 'new' },
          { index: 1, status: 'suppressed' },
        ],
        counts: { new: 1, existing: 0, suppressed: 1, invalid: 0 },
      },
    });
    render(<AddCompany />);
    await upload();
    fillImport();
    fireEvent.click(screen.getByText('Preview'));
    await screen.findByText('1 skipped: on the opt-out list');
    expect(previewImport).toHaveBeenCalledWith({
      source: 'csv',
      origin: 'Feira SP',
      legalBasis: 'LEGITIMATE_INTEREST',
      rows: [
        {
          company: 'Padaria "Boa"',
          phone: '(11) 98765-4321',
          email: 'a@b.com',
        },
        { company: 'Linha\nquebrada', email: 'c@d.com' },
      ],
    });
  });

  it('after import it navigates to the review list of the import', async () => {
    previewImport.mockResolvedValue({
      ok: true,
      data: {
        rows: [{ index: 0, status: 'new' }],
        counts: { new: 1, existing: 0, suppressed: 0, invalid: 0 },
      },
    });
    importRows.mockResolvedValue({
      ok: true,
      data: {
        searchId: 's9',
        added: 1,
        contactsAdded: 1,
        suppressed: 0,
        invalid: 0,
      },
    });
    render(<AddCompany />);
    await upload();
    fillImport();
    fireEvent.click(screen.getByText('Preview'));
    fireEvent.click(await screen.findByText('Import 1'));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/sales/search/s9'));
  });

  it('refuses more than 2000 rows', async () => {
    const big =
      'empresa\n' +
      Array.from({ length: 2001 }, (_v, i) => `Co ${i}`).join('\n');
    render(<AddCompany />);
    await upload(big);
    await screen.findByText('A file can have at most 2000 rows.');
    expect((screen.getByText('Preview') as HTMLButtonElement).disabled).toBe(
      true
    );
  });

  it('manual add needs a legal basis, then creates the deal and opens it', async () => {
    createDeal.mockResolvedValue({ ok: true, data: { id: 'd7' } });
    render(<AddCompany />);
    const save = screen.getByText('Add company') as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText('Company name'), {
      target: { value: 'Studio Pilates' },
    });
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Legal basis (required)'), {
      target: { value: 'LEGITIMATE_INTEREST' },
    });
    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: 'ana@studio.com' },
    });
    fireEvent.click(save);
    await waitFor(() => expect(push).toHaveBeenCalledWith('/sales?deal=d7'));
    expect(createDeal).toHaveBeenCalledWith({
      company: { name: 'Studio Pilates' },
      contact: { email: 'ana@studio.com' },
      source: 'manual',
      legalBasis: 'LEGITIMATE_INTEREST',
    });
  });

  it('mobile shows only the manual form', () => {
    state.mobile = true;
    render(<AddCompany />);
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByLabelText('Company name')).toBeTruthy();
    expect(
      screen.getByText('CSV import is available on a computer.')
    ).toBeTruthy();
  });
});
