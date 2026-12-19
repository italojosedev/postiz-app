'use client';

import { FC, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import dayjs from 'dayjs';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import {
  AdApprovalItem,
  AdApprovalResult,
  CampaignDecisionResult,
  CampaignStatus,
  CampaignView,
  DraftApprovalItem,
  DraftApprovalResult,
  isAdApprovalsKey,
  useAdApprovalDecision,
  useAdApprovals,
  useApprovalOrganizations,
  useCampaignCounts,
  useCampaignDecision,
  useCampaigns,
  useDraftApprovalDecision,
  useDraftApprovals,
  useRenderWaitingCampaigns,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import {
  ApprovalsRail,
  useTabLabels,
} from '@gitroom/frontend/components/approvals/desktop/approvals.rail';
import { CampaignTable } from '@gitroom/frontend/components/approvals/desktop/campaign.table';
import {
  AdPanel,
  CampaignPanel,
  DraftPanel,
  PanelAction,
} from '@gitroom/frontend/components/approvals/desktop/campaign.panel';
import {
  AdGesture,
  AdPassConfirm,
  adGesture,
  adHref,
  adPassCopy,
  useAdOutcome,
} from '@gitroom/frontend/components/approvals/ad.approval';
import {
  DraftConfirm,
  DraftGesture,
  draftConfirmCopy,
  draftGesture,
  draftHref,
  draftLate,
  useDraftOutcome,
} from '@gitroom/frontend/components/approvals/draft.approval';
import { PassReasons } from '@gitroom/frontend/components/approvals/mobile/pass.sheet';
import { ReworkForm } from '@gitroom/frontend/components/approvals/mobile/rework.sheet';

const decidableTabs: CampaignStatus[] = ['AWAITING', 'FAILED'];

const keyActions: Record<string, PanelAction> = {
  ArrowLeft: 'pass',
  ArrowDown: 'rework',
  ArrowUp: 'boost',
  ArrowRight: 'approve',
};

const isCampaignKey = (key: unknown) =>
  typeof key === 'string' && key.startsWith('campaigns-');

// The campaign lists but the ads one, which an ad decision fetches itself
const isPostCampaignKey = (key: unknown) =>
  isCampaignKey(key) && !isAdApprovalsKey(key);

const isTyping = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  return (
    !!element &&
    (['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName) ||
      element.isContentEditable)
  );
};

const WorkerBanner: FC<{
  campaigns: CampaignView[];
  onCheck: () => void;
}> = ({ campaigns, onCheck }) => {
  const t = useT();
  const count = campaigns.length;
  const lastSeen = campaigns[0].workerLastSeenAt;
  const minutes = lastSeen ? dayjs().diff(dayjs(lastSeen), 'minute') : 0;
  const waiting =
    count === 1
      ? t(
          'campaign_worker_banner_waiting_one',
          '1 video is waiting; approvals still schedule the posts.'
        )
      : t(
          'campaign_worker_banner_waiting',
          '{{count}} videos are waiting; approvals still schedule the posts.',
          { count }
        );

  return (
    <div className="flex items-center gap-[12px] rounded-[12px] border border-[#ffac30] bg-[#ffac30]/10 px-[16px] py-[10px] text-[13px] text-newTextColor">
      <span className="w-[18px] h-[18px] shrink-0 rounded-full border border-[#ffac30] text-[#ffac30] flex items-center justify-center text-[11px] font-bold">
        !
      </span>
      <span className="flex-1">
        <b>
          {t(
            'campaign_worker_banner_offline',
            'The local render worker is offline.'
          )}
        </b>{' '}
        {lastSeen
          ? t(
              'campaign_worker_banner_last_seen',
              'It last checked in {{minutes}} minutes ago.',
              { minutes }
            )
          : t(
              'campaign_worker_banner_never_seen',
              'It has never checked in.'
            )}{' '}
        {waiting}
      </span>
      <button
        type="button"
        onClick={onCheck}
        className="h-[36px] px-[16px] rounded-[8px] bg-btnSimple text-[14px] font-semibold"
      >
        {t('campaign_worker_check_again', 'Check again')}
      </button>
    </div>
  );
};

export const DesktopApprovals: FC = () => {
  const t = useT();
  const toaster = useToaster();
  const modals = useModals();
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const labels = useTabLabels();
  const decisions = useCampaignDecision();
  const adDecisions = useAdApprovalDecision();
  const adOutcome = useAdOutcome();
  const draftDecisions = useDraftApprovalDecision();
  const draftOutcome = useDraftOutcome();
  const [tab, setTab] = useState<CampaignStatus>('AWAITING');
  const [unchecked, setUnchecked] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Campaigns the API answered with FAILED, until the tab is changed
  const [failed, setFailed] = useState<Record<string, CampaignView>>({});
  const modalOpen = useRef(false);

  const { data: organizations } = useApprovalOrganizations();
  const checked = (organizations || [])
    .filter((org) => !unchecked.includes(org.id))
    .map((org) => org.id);
  const orgIds = unchecked.length ? checked : null;
  // every organization unchecked: the hooks send no request, nothing is shown
  const nothing = !!orgIds && !orgIds.length;
  const { data: counts } = useCampaignCounts(orgIds);
  const { data } = useCampaigns([tab], orgIds);
  const { data: renderWaiting, mutate: checkWorker } =
    useRenderWaitingCampaigns(orgIds);
  const waiting = tab === 'FAILED' && !nothing ? renderWaiting || [] : [];
  // C6-5: the Ads decisions count in Awaiting approval and show only there
  const { data: adData, mutate: recheckAds } = useAdApprovals(orgIds);
  const ads = nothing ? [] : adData || [];
  const adRows = tab === 'AWAITING' ? ads : [];
  // The draft posts count in Awaiting approval and show only there too
  const { data: draftData, mutate: recheckDrafts } = useDraftApprovals(orgIds);
  const drafts = nothing ? [] : draftData || [];
  const draftRows = tab === 'AWAITING' ? drafts : [];

  const rows = useMemo(() => {
    if (nothing) {
      return [];
    }
    const list = (data || []).map((c) => failed[c.id] || c);
    if (tab === 'FAILED') {
      return [
        ...list,
        ...waiting.filter((c) => !list.some((r) => r.id === c.id)),
      ];
    }
    if (tab !== 'AWAITING') {
      return list;
    }
    return [
      ...list,
      ...Object.values(failed).filter((c) => !list.some((r) => r.id === c.id)),
    ];
  }, [data, failed, tab, renderWaiting, nothing]);
  // the campaigns, then the ad items (selected by their key), then the drafts
  const order = [
    ...rows.map((c) => c.id),
    ...adRows.map((item) => item.key),
    ...draftRows.map((item) => item.id),
  ];
  const selectedAd = adRows.find((item) => item.key === selectedId);
  const pickedDraft = draftRows.find((item) => item.id === selectedId);
  const selected =
    selectedAd || pickedDraft
      ? undefined
      : rows.find((c) => c.id === selectedId) || rows[0];
  const selectedItem =
    selectedAd || (selected || pickedDraft ? undefined : adRows[0]);
  const selectedDraft =
    pickedDraft || (selected || selectedItem ? undefined : draftRows[0]);
  // A campaign waiting for the render worker is already decided
  const decidable = decidableTabs.includes(tab) && !selected?.renderWaiting;
  const railCounts = counts && {
    ...counts,
    AWAITING: counts.AWAITING + ads.length + drafts.length,
  };

  // The row selected once this one is decided
  const nextAfter = (id: string) => {
    const index = order.indexOf(id);
    return order[index + 1] || order[index - 1];
  };

  const changeTab = (status: CampaignStatus) => {
    setTab(status);
    setSelectedId(undefined);
    setFailed({});
  };

  const toggleOrganization = (id: string) =>
    setUnchecked((ids) =>
      ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]
    );

  const settle = async (
    campaign: CampaignView,
    request: Promise<CampaignDecisionResult>,
    message: string
  ) => {
    setBusy(true);
    const next = nextAfter(campaign.id);
    const dropFailed = () =>
      setFailed(({ [campaign.id]: _dropped, ...rest }) => rest);
    try {
      const result = await request;
      if (result.ok) {
        if (result.campaign.status === 'FAILED') {
          setFailed((rows) => ({ ...rows, [campaign.id]: result.campaign }));
          setSelectedId(campaign.id);
        } else {
          dropFailed();
          setSelectedId(next);
          toaster.show(message, 'success');
        }
      } else if ((result as { status: number }).status === 409) {
        dropFailed();
        setSelectedId(next);
        toaster.show(
          t('campaign_already_decided', 'This campaign was already decided.'),
          'warning'
        );
      } else {
        toaster.show(
          t('campaign_decision_failed', 'Could not save your decision'),
          'warning'
        );
      }
    } catch (e) {
      toaster.show(
        t('campaign_decision_failed', 'Could not save your decision'),
        'warning'
      );
    } finally {
      await mutate(isCampaignKey);
      setBusy(false);
    }
  };

  // C6-6 and R2: a refused approve keeps the item selected; whatever the
  // answer, the server list is fetched again and says whether it still
  // waits: a 409 on an item still listed changed since it loaded, and a
  // refused V2 that left the list was approved but did not start
  const settleAd = async (
    item: AdApprovalItem,
    gesture: AdGesture,
    request: Promise<AdApprovalResult>
  ) => {
    setBusy(true);
    const next = nextAfter(item.key);
    try {
      const result = await request.catch(() => undefined);
      const [fresh] = await Promise.all([
        recheckAds(),
        mutate(isPostCampaignKey),
      ]);
      const listed = !!fresh?.some(({ key }) => key === item.key);
      if (result?.ok) {
        setSelectedId(next);
        toaster.show(adOutcome.decided(item, gesture).title, 'success');
      } else if (result && 'refusal' in result) {
        toaster.show(
          item.kind === 'PROPOSAL' && !listed
            ? adOutcome.notStarted(item)
            : adOutcome.refused(item, result.refusal),
          'warning'
        );
      } else if ((result as { status: number } | undefined)?.status === 409) {
        if (!listed) {
          setSelectedId(next);
        }
        toaster.show(adOutcome.conflict(listed), 'warning');
      } else {
        toaster.show(
          t('campaign_decision_failed', 'Could not save your decision'),
          'warning'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  // C6-3: hidden gestures do nothing; a pass is confirmed first (C6-7)
  const actAd = (item: AdApprovalItem, action: PanelAction) => {
    const gesture = adGesture(item, action);
    if (!gesture) {
      return;
    }
    if (gesture === 'approve') {
      return settleAd(item, gesture, adDecisions.approve(item));
    }
    modalOpen.current = true;
    const onClose = () => {
      modalOpen.current = false;
    };
    if (gesture === 'pass') {
      modals.openModal({
        title: adPassCopy(t, item).title,
        withCloseButton: true,
        onClose,
        children: (close) => (
          <AdPassConfirm
            item={item}
            onCancel={close}
            onConfirm={() => {
              close();
              settleAd(item, gesture, adDecisions.pass(item));
            }}
          />
        ),
      });
      return;
    }
    modals.openModal({
      title: t('campaign_rework_title', 'What should be changed?'),
      withCloseButton: true,
      onClose,
      children: (close) => (
        <ReworkForm
          onCancel={close}
          onSend={(note) => {
            close();
            settleAd(item, gesture, adDecisions.rework(item, note));
          }}
        />
      ),
    });
  };

  // A refused approve keeps the draft selected; whatever the answer, the
  // server list is fetched again and says whether it still waits: a 404 or a
  // 409 on a draft still listed changed since it loaded
  const settleDraft = async (
    item: DraftApprovalItem,
    gesture: DraftGesture,
    request: Promise<DraftApprovalResult>
  ) => {
    setBusy(true);
    const next = nextAfter(item.id);
    try {
      const result = await request.catch(() => undefined);
      const fresh = await recheckDrafts();
      const listed = !!fresh?.some(({ id }) => id === item.id);
      const status = (result as { status: number } | undefined)?.status;
      if (result?.ok) {
        setSelectedId(next);
        toaster.show(draftOutcome.decided(item, gesture).title, 'success');
      } else if (result && 'refusal' in result) {
        toaster.show(draftOutcome.refused(item, result.refusal), 'warning');
      } else if (status === 404 || status === 409) {
        if (!listed) {
          setSelectedId(next);
        }
        toaster.show(draftOutcome.conflict(listed), 'warning');
      } else {
        toaster.show(
          t('campaign_decision_failed', 'Could not save your decision'),
          'warning'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  // Hidden gestures do nothing; a pass, and an approve of a draft whose time
  // has passed, are confirmed first
  const actDraft = (item: DraftApprovalItem, action: PanelAction) => {
    const gesture = draftGesture(action);
    if (!gesture) {
      return;
    }
    const decide = () =>
      settleDraft(
        item,
        gesture,
        gesture === 'approve'
          ? draftDecisions.approve(item)
          : draftDecisions.pass(item)
      );
    if (gesture === 'approve' && !draftLate(item)) {
      return decide();
    }
    modalOpen.current = true;
    modals.openModal({
      title: draftConfirmCopy(t, item, gesture).title,
      withCloseButton: true,
      onClose: () => {
        modalOpen.current = false;
      },
      children: (close) => (
        <DraftConfirm
          item={item}
          gesture={gesture}
          onCancel={close}
          onConfirm={() => {
            close();
            decide();
          }}
        />
      ),
    });
  };

  const vars = (campaign: CampaignView) => ({
    org: campaign.organization.name,
    name: campaign.name,
  });

  const approve = (
    campaign: CampaignView,
    boost: boolean,
    exclude?: string[]
  ) =>
    settle(
      campaign,
      boost
        ? decisions.boost(campaign.id, exclude)
        : decisions.approve(campaign.id, exclude),
      boost
        ? t(
            'campaign_boosted_toast',
            'Boosted · {{org}} {{name}}',
            vars(campaign)
          )
        : t(
            'campaign_approved_toast',
            'Approved · {{org}} {{name}}',
            vars(campaign)
          )
    );

  const act = (action: PanelAction) => {
    if (busy) {
      return;
    }
    if (selectedItem) {
      return actAd(selectedItem, action);
    }
    if (selectedDraft) {
      return actDraft(selectedDraft, action);
    }
    if (!selected) {
      return;
    }
    if (action === 'approve' || action === 'boost') {
      return approve(selected, action === 'boost');
    }
    modalOpen.current = true;
    const onClose = () => {
      modalOpen.current = false;
    };
    if (action === 'pass') {
      modals.openModal({
        title: t('campaign_pass_title', 'Why are you passing?'),
        withCloseButton: true,
        onClose,
        children: (close) => (
          <PassReasons
            onUndo={close}
            onPick={(reason) => {
              close();
              settle(
                selected,
                decisions.pass(selected.id, reason),
                t(
                  'campaign_passed_toast',
                  'Passed · {{org}} {{name}}',
                  vars(selected)
                )
              );
            }}
          />
        ),
      });
      return;
    }
    modals.openModal({
      title: t('campaign_rework_title', 'What should be changed?'),
      withCloseButton: true,
      onClose,
      children: (close) => (
        <ReworkForm
          onCancel={close}
          onSend={(note) => {
            close();
            settle(
              selected,
              decisions.rework(selected.id, note),
              t(
                'campaign_rework_toast',
                'Sent for rework · {{org}} {{name}}',
                vars(selected)
              )
            );
          }}
        />
      ),
    });
  };

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      const action = keyActions[event.key];
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        event.repeat ||
        !action ||
        !decidable ||
        busy ||
        modalOpen.current ||
        isTyping(event.target)
      ) {
        return;
      }
      // C6-3: an arrow the ad item or the draft hides is left to the page
      if (
        selectedItem
          ? !adGesture(selectedItem, action)
          : selectedDraft
          ? !draftGesture(action)
          : !selected
      ) {
        return;
      }
      event.preventDefault();
      act(action);
    },
    [
      decidable,
      busy,
      selected,
      selectedItem,
      selectedDraft,
      rows,
      adRows,
      draftRows,
    ]
  );

  // Held to the viewport, so the list scrolls inside and the decision buttons
  // stay on screen: what is left under where it starts (a banner above it
  // pushes it down), less the 12px padding of the page
  const root = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const fit = () => {
      if (root.current) {
        const top = root.current.getBoundingClientRect().top + window.scrollY;
        setHeight(window.innerHeight - top - 12);
      }
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onKeyDown]);

  return (
    // before it is measured: the viewport less the page padding (2 × 12px),
    // the 80px top bar and its 1px gap
    <div
      ref={root}
      style={height ? { height } : undefined}
      className="flex flex-1 h-[calc(100dvh-105px)] min-h-[480px] gap-[1px] bg-newBgColor"
    >
      <ApprovalsRail
        tab={tab}
        onTab={changeTab}
        counts={railCounts}
        organizations={organizations || []}
        unchecked={unchecked}
        onToggle={toggleOrganization}
      />
      <section className="flex-1 min-w-0 bg-newBgColorInner p-[20px] flex flex-col gap-[16px] overflow-y-auto">
        <div className="flex items-center justify-between text-newTextColor">
          <h2 className="text-[20px] font-semibold">
            {labels[tab]} ({order.length})
          </h2>
          {decidable && (
            <span className="text-[12px] text-textItemBlur">
              {t(
                'campaign_arrow_hint',
                'Arrow keys decide the selected campaign'
              )}
            </span>
          )}
        </div>
        {!!waiting.length && (
          <WorkerBanner campaigns={waiting} onCheck={() => checkWorker()} />
        )}
        {order.length ? (
          <CampaignTable
            rows={rows}
            adRows={adRows}
            draftRows={draftRows}
            status={tab}
            selectedId={selected?.id || selectedItem?.key || selectedDraft?.id}
            onSelect={setSelectedId}
          />
        ) : (
          <span className="text-[14px] text-textItemBlur">
            {t('campaign_none_here', 'No campaigns here.')}
          </span>
        )}
      </section>
      {!!selected && (
        <CampaignPanel
          campaign={selected}
          busy={busy}
          decidable={decidable}
          onAction={act}
          onApproveWithout={(ids) => approve(selected, false, ids)}
          onReconnect={() => router.push('/launches')}
        />
      )}
      {!!selectedItem && (
        <AdPanel
          item={selectedItem}
          busy={busy}
          onAction={act}
          onDetails={() => router.push(adHref(selectedItem))}
        />
      )}
      {!!selectedDraft && (
        <DraftPanel
          item={selectedDraft}
          busy={busy}
          onAction={act}
          onDetails={() => window.open(draftHref(selectedDraft), '_blank')}
        />
      )}
    </div>
  );
};
