'use client';

import { FC, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import {
  SalesActionResult,
  SalesImportBody,
  SalesImportPreview,
  SalesImportRow,
  useSalesActions,
  useSalesPlans,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import {
  AddField,
  LegalBasisSelect,
} from '@gitroom/frontend/components/sales/add/add.manual';
import { Kpi } from '@gitroom/frontend/components/sales/kpi';

// Mirrors IMPORT_MAX_ROWS of the API
export const IMPORT_MAX_ROWS = 2000;

// RFC 4180: quoted fields, "" for a quote and line breaks inside quotes. The
// delimiter is ; when the header has more of them than commas.
export const parseCsv = (input: string): string[][] => {
  const text = input.replace(/^﻿/, '');
  const header = text.split(/\r?\n/, 1)[0];
  const delimiter =
    header.split(';').length > header.split(',').length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  row.push(field);
  rows.push(row);

  // blank lines, such as the one a file ends with
  return rows.filter((cells) => cells.some((cell) => cell.trim()));
};

type Target = Exclude<keyof SalesImportRow, 'contactName' | 'role'>;

// Tried in this order: a column goes to the first target that matches it
const TARGETS: { key: Target; match: RegExp }[] = [
  { key: 'cnpj', match: /cnpj/ },
  { key: 'email', match: /e-?mail/ },
  { key: 'phone', match: /telefone|phone|whatsapp/ },
  { key: 'website', match: /site|website/ },
  { key: 'city', match: /cidade|city/ },
  { key: 'company', match: /empresa|company|nome/ },
];

export const autoMap = (header: string[]) => {
  const mapping: Partial<Record<Target, number>> = {};
  header.forEach((name, index) => {
    const lower = name.trim().toLowerCase();
    const target = TARGETS.find(
      ({ key, match }) => mapping[key] === undefined && match.test(lower)
    );
    if (target) {
      mapping[target.key] = index;
    }
  });
  return mapping;
};

const readFile = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file, 'UTF-8');
  });

const STATUS_TONE: Record<string, string> = {
  new: 'text-[#32d583]',
  existing: 'text-textItemBlur',
  suppressed: 'text-[#ffac30]',
  invalid: 'text-[#f97066]',
};

