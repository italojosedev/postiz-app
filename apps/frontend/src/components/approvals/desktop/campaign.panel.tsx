'use client';

import { FC } from 'react';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AdApprovalItem,
  CampaignView,
  DraftApprovalItem,
  useProviderNames,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import {
  CampaignChanges,
  Stat,
} from '@gitroom/frontend/components/approvals/campaign.card';
import {
  formatMoney,
  formatRender,
  limitNote,
  providerLabel,
  whatGetsMade,
} from '@gitroom/frontend/components/approvals/campaign.format';
import {
  AdPanelBody,
  adGestures,
} from '@gitroom/frontend/components/approvals/ad.approval';
import {
  DraftPanelBody,
  draftGestures,
} from '@gitroom/frontend/components/approvals/draft.approval';

export type PanelAction = 'pass' | 'rework' | 'boost' | 'approve';

const allActions: PanelAction[] = ['pass', 'rework', 'boost', 'approve'];

// The decision buttons under a panel; an action not offered is absent
const DecisionButtons: FC<{
  offered: PanelAction[];
  busy: boolean;
  onAction: (action: PanelAction) => void;
}> = ({ offered, busy, onAction }) => {
  const t = useT();
  const actions: {
    action: PanelAction;
    label: string;
    arrow: string;
    className: string;
  }[] = [
    {
      action: 'pass',
      label: t('campaign_pass', 'Pass'),
      arrow: '←',
      className: 'border-[#f97066] text-[#f97066]',
    },
    {
      action: 'rework',
      label: t('campaign_rework', 'Rework'),
      arrow: '↓',
      className: 'border-[#ffac30] text-[#ffac30]',
    },
    {
      action: 'boost',
      label: t('campaign_boost', 'Boost ×2'),
      arrow: '↑',
      className: 'border-newTableTextFocused text-newTableTextFocused',
    },
    {
      action: 'approve',
      label: t('campaign_approve', 'Approve'),
      arrow: '→',
      className: 'border-[#32d583] bg-[#32d583] text-black',
    },
  ];

  return (
    <div className="border-t border-newTableBorder p-[20px] flex gap-[8px]">
      {actions
        .filter((item) => offered.includes(item.action))
        .map((item) => (
          <button
            key={item.action}
            type="button"
            disabled={busy}
            onClick={() => onAction(item.action)}
            className={`flex-1 h-[52px] rounded-[8px] border text-[13px] font-semibold flex flex-col items-center justify-center leading-tight disabled:opacity-60 ${item.className}`}
          >
            {item.label}
            <small className="text-[10px]">{item.arrow}</small>
          </button>
        ))}
    </div>
  );
};

