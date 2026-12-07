'use client';

import { FC, ReactNode, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import {
  SalesManualBody,
  useSalesActions,
  useSalesPlans,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { ImportCsv } from '@gitroom/frontend/components/sales/add/import.csv';
import { MobileAdd } from '@gitroom/frontend/components/sales/add/mobile.add';

// The legal bases of LGPD art. 7 a company may be kept under; the value is what
// the API stores
export const LEGAL_BASES = ['LEGITIMATE_INTEREST', 'CONSENT', 'CONTRACT'];

export const useLegalBasisLabels = (): Record<string, string> => {
  const t = useT();
  return {
    LEGITIMATE_INTEREST: t(
      'sales_basis_legitimate',
      'Legitimate interest (B2B)'
    ),
    CONSENT: t('sales_basis_consent', 'Consent'),
    CONTRACT: t('sales_basis_contract', 'Contract'),
  };
};

export const LegalBasisSelect: FC<{
  id: string;
  value: string;
  onChange: (value: string) => void;
}> = ({ id, value, onChange }) => {
  const t = useT();
  const labels = useLegalBasisLabels();

  return (
    <select
      id={id}
      className={inputClass}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{t('sales_choose', 'Choose')}</option>
      {LEGAL_BASES.map((basis) => (
        <option key={basis} value={basis}>
          {labels[basis]}
        </option>
      ))}
    </select>
  );
};

export const AddField: FC<{
  label: string;
  htmlFor: string;
  children: ReactNode;
}> = ({ label, htmlFor, children }) => (
  <div className="flex flex-col gap-[4px] flex-1 min-w-[160px]">
    <label htmlFor={htmlFor} className="text-[13px] font-[500]">
      {label}
    </label>
    {children}
  </div>
);

const blank = {
  name: '',
  website: '',
  phone: '',
  city: '',
  cnpj: '',
  contactName: '',
  role: '',
  email: '',
  contactPhone: '',
};

const present = (value: string) => value.trim() || undefined;

// S#6, first tab: one company and its contact. Saving opens the new deal.
export const AddManual: FC = () => {
  const t = useT();
  const router = useRouter();
  const toaster = useToaster();
  const actions = useSalesActions();
  const { data: plans } = useSalesPlans();
  const [form, setForm] = useState(blank);
  const [legalBasis, setLegalBasis] = useState('');
  const [planId, setPlanId] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key: keyof typeof blank) => (value: string) =>
    setForm({ ...form, [key]: value });
  const ready = !!form.name.trim() && !!legalBasis;

  const save = async () => {
    const contact = {
      name: present(form.contactName),
      role: present(form.role),
      email: present(form.email),
      phone: present(form.contactPhone),
    };
    const body: SalesManualBody = {
      company: {
        name: form.name.trim(),
        website: present(form.website),
        phone: present(form.phone),
        city: present(form.city),
        cnpj: present(form.cnpj),
      },
      ...(Object.values(contact).some(Boolean) ? { contact } : {}),
      ...(planId ? { planId } : {}),
      source: 'manual',
      legalBasis,
    };
    setSaving(true);
    const result = await actions.createDeal(body);
    setSaving(false);
    if (!result.ok) {
      toaster.show(
        failureReason(result) ||
          t('sales_add_failed', 'Could not add the company.'),
        'warning'
      );
      return;
    }
    router.push(`/sales?deal=${result.data.id}`);
  };

  const text = (key: keyof typeof blank, label: string) => (
    <AddField label={label} htmlFor={`add-${key}`}>
      <input
        id={`add-${key}`}
        className={inputClass}
        value={form[key]}
        onChange={(event) => set(key)(event.target.value)}
      />
    </AddField>
  );

  return (
    <div className="flex flex-col gap-[14px]">
      <div className="flex flex-wrap gap-[12px]">
        {text('name', t('sales_company_name', 'Company name'))}
        {text('cnpj', t('sales_cnpj', 'CNPJ'))}
        {text('website', t('sales_website', 'Website'))}
        {text('phone', t('sales_phone', 'Phone'))}
        {text('city', t('sales_city', 'City'))}
      </div>
      <div className="flex flex-wrap gap-[12px]">
        {text('contactName', t('sales_contact_name', 'Contact name'))}
        {text('role', t('sales_contact_role', 'Role'))}
        {text('email', t('sales_email', 'E-mail'))}
        {text('contactPhone', t('sales_contact_phone', 'Contact phone'))}
      </div>
      <div className="flex flex-wrap gap-[12px]">
        <AddField label={t('sales_origin', 'Origin')} htmlFor="add-origin">
          <input
            id="add-origin"
            className={inputClass}
            value={t('sales_source_manual', 'Manual')}
            disabled
            readOnly
          />
        </AddField>
        <AddField
          label={t('sales_legal_basis_required', 'Legal basis (required)')}
          htmlFor="add-basis"
        >
          <LegalBasisSelect
            id="add-basis"
            value={legalBasis}
            onChange={setLegalBasis}
          />
        </AddField>
        <AddField
          label={t('sales_add_to_plan', 'Add to sales plan')}
          htmlFor="add-plan"
        >
          <select
            id="add-plan"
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
      <button
        type="button"
        disabled={!ready || saving}
        onClick={save}
        className="self-start h-[40px] px-[16px] rounded-[8px] bg-btnPrimary text-white font-[600] disabled:opacity-60"
      >
        {t('sales_add_company', 'Add company')}
      </button>
    </div>
  );
};

// S#6 (desktop) and #24 (mobile): add one company, or import a spreadsheet
export const AddCompany: FC = () => {
  const t = useT();
  const mobile = useIsMobile();
  const [tab, setTab] = useState<'one' | 'csv'>('one');

  if (mobile) {
    return (
      <SalesLayout active="pipeline">
        <MobileAdd>
          <AddManual />
        </MobileAdd>
      </SalesLayout>
    );
  }

  return (
    <SalesLayout active="pipeline">
      <h3 className="text-[18px]">
        {t('sales_add_businesses', 'Add businesses')}
      </h3>
      <div role="tablist" className="flex gap-[6px]">
        {(
          [
            ['one', t('sales_add_one', 'Add one')],
            ['csv', t('sales_import_csv', 'Import CSV')],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`h-[36px] px-[14px] rounded-[8px] ${
              tab === key ? 'bg-btnPrimary text-white' : 'bg-btnSimple'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'one' ? <AddManual /> : <ImportCsv />}
    </SalesLayout>
  );
};
