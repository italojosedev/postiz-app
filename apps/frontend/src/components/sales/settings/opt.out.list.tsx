'use client';

import { FC, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import {
  SalesSuppressionView,
  useSalesActions,
  useSalesSuppression,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { MobileOptOut } from '@gitroom/frontend/components/sales/settings/mobile.opt.out';

type Kind = SalesSuppressionView['kind'];
const KINDS: Kind[] = ['EMAIL', 'PHONE', 'DOMAIN'];

const useKindLabels = (): Record<Kind, string> => {
  const t = useT();
  return {
    EMAIL: t('sales_kind_email', 'E-mail'),
    PHONE: t('sales_kind_phone', 'Phone'),
    DOMAIN: t('sales_kind_domain', 'Domain'),
  };
};

const AddForm: FC<{ onAdded: () => Promise<unknown> }> = ({ onAdded }) => {
  const t = useT();
  const toaster = useToaster();
  const actions = useSalesActions();
  const labels = useKindLabels();
  const [kind, setKind] = useState<Kind>('EMAIL');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async () => {
    setBusy(true);
    setError('');
    const result = await actions.addSuppression({
      kind,
      value: value.trim(),
      reason: reason.trim(),
    });
    setBusy(false);
    if (!result.ok) {
      setError(
        failureReason(result) ||
          t('sales_opt_out_failed', 'Could not add to the list.')
      );
      return;
    }
    setValue('');
    setReason('');
    await onAdded();
    toaster.show(
      t('sales_opt_out_added', 'Added to the opt-out list.'),
      'success'
    );
  };

  return (
    <section className="flex flex-col gap-[10px] rounded-[12px] border border-newTableBorder bg-newBgColor p-[16px]">
      <div className="flex flex-col">
        <h4 className="text-[15px] font-[600]">
          {t('sales_add_manually', 'Add manually')}
        </h4>
        <span className="text-[13px] text-textItemBlur">
          {t(
            'sales_add_manually_note',
            'For a request that came by phone, in person or by letter.'
          )}
        </span>
      </div>
      <label htmlFor="optout-kind" className="text-[13px] font-[500]">
        {t('sales_kind', 'Kind')}
      </label>
      <select
        id="optout-kind"
        className={inputClass}
        value={kind}
        onChange={(event) => setKind(event.target.value as Kind)}
      >
        {KINDS.map((item) => (
          <option key={item} value={item}>
            {labels[item]}
          </option>
        ))}
      </select>
      <label htmlFor="optout-value" className="text-[13px] font-[500]">
        {t('sales_value', 'Value')}
      </label>
      <input
        id="optout-value"
        className={inputClass}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <label htmlFor="optout-reason" className="text-[13px] font-[500]">
        {t('sales_reason', 'Reason')}
      </label>
      <input
        id="optout-reason"
        className={inputClass}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      {!!error && (
        <span role="alert" className="text-[13px] text-[#f97066]">
          {error}
        </span>
      )}
      <button
        type="button"
        disabled={busy || !value.trim() || !reason.trim()}
        onClick={add}
        className="h-[40px] rounded-[8px] bg-btnPrimary px-[16px] text-[14px] text-white disabled:opacity-60"
      >
        {t('sales_add_to_list', 'Add to the list')}
      </button>
    </section>
  );
};

const Entries: FC<{ rows: SalesSuppressionView[] }> = ({ rows }) => {
  const t = useT();
  const labels = useKindLabels();

  if (!rows.length) {
    return (
      <span className="text-[14px] text-textItemBlur">
        {t('sales_opt_out_empty', 'No one has opted out yet.')}
      </span>
    );
  }

  return (
    <div className="flex flex-col gap-[8px]">
      {rows.map((row) => (
        <div
          key={row.id}
          data-testid="opt-out-row"
          className="grid grid-cols-[80px_1fr_1fr] items-center gap-[10px] rounded-[10px] border border-newTableBorder bg-newBgColor p-[12px] text-[13px]"
        >
          <span className="w-fit rounded-full bg-btnSimple px-[8px] py-[2px] text-[11px] font-[600]">
            {labels[row.kind]}
          </span>
          <span className="font-mono break-all">{row.valueHint}</span>
          <div className="flex flex-col">
            <span>{row.reason}</span>
            <small className="text-[12px] text-textItemBlur">
              {[
                dayjs(row.at).format('MMM D, YYYY'),
                row.by?.name || t('sales_automatic', 'Automatic'),
              ].join(' · ')}
            </small>
          </div>
        </div>
      ))}
    </div>
  );
};

// S#10 and mobile 27: who asked not to be contacted. Admin only; entries are
// added here and never removed.
export const OptOutList: FC = () => {
  const t = useT();
  const mobile = useIsMobile();
  const user = useUser();
  const admin = user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';
  const { data, error, mutate } = useSalesSuppression();

  const body = !admin ? (
    <span className="text-[14px] text-textItemBlur">
      {t('sales_opt_out_admin_only', 'Only an admin can see the opt-out list.')}
    </span>
  ) : error ? (
    <div className="rounded-[10px] border border-[#f97066]/50 p-[12px] text-[#f97066]">
      {t('sales_opt_out_load_failed', 'The opt-out list could not be loaded.')}
    </div>
  ) : (
    <>
      <div className="flex flex-col">
        <h3 className="text-[18px]">
          {t('sales_opt_out_title', 'Opt-out list')}
        </h3>
        <span className="text-[13px] text-textItemBlur">
          {t(
            'sales_opt_out_note',
            'People and companies that asked not to be contacted. Nothing is ever sent to them.'
          )}
        </span>
      </div>
      <span className="text-[12px] text-textItemBlur">
        {t(
          'sales_opt_out_fingerprint',
          'Kept as a fingerprint so it survives deletion. Entries cannot be removed.'
        )}
      </span>
      <div
        className={clsx(
          'grid gap-[14px] items-start',
          mobile ? 'grid-cols-1' : 'grid-cols-[1fr_320px]'
        )}
      >
        {data ? (
          <Entries rows={data} />
        ) : (
          <span className="text-textItemBlur">
            {t('sales_loading', 'Loading…')}
          </span>
        )}
        <AddForm onAdded={() => mutate()} />
      </div>
    </>
  );

  const privacy = (
    <Link href="/sales/privacy" className="text-[13px] text-textItemBlur">
      {t('sales_privacy_link', 'Privacy and data erasure (LGPD)')}
    </Link>
  );

  return (
    <SalesLayout active="settings">
      {mobile ? (
        <MobileOptOut>
          {body}
          {privacy}
        </MobileOptOut>
      ) : (
        <div className="flex flex-col gap-[14px]">
          <Link
            href="/sales/settings"
            className="text-[13px] text-textItemBlur"
          >
            {`‹ ${t('sales_sources_title', 'Sources and settings')}`}
          </Link>
          {body}
          {privacy}
        </div>
      )}
    </SalesLayout>
  );
};
