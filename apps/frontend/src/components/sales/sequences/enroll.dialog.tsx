'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import {
  SalesEnrollResult,
  SalesEnrollSkipReason,
  useMailboxes,
  useSalesActions,
  useSalesDeals,
  useSalesPlans,
  useSequences,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';

export const useSkipLabels = (): Record<SalesEnrollSkipReason, string> => {
  const t = useT();
  return {
    NO_EMAIL: t('sales_skip_no_email', 'No e-mail address'),
    SUPPRESSED: t('sales_skip_suppressed', 'On the opt-out list'),
    ALREADY_ACTIVE: t(
      'sales_skip_already_active',
      'Already in another sequence'
    ),
    ALREADY_ENROLLED: t(
      'sales_skip_already_enrolled',
      'Already went through this sequence'
    ),
    CLOSED: t('sales_skip_closed', 'The deal is closed'),
    NO_MAILBOX: t('sales_skip_no_mailbox', 'No active mailbox to send from'),
    COULD_NOT_START: t(
      'sales_skip_could_not_start',
      'Could not start it, try again'
    ),
  };
};

// Spread across mailboxes leaves mailboxId out of the call
const MailboxChoice: FC<{ value: string; onChange: (id: string) => void }> = ({
  value,
  onChange,
}) => {
  const t = useT();
  const { data: mailboxes } = useMailboxes();

  return (
    <div className="flex flex-col gap-[6px]">
      <label htmlFor="enroll-mailbox" className="text-[13px] font-[500]">
        {t('sales_enroll_mailbox', 'Send from')}
      </label>
      <select
        id="enroll-mailbox"
        className={inputClass}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">
          {t('sales_enroll_spread', 'Spread across mailboxes')}
        </option>
        {(mailboxes || [])
          .filter((mailbox) => mailbox.status === 'ACTIVE')
          .map((mailbox) => (
            <option key={mailbox.id} value={mailbox.id}>
              {mailbox.address}
            </option>
          ))}
      </select>
    </div>
  );
};

