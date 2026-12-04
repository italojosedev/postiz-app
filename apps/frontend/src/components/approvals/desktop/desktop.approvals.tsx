'use client';

import { FC, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import {
  CampaignDecisionResult,
  CampaignStatus,
  CampaignView,
  useApprovalOrganizations,
  useCampaignCounts,
  useCampaignDecision,
  useCampaigns,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import {
  ApprovalsRail,
  useTabLabels,
} from '@gitroom/frontend/components/approvals/desktop/approvals.rail';
import { CampaignTable } from '@gitroom/frontend/components/approvals/desktop/campaign.table';
import {
  CampaignPanel,
  PanelAction,
} from '@gitroom/frontend/components/approvals/desktop/campaign.panel';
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

const isTyping = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  return (
    !!element &&
    (['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName) ||
      element.isContentEditable)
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
  const { data: counts } = useCampaignCounts(orgIds);
  const { data } = useCampaigns([tab], orgIds);

  const rows = useMemo(() => {
    const list = (data || []).map((c) => failed[c.id] || c);
    if (tab !== 'AWAITING') {
      return list;
    }
    return [
      ...list,
      ...Object.values(failed).filter((c) => !list.some((r) => r.id === c.id)),
    ];
  }, [data, failed, tab]);
  const selected = rows.find((c) => c.id === selectedId) || rows[0];
  const decidable = decidableTabs.includes(tab);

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
    const index = rows.findIndex((c) => c.id === campaign.id);
    const next = rows[index + 1] || rows[index - 1];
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
          setSelectedId(next?.id);
          toaster.show(message, 'success');
        }
      } else if ((result as { status: number }).status === 409) {
        dropFailed();
        setSelectedId(next?.id);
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
      t('campaign_approved_toast', 'Approved · {{org}} {{name}}', vars(campaign))
    );

  const act = (action: PanelAction) => {
    if (!selected || busy) {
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
                t('campaign_passed_toast', 'Passed · {{org}} {{name}}', vars(selected))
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
        !action ||
        !decidable ||
        busy ||
        modalOpen.current ||
        isTyping(event.target)
      ) {
        return;
      }
      if (!selected) {
        return;
      }
      event.preventDefault();
      act(action);
    },
    [decidable, busy, selected, rows]
  );

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onKeyDown]);

  return (
    <div className="flex flex-1 min-h-0 gap-[1px] bg-newBgColor">
      <ApprovalsRail
        tab={tab}
        onTab={changeTab}
        counts={counts}
        organizations={organizations || []}
        unchecked={unchecked}
        onToggle={toggleOrganization}
      />
      <section className="flex-1 min-w-0 bg-newBgColorInner p-[20px] flex flex-col gap-[16px] overflow-y-auto">
        <div className="flex items-center justify-between text-newTextColor">
          <h2 className="text-[20px] font-semibold">
            {labels[tab]} ({rows.length})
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
        {/* Slot for the banners of the Failed tab */}
        {rows.length ? (
          <CampaignTable
            rows={rows}
            status={tab}
            selectedId={selected?.id}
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
    </div>
  );
};
