'use client';

import { FC, ReactNode, useState } from 'react';
import dayjs from 'dayjs';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import {
  AdActionResult,
  AdCampaignView,
  AdCheck,
  AdDecision,
  AdProposalStatus,
  AdRange,
  AdSyncErrorReason,
  useAdActions,
  useAdCampaign,
  useAdLimits,
  useAdMetrics,
  useIsMobile,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  formatAdMoney,
  pendingDeployments,
  turnsOff,
} from '@gitroom/frontend/components/ads/ads.format';
import { AdStatus } from '@gitroom/frontend/components/ads/ads.status';
import { SpendLimit } from '@gitroom/frontend/components/ads/spend.limit';
import {
  CampaignMadeBy,
  PlatformIcons,
  useObjectiveLabels,
  VersionChip,
} from '@gitroom/frontend/components/ads/list/ads.table';
import {
  checkFieldMessage,
  platformName,
} from '@gitroom/frontend/components/ads/form/form.aside';
import {
  VariantsByCopy,
  VariantsMatrix,
} from '@gitroom/frontend/components/ads/detail/variants.matrix';
import { MobileAdsDetail } from '@gitroom/frontend/components/ads/detail/mobile.ads.detail';
import {
  PlatformsTab,
  useSyncErrorLabels,
} from '@gitroom/frontend/components/ads/detail/platforms.tab';
import {
  AdRangeSelect,
  TelemetryNote,
  TelemetryTab,
} from '@gitroom/frontend/components/ads/detail/telemetry.tab';
import { LosingMoneyBanner } from '@gitroom/frontend/components/ads/detail/losing.money.banner';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';

const buttons = {
  primary:
    'h-[44px] rounded-[8px] bg-btnPrimary px-[20px] text-[14px] font-medium text-white disabled:opacity-50',
  simple:
    'h-[44px] rounded-[8px] bg-btnSimple px-[20px] text-[14px] font-medium text-newTextColor disabled:opacity-50',
};

const SummaryCard: FC<{ label: string; value: string }> = ({
  label,
  value,
}) => (
  <div className="flex min-w-0 flex-col gap-[2px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[16px] py-[12px]">
    <span className="text-[12px] text-textItemBlur">{label}</span>
    <b className="text-[18px] font-semibold">{value}</b>
  </div>
);