// The deals that went in, and each one that did not with its reason
const Result: FC<{
  result: SalesEnrollResult;
  names: Record<string, string>;
  close: () => void;
}> = ({ result, names, close }) => {
  const t = useT();
  const labels = useSkipLabels();

  return (
    <div className="flex flex-col gap-[12px] text-[14px] text-newTextColor">
      <p>
        <b className="font-[600]">
          {result.enrolled.length === 1
            ? t('sales_enroll_done_one', '1 deal enrolled.')
            : t('sales_enroll_done', '{{n}} deals enrolled.', {
                n: result.enrolled.length,
              })}
        </b>{' '}
        <span className="text-textItemBlur">
          {t(
            'sales_enroll_done_note',
            'Their first message waits in the Outbox for your approval.'
          )}
        </span>
      </p>
      {!!result.skipped.length && (
        <div className="flex flex-col gap-[6px]">
          <b>{t('sales_enroll_skipped', 'Not enrolled')}</b>
          {result.skipped.map((skip) => (
            <div
              key={skip.dealId}
              className="flex justify-between gap-[8px] rounded-[8px] border border-newTableBorder px-[12px] py-[8px] text-[13px]"
            >
              <span>{names[skip.dealId] || skip.dealId}</span>
              <span className="text-textItemBlur">{labels[skip.reason]}</span>
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={close}
        className="h-[40px] self-end rounded-[8px] bg-btnPrimary px-[16px] font-[600] text-white"
      >
        {t('sales_close', 'Close')}
      </button>
    </div>
  );
};

// Enrolls the picked deals of the pipeline (stage New, by plan) in a sequence
export const EnrollDialog: FC<{ sequenceId: string; close: () => void }> = ({
  sequenceId,
  close,
}) => {
  const t = useT();
  const actions = useSalesActions();
  const { data: plans } = useSalesPlans();
  const [plan, setPlan] = useState('');
  const { data: deals } = useSalesDeals({
    pipeline: 'NEW_BUSINESS',
    ...(plan ? { plan } : {}),
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [mailboxId, setMailboxId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<SalesEnrollResult>();

  const listed = (deals || []).filter((deal) => deal.stage === 'NEW');
  const names = Object.fromEntries(
    (deals || []).map((deal) => [deal.id, deal.company.name])
  );

  const toggle = (id: string) =>
    setPicked(
      picked.includes(id) ? picked.filter((one) => one !== id) : [...picked, id]
    );

  const confirm = async () => {
    setBusy(true);
    setError('');
    const answer = await actions.enroll({
      sequenceId,
      dealIds: picked,
      ...(mailboxId ? { mailboxId } : {}),
    });
    setBusy(false);
    if (!answer.ok) {
      setError(
        failureReason(answer) ||
          t('sales_enroll_failed', 'Could not enroll the deals.')
      );
      return;
    }
    setResult(answer.data);
  };

  if (result) {
    return <Result result={result} names={names} close={close} />;
  }

  return (
    <div className="flex flex-col gap-[14px] text-[14px] text-newTextColor">
      <div className="flex flex-col gap-[6px]">
        <label htmlFor="enroll-plan" className="text-[13px] font-[500]">
          {t('sales_enroll_plan', 'Sales plan')}
        </label>
        <select
          id="enroll-plan"
          className={inputClass}
          value={plan}
          onChange={(event) => {
            setPlan(event.target.value);
            setPicked([]);
          }}
        >
          <option value="">{t('sales_enroll_all_plans', 'All plans')}</option>
          {(plans || []).map((one) => (
            <option key={one.id} value={one.id}>
              {one.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-[6px]">
        <div className="flex items-baseline justify-between">
          <b>{t('sales_enroll_deals', 'Deals in New')}</b>
          <button
            type="button"
            className="text-[12px] underline"
            onClick={() =>
              setPicked(picked.length ? [] : listed.map((deal) => deal.id))
            }
          >
            {picked.length
              ? t('sales_enroll_clear', 'Clear')
              : t('sales_enroll_all', 'Select all')}
          </button>
        </div>
        <div className="flex max-h-[260px] flex-col gap-[4px] overflow-auto">
          {!listed.length && (
            <span className="text-textItemBlur">
              {t('sales_enroll_none', 'No deals in New.')}
            </span>
          )}
          {listed.map((deal) => (
            <label
              key={deal.id}
              className="flex items-center gap-[8px] rounded-[8px] border border-newTableBorder px-[12px] py-[8px]"
            >
              <input
                type="checkbox"
                aria-label={deal.company.name}
                checked={picked.includes(deal.id)}
                onChange={() => toggle(deal.id)}
              />
              <span className="flex-1">{deal.company.name}</span>
              <span className="text-[12px] text-textItemBlur">
                {deal.contact?.email || t('sales_enroll_no_email', 'no e-mail')}
              </span>
            </label>
          ))}
        </div>
      </div>

      <MailboxChoice value={mailboxId} onChange={setMailboxId} />

      {!!error && <p className="text-[13px] text-[#f97066]">{error}</p>}
      <div className="flex justify-end gap-[8px]">
        <button
          type="button"
          onClick={close}
          className="h-[40px] rounded-[8px] bg-btnSimple px-[16px]"
        >
          {t('sales_cancel', 'Cancel')}
        </button>
        <button
          type="button"
          disabled={!picked.length || busy}
          onClick={confirm}
          className="h-[40px] rounded-[8px] bg-btnPrimary px-[16px] font-[600] text-white disabled:opacity-50"
        >
          {picked.length === 1
            ? t('sales_enroll_confirm_one', 'Enroll 1 deal')
            : t('sales_enroll_confirm', 'Enroll {{n}} deals', {
                n: picked.length,
              })}
        </button>
      </div>
    </div>
  );
};

// From a deal's panel: the one deal, and the sequence is picked here
export const EnrollDealDialog: FC<{ dealId: string; close: () => void }> = ({
  dealId,
  close,
}) => {
  const t = useT();
  const actions = useSalesActions();
  const { data: sequences } = useSequences();
  const [sequenceId, setSequenceId] = useState('');
  const [mailboxId, setMailboxId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<SalesEnrollResult>();

  const confirm = async () => {
    setBusy(true);
    setError('');
    const answer = await actions.enroll({
      sequenceId,
      dealIds: [dealId],
      ...(mailboxId ? { mailboxId } : {}),
    });
    setBusy(false);
    if (!answer.ok) {
      setError(
        failureReason(answer) ||
          t('sales_enroll_failed', 'Could not enroll the deals.')
      );
      return;
    }
    setResult(answer.data);
  };

  if (result) {
    return <Result result={result} names={{}} close={close} />;
  }

  return (
    <div className="flex flex-col gap-[14px] text-[14px] text-newTextColor">
      <div className="flex flex-col gap-[6px]">
        <label htmlFor="enroll-sequence" className="text-[13px] font-[500]">
          {t('sales_enroll_sequence', 'Sequence')}
        </label>
        <select
          id="enroll-sequence"
          className={inputClass}
          value={sequenceId}
          onChange={(event) => setSequenceId(event.target.value)}
        >
          <option value="">
            {t('sales_enroll_pick_sequence', 'Pick a sequence')}
          </option>
          {(sequences || []).map((sequence) => (
            <option key={sequence.id} value={sequence.id}>
              {sequence.name}
            </option>
          ))}
        </select>
      </div>
      <MailboxChoice value={mailboxId} onChange={setMailboxId} />
      {!!error && <p className="text-[13px] text-[#f97066]">{error}</p>}
      <div className="flex justify-end gap-[8px]">
        <button
          type="button"
          onClick={close}
          className="h-[40px] rounded-[8px] bg-btnSimple px-[16px]"
        >
          {t('sales_cancel', 'Cancel')}
        </button>
        <button
          type="button"
          disabled={!sequenceId || busy}
          onClick={confirm}
          className="h-[40px] rounded-[8px] bg-btnPrimary px-[16px] font-[600] text-white disabled:opacity-50"
        >
          {t('sales_enroll_confirm_deal', 'Enroll')}
        </button>
      </div>
    </div>
  );
};
