'use client';

import { FC, ReactNode, useState } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import {
  SalesErasureCounts,
  SalesErasureView,
  SalesPrivacyLookup,
  useErasures,
  useOrganizations,
  useSalesActions,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';

const COUNT_KEYS: (keyof SalesErasureCounts)[] = [
  'companies',
  'contacts',
  'deals',
  'candidates',
  'messages',
  'replies',
];
const FIELDS: (keyof SalesPrivacyLookup)[] = [
  'email',
  'phone',
  'cnpj',
  'domain',
];
const buttonClass =
  'h-[40px] rounded-[8px] px-[16px] text-[14px] disabled:opacity-60';

const useCountLabels = (): Record<keyof SalesErasureCounts, string> => {
  const t = useT();
  return {
    companies: t('sales_erase_companies', 'Companies'),
    contacts: t('sales_erase_contacts', 'Contacts'),
    deals: t('sales_erase_deals', 'Deals'),
    candidates: t('sales_erase_candidates', 'Search results'),
    messages: t('sales_erase_messages', 'E-mails'),
    replies: t('sales_erase_replies', 'Replies'),
  };
};

const Section: FC<{
  title: string;
  note: string;
  danger?: boolean;
  children: ReactNode;
}> = ({ title, note, danger, children }) => (
  <section
    className={clsx(
      'flex flex-col gap-[12px] rounded-[12px] border bg-newBgColor p-[16px]',
      danger ? 'border-[#f97066]/50' : 'border-newTableBorder'
    )}
  >
    <div className="flex flex-col">
      <h4
        className={clsx('text-[15px] font-[600]', danger && 'text-[#f97066]')}
      >
        {title}
      </h4>
      <span className="text-[13px] text-textItemBlur">{note}</span>
    </div>
    {children}
  </section>
);

const Counts: FC<{ counts: SalesErasureCounts }> = ({ counts }) => {
  const labels = useCountLabels();

  return (
    <div className="grid grid-cols-3 gap-[8px] md:grid-cols-6">
      {COUNT_KEYS.map((key) => (
        <div
          key={key}
          className="flex flex-col rounded-[8px] border border-newTableBorder p-[10px]"
        >
          <b className="text-[18px] font-[600]">{counts[key]}</b>
          <small className="text-[12px] text-textItemBlur">{labels[key]}</small>
        </div>
      ))}
    </div>
  );
};

const PersonSection: FC = () => {
  const t = useT();
  const toaster = useToaster();
  const actions = useSalesActions();
  const [values, setValues] = useState<Required<SalesPrivacyLookup>>({
    email: '',
    phone: '',
    cnpj: '',
    domain: '',
  });
  const [found, setFound] = useState<{
    counts: SalesErasureCounts;
    hints: string[];
  } | null>(null);
  const [erased, setErased] = useState<SalesErasureCounts | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const labels: Record<keyof SalesPrivacyLookup, string> = {
    email: t('sales_erase_email', 'E-mail'),
    phone: t('sales_erase_phone', 'Phone'),
    cnpj: t('sales_erase_cnpj', 'CNPJ'),
    domain: t('sales_erase_domain', 'Domain'),
  };
  // only what was typed is sent, and it is never put in a URL
  const body = Object.fromEntries(
    FIELDS.map((key) => [key, values[key].trim()]).filter(([, value]) => value)
  ) as SalesPrivacyLookup;
  const total = found
    ? COUNT_KEYS.reduce((sum, key) => sum + found.counts[key], 0)
    : 0;

  const change = (key: keyof SalesPrivacyLookup, value: string) => {
    setValues({ ...values, [key]: value });
    setFound(null);
    setErased(null);
    setError('');
  };

  const find = async () => {
    setBusy(true);
    setError('');
    setErased(null);
    const result = await actions.findPerson(body);
    setBusy(false);
    if (!result.ok) {
      setFound(null);
      setError(
        failureReason(result) ||
          t('sales_erase_find_failed', 'Could not look this person up.')
      );
      return;
    }
    setFound(result.data);
  };

  const erase = async () => {
    const approved = await deleteDialog(
      t(
        'sales_erase_person_note',
        'Erase this person from Sales for good? This cannot be undone.'
      ),
      t('sales_erase_yes', 'Yes, erase it'),
      t('sales_erase_person_title', 'Erase permanently'),
      undefined,
      true
    );
    if (!approved) {
      return;
    }
    setBusy(true);
    const result = await actions.erasePerson(body);
    setBusy(false);
    if (!result.ok) {
      setError(
        failureReason(result) ||
          t('sales_erase_failed', 'Could not erase the data.')
      );
      return;
    }
    setFound(null);
    setErased(result.data.counts);
    toaster.show(t('sales_erase_done', 'The data was erased.'), 'success');
  };

  return (
    <Section
      title={t('sales_erase_person_section', "Erase a person's data")}
      note={t(
        'sales_erase_person_hint',
        'Any one field is enough. Deleted records are searched too.'
      )}
    >
      <div className="grid grid-cols-2 gap-[12px] md:grid-cols-4">
        {FIELDS.map((key) => (
          <div key={key} className="flex flex-col gap-[4px]">
            <label htmlFor={`erase-${key}`} className="text-[13px] font-[500]">
              {labels[key]}
            </label>
            <input
              id={`erase-${key}`}
              autoComplete="off"
              className={inputClass}
              value={values[key]}
              onChange={(event) => change(key, event.target.value)}
            />
          </div>
        ))}
      </div>
      {!!error && (
        <span role="alert" className="text-[13px] text-[#f97066]">
          {error}
        </span>
      )}
      <div>
        <button
          type="button"
          disabled={busy || !Object.keys(body).length}
          onClick={find}
          className={clsx(buttonClass, 'bg-btnSimple')}
        >
          {t('sales_erase_find', 'Find')}
        </button>
      </div>
      {found && (
        <div className="flex flex-col gap-[10px]">
          <Counts counts={found.counts} />
          <div className="flex flex-wrap gap-[8px]">
            {found.hints.map((hint) => (
              <span
                key={hint}
                className="rounded-full bg-btnSimple px-[10px] py-[3px] text-[12px]"
              >
                {hint}
              </span>
            ))}
          </div>
          <span className="text-[12px] text-textItemBlur">
            {t(
              'sales_erase_company_note',
              'A company match erases its contacts too.'
            )}
          </span>
          <div>
            <button
              type="button"
              disabled={busy || !total}
              onClick={erase}
              className={clsx(buttonClass, 'bg-[#f97066] text-white')}
            >
              {t('sales_erase_permanently', 'Erase permanently')}
            </button>
          </div>
        </div>
      )}
      {erased && (
        <div className="flex flex-col gap-[6px]">
          <span className="text-[13px] font-[500]">
            {t('sales_erase_result', 'Erased')}
          </span>
          <Counts counts={erased} />
        </div>
      )}
      <span className="text-[12px] text-textItemBlur">
        {t(
          'sales_erase_person_stays',
          'Their e-mail, phone and domain stay on the opt-out list as a code, so they are never contacted again.'
        )}
      </span>
    </Section>
  );
};

const DeletedSection: FC<{ running: boolean }> = ({ running }) => {
  const t = useT();
  const toaster = useToaster();
  const actions = useSalesActions();
  const [error, setError] = useState('');

  const start = async () => {
    setError('');
    const approved = await deleteDialog(
      t(
        'sales_erase_deleted_confirm',
        'Erase the deleted companies and contacts for good? This cannot be undone.'
      ),
      t('sales_erase_yes', 'Yes, erase it'),
      t('sales_erase_deleted_title', 'Erase deleted records'),
      undefined,
      true
    );
    if (!approved) {
      return;
    }
    const result = await actions.startErase('DELETED_ROWS');
    if (!result.ok) {
      setError(
        failureReason(result) ||
          t('sales_erase_failed', 'Could not erase the data.')
      );
      return;
    }
    toaster.show(t('sales_erase_started', 'The erasure started.'), 'success');
  };

  return (
    <Section
      title={t('sales_erase_deleted_section', 'Erase deleted records')}
      note={t(
        'sales_erase_deleted_note',
        'Companies and contacts you deleted still keep their name, phone and e-mail. This erases them for good.'
      )}
    >
      {!!error && (
        <span role="alert" className="text-[13px] text-[#f97066]">
          {error}
        </span>
      )}
      {running && (
        <span className="text-[13px] text-textItemBlur">
          {t(
            'sales_erase_running_note',
            'An erasure is running. Its progress is in the history.'
          )}
        </span>
      )}
      <div>
        <button
          type="button"
          onClick={start}
          className={clsx(buttonClass, 'bg-btnSimple')}
        >
          {t('sales_erase_start', 'Start')}
        </button>
      </div>
    </Section>
  );
};

const EverythingSection: FC = () => {
  const t = useT();
  const toaster = useToaster();
  const actions = useSalesActions();
  const user = useUser();
  const { data: organizations } = useOrganizations();
  const name = organizations?.find((org) => org.id === user?.orgId)?.name;
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');

  const erase = async () => {
    setError('');
    const approved = await deleteDialog(
      t(
        'sales_erase_all_confirm',
        'Erase all Sales data of this organization? This cannot be undone.'
      ),
      t('sales_erase_yes', 'Yes, erase it'),
      t('sales_erase_all', 'Erase all Sales data'),
      undefined,
      true
    );
    if (!approved) {
      return;
    }
    const result = await actions.startErase('EVERYTHING', typed);
    if (!result.ok) {
      setError(
        failureReason(result) ||
          t('sales_erase_failed', 'Could not erase the data.')
      );
      return;
    }
    setTyped('');
    toaster.show(t('sales_erase_started', 'The erasure started.'), 'success');
  };

  return (
    <Section
      danger
      title={t('sales_erase_all', 'Erase all Sales data')}
      note={t(
        'sales_erase_all_note',
        'Everything about the businesses and people in Sales, for the whole organization.'
      )}
    >
      <div className="grid grid-cols-1 gap-[12px] text-[13px] md:grid-cols-2">
        <div className="flex flex-col gap-[2px]">
          <b className="text-[12px] text-textItemBlur">
            {t('sales_erase_erased', 'Erased')}
          </b>
          {t(
            'sales_erase_erased_list',
            'Companies, contacts, deals and their history · search results · e-mails waiting or sent · replies'
          )}
        </div>
        <div className="flex flex-col gap-[2px]">
          <b className="text-[12px] text-textItemBlur">
            {t('sales_erase_stays', 'Stays')}
          </b>
          {t(
            'sales_erase_stays_list',
            'The opt-out list (as codes) · sales plans · sequences · mailboxes · source keys · usage counts'
          )}
        </div>
      </div>
      <label htmlFor="erase-confirm" className="text-[13px] font-[500]">
        {t('sales_erase_type_name', 'Type {{name}} to confirm', {
          name: name || '',
        })}
      </label>
      <input
        id="erase-confirm"
        autoComplete="off"
        className={inputClass}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      {!!error && (
        <span role="alert" className="text-[13px] text-[#f97066]">
          {error}
        </span>
      )}
      <div>
        <button
          type="button"
          disabled={!name || typed.trim() !== name.trim()}
          onClick={erase}
          className={clsx(buttonClass, 'bg-[#f97066] text-white')}
        >
          {t('sales_erase_all', 'Erase all Sales data')}
        </button>
      </div>
    </Section>
  );
};

const History: FC<{ rows: SalesErasureView[] }> = ({ rows }) => {
  const t = useT();
  const labels = useCountLabels();
  const kinds: Record<SalesErasureView['kind'], string> = {
    PERSON: t('sales_erase_kind_person', 'A person'),
    DELETED_ROWS: t('sales_erase_kind_deleted', 'Deleted records'),
    EVERYTHING: t('sales_erase_kind_everything', 'All Sales data'),
  };
  const statuses: Record<SalesErasureView['status'], string> = {
    RUNNING: t('sales_erase_running', 'Running'),
    DONE: t('sales_erase_status_done', 'Done'),
    FAILED: t('sales_erase_failed_status', 'Failed'),
  };

  return (
    <Section
      title={t('sales_erase_history', 'History')}
      note={t(
        'sales_erase_history_note',
        'Who erased what, and when. Only masked values are kept.'
      )}
    >
      {rows.length ? (
        <table className="w-full text-[13px]">
          <thead className="text-start text-[12px] text-textItemBlur">
            <tr>
              {[
                t('sales_erase_col_what', 'What'),
                t('sales_erase_col_by', 'By'),
                t('sales_erase_col_when', 'When'),
                t('sales_erase_col_status', 'Status'),
                t('sales_erase_col_erased', 'Erased'),
              ].map((title) => (
                <th key={title} className="pb-[8px] pe-[12px] text-start">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                data-testid="erasure-row"
                className="border-t border-newTableBorder align-top"
              >
                <td className="py-[10px] pe-[12px]">
                  {[kinds[row.kind], row.hint].filter(Boolean).join(' · ')}
                </td>
                <td className="py-[10px] pe-[12px]">
                  {row.by?.name || t('sales_automatic', 'Automatic')}
                </td>
                <td className="py-[10px] pe-[12px]">
                  {dayjs(row.createdAt).format('MMM D, HH:mm')}
                </td>
                <td className="py-[10px] pe-[12px]">
                  <span>{statuses[row.status]}</span>
                  {!!row.failure && (
                    <small className="block text-[#f97066]">
                      {row.failure}
                    </small>
                  )}
                </td>
                <td className="py-[10px]">
                  {COUNT_KEYS.filter((key) => row.counts[key])
                    .map((key) => `${row.counts[key]} ${labels[key]}`)
                    .join(' · ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <span className="text-[13px] text-textItemBlur">
          {t('sales_erase_history_empty', 'Nothing was erased yet.')}
        </span>
      )}
    </Section>
  );
};

// S#32: LGPD erasure. Reached only by its link, never from the nav. Admin only.
export const PrivacyPage: FC = () => {
  const t = useT();
  const user = useUser();
  const admin = user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';
  const { data: erasures } = useErasures();
  const running = !!erasures?.some((row) => row.status === 'RUNNING');

  return (
    <SalesLayout active="settings">
      {!admin ? (
        <span className="text-[14px] text-textItemBlur">
          {t('sales_erase_admin_only', 'Only an admin can erase data.')}
        </span>
      ) : (
        <div className="flex flex-col gap-[14px]">
          <div className="flex flex-col">
            <h3 className="text-[18px]">
              {t('sales_privacy_link', 'Privacy and data erasure (LGPD)')}
            </h3>
            <span className="text-[13px] text-textItemBlur">
              {t(
                'sales_privacy_note',
                'Erase personal data for good when someone asks, or when your organization decides to. Erasing cannot be undone.'
              )}
            </span>
          </div>
          <PersonSection />
          <div className="grid grid-cols-1 items-stretch gap-[14px] md:grid-cols-2">
            <DeletedSection running={running} />
            <EverythingSection />
          </div>
          <History rows={erasures || []} />
        </div>
      )}
    </SalesLayout>
  );
};
