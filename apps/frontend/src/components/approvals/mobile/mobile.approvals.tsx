'use client';

import { FC, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { capitalize } from 'lodash';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  CampaignDecisionResult,
  CampaignPassReason,
  CampaignView,
  useApprovalOrganizations,
  useCampaignDecision,
  useCampaigns,
  useProviderNames,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import { CampaignCard } from '@gitroom/frontend/components/approvals/campaign.card';
import { formatMoney } from '@gitroom/frontend/components/approvals/campaign.format';
import {
  ApprovalToast,
  ApprovalToastTone,
} from '@gitroom/frontend/components/approvals/mobile/approval.toast';
import {
  SwipeDirection,
  useSwipe,
} from '@gitroom/frontend/components/approvals/mobile/use.swipe';
import { PassSheet } from '@gitroom/frontend/components/approvals/mobile/pass.sheet';
import { ReworkSheet } from '@gitroom/frontend/components/approvals/mobile/rework.sheet';
import { DetailsSheet } from '@gitroom/frontend/components/approvals/mobile/details.sheet';
import { MobileSummary } from '@gitroom/frontend/components/approvals/mobile/mobile.summary';
import {
  CheckmarkIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
} from '@gitroom/frontend/components/ui/icons';

type Sheet = 'pass' | 'rework' | 'details';

interface ToastState {
  tone: ApprovalToastTone;
  title: string;
  body: string;
}

// The classes are written in full so Tailwind finds them
const actions = [
  {
    dir: 'left' as const,
    ring: 'border-[#f97066] text-[#f97066]',
    fill: 'bg-[#f97066] text-white',
    stamp: 'border-[#f97066] text-[#f97066]',
    size: 64,
  },
  {
    dir: 'down' as const,
    ring: 'border-[#ffac30] text-[#ffac30]',
    fill: 'bg-[#ffac30] text-white',
    stamp: 'border-[#ffac30] text-[#ffac30]',
    size: 52,
  },
  {
    dir: 'up' as const,
    ring: 'border-newTableTextFocused text-newTableTextFocused',
    fill: 'bg-newTableTextFocused text-white',
    stamp: 'border-newTableTextFocused text-newTableTextFocused',
    size: 52,
  },
  {
    dir: 'right' as const,
    ring: 'border-[#32d583] text-[#32d583]',
    fill: 'bg-[#32d583] text-white',
    stamp: 'border-[#32d583] text-[#32d583]',
    size: 64,
  },
];

const ActionIcon: FC<{ dir: SwipeDirection }> = ({ dir }) => {
  if (dir === 'left') {
    return <CloseIcon size={24} />;
  }
  if (dir === 'right') {
    return <CheckmarkIcon width={22} height={16} />;
  }
  return (
    <span className="flex flex-col items-center -space-y-[10px]">
      {dir === 'up' ? (
        <>
          <ChevronUpIcon size={22} />
          <ChevronUpIcon size={22} />
        </>
      ) : (
        <>
          <ChevronDownIcon size={22} />
          <ChevronDownIcon size={22} />
        </>
      )}
    </span>
  );
};

const OrganizationFilter: FC<{
  orgIds: string[] | null;
  onChange: (orgIds: string[] | null) => void;
}> = ({ orgIds, onChange }) => {
  const t = useT();
  const { data } = useApprovalOrganizations();
  const [open, setOpen] = useState(false);
  const all = t('campaign_all_organizations', 'All organizations');
  const current = data?.find((org) => org.id === orgIds?.[0])?.name || all;

  const pick = (value: string[] | null) => {
    onChange(value);
    setOpen(false);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="h-[30px] px-3 rounded-full bg-newBgColorInner border border-newTableBorder text-[13px] text-newTextColor flex items-center gap-[6px]"
      >
        {current}
        <ChevronDownIcon size={14} rotated={open} />
      </button>
      {open && (
        <div className="absolute z-30 mt-[6px] min-w-[180px] rounded-[10px] border border-newTableBorder bg-newBgColorInner py-1 text-[13px] text-newTextColor">
          {[{ id: null, name: all }, ...(data || [])].map((org) => (
            <button
              key={org.id || 'all'}
              type="button"
              className="block w-full text-start px-3 py-[8px]"
              onClick={() => pick(org.id ? [org.id] : null)}
            >
              {org.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const isCampaignKey = (key: unknown) =>
  typeof key === 'string' && key.startsWith('campaigns-');

export const MobileApprovals: FC = () => {
  const t = useT();
  const { mutate } = useSWRConfig();
  const [orgIds, setOrgIds] = useState<string[] | null>(null);
  const { data } = useCampaigns(['AWAITING', 'FAILED'], orgIds);
  const { data: providerNames } = useProviderNames();
  const decisions = useCampaignDecision();
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  // Decided ids stay hidden until the server list stops returning them
  const [hidden, setHidden] = useState<string[]>([]);
  // Cards the API answered with FAILED, until the list catches up
  const [failed, setFailed] = useState<Record<string, CampaignView>>({});

  useEffect(() => {
    if (!data) {
      return;
    }
    const present = (id: string) => data.some((c) => c.id === id);
    setHidden((ids) => ids.filter(present));
    setFailed((rows) =>
      Object.fromEntries(Object.entries(rows).filter(([id]) => present(id)))
    );
  }, [data]);

  const deck = useMemo(() => {
    const rows = (data || [])
      .filter((c) => !hidden.includes(c.id))
      .map((c) => failed[c.id] || c);
    return [
      ...rows.filter((c) => !skipped.includes(c.id)),
      ...rows.filter((c) => skipped.includes(c.id)),
    ];
  }, [data, hidden, failed, skipped]);

  const top = deck[0] as CampaignView | undefined;
  const label = (c: CampaignView, integrationId: string) => {
    const identifier = c.channels.find(
      (channel) => channel.integrationId === integrationId
    )?.providerIdentifier;
    return identifier
      ? providerNames?.[identifier] || capitalize(identifier)
      : '';
  };
  const blocked = top?.failure?.channels.filter(
    (channel) =>
      channel.problem === 'DISCONNECTED' || channel.problem === 'INVALID_POST'
  );

  const show = (tone: ApprovalToastTone, title: string, body: string) =>
    setToast({ tone, title, body });

  const settle = async (
    campaign: CampaignView,
    request: Promise<CampaignDecisionResult>,
    onOk: (decided: CampaignView) => void
  ) => {
    setBusy(true);
    setToast(null);
    try {
      const result = await request;
      if (result.ok) {
        if (result.campaign.status === 'FAILED') {
          setFailed((rows) => ({ ...rows, [campaign.id]: result.campaign }));
        } else {
          setHidden((ids) => [...ids, campaign.id]);
          onOk(result.campaign);
        }
      } else if ((result as { status: number }).status === 409) {
        setHidden((ids) => [...ids, campaign.id]);
      } else {
        show(
          'danger',
          t('campaign_decision_failed', 'Could not save your decision'),
          t('campaign_decision_failed_body', 'Nothing changed. Try again.')
        );
      }
    } catch (e) {
      show(
        'danger',
        t('campaign_decision_failed', 'Could not save your decision'),
        t('campaign_decision_failed_body', 'Nothing changed. Try again.')
      );
    } finally {
      await mutate(isCampaignKey);
      setBusy(false);
    }
  };

  const approvedToast = (decided: CampaignView) => {
    const count = decided.channels.length;
    const date = dayjs(decided.publishDate).format('ddd, MMM D');
    const calendar =
      count === 1
        ? t('campaign_on_calendar_one', '1 post is on the calendar for {{date}}.', {
            count,
            date,
          })
        : t(
            'campaign_on_calendar',
            '{{count}} posts are on the calendar for {{date}}.',
            { count, date }
          );
    const queue =
      decided.renderPosition === null
        ? ''
        : ` ${t(
            'campaign_render_in_queue',
            'The video render is #{{position}} in the local queue.',
            { position: decided.renderPosition }
          )}`;
    show(
      'success',
      t('campaign_approved_toast', 'Approved · {{org}} {{name}}', {
        org: decided.organization.name,
        name: decided.name,
      }),
      `${calendar}${queue}`
    );
  };

  const approve = (campaign: CampaignView, exclude?: string[]) =>
    settle(campaign, decisions.approve(campaign.id, exclude), approvedToast);

  const decide = (dir: SwipeDirection) => {
    if (!top || busy) {
      return;
    }
    setSheet(null);
    if (dir === 'right') {
      return approve(top);
    }
    if (dir === 'up') {
      return settle(top, decisions.boost(top.id), approvedToast);
    }
    setSheet(dir === 'left' ? 'pass' : 'rework');
  };

  const pass = (reason: CampaignPassReason) => {
    if (!top) {
      return;
    }
    setSheet(null);
    return settle(top, decisions.pass(top.id, reason), () => undefined);
  };

  const rework = (note: string) => {
    if (!top) {
      return;
    }
    setSheet(null);
    return settle(top, decisions.rework(top.id, note), (decided) =>
      show(
        'warning',
        t('campaign_rework_toast', 'Sent for rework · {{org}} {{name}}', {
          org: decided.organization.name,
          name: decided.name,
        }),
        t(
          'campaign_rework_toast_body',
          'The agent is writing a new version from your note.'
        )
      )
    );
  };

  const swipe = useSwipe(decide, busy || !!sheet);
  const stamp =
    swipe.dir || (sheet === 'pass' ? 'left' : sheet === 'rework' ? 'down' : null);

  const names: Record<SwipeDirection, string> = {
    left: t('campaign_pass', 'Pass'),
    down: t('campaign_rework', 'Rework'),
    up: t('campaign_boost', 'Boost ×2'),
    right: t('campaign_approve', 'Approve'),
  };
  const stamps: Record<SwipeDirection, string> = {
    left: t('campaign_stamp_pass', 'PASS'),
    down: t('campaign_stamp_rework', 'REWORK'),
    up: t('campaign_stamp_boost', 'BOOST ×2'),
    right: t('campaign_stamp_approve', 'APPROVE'),
  };
  const releases: Record<SwipeDirection, string> = {
    left: t('campaign_release_pass', 'Release to pass'),
    down: t('campaign_release_rework', 'Release to rework'),
    up: t('campaign_release_boost', 'Release to boost'),
    right: t('campaign_release_approve', 'Release to approve'),
  };

  return (
    <div className="relative flex-1 min-h-0 flex flex-col gap-[12px] p-[16px]">
      <div className="flex items-center justify-between">
        <OrganizationFilter orgIds={orgIds} onChange={setOrgIds} />
        <span className="h-[26px] px-3 rounded-full bg-btnPrimary text-white text-[12px] font-semibold flex items-center">
          {t('campaign_left', '{{count}} left', { count: deck.length })}
        </span>
      </div>
      {data && !top ? (
        <MobileSummary orgIds={orgIds} />
      ) : (
        <>
          <div className="relative flex-1 min-h-0">
            <div className="absolute inset-x-[12px] top-[12px] bottom-[-8px] rounded-[20px] border border-newTableBorder bg-newBgColorInner opacity-60" />
            {!!top && (
              <div
                data-testid="campaign-deck-card"
                {...swipe.bind}
                style={{
                  touchAction: 'none',
                  transform: `translate(${swipe.dx}px, ${swipe.dy}px) rotate(${
                    swipe.dx / 20
                  }deg)`,
                  transition: swipe.dragging ? 'none' : 'transform 0.2s',
                }}
                className="relative h-full select-none"
              >
                <CampaignCard
                  campaign={top}
                  statusLabel={t('campaign_awaiting', 'Awaiting approval')}
                  onDetails={() => !busy && setSheet('details')}
                />
                {!!stamp && (
                  <span
                    className={clsx(
                      'absolute left-1/2 top-[20%] -translate-x-1/2 -rotate-[8deg] px-3 py-1 rounded-[8px] border-[3px] bg-black/50 text-[28px] font-bold tracking-wider pointer-events-none',
                      actions.find((a) => a.dir === stamp)?.stamp
                    )}
                  >
                    {stamps[stamp]}
                  </span>
                )}
              </div>
            )}
            {swipe.dir === 'up' && !!top && (
              <div className="absolute inset-x-0 bottom-[-12px] z-10 rounded-[12px] border border-newTableTextFocused bg-newBgColorInner px-[14px] py-[8px] text-[13px] text-newTextColor flex flex-col gap-[4px]">
                <div className="flex justify-between">
                  <span>{t('campaign_budget', 'Meta Ads budget')}</span>
                  <span>
                    <s className="text-textItemBlur me-1">
                      {formatMoney(top.budgetCents)}
                    </s>
                    <b className="text-newTableTextFocused">
                      {formatMoney(top.budgetCents * 2)}
                    </b>
                  </span>
                </div>
                {top.videoSeconds !== null && (
                  <div className="flex justify-between">
                    <span>{t('campaign_video_render', 'Video render')}</span>
                    <span>
                      <s className="text-textItemBlur me-1">
                        {t('campaign_position_in_queue', '#{{position}} in queue', {
                          position:
                            top.renderPosition ?? t('campaign_next', 'next'),
                        })}
                      </s>
                      <b className="text-newTableTextFocused">
                        {t('campaign_first_in_queue', 'First in queue')}
                      </b>
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
          {top?.status === 'FAILED' ? (
            <div className="flex flex-col gap-[10px]">
              <button
                type="button"
                disabled={busy}
                onClick={() => approve(top)}
                className="h-[44px] rounded-[8px] bg-btnPrimary text-white text-[15px] font-semibold disabled:opacity-60"
              >
                {t('campaign_try_again', 'Try again')}
              </button>
              <div className="flex gap-[10px]">
                {!!blocked?.length && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      approve(
                        top,
                        blocked.map((channel) => channel.integrationId)
                      )
                    }
                    className="flex-1 h-[44px] rounded-[8px] bg-btnSimple text-newTextColor text-[14px] font-semibold disabled:opacity-60"
                  >
                    {t('campaign_approve_without', 'Approve without {{channel}}', {
                      channel: label(top, blocked[0].integrationId),
                    })}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setSkipped((ids) => [...ids, top.id])}
                  className="flex-1 h-[44px] rounded-[8px] border border-newTableBorder text-newTextColor text-[14px] font-semibold disabled:opacity-60"
                >
                  {t('campaign_skip', 'Skip for now')}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-end justify-between px-[4px]">
              {actions.map((action) => {
                const active = stamp === action.dir;
                const size = action.size + (active ? 12 : 0);
                return (
                  <button
                    key={action.dir}
                    type="button"
                    disabled={busy || !top}
                    onClick={() => decide(action.dir)}
                    className="flex flex-col items-center gap-[6px] text-[12px] text-textItemBlur disabled:opacity-60"
                  >
                    <span
                      style={{ width: size, height: size }}
                      className={clsx(
                        'rounded-full border-2 flex items-center justify-center transition-all',
                        active ? action.fill : action.ring
                      )}
                    >
                      <ActionIcon dir={action.dir} />
                    </span>
                    <span className={clsx(active && action.ring)}>
                      {active ? releases[action.dir] : names[action.dir]}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
      <div className="absolute inset-x-[16px] top-[58px] z-20">
        {top?.status === 'FAILED' ? (
          <ApprovalToast
            tone="danger"
            title={t('campaign_could_not_approve', 'Could not approve this campaign')}
          >
            {failureText(t, top, blocked?.[0], label)}
          </ApprovalToast>
        ) : (
          !!toast && (
            <ApprovalToast
              tone={toast.tone}
              title={toast.title}
              onClose={() => setToast(null)}
            >
              {toast.body}
            </ApprovalToast>
          )
        )}
      </div>
      {!!top && sheet === 'pass' && (
        <PassSheet campaign={top} onPick={pass} onUndo={() => setSheet(null)} />
      )}
      {!!top && sheet === 'rework' && (
        <ReworkSheet
          campaign={top}
          onSend={rework}
          onCancel={() => setSheet(null)}
        />
      )}
      {!!top && sheet === 'details' && (
        <DetailsSheet
          campaign={top}
          onClose={() => setSheet(null)}
          onDecide={decide}
        />
      )}
    </div>
  );
};

const failureText = (
  t: ReturnType<typeof useT>,
  campaign: CampaignView,
  bad: { integrationId: string; problem: string } | undefined,
  label: (c: CampaignView, integrationId: string) => string
) => {
  const vars = {
    channel: bad ? label(campaign, bad.integrationId) : '',
    org: campaign.organization.name,
  };
  const reason = !bad
    ? ''
    : bad.problem === 'INVALID_POST'
    ? t(
        'campaign_failed_invalid',
        'The post for {{channel}} of {{org}} is not valid, so it cannot be scheduled.',
        vars
      )
    : t(
        'campaign_failed_disconnected',
        'The {{channel}} channel of {{org}} is disconnected, so its post cannot be scheduled.',
        vars
      );
  return `${reason} ${t(
    'campaign_failed_nothing',
    'Nothing was scheduled and no budget was spent. The card is back in your queue.'
  )}`.trim();
};