export const AdsDetail: FC<{ campaign: AdCampaignView }> = ({ campaign }) => {
  const t = useT();
  const router = useRouter();
  const search = useSearchParams();
  const toaster = useToaster();
  const mobile = useIsMobile();
  const { mutate } = useSWRConfig();
  const actions = useAdActions();
  const objectives = useObjectiveLabels();
  const syncErrors = useSyncErrorLabels();
  const { data: limits } = useAdLimits([campaign.organization.id]);

  const [busy, setBusy] = useState(false);
  const [failedChecks, setFailedChecks] = useState<AdCheck[]>([]);
  const [noAccount, setNoAccount] = useState(false);
  // ?tab=telemetry opens the results, as "Open V1 telemetry" of #6 does
  const [chosenTab, setTab] = useState<'VARIANTS' | 'PLATFORMS' | 'TELEMETRY'>(
    search?.get('tab') === 'telemetry' ? 'TELEMETRY' : 'VARIANTS'
  );
  const [range, setRange] = useState<AdRange>('7d');

  const { id, status, currency } = campaign;
  // Results exist once a platform runs the campaign; the matrix shows the
  // last 7 days, the Telemetry tab the range chosen there
  const started = (campaign.deployments || []).length > 0;
  const tab = chosenTab === 'TELEMETRY' && !started ? 'VARIANTS' : chosenTab;
  const { data: metrics, error: metricsError } = useAdMetrics(
    started ? id : null,
    tab === 'TELEMETRY' ? range : '7d'
  );
  // Start again only once no platform is still starting
  const pending = pendingDeployments(campaign);
  const starting = status === 'APPROVED' ? pending : [];
  // After a Pause or an End, what the sync has not turned off yet or could not
  const turningOff = turnsOff(status) ? pending : [];
  const notOff = turnsOff(status)
    ? (campaign.deployments || []).filter(
        ({ syncStatus }) => syncStatus === 'FAILED'
      )
    : [];
  const money = (cents: number, whole = false) =>
    formatAdMoney(cents, currency, { whole });

  const refresh = () =>
    mutate((key) => typeof key === 'string' && key.startsWith('ads-'));

  // Every answer ends in a toast or the checks box, never silently
  const execute = async (
    call: () => Promise<AdActionResult<AdCampaignView | AdDecision>>,
    success: string
  ) => {
    setBusy(true);
    setFailedChecks([]);
    setNoAccount(false);
    try {
      const result = await call();
      if (!result.ok) {
        const conflict = 'status' in result && result.status === 409;
        toaster.show(
          conflict
            ? t('ads_changed', 'The campaign changed, open it again.')
            : t('ads_action_failed', 'Could not update the campaign.'),
          'warning'
        );
        if (conflict) {
          refresh();
        }
        return;
      }
      const { data } = result;
      if ('reason' in data && data.reason === 'NO_ACCOUNT') {
        setNoAccount(true);
        return;
      }
      // the platforms are left failed, so Start shows again
      if ('reason' in data && data.reason === 'SYNC_UNAVAILABLE') {
        toaster.show(
          t(
            'ads_sync_unavailable',
            'Could not start now, try again in a minute.'
          ),
          'warning'
        );
        refresh();
        return;
      }
      if ('reason' in data) {
        toaster.show(
          t(
            'ads_over_limit',
            'This budget does not fit the spending limit. The most that fits is {{max}} a day.',
            { max: money(data.maxDailyCents ?? 0) }
          ),
          'warning'
        );
        return;
      }
      if ('checks' in data) {
        const blocking = data.checks.filter(
          ({ ok, blocking }) => !ok && blocking
        );
        setFailedChecks(blocking);
        if (!blocking.length) {
          toaster.show(
            t('ads_action_failed', 'Could not update the campaign.'),
            'warning'
          );
        }
        refresh();
        return;
      }
      toaster.show(success, 'success');
      refresh();
    } catch {
      toaster.show(
        t('ads_action_failed', 'Could not update the campaign.'),
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const end = async () => {
    if (
      !(await deleteDialog(
        t('ads_end_confirm', 'End this campaign? It cannot be started again.'),
        t('ads_end_yes', 'Yes, end it'),
        t('ads_end_title', 'End the campaign?'),
        t('ads_end_no', 'No, keep it'),
        true
      ))
    ) {
      return;
    }
    await execute(() => actions.end(id), t('ads_ended_done', 'Campaign ended'));
  };

  const button = (
    label: string,
    onClick: () => void,
    kind: 'primary' | 'simple' = 'simple'
  ) => (
    <button
      key={label}
      type="button"
      disabled={busy}
      onClick={onClick}
      className={buttons[kind]}
    >
      {label}
    </button>
  );

  const edit = button(t('ads_edit', 'Edit'), () =>
    router.push(`/ads/${id}/edit`)
  );
  // C5-12: turning V1 back on discards the open proposal
  const resume = async () => {
    if (
      campaign.proposal &&
      !(await deleteDialog(
        t(
          'ads_proposal_resume_confirm',
          'It was losing money, and the V{{next}} proposal is discarded.',
          { next: campaign.proposal.version }
        ),
        t('ads_proposal_resume_yes', 'Yes, turn it on'),
        t('ads_proposal_resume_title', 'Turn V{{v}} back on?', {
          v: campaign.version,
        }),
        t('ads_proposal_resume_no', 'No, keep it off')
      ))
    ) {
      return;
    }
    await execute(
      () => actions.resume(id),
      t('ads_resumed_done', 'Campaign resumed')
    );
  };

  const endButton = button(t('ads_end', 'End'), end);
  const pauseButton = button(t('ads_pause', 'Pause'), () =>
    execute(() => actions.pause(id), t('ads_paused_done', 'Campaign paused'))
  );

  const byStatus: Partial<Record<AdCampaignView['status'], ReactNode[]>> = {
    // The agent is writing it: the form shows the lines and can stop it
    DRAFTING: [
      button(
        t('ads_open_draft', 'Open draft'),
        () => router.push(`/ads/${id}/edit`),
        'primary'
      ),
    ],
    DRAFT: [edit],
    AWAITING_APPROVAL: [
      button(t('ads_back_to_draft', 'Back to draft'), () =>
        execute(
          () => actions.backToDraft(id),
          t('ads_back_to_draft_done', 'Moved back to draft')
        )
      ),
      button(
        t('ads_approve', 'Approve'),
        () =>
          execute(
            () => actions.approve(id),
            t('ads_approved_done', 'Campaign approved')
          ),
        'primary'
      ),
    ],
    // Started, it stays APPROVED until a platform runs it
    APPROVED: [
      pauseButton,
      edit,
      endButton,
      ...(starting.length
        ? []
        : [
            button(
              t('ads_start', 'Start'),
              () =>
                execute(
                  () => actions.start(id),
                  t(
                    'ads_started_done',
                    'Starting the campaign on its platforms'
                  )
                ),
              'primary'
            ),
          ]),
    ],
    ACTIVE: [pauseButton, edit, endButton],
    PAUSED: [
      button(t('ads_resume', 'Resume'), resume, 'primary'),
      edit,
      endButton,
    ],
    // C2-7: it comes back when the limit allows it, never by Resume; it is
    // edited while off, as a PAUSED one, with ACTIVE's order
    OFF_LIMIT: [pauseButton, edit, endButton],
  };
  const pendingButtons =
    campaign.hasPendingChanges &&
    (status === 'APPROVED' ||
      status === 'ACTIVE' ||
      status === 'PAUSED' ||
      status === 'OFF_LIMIT')
      ? [
          button(t('ads_discard_changes', 'Discard changes'), () =>
            execute(
              () => actions.discardChanges(id),
              t('ads_discarded_done', 'Changes discarded')
            )
          ),
          button(
            t('ads_approve_changes', 'Approve changes'),
            () =>
              execute(
                () => actions.approveChanges(id),
                t('ads_changes_approved_done', 'Changes approved')
              ),
            'primary'
          ),
        ]
      : [];
  const actionButtons = (
    <>
      {pendingButtons}
      {byStatus[status]}
    </>
  );

  const header = (
    <div className="flex flex-col gap-[6px]">
      <Link href="/ads" className="self-start text-[13px] text-textItemBlur">
        {t('ads_back', '‹ Campaigns')}
      </Link>
      <div className="flex flex-wrap items-center gap-[10px]">
        <h1 className="text-[22px] font-medium">{campaign.name}</h1>
        <VersionChip version={campaign.version} />
        <span className="text-[14px] text-textItemBlur">
          {campaign.organization.name}
        </span>
        <CampaignMadeBy campaign={campaign} />
        <PlatformIcons platforms={campaign.platforms} />
        <AdStatus
          status={status}
          hasPendingChanges={campaign.hasPendingChanges}
          losingMoney={!!campaign.losingMoney}
        />
      </div>
      {status === 'APPROVED' && (
        <span className="text-[12px] text-textItemBlur">
          {starting.length
            ? t('ads_starting_on', 'Starting on {{platforms}}…', {
                platforms: starting
                  .map(({ platform }) => platformName(platform))
                  .join(', '),
              })
            : t(
                'ads_approved_reason',
                'Nothing runs until an ad account is connected and someone presses Start.'
              )}
        </span>
      )}
      {status === 'OFF_LIMIT' && (
        <span className="text-[12px] text-textItemBlur">
          {t(
            'ads_off_limit_reason',
            'Turned off by the spending limit. It comes back on {{resetsOn}} if its daily budget fits the monthly limit, or sooner if you raise the limit.',
            {
              resetsOn: dayjs(
                limits?.[0]?.resetsOn ??
                  dayjs().add(1, 'month').startOf('month')
              ).format('MMM D'),
            }
          )}
        </span>
      )}
      {!!turningOff.length && (
        <span className="text-[12px] text-textItemBlur">
          {t('ads_turning_off_on', 'Turning off on {{platforms}}…', {
            platforms: turningOff
              .map(({ platform }) => platformName(platform))
              .join(', '),
          })}
        </span>
      )}
      {notOff.map(({ platform, syncError }) => (
        <span key={platform} className="text-[12px] text-[#f97066]">
          {t(
            'ads_not_off_on',
            'Could not turn off on {{platform}}: {{reason}}',
            {
              platform: platformName(platform),
              reason:
                syncErrors[syncError as AdSyncErrorReason] || syncErrors.ERROR,
            }
          )}
        </span>
      ))}
    </div>
  );

  const banner = (!!failedChecks.length || noAccount) && (
    <div
      role="alert"
      className="rounded-[12px] border border-[#f97066] bg-[#f97066]/10 px-[16px] py-[12px] text-[14px]"
    >
      {noAccount ? (
        <span className="flex flex-wrap items-center gap-[8px]">
          <b>{t('ads_no_account', 'Connect an ad account first')}</b>
          <Link href="/ads/connections" className="underline">
            {t('ads_open_connections', 'Open Connections')}
          </Link>
        </span>
      ) : (
        <>
          <b className="block">
            {t('ads_checks_failed', 'This campaign cannot go out yet.')}
          </b>
          <ul className="list-disc ps-[18px] text-textItemBlur">
            {failedChecks.map((check) => (
              <li key={check.key}>
                {checkFieldMessage(t, check, campaign.assets.length > 0)}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );

  const audienceParts = [
    campaign.audience.ageMin !== null && campaign.audience.ageMax !== null
      ? t('ads_audience_ages', 'Ages {{from}} to {{to}}', {
          from: campaign.audience.ageMin,
          to: campaign.audience.ageMax,
        })
      : '',
    campaign.audience.interests.map(({ label }) => label).join(', '),
  ].filter(Boolean);

  const summary = (
    <div className="grid gap-[12px] md:grid-cols-3">
      <SummaryCard
        label={t('ads_objective', 'Objective')}
        value={
          campaign.objective
            ? objectives[campaign.objective]
            : t('ads_none', '—')
        }
      />
      <SummaryCard
        label={t('ads_summary_daily', 'Daily budget')}
        value={t('ads_budget_all', '{{amount}}, all platforms', {
          amount: money(campaign.dailyBudgetCents, true),
        })}
      />
      <SummaryCard
        label={t('ads_audience', 'Audience')}
        value={
          audienceParts.join(' · ') ||
          t('ads_audience_empty', 'Everyone the platform reaches.')
        }
      />
    </div>
  );

  const limit = status === 'AWAITING_APPROVAL' && !!limits?.[0] && (
    <SpendLimit limit={limits[0]} addDailyCents={campaign.dailyBudgetCents} />
  );

  const tabButton = (key: typeof tab, label: string) => (
    <button
      key={key}
      type="button"
      aria-pressed={tab === key}
      onClick={() => setTab(key)}
      className={`rounded-[6px] px-[14px] py-[6px] text-[14px] font-medium ${
        tab === key ? 'bg-btnSimple' : 'text-textItemBlur'
      }`}
    >
      {label}
    </button>
  );

  const tabs = (
    <div className="flex flex-wrap items-center gap-[12px]">
      <span className="inline-flex rounded-[8px] border border-newTableBorder p-[3px]">
        {tabButton('VARIANTS', t('ads_variants', 'Variants'))}
        {tabButton('PLATFORMS', t('ads_platforms_tab', 'Platforms'))}
        {started && tabButton('TELEMETRY', t('ads_telemetry_tab', 'Telemetry'))}
      </span>
      {tab === 'TELEMETRY' ? (
        <>
          <TelemetryNote metrics={metrics} />
          <AdRangeSelect value={range} onChange={setRange} />
        </>
      ) : (
        <span className="text-[13px] text-textItemBlur">
          {tab === 'VARIANTS'
            ? [
                t(
                  'ads_variants_counter',
                  '{{copies}} copies × {{assets}} assets = {{variants}} variants',
                  {
                    copies: campaign.copies.length,
                    assets: campaign.assets.length,
                    variants: campaign.copies.length * campaign.assets.length,
                  }
                ),
                started ? t('ads_variants_last_7_days', 'Last 7 days.') : '',
                campaign.objective === 'SALES' && metrics?.gateway
                  ? t(
                      'ads_variants_purchases_from',
                      'Purchases are the paid orders {{gateway}} confirmed.',
                      { gateway: metrics.gateway }
                    )
                  : '',
              ]
                .filter(Boolean)
                .join(' ')
            : t(
                'ads_platforms_note',
                'How this one campaign was translated for each ad platform. Read-only: change the campaign, not the translation.'
              )}
        </span>
      )}
    </div>
  );

  const telemetry = (
    <TelemetryTab
      campaign={campaign}
      metrics={metrics}
      failed={!!metricsError}
      range={range}
      mobile={mobile}
    />
  );

  // C5-12: while the proposal of the next version is open
  const proposalLabels: Partial<Record<AdProposalStatus, string>> = {
    WORKING: t(
      'ads_proposal_open_working',
      'V{{next}} proposal: the agent is working',
      { next: campaign.proposal?.version }
    ),
    ON_HOLD: t('ads_proposal_open_on_hold', 'V{{next}} proposal: on hold', {
      next: campaign.proposal?.version,
    }),
    STOPPED: t('ads_proposal_open_stopped', 'V{{next}} proposal: stopped', {
      next: campaign.proposal?.version,
    }),
    READY: t('ads_proposal_open_ready', 'V{{next}} proposal: ready to review', {
      next: campaign.proposal?.version,
    }),
  };
  const proposal = campaign.proposal && (
    <div className="flex flex-wrap items-center justify-between gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[20px] py-[14px]">
      <b className="text-[15px] font-semibold">
        {proposalLabels[campaign.proposal.status]}
      </b>
      <Link
        href={`/ads/${id}/proposal`}
        className="flex h-[36px] items-center rounded-[8px] bg-btnPrimary px-[20px] text-[14px] font-medium text-white"
      >
        {t('ads_proposal_open', 'Open proposal')}
      </Link>
    </div>
  );

  // C3-12: shown on every tab while the loss alert waits for a choice
  const losingMoney = <LosingMoneyBanner campaign={campaign} mobile={mobile} />;

  if (mobile) {
    return (
      <MobileAdsDetail
        header={header}
        alert={
          <>
            {proposal}
            {losingMoney}
          </>
        }
        banner={banner}
        summary={summary}
        limit={limit}
        variants={
          <div className="flex flex-col gap-[12px]">
            {tabs}
            {tab === 'VARIANTS' ? (
              <VariantsByCopy campaign={campaign} metrics={metrics} />
            ) : tab === 'PLATFORMS' ? (
              <PlatformsTab campaign={campaign} mobile />
            ) : (
              telemetry
            )}
          </div>
        }
        actions={actionButtons}
      />
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-[16px] p-[20px] text-newTextColor">
      <div className="flex items-start justify-between gap-[16px]">
        {header}
        <div className="flex shrink-0 gap-[8px]">{actionButtons}</div>
      </div>
      {proposal}
      {losingMoney}
      {banner}
      {summary}
      {tabs}
      {/* The platforms and the results take the whole width when no limit
          sits beside them */}
      <div
        className={`grid items-start gap-[16px] ${
          tab === 'VARIANTS' || limit
            ? 'xl:grid-cols-[minmax(0,1fr)_340px]'
            : ''
        }`}
      >
        {tab === 'VARIANTS' ? (
          <VariantsMatrix campaign={campaign} metrics={metrics} />
        ) : tab === 'PLATFORMS' ? (
          <PlatformsTab campaign={campaign} />
        ) : (
          telemetry
        )}
        {limit}
      </div>
    </div>
  );
};

export const AdNotFound: FC = () => {
  const t = useT();
  return (
    <div className="flex flex-col items-start gap-[12px] p-[20px] text-newTextColor">
      <b className="text-[16px] font-semibold">
        {t('ads_not_found', 'This campaign was not found.')}
      </b>
      <Link href="/ads" className="text-[14px] text-textItemBlur">
        {t('ads_back', '‹ Campaigns')}
      </Link>
    </div>
  );
};

// /ads/[id]
export const AdsDetailRoute: FC = () => {
  const { id } = useParams<{ id: string }>();
  const { data, error, isLoading } = useAdCampaign(id);

  if (error || (data && !data.id)) {
    return <AdNotFound />;
  }
  if (isLoading || !data) {
    return <LoadingComponent />;
  }
  return <AdsDetail campaign={data} />;
};
