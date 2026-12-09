'use client';

import { FC, ReactNode, useState } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import {
  AdActionResult,
  AdCampaignView,
  AdPlatform,
  AdProposalFailReason,
  AdProposalFailure,
  AdProposalStep,
  AdProposalStepKey,
  AdProposalView,
  useAdActions,
  useAdLimits,
  useIsMobile,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  formatAdMoney,
  formatAdRoas,
} from '@gitroom/frontend/components/ads/ads.format';
import { WarningIcon } from '@gitroom/frontend/components/ads/ads.status';
import { MadeBy } from '@gitroom/frontend/components/ads/made.by';
import { SpendLimit } from '@gitroom/frontend/components/ads/spend.limit';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';
import { Spinner } from '@gitroom/frontend/components/ads/form/ai/draft.lines';
import { usePlatformList } from '@gitroom/frontend/components/ads/detail/telemetry.tab';
import { useNativeTypeLabels } from '@gitroom/frontend/components/ads/detail/platforms.tab';
import { MobileProposal } from '@gitroom/frontend/components/ads/proposal/mobile.proposal';

export const buttons = {
  primary:
    'h-[44px] whitespace-nowrap rounded-[8px] bg-btnPrimary px-[20px] text-[14px] font-medium text-white disabled:opacity-50',
  ai: 'h-[44px] whitespace-nowrap rounded-[8px] bg-ai px-[20px] text-[14px] font-medium text-white disabled:opacity-50',
  simple:
    'h-[44px] whitespace-nowrap rounded-[8px] bg-btnSimple px-[20px] text-[14px] font-medium text-newTextColor disabled:opacity-50',
};

// #26 is danger (V1 still spends), #34 a warning (V1 is off)
const tones = {
  danger: {
    box: 'border-[#f97066] bg-[#f97066]/10',
    icon: 'bg-[#f97066]/15 text-[#f97066]',
    row: 'bg-[#f97066]/[0.06]',
  },
  warning: {
    box: 'border-[#ffac30] bg-[#ffac30]/10',
    icon: 'bg-[#ffac30]/15 text-[#ffac30]',
    row: 'bg-[#ffac30]/[0.06]',
  },
};

type Tone = keyof typeof tones;

const time = (at: string | null) => (at ? dayjs(at).format('h:mm A') : '');

