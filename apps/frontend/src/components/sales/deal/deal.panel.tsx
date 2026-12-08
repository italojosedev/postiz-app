'use client';

import { FC, ReactNode, useState } from 'react';
import dayjs from 'dayjs';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import {
  SalesActionResult,
  SalesDealDetailView,
  SalesDealUpdateBody,
  useSalesActions,
  useSalesDeal,
  useSalesMembers,
  useSalesPlans,
  useSalesSettings,
} from '@gitroom/frontend/components/sales/sales.hooks';
import {
  daysIn,
  fitTone,
  isClosedStage,
} from '@gitroom/frontend/components/sales/sales.format';
import {
  parseAdMoney,
  serverMessage,
  toBudgetText,
} from '@gitroom/frontend/components/ads/ads.format';
import type { AdCurrency } from '@gitroom/frontend/components/ads/ads.hooks';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { CloseIcon } from '@gitroom/frontend/components/ui/icons';
import { ScoreChip } from '@gitroom/frontend/components/sales/score.chip';
import {
  SALES_STAGES,
  SALES_WIN_BACK_STAGES,
  StageKey,
  stageOf,
  useStageLabels,
} from '@gitroom/frontend/components/sales/pipeline/stage.column';
import { EnrollDealDialog } from '@gitroom/frontend/components/sales/sequences/enroll.dialog';
import {
  LostReasonModal,
  useLostReasonLabels,
} from '@gitroom/frontend/components/sales/pipeline/lost.reason.modal';

// Outreach activities have a name of their own; the rest keep their text
export const useActivityLabels = (): Record<string, string> => {
  const t = useT();
  return {
    ENROLLED: t('sales_act_enrolled', 'Enrolled in a sequence'),
    EMAIL_SENT: t('sales_act_email_sent', 'E-mail sent'),
    TASK: t('sales_act_task', 'Task'),
    REPLIED: t('sales_act_replied', 'Replied'),
    INTERESTED: t('sales_act_interested', 'Interested'),
    EMAIL_BOUNCED: t('sales_act_bounced', 'E-mail bounced'),
    OPT_OUT: t('sales_act_opt_out', 'Opted out'),
    OPT_OUT_UNDONE: t('sales_act_opt_out_undone', 'Opt-out undone'),
    OTHER: t('sales_activity', 'Activity'),
  };
};

const MOVED_BY_SOMEONE_ELSE = 'This deal was moved by someone else';

// Runs one deal call: whatever it answers the deals are asked again, and a 409
// that lost a race says so
export const useDealCommand = () => {
  const t = useT();
  const toaster = useToaster();
  const { mutate } = useSWRConfig();

  return async <T,>(call: Promise<SalesActionResult<T>>) => {
    const result = await call;
    if (!result.ok) {
      // only the race has the "moved by someone else" answer of the server;
      // any other refusal says its own reason
      const reason = 'body' in result ? serverMessage(result.body) : '';
      toaster.show(
        reason === MOVED_BY_SOMEONE_ELSE
          ? t('sales_moved_first', 'Someone moved this deal first.')
          : reason || t('sales_deal_failed', 'Could not save the deal.'),
        'warning'
      );
    }
    await mutate(
      (key) => typeof key === 'string' && key.startsWith('/sales/deals')
    );
    return result;
  };
};

// Moves a deal to a stage; Lost first asks for the reason, and Reopened
// reopens the deal (it also creates the new deal, which a move never does)
export const useMoveStage = (onReopened?: (id: string) => void) => {
  const t = useT();
  const run = useDealCommand();
  const modals = useModals();
  const actions = useSalesActions();

  return (
    deal: Parameters<typeof stageOf>[0],
    to: StageKey
  ): Promise<unknown> | void => {
    const from = stageOf(deal);
    if (!from || from === to || isClosedStage(from)) {
      return;
    }
    if (to === 'REOPENED') {
      return run(actions.reopen(deal.id)).then((result) => {
        if (result.ok && result.data?.id) {
          onReopened?.(result.data.id);
        }
      });
    }
    if (to === 'LOST') {
      return modals.openModal({
        title: t('sales_mark_lost', 'Mark as lost'),
        withCloseButton: true,
        children: (close) => (
          <LostReasonModal
            close={close}
            onConfirm={(lostReason, lostNote) => {
              close();
              return run(
                actions.moveStage(deal.id, {
                  from,
                  to,
                  lostReason,
                  ...(lostNote ? { lostNote } : {}),
                })
              );
            }}
          />
        ),
      });
    }
    return run(actions.moveStage(deal.id, { from, to }));
  };
};

