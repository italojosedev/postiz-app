'use client';

import { FC, useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useSWRConfig } from 'swr';
import { useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AdApprovalItem,
  AdApprovalResult,
  CampaignDecisionResult,
  CampaignPassReason,
  CampaignView,
  isAdApprovalsKey,
  useAdApprovalDecision,
  useAdApprovals,
  useApprovalOrganizations,
  useCampaignDecision,
  useCampaigns,
  useProviderNames,
  useRenderWaitingCampaigns,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import { CampaignCard } from '@gitroom/frontend/components/approvals/campaign.card';
import {
  AdCard,
  AdGesture,
  AdPassConfirm,
  adGesture,
  adHref,
  adPassCopy,
  useAdOutcome,
} from '@gitroom/frontend/components/approvals/ad.approval';
import {
  formatMoney,
  providerLabel,
} from '@gitroom/frontend/components/approvals/campaign.format';
import {
  ApprovalToast,
  ApprovalToastTone,
  RenderWorkerToast,
} from '@gitroom/frontend/components/approvals/mobile/approval.toast';
import {
  SwipeDirection,
  useSwipe,
} from '@gitroom/frontend/components/approvals/mobile/use.swipe';
import {
  RoundButtons,
  roundActions,
} from '@gitroom/frontend/components/approvals/mobile/round.buttons';
import { PassSheet } from '@gitroom/frontend/components/approvals/mobile/pass.sheet';
import {
  ReworkForm,
  ReworkSheet,
} from '@gitroom/frontend/components/approvals/mobile/rework.sheet';
import { DetailsSheet } from '@gitroom/frontend/components/approvals/mobile/details.sheet';
import { MobileSummary } from '@gitroom/frontend/components/approvals/mobile/mobile.summary';
import { ChevronDownIcon } from '@gitroom/frontend/components/ui/icons';
import { BottomSheet } from '@gitroom/frontend/components/ui/bottom.sheet.component';
import { PanelAction } from '@gitroom/frontend/components/approvals/desktop/campaign.panel';

type SheetKind = 'pass' | 'rework' | 'details';

// A sheet belongs to the card it was opened for, by its id or ad key
interface Sheet {
  kind: SheetKind;
  key: string;
}

interface ToastState {
  tone: ApprovalToastTone;
  title: string;
  body: string;
  action?: { label: string; onClick: () => void };
}

// C6-3: the action of each direction; an ad card offers only its kind's
const actions: Record<SwipeDirection, PanelAction> = {
  left: 'pass',
  down: 'rework',
  up: 'boost',
  right: 'approve',
};
const directions = Object.keys(actions) as SwipeDirection[];

const isAd = (card: CampaignView | AdApprovalItem): card is AdApprovalItem =>
  'kind' in card;

const cardKey = (card: CampaignView | AdApprovalItem) =>
  isAd(card) ? card.key : card.id;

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

// The campaign lists but the ads one, which an ad decision fetches itself
const isPostCampaignKey = (key: unknown) =>
  isCampaignKey(key) && !isAdApprovalsKey(key);

export const MobileApprovals: FC = () => {
  const t = useT();
  const { mutate } = useSWRConfig();
  const [orgIds, setOrgIds] = useState<string[] | null>(null);
  const { data } = useCampaigns(['AWAITING', 'FAILED'], orgIds);
  const { data: providerNames } = useProviderNames();
  const { mutate: recheckWorker } = useRenderWaitingCampaigns(orgIds);
  const decisions = useCampaignDecision();
  // C6-5: the Ads decisions come after the post campaigns
  const {
    data: adData,
    error: adError,
    mutate: recheckAds,
  } = useAdApprovals(orgIds);
  const adDecisions = useAdApprovalDecision();
  const adOutcome = useAdOutcome();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [openSheet, setOpenSheet] = useState<Sheet | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  // The approved campaign whose video waits for the render worker
  const [workerToast, setWorkerToast] = useState<CampaignView | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  // Decided ids stay hidden until the server list stops returning them
  const [hidden, setHidden] = useState<string[]>([]);
  // Decided ad keys, the same way, until /ads/approvals stops returning them
  const [hiddenAds, setHiddenAds] = useState<string[]>([]);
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

  useEffect(() => {
    if (!adData) {
      return;
    }
    setHiddenAds((keys) =>
      keys.filter((key) => adData.some((item) => item.key === key))
    );
  }, [adData]);

  // A skipped card goes behind the ad cards too
  const deck = useMemo(() => {
    const rows = (data || [])
      .filter((c) => !hidden.includes(c.id))
      .map((c) => failed[c.id] || c);
    const ads = (adData || []).filter((item) => !hiddenAds.includes(item.key));
    return [
      ...rows.filter((c) => !skipped.includes(c.id)),
      ...ads,
      ...rows.filter((c) => skipped.includes(c.id)),
    ];
  }, [data, hidden, failed, skipped, adData, hiddenAds]);

  const card = deck[0] as CampaignView | AdApprovalItem | undefined;
  const topKey = card && cardKey(card);
  // shown only while its card is on top; a new top closes it
  const sheet = openSheet && openSheet.key === topKey ? openSheet.kind : null;
  const setSheet = (kind: SheetKind | null) =>
    setOpenSheet(kind && topKey ? { kind, key: topKey } : null);
  useEffect(() => {
    setOpenSheet((open) => (open?.key === topKey ? open : null));
  }, [topKey]);
  const top = card && !isAd(card) ? card : undefined;
  const topAd = card && isAd(card) ? card : undefined;
  const allowed = topAd
    ? directions.filter((dir) => adGesture(topAd, actions[dir]))
    : directions;
  const label = (c: CampaignView, integrationId: string) => {
    const identifier = c.channels.find(
      (channel) => channel.integrationId === integrationId
    )?.providerIdentifier;
    return providerLabel(t, providerNames || {}, identifier ?? '');
  };
  const blocked = top?.failure?.channels.filter(
    (channel) =>
      channel.problem === 'DISCONNECTED' || channel.problem === 'INVALID_POST'
  );

  const closeToast = useCallback(() => setToast(null), []);

  const show = (
    tone: ApprovalToastTone,
    title: string,
    body: string,
    action?: ToastState['action']
  ) => setToast({ tone, title, body, action });

  const settle = async (
    campaign: CampaignView,
    request: Promise<CampaignDecisionResult>,
    onOk: (decided: CampaignView) => void
  ) => {
    setBusy(true);
    setToast(null);
    setWorkerToast(null);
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

  // C6-6 and R2: a refused approve keeps the card on top; whatever the
  // answer, the list is fetched again and says whether it still waits: a 409
  // on a card still listed changed since it loaded, and a refused V2 that
  // left the list was approved but did not start
  const settleAd = async (
    item: AdApprovalItem,
    gesture: AdGesture,
    request: Promise<AdApprovalResult>
  ) => {
    setBusy(true);
    setToast(null);
    setWorkerToast(null);
    try {
      const result = await request.catch(() => undefined);
      if (result?.ok) {
        setHiddenAds((keys) => [...keys, item.key]);
      }
      const [fresh] = await Promise.all([
        recheckAds(),
        mutate(isPostCampaignKey),
      ]);
      const listed = !!fresh?.some(({ key }) => key === item.key);
      if (result?.ok) {
        const { title, body = '' } = adOutcome.decided(item, gesture);
        show(gesture === 'rework' ? 'warning' : 'success', title, body);
      } else if (result && 'refusal' in result) {
        const notStarted = item.kind === 'PROPOSAL' && !listed;
        show(
          'warning',
          notStarted
            ? adOutcome.notStarted(item)
            : adOutcome.refused(item, result.refusal),
          '',
          notStarted || 'checks' in result.refusal
            ? {
                label: t('approvals_ad_open_in_ads', 'Open in Ads'),
                onClick: () =>
                  router.push(notStarted ? `/ads/${item.id}` : adHref(item)),
              }
            : undefined
        );
      } else if ((result as { status: number } | undefined)?.status === 409) {
        show('warning', adOutcome.conflict(listed), '');
      } else {
        show(
          'danger',
          t('campaign_decision_failed', 'Could not save your decision'),
          t('campaign_decision_failed_body', 'Nothing changed. Try again.')
        );
      }
    } finally {
      setBusy(false);
    }
  };

  // excluded channels were not scheduled, so they are not counted
  const approvedToast = (decided: CampaignView, excluded: string[] = []) => {
    const scheduled = {
      ...decided,
      channels: decided.channels.filter(
        ({ integrationId }) => !excluded.includes(integrationId)
      ),
    };
    if (decided.renderWaiting) {
      setWorkerToast(scheduled);
      return;
    }
    const count = scheduled.channels.length;
    const date = dayjs(decided.publishDate).format('ddd, MMM D');
    const calendar =
      count === 1
        ? t(
            'campaign_on_calendar_one',
            '1 post is on the calendar for {{date}}.',
            {
              count,
              date,
            }
          )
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

  const checkWorker = async () => {
    if (!workerToast) {
      return;
    }
    setBusy(true);
    try {
      const waiting = await recheckWorker();
      if (!waiting?.some((c) => c.id === workerToast.id)) {
        setWorkerToast(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const approve = (campaign: CampaignView, exclude?: string[]) =>
    settle(campaign, decisions.approve(campaign.id, exclude), (decided) =>
      approvedToast(decided, exclude)
    );

  // C6-3: a hidden direction does nothing, so the card snaps back; a pass is
  // confirmed first (C6-7)
  const decideAd = (item: AdApprovalItem, dir: SwipeDirection) => {
    const gesture = adGesture(item, actions[dir]);
    if (!gesture || busy) {
      return;
    }
    setSheet(null);
    if (gesture === 'approve') {
      return settleAd(item, gesture, adDecisions.approve(item));
    }
    setSheet(gesture === 'pass' ? 'pass' : 'rework');
  };

  const decide = (dir: SwipeDirection) => {
    if (topAd) {
      return decideAd(topAd, dir);
    }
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
    (swipe.dir && allowed.includes(swipe.dir) ? swipe.dir : null) ||
    (sheet === 'pass' ? 'left' : sheet === 'rework' ? 'down' : null);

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
      {data && (adData || adError) && !card ? (
        <MobileSummary orgIds={orgIds} />
      ) : (
        <>
          <div className="relative flex-1 min-h-0">
            <div className="absolute inset-x-[12px] top-[12px] bottom-[-8px] rounded-[20px] border border-newTableBorder bg-newBgColorInner opacity-60" />
            {!!card && (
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
                {!!top && (
                  <CampaignCard
                    campaign={top}
                    statusLabel={t('campaign_awaiting', 'Awaiting approval')}
                    onDetails={() => !busy && setSheet('details')}
                  />
                )}
                {!!topAd && (
                  <AdCard
                    item={topAd}
                    onDetails={() => !busy && router.push(adHref(topAd))}
                  />
                )}
                {!!stamp && (
                  <span
                    className={clsx(
                      'absolute left-1/2 top-[20%] -translate-x-1/2 -rotate-[8deg] px-3 py-1 rounded-[8px] border-[3px] bg-black/50 text-[28px] font-bold tracking-wider pointer-events-none',
                      roundActions.find((a) => a.dir === stamp)?.stamp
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
                      {top.renderPosition !== null && (
                        <s className="text-textItemBlur me-1">
                          {t(
                            'campaign_position_in_queue',
                            '#{{position}} in queue',
                            { position: top.renderPosition }
                          )}
                        </s>
                      )}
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
                    {t(
                      'campaign_approve_without',
                      'Approve without {{channel}}',
                      {
                        channel: label(top, blocked[0].integrationId),
                      }
                    )}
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
            <RoundButtons
              onDecide={decide}
              labels={names}
              releases={releases}
              active={stamp}
              disabled={busy || !card}
              showLabels
              allowed={allowed}
            />
          )}
        </>
      )}
      <div className="absolute inset-x-[16px] top-[58px] z-20">
        {top?.status === 'FAILED' ? (
          <ApprovalToast
            tone="danger"
            title={t(
              'campaign_could_not_approve',
              'Could not approve this campaign'
            )}
          >
            {failureText(t, top, blocked?.[0], label)}
          </ApprovalToast>
        ) : workerToast ? (
          <RenderWorkerToast
            campaign={workerToast}
            busy={busy}
            onCheck={checkWorker}
            onDismiss={() => setWorkerToast(null)}
          />
        ) : (
          !!toast && (
            <ApprovalToast
              tone={toast.tone}
              title={toast.title}
              onClose={closeToast}
              action={toast.action}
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
      {!!topAd && sheet === 'pass' && (
        <BottomSheet
          title={adPassCopy(t, topAd).title}
          onClose={() => setSheet(null)}
        >
          <AdPassConfirm
            item={topAd}
            onCancel={() => setSheet(null)}
            onConfirm={() => {
              setSheet(null);
              settleAd(topAd, 'pass', adDecisions.pass(topAd));
            }}
          />
        </BottomSheet>
      )}
      {!!topAd && sheet === 'rework' && (
        <BottomSheet
          title={t('campaign_rework_title', 'What should be changed?')}
          onClose={() => setSheet(null)}
        >
          <ReworkForm
            onCancel={() => setSheet(null)}
            onSend={(note) => {
              setSheet(null);
              settleAd(topAd, 'rework', adDecisions.rework(topAd, note));
            }}
          />
        </BottomSheet>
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
