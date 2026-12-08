'use client';

import { FC, ReactNode, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import {
  SalesActionResult,
  SalesCompanyView,
  SalesContactView,
  useSalesActions,
  useSalesCompany,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import {
  failureReason,
  fitTone,
} from '@gitroom/frontend/components/sales/sales.format';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { ScoreChip } from '@gitroom/frontend/components/sales/score.chip';
import { SignalChip } from '@gitroom/frontend/components/sales/signal.chip';
import {
  SalesSourceKind,
  SourceBadge,
} from '@gitroom/frontend/components/sales/source.badge';
import { ConsentBadge } from '@gitroom/frontend/components/sales/consent.badge';
import { useStageLabels } from '@gitroom/frontend/components/sales/pipeline/stage.column';
import { useLegalBasisLabels } from '@gitroom/frontend/components/sales/add/add.manual';
import {
  activityLine,
  useActivityLabels,
} from '@gitroom/frontend/components/sales/deal/deal.panel';
import { MobileCompany } from '@gitroom/frontend/components/sales/company/mobile.company';

const SOURCES: SalesSourceKind[] = [
  'google',
  'scraper',
  'cnpj',
  'csv',
  'ad',
  'manual',
];

const useSourceLabels = (): Record<SalesSourceKind, string> => {
  const t = useT();
  return {
    google: t('sales_source_google_maps', 'Google Maps'),
    scraper: t('sales_source_scraper', 'Scraper'),
    cnpj: t('sales_source_cnpj', 'CNPJ'),
    csv: t('sales_source_csv', 'CSV'),
    ad: t('sales_source_ad', 'Ad'),
    manual: t('sales_source_manual', 'Manual'),
  };
};

const sourceOf = (value: string): SalesSourceKind =>
  SOURCES.includes(value as SalesSourceKind)
    ? (value as SalesSourceKind)
    : 'manual';

// The signals of a company as chips: needs are reasons to call
export const useCompanySignals = (company: SalesCompanyView) => {
  const t = useT();
  const { signals } = company;
  const chips: { tone: 'need' | 'info'; label: string }[] = [];
  if (signals.noWebsite) {
    chips.push({
      tone: 'need',
      label: t('sales_sig_no_website', 'No website'),
    });
  }
  if (signals.siteDown) {
    chips.push({
      tone: 'need',
      label: t('sales_sig_site_down', 'Website is down'),
    });
  }
  if (signals.notHttps) {
    chips.push({
      tone: 'need',
      label: t('sales_sig_not_https', 'Site not https'),
    });
  }
  if (signals.openedMonthsAgo != null && signals.openedMonthsAgo <= 12) {
    chips.push({
      tone: 'need',
      label: t('sales_sig_opened', 'Opened {{count}} months ago', {
        count: signals.openedMonthsAgo,
      }),
    });
  }
  if (signals.hasEmail) {
    chips.push({ tone: 'info', label: t('sales_sig_has_email', 'Has e-mail') });
  }
  if (signals.hasPhone) {
    chips.push({ tone: 'info', label: t('sales_sig_has_phone', 'Has phone') });
  }
  return chips;
};

// Runs a company call, then asks the company again; a refusal says its reason
const useCompanyCommand = (reload: () => unknown) => {
  const toaster = useToaster();

  return async <T,>(call: Promise<SalesActionResult<T>>, fallback: string) => {
    const result = await call;
    if (!result.ok) {
      toaster.show(failureReason(result) || fallback, 'warning');
    }
    await reload();
    return result;
  };
};

const Section: FC<{
  title: string;
  note?: string;
  action?: ReactNode;
  children: ReactNode;
}> = ({ title, note, action, children }) => (
  <section className="flex flex-col gap-[10px] rounded-[10px] border border-newTableBorder p-[14px]">
    <div className="flex items-start justify-between gap-[8px]">
      <div className="flex flex-col">
        <b className="text-[15px]">{title}</b>
        {!!note && (
          <span className="text-[12px] text-textItemBlur">{note}</span>
        )}
      </div>
      {action}
    </div>
    {children}
  </section>
);

// "Enrich" saves the CNPJ and asks for the public data of it
const CnpjField: FC<{
  company: SalesCompanyView;
  reload: () => unknown;
}> = ({ company, reload }) => {
  const t = useT();
  const actions = useSalesActions();
  const [cnpj, setCnpj] = useState(company.cnpj || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const enrich = async () => {
    setBusy(true);
    setError('');
    const saved = await actions.setCnpj(company.id, cnpj);
    if (!saved.ok) {
      setError(
        failureReason(saved) ||
          t('sales_cnpj_failed', 'Could not save the CNPJ.')
      );
      setBusy(false);
      return;
    }
    const refreshed = await actions.refreshCompany(company.id);
    if (!refreshed.ok) {
      setError(
        failureReason(refreshed) ||
          t('sales_refresh_failed', 'Could not refresh.')
      );
    }
    // the CNPJ is saved either way, so the company is asked again
    await reload();
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-[4px]">
      <label htmlFor="company-cnpj" className="text-[13px] font-[500]">
        {t('sales_cnpj', 'CNPJ')}
      </label>
      <div className="flex gap-[8px]">
        <input
          id="company-cnpj"
          className={inputClass}
          value={cnpj}
          placeholder="00.000.000/0000-00"
          onChange={(event) => setCnpj(event.target.value)}
        />
        <button
          type="button"
          disabled={busy || !cnpj.trim()}
          onClick={enrich}
          className="h-[38px] px-[14px] rounded-[8px] bg-btnSimple whitespace-nowrap disabled:opacity-60"
        >
          {t('sales_enrich', 'Enrich')}
        </button>
      </div>
      {!!error && (
        <span role="alert" className="text-[12px] text-[#f97066]">
          {error}
        </span>
      )}
    </div>
  );
};

// Every row says where it came from and when it was fetched
const DataRows: FC<{ company: SalesCompanyView }> = ({ company }) => {
  const t = useT();
  const sourceLabels = useSourceLabels();
  const fetched = dayjs(company.sourceFetchedAt).format('MMM D, YYYY HH:mm');
  const own = sourceOf(company.source);
  const registry: SalesSourceKind = 'cnpj';
  const rows: {
    label: string;
    value: string | null;
    source: SalesSourceKind;
  }[] = [
    {
      label: t('sales_address', 'Address'),
      value: company.address,
      source: own,
    },
    { label: t('sales_phone', 'Phone'), value: company.phone, source: own },
    {
      label: t('sales_website', 'Website'),
      value: company.website || t('sales_no_website_listed', 'None listed'),
      source: own,
    },
    {
      label: t('sales_rating', 'Rating'),
      value:
        company.rating != null
          ? t('sales_rating_reviews', '{{rating}} · {{count}} reviews', {
              rating: company.rating,
              count: company.reviewsCount ?? 0,
            })
          : null,
      source: own,
    },
    { label: t('sales_cnae', 'CNAE'), value: company.cnae, source: registry },
    {
      label: t('sales_opened', 'Opened'),
      value: company.openedAt
        ? dayjs(company.openedAt).format('MMM D, YYYY')
        : null,
      source: registry,
    },
  ].filter((row) => row.value);

  return (
    <div className="flex flex-col">
      {rows.map((row) => (
        <div
          key={row.label}
          data-testid="data-row"
          className="flex flex-wrap items-center gap-[10px] border-t border-newTableBorder py-[8px] first:border-t-0 text-[13px]"
        >
          <span className="w-[90px] text-textItemBlur">{row.label}</span>
          <span className="flex-1 min-w-[140px]">{row.value}</span>
          <span className="text-[11px] text-textItemBlur">
            {t('sales_fetched', 'fetched {{date}}', { date: fetched })}
          </span>
          <SourceBadge source={row.source} label={sourceLabels[row.source]} />
        </div>
      ))}
    </div>
  );
};

const consentOf = (contact: SalesContactView) =>
  contact.whatsappOptInAt
    ? 'whatsapp'
    : contact.email
    ? 'email'
    : ('none' as const);

const Contacts: FC<{
  company: SalesCompanyView;
  admin: boolean;
  onDelete: (contact: SalesContactView) => void;
}> = ({ company, admin, onDelete }) => {
  const t = useT();
  const labels = {
    email: t('sales_consent_email', 'E-mail OK'),
    whatsapp: t('sales_consent_whatsapp', 'WhatsApp opt-in'),
    none: t('sales_consent_none', 'No channel'),
  };

  return (
    <Section title={t('sales_contacts', 'Contacts')}>
      {!company.contacts.length && (
        <span className="text-[13px] text-textItemBlur">
          {t('sales_no_contacts', 'No contacts yet')}
        </span>
      )}
      {company.contacts.map((contact) => {
        const state = consentOf(contact);
        return (
          <div
            key={contact.id}
            data-testid="contact"
            className="flex flex-wrap items-center gap-[10px] border-t border-newTableBorder pt-[8px] first:border-t-0 first:pt-0"
          >
            <div className="flex-1 min-w-[160px] flex flex-col text-[13px]">
              <b>{contact.name || contact.email || contact.phone}</b>
              <span className="text-textItemBlur">
                {[contact.role, contact.email, contact.phone]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            <ConsentBadge state={state} label={labels[state]} />
            {admin && (
              <button
                type="button"
                onClick={() => onDelete(contact)}
                className="text-[12px] text-textItemBlur underline"
              >
                {t('sales_delete_contact', 'Delete contact')}
              </button>
            )}
          </div>
        );
      })}
    </Section>
  );
};

// Each deal opens its panel on the board it lives on
const Deals: FC<{ company: SalesCompanyView }> = ({ company }) => {
  const t = useT();
  const stages = useStageLabels();

  return (
    <Section title={t('sales_deals', 'Deals')}>
      {!company.deals.length && (
        <span className="text-[13px] text-textItemBlur">
          {t('sales_no_deals', 'No deals yet')}
        </span>
      )}
      {company.deals.map((deal) => {
        const stage =
          deal.pipeline === 'WIN_BACK' ? deal.winBackStage : deal.stage;
        const path =
          deal.pipeline === 'WIN_BACK' ? '/sales/win-back' : '/sales';
        return (
          <Link
            key={deal.id}
            href={`${path}?deal=${deal.id}`}
            className="flex flex-wrap items-center justify-between gap-[8px] rounded-[8px] border border-newTableBorder px-[12px] py-[10px] text-[13px]"
          >
            <b>{stage ? stages[stage] : ''}</b>
            <span className="text-textItemBlur">
              {t('sales_fit_n', 'Fit {{count}}', { count: deal.fitScore })}
            </span>
          </Link>
        );
      })}
    </Section>
  );
};

const Timeline: FC<{ company: SalesCompanyView }> = ({ company }) => {
  const t = useT();
  const activityLabels = useActivityLabels();

  return (
    <Section title={t('sales_activity', 'Activity')}>
      {!company.activities.length && (
        <span className="text-[13px] text-textItemBlur">
          {t('sales_no_activity', 'Nothing yet')}
        </span>
      )}
      {company.activities.map((activity) => (
        <div key={activity.id} className="flex flex-col text-[13px]">
          <span>{activityLine(activity, activityLabels)}</span>
          <span className="text-[12px] text-textItemBlur">
            {dayjs(activity.at).format('MMM D, HH:mm')}
          </span>
        </div>
      ))}
    </Section>
  );
};

const Origin: FC<{ company: SalesCompanyView }> = ({ company }) => {
  const t = useT();
  const bases = useLegalBasisLabels();
  const sourceLabels = useSourceLabels();

  return (
    <Section
      title={t('sales_origin_title', 'Origin of this data (LGPD)')}
      note={t('sales_origin_note', 'Kept for every company and contact.')}
    >
      <div className="flex flex-col gap-[6px] text-[13px]">
        <div className="flex justify-between gap-[8px]">
          <span className="text-textItemBlur">
            {t('sales_source', 'Source')}
          </span>
          <span>
            {[sourceLabels[sourceOf(company.source)], company.sourceRef]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
        <div className="flex justify-between gap-[8px]">
          <span className="text-textItemBlur">
            {t('sales_legal_basis', 'Legal basis')}
          </span>
          <span>{bases[company.legalBasis] || company.legalBasis}</span>
        </div>
      </div>
    </Section>
  );
};

// The view shared by desktop and mobile: the company, loaded and acted on
export type CompanyScreen = {
  company: SalesCompanyView;
  refreshing: boolean;
  admin: boolean;
  onRefresh: () => void;
  onDelete: () => void;
  onDeleteContact: (contact: SalesContactView) => void;
  reload: () => unknown;
};

export const CompanyHeader: FC<{ company: SalesCompanyView }> = ({
  company,
}) => {
  const t = useT();
  const chips = useCompanySignals(company);
  // the newest deal carries the Fit of the company
  const fit = company.deals[0]?.fitScore;

  return (
    <div className="flex flex-col gap-[6px]">
      <Link href="/sales" className="text-[12px] text-textItemBlur">
        {t('sales_back_to_pipeline', '‹ Pipeline')}
      </Link>
      <div className="flex flex-wrap items-center gap-[10px]">
        <h3 className="text-[18px] font-[600]">{company.name}</h3>
        {fit !== undefined && (
          <ScoreChip kind="fit" value={fit} tone={fitTone(fit, false)} />
        )}
      </div>
      {!!company.legalName && (
        <span className="text-[13px] text-textItemBlur">
          {company.legalName}
        </span>
      )}
      <div className="flex flex-wrap gap-[6px]">
        {chips.map((chip) => (
          <SignalChip key={chip.label} tone={chip.tone} label={chip.label} />
        ))}
      </div>
    </div>
  );
};

export const CompanyBody: FC<CompanyScreen & { columns: boolean }> = ({
  company,
  refreshing,
  admin,
  onRefresh,
  onDelete,
  onDeleteContact,
  reload,
  columns,
}) => {
  const t = useT();

  const main = (
    <>
      {company.suppressed && (
        <div
          role="status"
          className="rounded-[10px] border border-[#f97066]/50 p-[12px] text-[13px] text-[#f97066]"
        >
          {t(
            'sales_suppressed_banner',
            'This company is on the opt-out list. It stays for your records; nothing can be sent.'
          )}
        </div>
      )}
      <Section
        title={t('sales_company_data', 'Company data')}
        note={t(
          'sales_company_data_note',
          'Each field shows where it came from.'
        )}
        action={
          <button
            type="button"
            disabled={refreshing}
            onClick={onRefresh}
            className="h-[34px] px-[12px] rounded-[8px] bg-btnSimple text-[13px] disabled:opacity-60 flex items-center gap-[6px]"
          >
            {refreshing && (
              <span
                data-testid="refresh-spinner"
                className="w-[12px] h-[12px] rounded-full border-2 border-textItemBlur border-t-transparent animate-spin"
              />
            )}
            {t('sales_refresh', 'Refresh')}
          </button>
        }
      >
        <CnpjField company={company} reload={reload} />
        <DataRows company={company} />
      </Section>
      <Contacts company={company} admin={admin} onDelete={onDeleteContact} />
      <Deals company={company} />
      <Timeline company={company} />
    </>
  );
  const side = (
    <>
      <Origin company={company} />
      {admin && (
        <button
          type="button"
          onClick={onDelete}
          className="h-[40px] px-[14px] rounded-[8px] border border-[#f97066]/50 text-[#f97066]"
        >
          {t('sales_delete_lgpd', 'Delete (LGPD request)')}
        </button>
      )}
    </>
  );

  return columns ? (
    <div className="flex gap-[14px] items-start">
      <div className="flex-1 min-w-0 flex flex-col gap-[14px]">{main}</div>
      <div className="w-[320px] flex flex-col gap-[14px]">{side}</div>
    </div>
  ) : (
    <div className="flex flex-col gap-[14px]">
      {main}
      {side}
    </div>
  );
};

// S#4 (desktop) and #22 (mobile): one company, where each fact came from, its
// contacts, deals and timeline
export const CompanyDetail: FC<{ id: string }> = ({ id }) => {
  const t = useT();
  const router = useRouter();
  const toaster = useToaster();
  const mobile = useIsMobile();
  const user = useUser();
  const actions = useSalesActions();
  const { data: company, error, mutate } = useSalesCompany(id);
  const [refreshing, setRefreshing] = useState(false);
  const run = useCompanyCommand(mutate);
  const admin = user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';

  const refresh = async () => {
    setRefreshing(true);
    await run(
      actions.refreshCompany(id),
      t('sales_refresh_failed', 'Could not refresh.')
    );
    setRefreshing(false);
  };

  const remove = async () => {
    const approved = await deleteDialog(
      t(
        'sales_delete_company_note',
        'Delete this company? Its e-mail and phone go on the opt-out list so they are never added again.'
      ),
      t('sales_delete_company_yes', 'Yes, delete it'),
      t('sales_delete_company_title', 'Delete (LGPD request)')
    );
    if (!approved) {
      return;
    }
    const result = await actions.deleteCompany(id);
    if (!result.ok) {
      toaster.show(
        failureReason(result) ||
          t('sales_delete_failed', 'Could not delete the company.'),
        'warning'
      );
      return;
    }
    router.push('/sales');
  };

  const removeContact = async (contact: SalesContactView) => {
    const approved = await deleteDialog(
      t(
        'sales_delete_contact_note',
        'Delete this contact? Its e-mail and phone go on the opt-out list so they are never added again.'
      ),
      t('sales_delete_company_yes', 'Yes, delete it'),
      t('sales_delete_contact', 'Delete contact')
    );
    if (approved) {
      await run(
        actions.deleteContact(contact.id),
        t('sales_delete_contact_failed', 'Could not delete the contact.')
      );
    }
  };

  const screen = company && {
    company,
    refreshing,
    admin,
    onRefresh: refresh,
    onDelete: remove,
    onDeleteContact: removeContact,
    reload: mutate,
  };

  return (
    <SalesLayout active="pipeline">
      {!screen ? (
        error ? (
          <span className="rounded-[10px] border border-[#f97066]/50 p-[12px] text-[#f97066]">
            {t(
              'sales_company_load_failed',
              'This company could not be loaded.'
            )}
          </span>
        ) : (
          <span className="text-textItemBlur">
            {t('sales_loading', 'Loading')}
          </span>
        )
      ) : mobile ? (
        <MobileCompany {...screen} />
      ) : (
        <>
          <CompanyHeader company={screen.company} />
          <CompanyBody {...screen} columns />
        </>
      )}
    </SalesLayout>
  );
};