const Field: FC<{ label: string; htmlFor: string; children: ReactNode }> = ({
  label,
  htmlFor,
  children,
}) => (
  <div className="flex flex-col gap-[4px] flex-1 min-w-0">
    <label htmlFor={htmlFor} className="text-[13px] font-[500]">
      {label}
    </label>
    {children}
  </div>
);

// A labeled kind reads "label · text"; any other keeps its text, and a kind
// nobody named never shows as a raw key
export const activityLine = (
  activity: { kind: string; body: string | null },
  labels: Record<string, string>
) =>
  labels[activity.kind]
    ? [labels[activity.kind], activity.body].filter(Boolean).join(' · ')
    : activity.body || labels.OTHER;

// What the panel and the phone screen share: every field of the deal
export const DealBody: FC<{
  deal: SalesDealDetailView;
  onOpen: (id: string) => void;
}> = ({ deal, onOpen }) => {
  const t = useT();
  const toaster = useToaster();
  const run = useDealCommand();
  const move = useMoveStage(onOpen);
  const actions = useSalesActions();
  const stageLabels = useStageLabels();
  const lostLabels = useLostReasonLabels();
  const activityLabels = useActivityLabels();
  const modals = useModals();
  const { data: members } = useSalesMembers();
  const { data: plans } = useSalesPlans();
  const { data: settings } = useSalesSettings();

  const winBack = deal.pipeline === 'WIN_BACK';
  const stage = stageOf(deal);
  const lost = deal.stage === 'LOST';
  const closed = isClosedStage(stage);
  const options = winBack ? SALES_WIN_BACK_STAGES : SALES_STAGES;
  const maxDays = deal.stage ? settings?.staleDays?.[deal.stage] : undefined;

  const [value, setValue] = useState(
    deal.valueCents === null ? '' : toBudgetText(deal.valueCents, deal.currency)
  );
  const [action, setAction] = useState(deal.nextAction || '');
  const [date, setDate] = useState(
    deal.nextActionAt ? dayjs(deal.nextActionAt).format('YYYY-MM-DD') : ''
  );
  const [note, setNote] = useState('');

  const update = (body: SalesDealUpdateBody) =>
    run(actions.updateDeal(deal.id, body));

  const saveValue = () => {
    const cents = parseAdMoney(value, deal.currency as AdCurrency);
    if (cents === null) {
      toaster.show(
        t('sales_value_format', 'Enter an amount, like 800.00.'),
        'warning'
      );
      return;
    }
    if (cents !== deal.valueCents) {
      update({ valueCents: cents });
    }
  };

  const saveNextAction = () => {
    const nextAt = date ? dayjs(date).toISOString() : '';
    const body: SalesDealUpdateBody = {
      ...(action.trim() && action.trim() !== deal.nextAction
        ? { nextAction: action.trim() }
        : {}),
      ...(nextAt && date !== dayjs(deal.nextActionAt).format('YYYY-MM-DD')
        ? { nextActionAt: nextAt }
        : {}),
    };
    if (Object.keys(body).length) {
      update(body);
    }
  };

  const addNote = async () => {
    const result = await run(actions.addNote(deal.id, note.trim()));
    if (result.ok) {
      setNote('');
    }
  };

  const openAfter = async (
    call: Promise<SalesActionResult<{ id: string }>>
  ) => {
    const result = await run(call);
    if (result.ok && result.data?.id) {
      onOpen(result.data.id);
    }
  };

  const original = (
    <button
      type="button"
      className="underline"
      onClick={() => onOpen((deal.winBackOf || deal.reopenedFrom)!.id)}
    >
      {t('sales_original_deal', 'the original deal')}
    </button>
  );

  return (
    <div className="flex flex-col gap-[16px] text-[14px] text-newTextColor">
      <div className="flex flex-col gap-[4px]">
        <span className="text-[12px] text-textItemBlur">
          {[t('sales_deal', 'Deal'), deal.plan?.name]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <h3 className="text-[20px] font-[600]">{deal.company.name}</h3>
        <span className="text-[13px] text-textItemBlur">
          {[deal.contact?.name, deal.company.city].filter(Boolean).join(' · ')}
        </span>
        <div className="flex gap-[6px]">
          {!winBack && (
            <ScoreChip
              kind="fit"
              value={deal.fitScore}
              tone={fitTone(deal.fitScore, !!deal.fitParts?.disqualified)}
              parts={deal.fitParts?.parts}
              noPlan={!deal.plan}
            />
          )}
          <ScoreChip
            kind="eng"
            value={deal.engagement}
            tone={fitTone(deal.engagement, false)}
          />
        </div>
        {!!deal.winBackOf && (
          <span className="text-[12px] text-textItemBlur">
            {t('sales_win_back_of', 'Win-back of')} {original}
          </span>
        )}
        {!!deal.reopenedFrom && (
          <span className="text-[12px] text-textItemBlur">
            {t('sales_reopened_from', 'Reopened from')} {original}
          </span>
        )}
      </div>

      {deal.stale && !!maxDays && stage && (
        <div className="rounded-[8px] border border-[#ffac30] bg-[#ffac30]/10 px-[12px] py-[10px] text-[13px]">
          {t(
            'sales_stale_banner',
            '{{days}} days in {{stage}}, over the {{max}} days set for this stage.',
            {
              days: daysIn(deal.stageChangedAt),
              stage: stageLabels[stage],
              max: maxDays,
            }
          )}
        </div>
      )}

      {lost ? (
        <div className="rounded-[8px] border border-[#f97066]/50 px-[12px] py-[10px] flex flex-col gap-[4px]">
          <b>
            {t('sales_lost_with', 'Lost · {{reason}}', {
              reason: deal.lostReason
                ? lostLabels[deal.lostReason as keyof typeof lostLabels] ||
                  deal.lostReason
                : '',
            })}
          </b>
          {!!deal.lostNote && (
            <span className="text-textItemBlur">{deal.lostNote}</span>
          )}
        </div>
      ) : closed ? null : (
        <Field label={t('sales_stage', 'Stage')} htmlFor="deal-stage">
          <select
            id="deal-stage"
            className={inputClass}
            value={stage || ''}
            onChange={(event) => move(deal, event.target.value as StageKey)}
          >
            {options.map((option) => (
              <option key={option} value={option}>
                {stageLabels[option]}
              </option>
            ))}
          </select>
        </Field>
      )}

      <div className="flex gap-[12px]">
        <Field label={t('sales_value', 'Value')} htmlFor="deal-value">
          <input
            id="deal-value"
            className={inputClass}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onBlur={saveValue}
          />
        </Field>
        <Field label={t('sales_owner', 'Owner')} htmlFor="deal-owner">
          <select
            id="deal-owner"
            className={inputClass}
            value={deal.owner.id}
            onChange={(event) => update({ ownerId: event.target.value })}
          >
            {(members || []).map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field label={t('sales_plan', 'Sales plan')} htmlFor="deal-plan">
        <select
          id="deal-plan"
          className={inputClass}
          value={deal.plan?.id || ''}
          onChange={(event) => update({ planId: event.target.value || null })}
        >
          <option value="">{t('sales_no_plan', 'No plan')}</option>
          {(plans || []).map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name}
            </option>
          ))}
        </select>
      </Field>

      <div className="flex gap-[12px]">
        <Field
          label={t('sales_next_action', 'Next action')}
          htmlFor="deal-next"
        >
          <input
            id="deal-next"
            className={inputClass}
            value={action}
            onChange={(event) => setAction(event.target.value)}
            onBlur={saveNextAction}
          />
        </Field>
        <Field label={t('sales_next_date', 'Date')} htmlFor="deal-next-date">
          <input
            id="deal-next-date"
            type="date"
            className={inputClass}
            value={date}
            onChange={(event) => setDate(event.target.value)}
            onBlur={saveNextAction}
          />
        </Field>
      </div>

      <div className="flex flex-wrap gap-[8px]">
        {deal.stage === 'WON' && (
          <button
            type="button"
            className="h-[40px] px-[16px] rounded-[8px] bg-btnPrimary text-white font-[600]"
            onClick={() => openAfter(actions.addToWinBack(deal.id))}
          >
            {t('sales_add_win_back', 'Add to win-back')}
          </button>
        )}
        {deal.winBackStage === 'REENGAGED' && (
          <button
            type="button"
            className="h-[40px] px-[16px] rounded-[8px] bg-btnPrimary text-white font-[600]"
            onClick={() => openAfter(actions.reopen(deal.id))}
          >
            {t('sales_reopen', 'Reopen')}
          </button>
        )}
        {!winBack && !lost && deal.stage !== 'WON' && (
          <button
            type="button"
            className="h-[40px] px-[16px] rounded-[8px] bg-[#f97066] text-white font-[600]"
            onClick={() => move(deal, 'LOST')}
          >
            {t('sales_mark_lost', 'Mark as lost')}
          </button>
        )}
      </div>

      {deal.enrollment ? (
        <div className="flex items-center gap-[8px] rounded-[8px] border border-newTableBorder px-[12px] py-[10px]">
          <span className="flex-1">
            {t(
              'sales_enrollment_status',
              '{{sequence}} · step {{n}} of {{m}}',
              {
                sequence: deal.enrollment.sequence.name,
                n: deal.enrollment.position,
                m: deal.enrollment.steps,
              }
            )}
          </span>
          <button
            type="button"
            className="h-[34px] px-[14px] rounded-[8px] bg-btnSimple"
            onClick={() => run(actions.stopEnrollment(deal.enrollment!.id))}
          >
            {t('sales_enrollment_stop', 'Stop')}
          </button>
        </div>
      ) : (
        !closed &&
        !!deal.contact?.email && (
          <button
            type="button"
            className="self-start h-[40px] px-[16px] rounded-[8px] bg-btnPrimary text-white font-[600]"
            onClick={() =>
              modals.openModal({
                title: t('sales_enroll_in_sequence', 'Enroll in a sequence'),
                withCloseButton: true,
                children: (close) => (
                  <EnrollDealDialog dealId={deal.id} close={close} />
                ),
              })
            }
          >
            {t('sales_enroll_in_sequence', 'Enroll in a sequence')}
          </button>
        )
      )}

      <div className="flex flex-col gap-[8px]">
        <b>{t('sales_notes', 'Notes')}</b>
        <textarea
          aria-label={t('sales_notes', 'Notes')}
          className={inputClass}
          rows={3}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <button
          type="button"
          disabled={!note.trim()}
          onClick={addNote}
          className="self-start h-[34px] px-[14px] rounded-[8px] bg-btnSimple disabled:opacity-50"
        >
          {t('sales_add_note', 'Add note')}
        </button>
      </div>

      <div className="flex flex-col gap-[8px]">
        <b>{t('sales_activity', 'Activity')}</b>
        {deal.activities.map((activity) => (
          <div key={activity.id} className="flex flex-col text-[13px]">
            <span>{activityLine(activity, activityLabels)}</span>
            <span className="text-[12px] text-textItemBlur">
              {dayjs(activity.at).format('MMM D')}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

// Desktop: a side panel over the board
export const DealPanel: FC<{
  id: string;
  onClose: () => void;
  onOpen: (id: string) => void;
}> = ({ id, onClose, onOpen }) => {
  const t = useT();
  const { data: deal } = useSalesDeal(id);

  return (
    <aside className="fixed top-0 bottom-0 end-0 z-[200] w-[480px] max-w-full overflow-auto bg-newBgColorInner border-s border-newTableBorder p-[24px] flex flex-col gap-[12px]">
      <button
        type="button"
        aria-label={t('sales_close', 'Close')}
        onClick={onClose}
        className="self-end text-textItemBlur"
      >
        <CloseIcon />
      </button>
      {deal && (
        <DealBody
          key={`${deal.id}:${deal.valueCents}:${deal.nextAction}:${deal.nextActionAt}`}
          deal={deal}
          onOpen={onOpen}
        />
      )}
    </aside>
  );
};