const FailureBox: FC<{
  campaign: CampaignView;
  label: (integrationId: string) => string;
}> = ({ campaign, label }) => {
  const t = useT();
  const problems = {
    DISCONNECTED: t('campaign_problem_disconnected', 'Channel disconnected'),
    INVALID_POST: t('campaign_problem_invalid', 'Post is not valid'),
    HELD_BACK: t('campaign_problem_held_back', 'Held back'),
  };
  return (
    <div className="rounded-[12px] border border-[#f97066] bg-[#f97066]/10 p-[14px] flex flex-col gap-[12px]">
      <div className="flex gap-[10px]">
        <span className="mt-[1px] w-[16px] h-[16px] shrink-0 rounded-full border border-[#f97066] text-[#f97066] flex items-center justify-center text-[10px] font-bold">
          !
        </span>
        <div className="flex flex-col gap-[2px] text-[13px]">
          <b className="text-[14px]">
            {t('campaign_could_not_approve', 'Could not approve this campaign')}
          </b>
          <span className="text-textItemBlur">
            {t(
              'campaign_failed_desktop',
              'You approved it at {{time}}, but nothing was scheduled and no budget was spent.',
              { time: dayjs(campaign.decidedAt).format('h:mm A') }
            )}
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-[6px] text-[13px]">
        {campaign.failure?.channels.map((channel) => (
          <div
            key={channel.integrationId}
            className="flex items-center justify-between gap-[8px]"
          >
            <span className="flex items-center gap-[8px]">
              <span className="w-[14px] h-[14px] rounded-full border border-current text-[#f97066] flex items-center justify-center text-[9px] leading-none">
                {channel.problem === 'HELD_BACK' ? '−' : '×'}
              </span>
              {label(channel.integrationId)}
            </span>
            <span className="text-textItemBlur">
              {problems[channel.problem]}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const CampaignPanel: FC<{
  campaign: CampaignView;
  busy: boolean;
  decidable: boolean;
  onAction: (action: PanelAction) => void;
  onApproveWithout: (excludeIntegrationIds: string[]) => void;
  onReconnect: () => void;
}> = ({
  campaign,
  busy,
  decidable,
  onAction,
  onApproveWithout,
  onReconnect,
}) => {
  const t = useT();
  const { data: providerNames } = useProviderNames();
  const label = (integrationId: string) => {
    const identifier = campaign.channels.find(
      (channel) => channel.integrationId === integrationId
    )?.providerIdentifier;
    return providerLabel(t, providerNames || {}, identifier ?? '');
  };
  const failed = campaign.status === 'FAILED' && !!campaign.failure;
  const blocked =
    campaign.failure?.channels.filter(
      (channel) =>
        channel.problem === 'DISCONNECTED' || channel.problem === 'INVALID_POST'
    ) || [];
  const disconnected = campaign.failure?.channels.find(
    (channel) => channel.problem === 'DISCONNECTED'
  );

  return (
    <aside className="w-[420px] shrink-0 bg-newBgColorInner flex flex-col text-newTextColor min-h-0">
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
        <div
          className={`relative shrink-0 bg-newColColor ${
            campaign.version > 1 ? 'h-[290px]' : 'h-[190px]'
          }`}
        >
          {!!campaign.imageUrl && (
            <img
              src={campaign.imageUrl}
              alt={campaign.name}
              className="absolute inset-0 w-full h-full object-cover"
            />
          )}
          <span className="absolute top-3 left-3 h-[26px] px-[10px] rounded-full bg-black/60 text-white text-[12px] font-semibold flex items-center">
            {campaign.organization.name}
          </span>
          {campaign.version > 1 && (
            <span className="absolute top-3 right-3 h-[26px] px-[10px] rounded-full bg-black/60 text-white text-[12px] flex items-center">
              {t('campaign_version', 'Version {{n}}', { n: campaign.version })}
            </span>
          )}
          {campaign.version > 1 && <CampaignChanges campaign={campaign} />}
        </div>
        <div className="p-[20px] flex flex-col gap-[14px]">
          <div>
            <h2 className="text-[20px] font-semibold">{campaign.name}</h2>
            <span className="text-[13px] text-textItemBlur">
              {dayjs(campaign.publishDate).format('ddd, MMM D · h:mm A')} ·{' '}
              {whatGetsMade(t, campaign)}
            </span>
          </div>
          {campaign.renderWaiting && (
            <div className="rounded-[12px] border border-[#ffac30] bg-[#ffac30]/10 p-[14px] text-[13px]">
              <b className="block text-[14px]">
                {t('campaign_render_waiting', 'Render waiting')}
              </b>
              <span className="text-textItemBlur">
                {t(
                  'campaign_worker_footnote',
                  'The posts that need the video will not go out until it is rendered.'
                )}
              </span>
            </div>
          )}
          {failed && <FailureBox campaign={campaign} label={label} />}
          <div className="grid grid-cols-2 gap-[10px]">
            <Stat
              label={t('campaign_budget', 'Meta Ads budget')}
              note={limitNote(t, campaign.remainingCents, campaign.currency)}
            >
              {formatMoney(campaign.budgetCents)}
            </Stat>
            <Stat label={t('campaign_render_time', 'Local render time')}>
              {formatRender(t, campaign.renderMinutes)}
            </Stat>
          </div>
          <div className="flex flex-col gap-[4px]">
            <small className="text-[13px] text-textItemBlur">
              {t('campaign_copy', 'Copy')}
            </small>
            <p className="text-[15px] leading-[1.5] whitespace-pre-wrap">
              {campaign.copy}
            </p>
          </div>
          {!!campaign.imagePrompt && (
            <div className="flex flex-col gap-[4px]">
              <small className="text-[13px] text-textItemBlur">
                {t('campaign_image_prompt', 'Image prompt')}
              </small>
              <p className="font-mono text-[12px] leading-[1.6] text-textItemBlur">
                {campaign.imagePrompt}
              </p>
            </div>
          )}
        </div>
      </div>
      {failed ? (
        <div className="border-t border-newTableBorder p-[20px] flex flex-col gap-[8px]">
          <button
            type="button"
            disabled={busy}
            onClick={() => onAction('approve')}
            className="h-[44px] rounded-[8px] bg-btnPrimary text-white text-[14px] font-semibold disabled:opacity-60"
          >
            {t('campaign_try_again', 'Try again')}
          </button>
          <div className="flex gap-[8px]">
            {!!blocked.length && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onApproveWithout(
                    blocked.map((channel) => channel.integrationId)
                  )
                }
                className="flex-1 h-[44px] rounded-[8px] bg-btnSimple text-[14px] font-semibold disabled:opacity-60"
              >
                {t('campaign_approve_without', 'Approve without {{channel}}', {
                  channel: label(blocked[0].integrationId),
                })}
              </button>
            )}
            {!!disconnected && (
              <button
                type="button"
                onClick={onReconnect}
                className="flex-1 h-[44px] rounded-[8px] border border-newTableBorder text-[14px] font-semibold"
              >
                {t('campaign_reconnect', 'Reconnect {{channel}}', {
                  channel: label(disconnected.integrationId),
                })}
              </button>
            )}
          </div>
        </div>
      ) : (
        decidable && (
          <DecisionButtons
            offered={allActions}
            busy={busy}
            onAction={onAction}
          />
        )
      )}
    </aside>
  );
};

// C6-3: an ad item offers only the gestures of its kind
export const AdPanel: FC<{
  item: AdApprovalItem;
  busy: boolean;
  onAction: (action: PanelAction) => void;
  onDetails: () => void;
}> = ({ item, busy, onAction, onDetails }) => (
  <aside className="w-[420px] shrink-0 bg-newBgColorInner flex flex-col text-newTextColor min-h-0">
    <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
      <AdPanelBody item={item} onDetails={onDetails} />
    </div>
    <DecisionButtons
      offered={adGestures[item.kind]}
      busy={busy}
      onAction={onAction}
    />
  </aside>
);

// A draft post offers approve and pass
export const DraftPanel: FC<{
  item: DraftApprovalItem;
  busy: boolean;
  onAction: (action: PanelAction) => void;
  onDetails: () => void;
}> = ({ item, busy, onAction, onDetails }) => (
  <aside className="w-[420px] shrink-0 bg-newBgColorInner flex flex-col text-newTextColor min-h-0">
    <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
      <DraftPanelBody item={item} onDetails={onDetails} />
    </div>
    <DecisionButtons offered={draftGestures} busy={busy} onAction={onAction} />
  </aside>
);