const StepIcon: FC<{ step: AdProposalStep; tone: Tone }> = ({ step, tone }) => {
  if (step.state === 'RUNNING') {
    return (
      <span className="flex h-[22px] w-[22px] items-center justify-center">
        <Spinner />
      </span>
    );
  }
  if (step.state === 'DONE' || step.state === 'FAILED') {
    const done = step.state === 'DONE';
    return (
      <span
        className={clsx(
          'flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full',
          done ? 'bg-[#32d583]/15 text-[#32d583]' : tones[tone].icon
        )}
      >
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
          <path
            d={done ? 'M3.5 8.4l3 3 6-6.4' : 'M4.5 4.5l7 7M11.5 4.5l-7 7'}
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }
  return (
    <i className="block h-[22px] w-[22px] shrink-0 rounded-full border border-dashed border-textItemBlur" />
  );
};

// C5-11: why a step failed, as the alerts say it. A turn-off (OFF) that
// fails is the platform's doing: its ERROR and TIMEOUT are not the agent's
// (final review ruling). A reason not known here reads as a refusal
const useReasonLabel = (label: string) => {
  const t = useT();
  const refused = t('ads_proposal_reason_refused', 'it refused the request');
  const unfinished = t(
    'ads_proposal_reason_unfinished',
    'the agent could not finish'
  );
  const noAnswer = t('ads_proposal_reason_no_answer', 'it did not answer');
  const reasons: Record<AdProposalFailReason, string> = {
    ACCOUNT_EXPIRED: t('ads_proposal_reason_expired', 'access expired'),
    RATE_LIMITED: t('ads_proposal_reason_rate', 'too many requests'),
    NOT_ENOUGH_TEXT: refused,
    NO_ASSET: refused,
    REJECTED: refused,
    ERROR: unfinished,
    TIMEOUT: unfinished,
    WORKER_OFFLINE: t(
      'ads_proposal_reason_offline',
      'the render machine is offline, so {{label}} could not be cut',
      { label }
    ),
    WORKER_FAILED: t(
      'ads_proposal_reason_worker',
      'the render machine could not cut {{label}}',
      { label }
    ),
    UNAVAILABLE: t(
      'ads_proposal_reason_unavailable',
      'the agent could not start'
    ),
  };
  return (reason: AdProposalFailReason | undefined, key: AdProposalStepKey) => {
    const why = reason || 'ERROR';
    if (key === 'OFF' && why === 'ERROR') {
      return refused;
    }
    if (key === 'OFF' && why === 'TIMEOUT') {
      return noAnswer;
    }
    return reasons[why] ?? reasons.REJECTED;
  };
};

// #15, #26 and #34 (C5-12): the agent turns V1 off and writes V2 step by
// step; on hold while a platform refuses to turn V1 off, stopped when a later
// step failed
export const ProposalSteps: FC<{
  campaign: AdCampaignView;
  proposal: AdProposalView;
}> = ({ campaign, proposal }) => {
  const t = useT();
  const router = useRouter();
  const toaster = useToaster();
  const mobile = useIsMobile();
  const { mutate } = useSWRConfig();
  const actions = useAdActions();
  const platformList = usePlatformList();
  const nativeTypes = useNativeTypeLabels();
  const { data: limits } = useAdLimits([campaign.organization.id]);
  const [busy, setBusy] = useState(false);

  const { id, currency } = campaign;
  const org = campaign.organization.name;
  const { status, steps, failure, cut, notOff } = proposal;
  const v = proposal.fromVersion;
  const next = proposal.version;
  const held = status === 'ON_HOLD' || status === 'STOPPED';
  // stopped before the cut was stored, the plan's video has no label here
  const label = cut?.label || t('ads_proposal_cut_fallback', 'the video');
  const reasonOf = useReasonLabel(label);
  const money = (cents: number) => formatAdMoney(cents, currency);

  const offs = steps.filter(({ key }) => key === 'OFF');
  const offPlatforms = (state: AdProposalStep['state']) =>
    offs
      .filter((step) => step.state === state && step.platform)
      .map(({ platform }) => platform as AdPlatform);
  const refused = offPlatforms('FAILED');
  const copiesDone = steps.some(
    ({ key, state }) => key === 'COPIES' && state === 'DONE'
  );
  const done = steps.filter(
    ({ state }) => state === 'DONE' || state === 'SKIPPED'
  ).length;
  const firstNext = steps.findIndex(({ state }) => state === 'NEXT');
  const failedAt =
    failure?.step ?? steps.findIndex(({ state }) => state === 'FAILED') + 1;
  // What V1 still spends a day where it is not off
  const daily = (campaign.deployments || [])
    .filter(({ platform }) => notOff.includes(platform))
    .reduce((total, { dailyBudgetCents }) => total + dailyBudgetCents, 0);

  const refresh = () =>
    mutate((key) => typeof key === 'string' && key.startsWith('ads-'));

  // Every answer ends in a toast, or in the screen it opens
  const execute = async (
    call: () => Promise<AdActionResult<unknown>>,
    success: string | null,
    after?: () => void
  ) => {
    setBusy(true);
    try {
      const result = await call();
      if (!result.ok) {
        const conflict = 'status' in result && result.status === 409;
        toaster.show(
          conflict
            ? t('ads_proposal_changed', 'The proposal changed, open it again.')
            : t('ads_action_failed', 'Could not update the campaign.'),
          'warning'
        );
        if (conflict) {
          refresh();
        }
        return;
      }
      if (success) {
        toaster.show(success, 'success');
      }
      await refresh();
      after?.();
    } catch {
      toaster.show(
        t('ads_action_failed', 'Could not update the campaign.'),
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (
      !(await deleteDialog(
        t(
          'ads_proposal_cancel_confirm',
          'The agent stops and what it wrote is discarded. V{{v}} stays off; turn it back on from the campaign page.',
          { v }
        ),
        t('ads_proposal_cancel_yes', 'Yes, cancel it'),
        t('ads_proposal_cancel_title', 'Cancel the V{{next}} proposal?', {
          next,
        }),
        t('ads_proposal_cancel_no', 'No, keep it'),
        true
      ))
    ) {
      return;
    }
    await execute(
      () => actions.cancelProposal(id),
      t('ads_proposal_cancelled', 'Proposal cancelled'),
      () => router.push(`/ads/${id}`)
    );
  };
  const retry = () =>
    execute(
      () => actions.retryProposal(id),
      t('ads_proposal_trying', 'Trying again now.')
    );
  const skipCut = () =>
    execute(
      () => actions.skipCut(id),
      t('ads_proposal_skipped', 'Proposing without {{label}}', { label })
    );
  const finish = () =>
    execute(
      () => actions.finishProposal(id),
      null,
      () => router.push(`/ads/${id}/proposal/edit`)
    );

  // The banner of #34 says why in a sentence
  const stopSentence = (stop: AdProposalFailure | null) =>
    stop?.reason === 'WORKER_OFFLINE'
      ? t(
          'ads_proposal_stop_offline',
          'The render machine is offline, so {{label}} could not be cut.',
          { label }
        )
      : stop?.reason === 'WORKER_FAILED'
      ? t(
          'ads_proposal_stop_worker',
          'The render machine could not cut {{label}}.',
          { label }
        )
      : stop?.key === 'CUT' && stop.reason === 'TIMEOUT'
      ? t(
          'ads_proposal_stop_timeout',
          'The render machine did not answer, so {{label}} could not be cut.',
          { label }
        )
      : stop?.reason === 'UNAVAILABLE'
      ? t('ads_proposal_stop_unavailable', 'The agent could not start.')
      : t('ads_proposal_stop_unfinished', 'The agent could not finish.');

  // The line of each step, C5-12's table
  const line = (step: AdProposalStep): { title: string; detail: string } => {
    const platform = step.platform ? platformName(step.platform) : '';
    const reason = step.params.reason as AdProposalFailReason | undefined;
    const stop = failure && steps[failure.step - 1] === step ? failure : null;
    switch (step.key) {
      case 'OFF': {
        if (step.state === 'DONE') {
          const nativeType = String(step.params.nativeType || '');
          const vars = {
            nativeType: nativeTypes[nativeType] || nativeType,
            name: proposal.startedBy?.name,
          };
          return {
            title: t(
              'ads_proposal_off_done',
              'V{{v}} turned off on {{platform}}',
              {
                v,
                platform,
              }
            ),
            detail: !nativeType
              ? ''
              : proposal.startedBy
              ? t(
                  'ads_proposal_off_done_by',
                  '{{nativeType}} paused. Asked for by {{name}}.',
                  vars
                )
              : t('ads_proposal_off_done_text', '{{nativeType}} paused.', vars),
          };
        }
        if (step.state === 'FAILED') {
          return {
            title: t(
              'ads_proposal_off_failed',
              'V{{v}} could not be turned off on {{platform}}',
              { v, platform }
            ),
            detail: t(
              'ads_proposal_off_failed_text',
              '{{platform}} answered “{{reason}}”. Tried {{tries}} times, the last at {{time}}.',
              {
                platform,
                reason: reasonOf(reason, 'OFF'),
                tries: step.params.tries ?? step.tries,
                time: time(step.at),
              }
            ),
          };
        }
        return {
          title: t('ads_proposal_off_next', 'Turn V{{v}} off on {{platform}}', {
            v,
            platform,
          }),
          detail: '',
        };
      }
      case 'READ': {
        const results = proposal.results;
        if (step.state === 'DONE') {
          return {
            title: t('ads_proposal_read_done', 'Results of V{{v}} read', { v }),
            detail: results
              ? t(
                  'ads_proposal_read_done_text',
                  '{{days}} days, {{variants}} variants, {{platforms}} platforms. Final: {{spent}} spent, ROAS {{roas}}.',
                  {
                    days: results.days,
                    variants: results.variants,
                    platforms: results.platforms,
                    spent: money(results.spentCents),
                    roas:
                      results.roas === null
                        ? t('ads_none', '—')
                        : formatAdRoas(results.roas).text,
                  }
                )
              : '',
          };
        }
        if (step.state === 'FAILED') {
          return {
            title: t(
              'ads_proposal_read_failed',
              'The results of V{{v}} could not be read',
              { v }
            ),
            detail: '',
          };
        }
        return {
          title: t('ads_proposal_read_next', 'Read the results of V{{v}}', {
            v,
          }),
          detail:
            status === 'ON_HOLD'
              ? t(
                  'ads_proposal_read_waits',
                  'Waits until V{{v}} is off everywhere, so the final numbers are final.',
                  { v }
                )
              : '',
        };
      }
      case 'COPIES': {
        if (step.state === 'DONE') {
          const changes = proposal.copies.map(({ name, change, from }) =>
            change === 'KEPT'
              ? t('ads_proposal_copy_kept', '{{name}} kept', { name })
              : change === 'REWRITTEN'
              ? t('ads_proposal_copy_rewritten', '{{name}} rewritten', {
                  name,
                })
              : change === 'REPLACED'
              ? t('ads_proposal_copy_replaced', '{{name}} replaces {{from}}', {
                  name,
                  from: from?.name,
                })
              : t('ads_proposal_copy_new', '{{name}} added', { name })
          );
          return {
            title: t('ads_proposal_copies_done', 'New copies written'),
            detail: changes.length ? `${changes.join(', ')}.` : '',
          };
        }
        if (step.state === 'FAILED') {
          return {
            title: t(
              'ads_proposal_copies_failed',
              'The new copies could not be written'
            ),
            detail: '',
          };
        }
        return {
          title: t('ads_proposal_copies_next', 'Writing the new copies'),
          detail:
            step.state === 'RUNNING' && step.params.total
              ? t(
                  'ads_proposal_copies_progress',
                  '{{written}} of {{total}} written, using the Brand Voice of {{org}}.',
                  {
                    written: step.params.written ?? 0,
                    total: step.params.total,
                    org,
                  }
                )
              : '',
        };
      }
      case 'CUT': {
        const from = cut?.fromLabel;
        if (step.state === 'SKIPPED') {
          return {
            title: t('ads_proposal_cut_skipped', 'No video is cut'),
            detail: '',
          };
        }
        if (step.state === 'DONE') {
          return {
            title: t('ads_proposal_cut_done', '{{label}} cut from {{from}}', {
              label,
              from,
            }),
            detail: '',
          };
        }
        if (step.state === 'FAILED') {
          const vars = { time: time(stop?.at || step.at) };
          return {
            title: cut
              ? t(
                  'ads_proposal_cut_failed',
                  '{{label}} could not be cut from {{from}}',
                  { label, from }
                )
              : t(
                  'ads_proposal_cut_failed_plain',
                  'The new video could not be cut'
                ),
            // "Tried twice" is fixed: the tries of the step count every run
            detail:
              stop?.reason === 'WORKER_OFFLINE'
                ? t(
                    'ads_proposal_cut_offline',
                    'The local render machine is offline. Tried twice, the last at {{time}}.',
                    vars
                  )
                : stop?.reason === 'WORKER_FAILED'
                ? t(
                    'ads_proposal_cut_refused',
                    'The local render machine could not cut it. Tried twice, the last at {{time}}.',
                    vars
                  )
                : stop?.reason === 'TIMEOUT'
                ? t(
                    'ads_proposal_cut_timeout',
                    'The local render machine did not answer. Tried twice, the last at {{time}}.',
                    vars
                  )
                : '',
          };
        }
        return {
          title: cut
            ? t('ads_proposal_cut_next', 'Cut {{label}} from {{from}}', {
                label,
                from,
              })
            : t('ads_proposal_cut_next_plain', 'Cut the new video'),
          detail: held ? '' : t('ads_proposal_cut_local', 'Rendered locally.'),
        };
      }
      case 'LIMITS': {
        if (step.state === 'DONE') {
          const over = Number(step.params.over || 0);
          return {
            title: t(
              'ads_proposal_limits_done',
              'Google character limits checked'
            ),
            detail: over
              ? t(
                  'ads_proposal_limits_over',
                  '{{over}} copies are over 90 characters and will be left out for Google.',
                  { over }
                )
              : t('ads_proposal_limits_fit', 'All copies fit.'),
          };
        }
        return {
          title: t(
            'ads_proposal_limits_next',
            'Check the Google character limits'
          ),
          detail: held
            ? ''
            : t('ads_proposal_limits_text', 'Headlines 30, descriptions 90.'),
        };
      }
    }
  };

  // Time labels: when it ended, now, next, last, or on hold behind a failure
  const when = (step: AdProposalStep, index: number) =>
    step.state === 'DONE' || step.state === 'FAILED'
      ? time(step.at)
      : step.state === 'RUNNING'
      ? t('ads_proposal_when_now', 'now')
      : step.state === 'SKIPPED'
      ? ''
      : held
      ? t('ads_proposal_when_on_hold', 'on hold')
      : index === firstNext
      ? t('ads_proposal_when_next', 'next')
      : index === steps.length - 1
      ? t('ads_proposal_when_last', 'last')
      : '';

  const header = (
    <div className="flex flex-col gap-[6px]">
      <Link
        href={`/ads/${id}`}
        className="self-start text-[13px] text-textItemBlur"
      >
        {t('ads_back_to_campaign', '‹ {{name}}', { name: campaign.name })}
      </Link>
      <div className="flex flex-wrap items-center gap-[10px]">
        <h1 className="text-[22px] font-medium">{campaign.name}</h1>
        <span className="shrink-0 rounded-[4px] bg-btnPrimary px-[6px] text-[11px] font-semibold text-white">
          {t('ads_proposal_chip', 'V{{next}} proposal', { next })}
        </span>
        <span className="text-[14px] text-textItemBlur">{org}</span>
        <MadeBy
          by="ai"
          name={
            status === 'ON_HOLD'
              ? t('ads_proposal_agent_on_hold', 'AI agent, on hold')
              : status === 'STOPPED'
              ? t('ads_proposal_agent_stopped', 'AI agent, stopped')
              : t('ads_proposal_agent_working', 'AI agent is writing')
          }
        />
      </div>
    </div>
  );

  const actionButtons = (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={cancel}
        className={buttons.simple}
      >
        {t('ads_proposal_cancel', 'Cancel proposal')}
      </button>
      {status === 'WORKING' && (
        <button type="button" disabled className={buttons.primary}>
          {t('ads_proposal_approve', 'Approve and launch V{{next}}', { next })}
        </button>
      )}
    </>
  );

  // #26, and #34 while V1 still runs somewhere; otherwise #34's warning
  const tone: Tone = notOff.length ? 'danger' : 'warning';
  const refusedReason = (offs.find(({ state }) => state === 'FAILED')?.params
    .reason || failure?.reason) as AdProposalFailReason | undefined;
  const reconnect =
    tone === 'danger' && refusedReason === 'ACCOUNT_EXPIRED' && !!refused[0];
  const bannerText =
    tone === 'danger'
      ? [
          refused.length
            ? offPlatforms('DONE').length
              ? t(
                  'ads_proposal_spending_others',
                  '{{others}} is off, but {{platform}} refused the request: {{reason}}.',
                  {
                    others: platformList(offPlatforms('DONE')),
                    platform: platformList(refused),
                    reason: reasonOf(refusedReason, 'OFF'),
                  }
                )
              : t(
                  'ads_proposal_spending_refused',
                  '{{platform}} refused the request: {{reason}}.',
                  {
                    platform: platformList(refused),
                    reason: reasonOf(refusedReason, 'OFF'),
                  }
                )
            : stopSentence(failure),
          t(
            'ads_proposal_spending_daily',
            'About {{daily}} a day keeps going out until it is turned off.',
            { daily: money(daily) }
          ),
        ]
      : [
          stopSentence(failure),
          t('ads_proposal_nothing_spent', 'Nothing is being spent.'),
          copiesDone
            ? t(
                'ads_proposal_copies_kept',
                'The {{n}} new copies are written and kept.',
                { n: proposal.copies.length }
              )
            : '',
        ];

  const banner = held && (
    <div
      role="alert"
      className={clsx(
        'flex gap-[16px] rounded-[12px] border px-[20px] py-[16px] text-newTextColor',
        tones[tone].box,
        mobile ? 'flex-col' : 'items-center'
      )}
    >
      <span className="flex flex-1 items-center gap-[16px]">
        <span
          className={clsx(
            'flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full',
            tones[tone].icon
          )}
        >
          <WarningIcon size={22} />
        </span>
        <span className="flex flex-col gap-[2px]">
          <b className="text-[16px] font-semibold">
            {tone === 'danger'
              ? t(
                  'ads_proposal_spending_title',
                  'V{{v}} is still spending on {{platform}}',
                  { v, platform: platformList(notOff) }
                )
              : t(
                  'ads_proposal_not_ready_title',
                  'V{{v}} is off, but the V{{next}} proposal is not ready',
                  { v, next }
                )}
          </b>
          <span className="text-[14px] leading-[1.5] text-textItemBlur">
            {bannerText.filter(Boolean).join(' ')}
          </span>
        </span>
      </span>
      <span className={clsx('flex shrink-0 gap-[8px]', mobile && 'flex-col')}>
        {status === 'STOPPED' && failure?.key === 'CUT' && (
          <button
            type="button"
            disabled={busy}
            onClick={skipCut}
            className={buttons.simple}
          >
            {t('ads_proposal_without', 'Propose without {{label}}', { label })}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={retry}
          className={
            reconnect
              ? buttons.simple
              : tone === 'warning'
              ? buttons.ai
              : buttons.primary
          }
        >
          {t('ads_proposal_try_again', 'Try again')}
        </button>
        {reconnect && (
          <Link
            href="/ads/connections"
            className={clsx(
              buttons.primary,
              'flex items-center justify-center'
            )}
          >
            {t('ads_proposal_reconnect', 'Reconnect {{platform}}', {
              platform: platformName(refused[0]),
            })}
          </Link>
        )}
      </span>
    </div>
  );

  const stepsCard = (
    <section className="overflow-hidden rounded-[12px] border border-newTableBorder bg-newBgColorInner">
      <div className="px-[20px] py-[14px]">
        <b className="block text-[15px] font-semibold">
          {t('ads_proposal_title', 'Turning V{{v}} off and writing V{{next}}', {
            v,
            next,
          })}
        </b>
        <small className="block text-[13px] text-textItemBlur">
          {held
            ? t(
                'ads_proposal_stopped_at',
                'Stopped at step {{n}} of {{total}} · started at {{time}}',
                {
                  n: failedAt,
                  total: steps.length,
                  time: time(proposal.startedAt),
                }
              )
            : t(
                'ads_proposal_progress',
                '{{done}} of {{total}} steps done · started at {{time}}',
                { done, total: steps.length, time: time(proposal.startedAt) }
              )}
        </small>
      </div>
      {!held && (
        <div className="h-[3px] bg-btnSimple">
          <div
            className="h-full bg-ai transition-all"
            style={{ width: `${(done / Math.max(steps.length, 1)) * 100}%` }}
          />
        </div>
      )}
      {steps.map((step, index) => {
        const { title, detail } = line(step);
        const muted = step.state === 'NEXT' || step.state === 'SKIPPED';
        const stepTone: Tone = step.key === 'OFF' ? 'danger' : 'warning';
        return (
          <div
            key={`${step.key}-${step.platform || index}`}
            data-step={step.key}
            data-state={step.state}
            className={clsx(
              'flex items-start gap-[14px] border-t border-newTableBorder px-[20px] py-[14px]',
              step.state === 'RUNNING' && 'bg-boxHover',
              step.state === 'FAILED' && tones[stepTone].row
            )}
          >
            <StepIcon step={step} tone={stepTone} />
            <div
              className={clsx(
                'flex min-w-0 flex-1 flex-col gap-[2px]',
                muted && 'text-textItemBlur'
              )}
            >
              <span className={clsx('text-[14px]', !muted && 'font-semibold')}>
                {title}
              </span>
              {detail && (
                <small className="text-[12px] text-textItemBlur">
                  {detail}
                </small>
              )}
            </div>
            <span className="shrink-0 text-[12px] text-textItemBlur">
              {when(step, index)}
            </span>
          </div>
        );
      })}
    </section>
  );

  const note = (title: string, text: string) => (
    <div className="flex gap-[10px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[16px] py-[14px] text-[13px] leading-[1.5] text-textItemBlur">
      <span>
        <b className="font-semibold text-newTextColor">{title}</b> {text}
      </span>
    </div>
  );

  const notified =
    failure &&
    [
      t(
        'ads_proposal_notified',
        'Admins of {{org}} were notified here and on Telegram at {{time}}.',
        { org, time: time(failure.at) }
      ),
      status === 'ON_HOLD'
        ? t(
            'ads_proposal_continues',
            'The proposal continues by itself once {{platform}} is off.',
            { platform: platformList(notOff) }
          )
        : '',
    ]
      .filter(Boolean)
      .join(' ');

  const option = (title: string, text: ReactNode) => (
    <div className="text-[13px] leading-[1.5] text-textItemBlur">
      <b className="font-semibold text-newTextColor">{title}</b> {text}
    </div>
  );
  const renderMachine =
    failure?.key === 'CUT' &&
    (failure.reason === 'WORKER_OFFLINE' ||
      failure.reason === 'WORKER_FAILED' ||
      failure.reason === 'TIMEOUT');

  const options = (
    <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner">
      <div className="border-b border-newTableBorder px-[20px] py-[14px]">
        <b className="text-[15px] font-semibold">
          {t('ads_proposal_options', 'Your options')}
        </b>
      </div>
      <div className="flex flex-col gap-[12px] px-[20px] py-[14px]">
        {option(
          t('ads_proposal_option_retry', 'Try again.'),
          <span>
            {renderMachine
              ? t(
                  'ads_proposal_option_retry_cut',
                  'Once the render machine is back, the agent continues from step {{n}}.',
                  { n: failedAt }
                )
              : t(
                  'ads_proposal_option_retry_text',
                  'The agent continues from step {{n}}.',
                  { n: failedAt }
                )}
          </span>
        )}
        {failure?.key === 'CUT' &&
          option(
            t('ads_proposal_option_without', 'Propose without {{label}}.', {
              label,
            }),
            <span>
              {t(
                'ads_variants_counter',
                '{{copies}} copies × {{assets}} assets = {{variants}} variants',
                {
                  copies: proposal.copies.length,
                  assets: proposal.assets.length,
                  variants: proposal.copies.length * proposal.assets.length,
                }
              )}
            </span>
          )}
        {copiesDone &&
          option(
            t('ads_proposal_option_write', 'Write V{{next}} yourself.', {
              next,
            }),
            <>
              <button
                type="button"
                disabled={busy}
                onClick={finish}
                className="text-newTextColor underline disabled:opacity-50"
              >
                {t('ads_proposal_option_editor', 'Open the editor')}
              </button>{' '}
              <span>
                {t(
                  'ads_proposal_option_editor_text',
                  'with the {{n}} copies already in place.',
                  { n: proposal.copies.length }
                )}
              </span>
            </>
          )}
        {option(
          t('ads_proposal_option_resume', 'Turn V{{v}} back on.', { v }),
          <>
            <Link href={`/ads/${id}`} className="text-newTextColor underline">
              {t('ads_proposal_option_campaign', 'Go to the campaign')}
            </Link>
            {'. '}
            <span>
              {t(
                'ads_proposal_option_resume_text',
                'It was losing money, so this asks you to confirm.'
              )}
            </span>
          </>
        )}
      </div>
    </section>
  );

  const limit = limits?.[0];
  const aside = (
    <div className="flex flex-col gap-[16px]">
      {status === 'WORKING' && (
        <>
          {!notOff.length &&
            note(
              t('ads_proposal_nothing_spent', 'Nothing is being spent.'),
              t(
                'ads_proposal_nothing_spent_text',
                'V{{v}} is already off on every platform, whatever happens to the proposal.',
                { v }
              )
            )}
          {note(
            t('ads_proposal_leave', 'You can leave this page.'),
            t(
              'ads_proposal_leave_text',
              'When the proposal is ready you get a notification, a message on Telegram and a card in Approvals.'
            )
          )}
          <span className="text-[12px] leading-[1.5] text-textItemBlur">
            {t(
              'ads_proposal_cancel_note',
              'Cancelling stops the agent and discards what it wrote. V{{v}} stays off; turn it back on from the campaign page.',
              { v }
            )}
          </span>
        </>
      )}
      {status === 'ON_HOLD' && !!limit && (
        <SpendLimit limit={limit} addDailyCents={daily} />
      )}
      {status === 'STOPPED' && options}
      {notified && (
        <span className="text-[12px] leading-[1.5] text-textItemBlur">
          {notified}
        </span>
      )}
    </div>
  );

  if (mobile) {
    return (
      <MobileProposal header={header} banner={banner} actions={actionButtons}>
        {stepsCard}
        {aside}
      </MobileProposal>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-[16px] p-[20px] text-newTextColor">
      <div className="flex items-start justify-between gap-[16px]">
        {header}
        <div className="flex shrink-0 gap-[8px]">{actionButtons}</div>
      </div>
      {banner}
      <div className="grid items-start gap-[16px] xl:grid-cols-[minmax(0,1fr)_360px]">
        {stepsCard}
        {aside}
      </div>
    </div>
  );
};