// S#6, second tab: a spreadsheet with a column mapping and a preview before
// anything is added
export const ImportCsv: FC = () => {
  const t = useT();
  const router = useRouter();
  const toaster = useToaster();
  const actions = useSalesActions();
  const { data: plans } = useSalesPlans();
  const [table, setTable] = useState<string[][]>([]);
  const [fileName, setFileName] = useState('');
  const [mapping, setMapping] = useState<Partial<Record<Target, number>>>({});
  const [origin, setOrigin] = useState('');
  const [legalBasis, setLegalBasis] = useState('');
  const [planId, setPlanId] = useState('');
  const [preview, setPreview] = useState<SalesImportPreview>();
  const [busy, setBusy] = useState(false);
  const [tooMany, setTooMany] = useState(false);

  const header = table[0] || [];
  const rows: SalesImportRow[] = table.slice(1).map((cells) => {
    const row: SalesImportRow = {};
    TARGETS.forEach(({ key }) => {
      const index = mapping[key];
      const value = index === undefined ? '' : (cells[index] || '').trim();
      if (value) {
        row[key] = value;
      }
    });
    return row;
  });
  const body: SalesImportBody = {
    source: 'csv',
    origin: origin.trim(),
    legalBasis,
    ...(planId ? { planId } : {}),
    rows,
  };
  const canSend = !!origin.trim() && !!legalBasis && !!rows.length && !tooMany;

  const pick = async (file?: File) => {
    if (!file) {
      return;
    }
    const parsed = parseCsv((await readFile(file)).replace(/^﻿/, ''));
    setFileName(file.name);
    setPreview(undefined);
    setTooMany(parsed.length - 1 > IMPORT_MAX_ROWS);
    setTable(parsed);
    setMapping(autoMap(parsed[0] || []));
  };

  const failed = (result: SalesActionResult<unknown>) =>
    toaster.show(
      failureReason(result) ||
        t('sales_import_failed', 'Could not import the file.'),
      'warning'
    );

  const check = async () => {
    setBusy(true);
    const result = await actions.previewImport(body);
    setBusy(false);
    if (result.ok) {
      setPreview(result.data);
    } else {
      failed(result);
    }
  };

  const send = async () => {
    setBusy(true);
    const result = await actions.importRows(body);
    setBusy(false);
    if (result.ok) {
      router.push(`/sales/search/${result.data.searchId}`);
    } else {
      failed(result);
    }
  };

  const labels = {
    new: t('sales_import_new', 'New company'),
    existing: t('sales_import_existing', 'Already in Sales'),
    suppressed: t('sales_import_suppressed', 'On the opt-out list'),
    invalid: t('sales_import_invalid', 'Invalid'),
  };
  const fields: Record<Target, string> = {
    company: t('sales_company_name', 'Company name'),
    cnpj: t('sales_cnpj', 'CNPJ'),
    email: t('sales_email', 'E-mail'),
    phone: t('sales_phone', 'Phone'),
    website: t('sales_website', 'Website'),
    city: t('sales_city', 'City'),
  };

  return (
    <div className="flex flex-col gap-[14px]">
      <div className="flex flex-wrap items-end gap-[12px]">
        <AddField label={t('sales_csv_file', 'CSV file')} htmlFor="import-file">
          <input
            id="import-file"
            type="file"
            accept=".csv,text/csv"
            className={inputClass}
            onChange={(event) => pick(event.target.files?.[0])}
          />
        </AddField>
        <AddField
          label={t('sales_origin_required', 'Origin of these rows (required)')}
          htmlFor="import-origin"
        >
          <input
            id="import-origin"
            className={inputClass}
            value={origin}
            placeholder={t('sales_origin_hint', 'Event: Feira SP, Nov 2026')}
            onChange={(event) => setOrigin(event.target.value)}
          />
        </AddField>
        <AddField
          label={t('sales_legal_basis_required', 'Legal basis (required)')}
          htmlFor="import-basis"
        >
          <LegalBasisSelect
            id="import-basis"
            value={legalBasis}
            onChange={setLegalBasis}
          />
        </AddField>
        <AddField
          label={t('sales_add_to_plan', 'Add to sales plan')}
          htmlFor="import-plan"
        >
          <select
            id="import-plan"
            className={inputClass}
            value={planId}
            onChange={(event) => setPlanId(event.target.value)}
          >
            <option value="">{t('sales_no_plan', 'No plan')}</option>
            {(plans || []).map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name}
              </option>
            ))}
          </select>
        </AddField>
      </div>
      <span className="text-[12px] text-textItemBlur">
        {t(
          'sales_import_refused',
          'Rows without an origin and a legal basis are refused.'
        )}
      </span>

      {tooMany && (
        <span
          role="alert"
          className="rounded-[10px] border border-[#f97066]/50 p-[12px] text-[13px] text-[#f97066]"
        >
          {t('sales_import_too_many', 'A file can have at most {{max}} rows.', {
            max: IMPORT_MAX_ROWS,
          })}
        </span>
      )}

      {!!table.length && (
        <>
          <b className="text-[14px]">
            {t('sales_import_columns', 'Columns')}
            <span className="ms-[8px] font-[400] text-textItemBlur">
              {t('sales_import_rows_in', '{{name}} · {{count}} rows', {
                name: fileName,
                count: table.length - 1,
              })}
            </span>
          </b>
          <div className="flex flex-wrap gap-[12px]">
            {TARGETS.map(({ key }) => (
              <AddField key={key} label={fields[key]} htmlFor={`map-${key}`}>
                <select
                  id={`map-${key}`}
                  className={inputClass}
                  value={mapping[key] ?? ''}
                  onChange={(event) => {
                    setPreview(undefined);
                    setMapping({
                      ...mapping,
                      [key]:
                        event.target.value === ''
                          ? undefined
                          : Number(event.target.value),
                    });
                  }}
                >
                  <option value="">{t('sales_not_used', 'Not used')}</option>
                  {header.map((name, index) => (
                    <option key={index} value={index}>
                      {name}
                    </option>
                  ))}
                </select>
              </AddField>
            ))}
          </div>

          <div className="flex flex-wrap gap-[8px]">
            <button
              type="button"
              disabled={!canSend || busy}
              onClick={check}
              className="h-[40px] px-[16px] rounded-[8px] bg-btnSimple disabled:opacity-60"
            >
              {t('sales_preview', 'Preview')}
            </button>
            <button
              type="button"
              disabled={!canSend || busy || !preview}
              onClick={send}
              className="h-[40px] px-[16px] rounded-[8px] bg-btnPrimary text-white font-[600] disabled:opacity-60"
            >
              {t('sales_import_n', 'Import {{count}}', {
                count: preview ? preview.counts.new : rows.length,
              })}
            </button>
          </div>
        </>
      )}

      {preview && (
        <div className="flex flex-col gap-[10px]">
          <div className="flex flex-wrap gap-[12px]">
            <Kpi
              label={t('sales_import_new_count', 'Will be added')}
              value={preview.counts.new}
              tone="good"
            />
            <Kpi
              label={t('sales_import_skipped', 'Skipped')}
              value={preview.counts.suppressed}
            />
            <Kpi
              label={t('sales_import_errors', 'Errors')}
              value={preview.counts.invalid}
              tone="warn"
            />
          </div>
          <span className="text-[13px] text-textItemBlur">
            {t(
              'sales_import_skipped_note',
              '{{count}} skipped: on the opt-out list',
              { count: preview.counts.suppressed }
            )}
          </span>
          {preview.rows.map((row) => (
            <div
              key={row.index}
              data-testid="preview-row"
              className="flex flex-wrap items-center justify-between gap-[8px] rounded-[8px] border border-newTableBorder px-[12px] py-[8px] text-[13px]"
            >
              <b>{rows[row.index]?.company || '—'}</b>
              <span className={STATUS_TONE[row.status]}>
                {row.reason || labels[row.status]}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
