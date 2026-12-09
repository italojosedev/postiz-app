'use client';

import { FC, ReactNode, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { MobileSetupNote } from '@gitroom/frontend/components/sales/mobile.setup.note';
import {
  SalesSequenceBody,
  useDefaultSequence,
  useSalesActions,
  useSalesDeals,
  useSalesPlans,
  useSequence,
  useSequencePreview,
  useSequences,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';
import {
  Chips,
  StepCard,
  StepDraft,
} from '@gitroom/frontend/components/sales/sequences/step.card';
import { EnrollDialog } from '@gitroom/frontend/components/sales/sequences/enroll.dialog';

const SEQUENCE_MAX_STEPS = 7;
const NEXT_STEP_DAYS = 2;

interface Draft {
  name: string;
  locale: 'pt' | 'en';
  planId: string;
  steps: StepDraft[];
}

const toDraft = (step: {
  kind: 'EMAIL' | 'TASK';
  dayOffset: number;
  subject: string | null;
  body: string;
  asReply: boolean;
}): StepDraft => ({
  kind: step.kind,
  dayOffset: step.dayOffset,
  subject: step.subject || '',
  body: step.body,
  asReply: step.asReply,
});

// A reply has no subject and a task neither: the server refuses them otherwise
const toBody = (draft: Draft): SalesSequenceBody => ({
  name: draft.name.trim(),
  locale: draft.locale,
  ...(draft.planId ? { planId: draft.planId } : {}),
  steps: draft.steps.map((step) => ({
    kind: step.kind,
    dayOffset: step.dayOffset,
    ...(step.kind === 'EMAIL' && !step.asReply && step.subject.trim()
      ? { subject: step.subject.trim() }
      : {}),
    body: step.body,
    ...(step.kind === 'EMAIL' ? { asReply: step.asReply } : {}),
  })),
});

const Card: FC<{
  title: string;
  note?: string;
  children: ReactNode;
}> = ({ title, note, children }) => (
  <section className="flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColor p-[16px]">
    <div className="flex flex-col gap-[2px]">
      <b className="text-[15px] font-[600]">{title}</b>
      {!!note && <span className="text-[12px] text-textItemBlur">{note}</span>}
    </div>
    {children}
  </section>
);

const Preview: FC<{ sequenceId?: string }> = ({ sequenceId }) => {
  const t = useT();
  const { data: deals } = useSalesDeals({ pipeline: 'NEW_BUSINESS' });
  const [picked, setPicked] = useState('');
  const dealId = picked || deals?.[0]?.id;
  const deal = deals?.find((one) => one.id === dealId);
  const { data: steps } = useSequencePreview(sequenceId, dealId);
  const [at, setAt] = useState(0);
  const step = steps?.[at] || steps?.[0];

  return (
    <Card
      title={t('sales_preview_title', 'Preview for a contact')}
      note={t('sales_preview_note', 'The saved steps, rendered for one deal.')}
    >
      {!sequenceId ? (
        <span className="text-[13px] text-textItemBlur">
          {t('sales_preview_save_first', 'Save the sequence to preview it.')}
        </span>
      ) : (
        <>
          <div className="flex gap-[8px]">
            <div className="flex flex-1 flex-col gap-[4px]">
              <label htmlFor="preview-deal" className="text-[13px]">
                {t('sales_preview_contact', 'Contact')}
              </label>
              <select
                id="preview-deal"
                className={inputClass}
                value={dealId || ''}
                onChange={(event) => setPicked(event.target.value)}
              >
                {(deals || []).map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.company.name}
                  </option>
                ))}
              </select>
            </div>
            {!!steps && steps.length > 1 && (
              <div className="flex flex-col gap-[4px]">
                <label htmlFor="preview-step" className="text-[13px]">
                  {t('sales_preview_step', 'Step')}
                </label>
                <select
                  id="preview-step"
                  className={inputClass}
                  value={at}
                  onChange={(event) => setAt(Number(event.target.value))}
                >
                  {steps.map((one, index) => (
                    <option key={one.position} value={index}>
                      {`D${one.dayOffset}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          {!!step && (
            <div className="flex flex-col gap-[8px] rounded-[8px] border border-newTableBorder bg-newBgColorInner p-[12px] text-[13px]">
              {!!deal?.contact?.email && (
                <span className="text-[12px] text-textItemBlur">
                  {t('sales_preview_to', 'To: {{email}}', {
                    email: deal.contact.email,
                  })}
                </span>
              )}
              {!!step.subject && <b className="font-[600]">{step.subject}</b>}
              <Chips text={step.body} />
            </div>
          )}
          {!!step?.missing.length && (
            <div className="rounded-[8px] border border-[#ffac30] bg-[#ffac30]/10 px-[12px] py-[10px] text-[13px]">
              <b className="font-[600]">
                {t('sales_preview_missing', 'Missing variable: {{names}}.', {
                  names: step.missing.join(', '),
                })}
              </b>{' '}
              {t(
                'sales_preview_missing_note',
                'This contact has no value for it. The message is held in the Outbox until you add it or edit the text.'
              )}
            </div>
          )}
        </>
      )}
    </Card>
  );
};

const StopRules: FC = () => {
  const t = useT();
  const rules = [
    t('sales_stop_reply', 'They reply to any step. The deal moves to Replied.'),
    t(
      'sales_stop_opt_out',
      'The reply has an opt-out word (sair, remover, descadastrar, não tenho interesse, stop, unsubscribe). The contact goes to the opt-out list.'
    ),
    t(
      'sales_stop_meeting',
      'A meeting is booked or the deal moves past Replied by hand.'
    ),
    t(
      'sales_stop_bounce',
      'The e-mail bounces. The address is marked invalid.'
    ),
  ];

  return (
    <Card
      title={t('sales_stop_title', 'Stop rules')}
      note={t(
        'sales_stop_note',
        'The sequence stops for a deal when any of these happens.'
      )}
    >
      <ul className="flex flex-col gap-[8px] text-[13px]">
        {rules.map((rule) => (
          <li
            key={rule}
            className="border-b border-newTableBorder pb-[8px] last:border-0 last:pb-0"
          >
            {rule}
          </li>
        ))}
      </ul>
    </Card>
  );
};

const Editor: FC<{
  id?: string;
  initial: Draft;
  // a new sequence that is still untouched takes the steps of another language
  onLocale: (locale: 'pt' | 'en') => void;
}> = ({ id, initial, onLocale }) => {
  const t = useT();
  const toaster = useToaster();
  const router = useRouter();
  const modals = useModals();
  const actions = useSalesActions();
  const { data: plans } = useSalesPlans();
  const { data: sequences } = useSequences();
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);

  // what would be sent, so the server's normalized copy of a saved draft
  // (trimmed subjects, none on a task) does not count as an edit
  const dirty =
    JSON.stringify(toBody(draft)) !== JSON.stringify(toBody(initial));
  const days = draft.steps.length
    ? draft.steps[draft.steps.length - 1].dayOffset
    : 0;
  const enrolled = sequences?.find((one) => one.id === id)?.activeEnrollments;

  const change = (index: number, step: StepDraft) =>
    setDraft({
      ...draft,
      steps: draft.steps.map((one, at) => (at === index ? step : one)),
    });

  // the days stay where they are, the steps move through them
  const move = (from: number, to: number) => {
    const steps = [...draft.steps];
    const offsets = steps.map((step) => step.dayOffset);
    steps.splice(to, 0, steps.splice(from, 1)[0]);
    setDraft({
      ...draft,
      steps: steps.map((step, at) => ({ ...step, dayOffset: offsets[at] })),
    });
  };

  const add = () =>
    setDraft({
      ...draft,
      steps: [
        ...draft.steps,
        {
          kind: 'EMAIL',
          dayOffset: Math.min(365, days + NEXT_STEP_DAYS),
          subject: '',
          body: '',
          asReply: false,
        },
      ],
    });

  const save = async () => {
    setBusy(true);
    const result = await actions.saveSequence(toBody(draft), id);
    setBusy(false);
    if (!result.ok) {
      toaster.show(
        failureReason(result) ||
          t('sales_sequence_save_failed', 'Could not save the sequence.'),
        'warning'
      );
      return;
    }
    if (!id) {
      router.push(`/sales/sequences/${result.data.id}`);
      return;
    }
    toaster.show(t('sales_sequence_saved', 'Sequence saved.'), 'success');
  };

  const enroll = () =>
    modals.openModal({
      title: t('sales_enroll_title', 'Enroll deals'),
      withCloseButton: true,
      children: (close) => <EnrollDialog sequenceId={id!} close={close} />,
    });

  return (
    <div className="flex flex-col gap-[16px]">
      <div className="flex items-end gap-[12px]">
        <div className="flex min-w-0 flex-1 flex-col gap-[6px]">
          <Link
            href="/sales/sequences"
            className="text-[12px] text-textItemBlur"
          >
            {`‹ ${t('sales_sequences', 'Sequences')}`}
          </Link>
          <input
            aria-label={t('sales_sequence_name', 'Sequence name')}
            placeholder={t('sales_sequence_name', 'Sequence name')}
            className={clsx(inputClass, '!text-[18px] !font-[500]')}
            value={draft.name}
            onChange={(event) =>
              setDraft({ ...draft, name: event.target.value })
            }
          />
          <span className="text-[13px] text-textItemBlur">
            {[
              t('sales_sequence_over', '{{steps}} steps over {{days}} days', {
                steps: draft.steps.length,
                days,
              }),
              enrolled !== undefined
                ? t('sales_sequence_enrolled', '{{n}} enrolled', {
                    n: enrolled,
                  })
                : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
        <button
          type="button"
          disabled={busy || !draft.name.trim() || !draft.steps.length}
          onClick={save}
          className="h-[44px] rounded-[8px] bg-btnSimple px-[24px] font-[600] disabled:opacity-50"
        >
          {t('sales_save', 'Save')}
        </button>
        <button
          type="button"
          disabled={!id || dirty}
          onClick={enroll}
          className="h-[44px] rounded-[8px] bg-btnPrimary px-[24px] font-[600] text-white disabled:opacity-50"
        >
          {t('sales_enroll_deals', 'Enroll deals')}
        </button>
      </div>

      <div className="flex gap-[12px]">
        <div className="flex flex-col gap-[4px]">
          <label htmlFor="seq-locale" className="text-[12px]">
            {t('sales_sequence_language', 'Language')}
          </label>
          <select
            id="seq-locale"
            className={inputClass}
            value={draft.locale}
            onChange={(event) => {
              const locale = event.target.value as 'pt' | 'en';
              if (!id && !dirty) {
                onLocale(locale);
              } else {
                setDraft({ ...draft, locale });
              }
            }}
          >
            <option value="pt">Português</option>
            <option value="en">English</option>
          </select>
        </div>
        <div className="flex flex-col gap-[4px]">
          <label htmlFor="seq-plan" className="text-[12px]">
            {t('sales_sequence_plan', 'Sales plan')}
          </label>
          <select
            id="seq-plan"
            className={inputClass}
            value={draft.planId}
            onChange={(event) =>
              setDraft({ ...draft, planId: event.target.value })
            }
          >
            <option value="">{t('sales_no_plan', 'No plan')}</option>
            {(plans || []).map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex items-start gap-[16px]">
        <div className="flex min-w-0 flex-[3] flex-col">
          {draft.steps.map((step, index) => (
            <StepCard
              key={index}
              step={step}
              index={index}
              total={draft.steps.length}
              locale={draft.locale}
              onChange={(next) => change(index, next)}
              onMove={(to) => move(index, to)}
              onRemove={() =>
                setDraft({
                  ...draft,
                  steps: draft.steps.filter((_one, at) => at !== index),
                })
              }
            />
          ))}
          <div className="mb-[12px] flex gap-[12px] opacity-60">
            <span className="flex w-[40px] justify-center">
              <span className="flex h-[26px] min-w-[34px] items-center justify-center rounded-full bg-btnSimple px-[6px] text-[12px]">
                —
              </span>
            </span>
            <div
              aria-disabled="true"
              className="flex flex-1 flex-wrap items-center gap-[8px] rounded-[12px] border border-newTableBorder px-[14px] py-[10px] text-[13px]"
            >
              <b className="font-[600]">
                {t('sales_step_whatsapp', 'WhatsApp')}
              </b>
              <span className="text-textItemBlur">
                {t(
                  'sales_step_whatsapp_note',
                  'Only for contacts with opt-in · Group C'
                )}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={add}
            disabled={draft.steps.length >= SEQUENCE_MAX_STEPS}
            className="ms-[52px] h-[44px] rounded-[12px] border border-dashed border-newTableBorder text-[13px] disabled:opacity-50"
          >
            {t('sales_add_step', 'Add a step')}
          </button>
        </div>
        <div className="flex min-w-0 flex-[2] flex-col gap-[16px]">
          <Preview sequenceId={id} />
          <StopRules />
        </div>
      </div>
    </div>
  );
};

// The side column lists the sequences, the one being written in bold
const SideList: FC<{ id: string }> = ({ id }) => {
  const t = useT();
  const { data: sequences } = useSequences();

  return (
    <div className="flex flex-col gap-[6px] px-[16px] text-[13px]">
      <span className="text-textItemBlur">
        {t('sales_sequences', 'Sequences')}
      </span>
      {(sequences || []).map((sequence) => (
        <Link
          key={sequence.id}
          href={`/sales/sequences/${sequence.id}`}
          className={clsx(
            sequence.id === id ? 'font-[600]' : 'text-textItemBlur'
          )}
        >
          {sequence.name}
        </Link>
      ))}
    </div>
  );
};

export const SequenceEditor: FC<{ id: string }> = ({ id }) => {
  const t = useT();
  const mobile = useIsMobile();
  const fresh = id === 'new';
  const [locale, setLocale] = useState<'pt' | 'en'>('pt');
  const { data: sequence } = useSequence(fresh ? undefined : id);
  const { data: defaults } = useDefaultSequence(locale);

  const initial: Draft | undefined = fresh
    ? defaults && {
        name: '',
        locale,
        planId: '',
        steps: defaults.map(toDraft),
      }
    : sequence && {
        name: sequence.name,
        locale: sequence.locale === 'en' ? 'en' : 'pt',
        planId: sequence.planId || '',
        steps: sequence.steps.map(toDraft),
      };

  return (
    <SalesLayout active="sequences" filters={<SideList id={id} />}>
      {mobile ? (
        <MobileSetupNote />
      ) : initial ? (
        <Editor
          key={fresh ? `new:${locale}` : id}
          id={fresh ? undefined : id}
          initial={initial}
          onLocale={setLocale}
        />
      ) : (
        <span className="text-[13px] text-textItemBlur">
          {t('sales_loading', 'Loading...')}
        </span>
      )}
    </SalesLayout>
  );
};
