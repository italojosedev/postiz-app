'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AdApprovalItem,
  AdApprovalKind,
  AdApprovalRefusal,
  CampaignChange,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import {
  ChangesBox,
  LimitLine,
  Stat,
} from '@gitroom/frontend/components/approvals/campaign.card';
import {
  limitNote,
  Translate,
} from '@gitroom/frontend/components/approvals/campaign.format';
import { formatAdMoney } from '@gitroom/frontend/components/ads/ads.format';
import { AdAssetThumb } from '@gitroom/frontend/components/ads/ads.asset.thumb';
import {
  PlatformIcons,
  useObjectiveLabels,
} from '@gitroom/frontend/components/ads/list/ads.table';
import { usePlatformList } from '@gitroom/frontend/components/ads/detail/telemetry.tab';
import type { PanelAction } from '@gitroom/frontend/components/approvals/desktop/campaign.panel';

// The Ads items of the Approvals queue (C6): the kind label, the row of the
// desktop table, the body of the desktop panel, the card of the mobile deck,
// the confirm before a pass and the outcome of each decision

export type AdGesture = 'pass' | 'rework' | 'approve';

// C6-3: the gestures each kind offers; the others are hidden and do nothing
export const adGestures: Record<AdApprovalKind, AdGesture[]> = {
  CAMPAIGN: ['pass', 'approve'],
  PROPOSAL: ['pass', 'rework', 'approve'],
  CHANGES: ['pass', 'approve'],
};

// The gesture of an action on this item; undefined when its kind hides it
export const adGesture = (item: AdApprovalItem, action: PanelAction) =>
  adGestures[item.kind].find((gesture) => gesture === action);

// Where "Open in Ads" goes
export const adHref = ({ kind, id }: AdApprovalItem) =>
  kind === 'PROPOSAL' ? `/ads/${id}/proposal` : `/ads/${id}`;

export const adKindLabel = (t: Translate, item: AdApprovalItem) =>
  ({
    CAMPAIGN: t('approvals_ad_kind_campaign', 'Ad campaign'),
    PROPOSAL: t('ads_proposal_chip', 'V{{next}} proposal', {
      next: item.version,
    }),
    CHANGES: t('approvals_ad_kind_changes', 'Ad changes'),
  }[item.kind]);

const adMoney = (item: AdApprovalItem, cents: number) =>
  formatAdMoney(cents, item.currency);

// The budget in money, the copies and assets as counts
const adChangeRows = (t: Translate, item: AdApprovalItem): CampaignChange[] =>
  item.changes.map(({ key, from, to }) =>
    key === 'budget'
      ? {
          label: t('ads_summary_daily', 'Daily budget'),
          from: adMoney(item, from),
          to: adMoney(item, to),
        }
      : {
          label:
            key === 'copies'
              ? t('ads_copies', 'Copies')
              : t('ads_assets', 'Assets'),
          from: String(from),
          to: String(to),
        }
  );

// A changes item can wait with no row (only a disabled pending line): then
// there is no box
export const AdChanges: FC<{ item: AdApprovalItem }> = ({ item }) => {
  const t = useT();
  const rows = adChangeRows(t, item);
  if (!rows.length) {
    return null;
  }
  return (
    <ChangesBox
      title={
        item.kind === 'PROPOSAL'
          ? t('approvals_ad_changed_from', 'Changed from V{{n}}', {
              n: item.version - 1,
            })
          : t('ads_changes_waiting', 'Changes waiting for approval')
      }
      rows={rows}
    />
  );
};

const KindChip: FC<{ item: AdApprovalItem }> = ({ item }) => {
  const t = useT();
  return (
    <span className="shrink-0 px-[6px] rounded-[4px] bg-[#ffac30]/15 border border-[#ffac30] text-[#ffac30] text-[11px]">
      {adKindLabel(t, item)}
    </span>
  );
};

// The four cells of the desktop table row, in its Campaign, Budget, Render
// and Channels columns
export const AdRowCells: FC<{ item: AdApprovalItem }> = ({ item }) => {
  const t = useT();
  const platformList = usePlatformList();
  return (
    <>
      <span className="flex items-center gap-[12px] min-w-0">
        <span className="w-[56px] h-[56px] shrink-0 rounded-[8px] bg-newColColor overflow-hidden">
          {!!item.image && <AdAssetThumb asset={item.image} alt={item.name} />}
        </span>
        <span className="min-w-0 flex flex-col">
          <span className="flex items-center gap-[8px]">
            <b className="text-[15px] font-semibold truncate">{item.name}</b>
            <KindChip item={item} />
          </span>
          <small className="text-[12px] text-textItemBlur truncate">
            {item.organization.name} · {platformList(item.platforms)}
          </small>
        </span>
      </span>
      <span className="flex flex-col">
        <b className="text-[16px] font-semibold">
          {adMoney(item, item.dailyBudgetCents)}
        </b>
        <LimitLine remaining={item.remainingCents} currency={item.currency} />
      </span>
      <span className="text-[16px] font-semibold">{t('ads_none', '—')}</span>
      <PlatformIcons platforms={item.platforms} />
    </>
  );
};

// The image with the organization and kind chips, and the change rows over it
const AdCover: FC<{ item: AdApprovalItem; className: string }> = ({
  item,
  className,
}) => {
  const t = useT();
  return (
    <div className={`relative bg-newColColor ${className}`}>
      {!!item.image && (
        <span className="absolute inset-0">
          <AdAssetThumb asset={item.image} alt={item.name} />
        </span>
      )}
      <span className="absolute top-3 left-3 h-[26px] px-[10px] rounded-full bg-black/60 text-white text-[12px] font-semibold flex items-center">
        {item.organization.name}
      </span>
      <span className="absolute top-3 right-3 h-[26px] px-[10px] rounded-full bg-black/60 text-white text-[12px] flex items-center">
        {adKindLabel(t, item)}
      </span>
      <AdChanges item={item} />
    </div>
  );
};

// The desktop panel of an ad item, above its decision buttons
export const AdPanelBody: FC<{
  item: AdApprovalItem;
  onDetails: () => void;
}> = ({ item, onDetails }) => {
  const t = useT();
  const platformList = usePlatformList();
  const objectives = useObjectiveLabels();
  const changed = !!item.changes.length;

  return (
    <>
      <AdCover
        item={item}
        className={`shrink-0 ${changed ? 'h-[290px]' : 'h-[190px]'}`}
      />
      <div className="p-[20px] flex flex-col gap-[14px]">
        <div className="flex items-start justify-between gap-[12px]">
          <div className="min-w-0">
            <h2 className="text-[20px] font-semibold">{item.name}</h2>
            <span className="text-[13px] text-textItemBlur">
              {[
                platformList(item.platforms),
                item.objective ? objectives[item.objective] : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <button
            type="button"
            onClick={onDetails}
            className="shrink-0 text-[13px] font-semibold underline"
          >
            {t('approvals_ad_open_in_ads', 'Open in Ads')}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-[10px]">
          <Stat
            label={t('ads_summary_daily', 'Daily budget')}
            note={limitNote(t, item.remainingCents, item.currency)}
          >
            {adMoney(item, item.dailyBudgetCents)}
          </Stat>
          <Stat
            label={t('ads_variants', 'Variants')}
            note={t(
              'approvals_ad_variants_note',
              '{{copies}} copies × {{assets}} assets',
              { copies: item.copies, assets: item.assets }
            )}
          >
            {item.copies * item.assets}
          </Stat>
        </div>
        {!!item.copy && (
          <div className="flex flex-col gap-[4px]">
            <small className="text-[13px] text-textItemBlur">
              {t('campaign_copy', 'Copy')}
            </small>
            <p className="text-[15px] leading-[1.5] whitespace-pre-wrap">
              {item.copy}
            </p>
          </div>
        )}
      </div>
    </>
  );
};

// The card of an ad item in the mobile deck, in the layout of CampaignCard
export const AdCard: FC<{ item: AdApprovalItem; onDetails: () => void }> = ({
  item,
  onDetails,
}) => {
  const t = useT();
  const platformList = usePlatformList();
  return (
    <article className="w-full h-full flex flex-col bg-newBgColorInner border border-newTableBorder rounded-[20px] overflow-hidden text-newTextColor">
      <AdCover item={item} className="flex-1 min-h-[200px]" />
      <div className="p-4 flex flex-col gap-[14px]">
        <div className="min-w-0">
          <h2 className="text-[18px] font-semibold truncate">{item.name}</h2>
          <span className="text-[13px] text-textItemBlur">
            {platformList(item.platforms)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-[10px]">
          <div className="bg-newTableHeader border border-newTableBorder rounded-[12px] px-3 py-[10px]">
            <small className="block text-[12px] text-textItemBlur">
              {t('ads_summary_daily', 'Daily budget')}
            </small>
            <b className="block text-[26px] leading-[32px] font-semibold">
              {adMoney(item, item.dailyBudgetCents)}
            </b>
            <LimitLine
              remaining={item.remainingCents}
              currency={item.currency}
            />
          </div>
          <Stat
            label={t('ads_variants', 'Variants')}
            note={t(
              'approvals_ad_variants_note',
              '{{copies}} copies × {{assets}} assets',
              { copies: item.copies, assets: item.assets }
            )}
          >
            {item.copies * item.assets}
          </Stat>
        </div>
        {!!item.copy && (
          <p className="text-[15px] leading-[1.5] overflow-hidden [display:-webkit-box] [-webkit-line-clamp:4] [-webkit-box-orient:vertical]">
            {item.copy}
          </p>
        )}
        <div className="flex justify-end text-[13px]">
          <button
            type="button"
            className="text-newTextColor font-semibold underline"
            onClick={onDetails}
          >
            {t('campaign_details', 'Details')}
          </button>
        </div>
      </div>
    </article>
  );
};

// C6-7: the confirm before a pass, with the copy the Ads screens show
export const adPassCopy = (t: Translate, item: AdApprovalItem) =>
  ({
    CAMPAIGN: {
      title: t('ads_back_to_draft', 'Back to draft'),
      text: t(
        'approvals_ad_confirm_back_to_draft',
        'Send {{name}} back to draft? It leaves Approvals until it is sent again.',
        { name: item.name }
      ),
      yes: t('ads_back_to_draft', 'Back to draft'),
    },
    PROPOSAL: {
      title: t(
        'ads_proposal_discard_title',
        'Discard the V{{next}} proposal?',
        {
          next: item.version,
        }
      ),
      text: t(
        'ads_proposal_discard_confirm',
        'What the agent wrote for V{{next}} is discarded. V{{v}} stays off; turn it back on from the campaign page.',
        { v: item.version - 1, next: item.version }
      ),
      yes: t('ads_proposal_discard_yes', 'Yes, discard it'),
    },
    CHANGES: {
      title: t('ads_discard_changes', 'Discard changes'),
      text: t(
        'approvals_ad_confirm_discard_changes',
        'Discard the changes waiting for approval? What is running stays as it is.'
      ),
      yes: t('ads_discard_changes', 'Discard changes'),
    },
  }[item.kind]);

// The content is rendered inside the desktop modal, whose title is
// adPassCopy().title
export const AdPassConfirm: FC<{
  item: AdApprovalItem;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ item, onConfirm, onCancel }) => {
  const t = useT();
  const copy = adPassCopy(t, item);
  return (
    <div className="flex flex-col gap-[12px] text-newTextColor">
      <p className="text-[14px] leading-[1.5] text-textItemBlur">{copy.text}</p>
      <button
        type="button"
        onClick={onConfirm}
        className="h-[44px] rounded-[8px] bg-[#f97066] text-white text-[15px] font-[600]"
      >
        {copy.yes}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="h-[44px] text-[14px] font-[600]"
      >
        {t('ads_proposal_cancel_no', 'No, keep it')}
      </button>
    </div>
  );
};

// C6-6: what a decision on an ad item says. Refusals reuse the Ads copy
export const useAdOutcome = () => {
  const t = useT();
  const vars = (item: AdApprovalItem) => ({
    org: item.organization.name,
    name: item.name,
    next: item.version,
  });

  const decided = (
    item: AdApprovalItem,
    gesture: AdGesture
  ): { title: string; body?: string } => {
    if (gesture === 'rework') {
      return {
        title: t(
          'campaign_rework_toast',
          'Sent for rework · {{org}} {{name}}',
          vars(item)
        ),
        body: t(
          'approvals_ad_rework_body',
          'The agent is rewriting V{{next}} from your note.',
          vars(item)
        ),
      };
    }
    const titles = {
      approve: {
        CAMPAIGN: t(
          'campaign_approved_toast',
          'Approved · {{org}} {{name}}',
          vars(item)
        ),
        PROPOSAL: t(
          'approvals_ad_v2_approved_toast',
          'V{{next}} approved · {{org}} {{name}}',
          vars(item)
        ),
        CHANGES: t(
          'approvals_ad_changes_approved_toast',
          'Changes approved · {{org}} {{name}}',
          vars(item)
        ),
      },
      pass: {
        CAMPAIGN: t(
          'approvals_ad_back_to_draft_toast',
          'Back to draft · {{org}} {{name}}',
          vars(item)
        ),
        PROPOSAL: t(
          'approvals_ad_v2_discarded_toast',
          'V{{next}} discarded · {{org}} {{name}}',
          vars(item)
        ),
        CHANGES: t(
          'approvals_ad_changes_discarded_toast',
          'Changes discarded · {{org}} {{name}}',
          vars(item)
        ),
      },
    };
    return { title: titles[gesture][item.kind] };
  };

  // A 409 is a decision made elsewhere once the item left the list; still
  // listed, it changed since it was opened
  const conflict = (listed: boolean) =>
    listed
      ? t(
          'approvals_ad_changed',
          'This changed since you opened it. Check it again.'
        )
      : t('campaign_already_decided', 'This campaign was already decided.');

  // A refused V2 that left the list was approved, and only its start refused
  const notStarted = (item: AdApprovalItem) =>
    t(
      'approvals_ad_v2_not_started',
      'V{{next}} is approved but did not start. Open it in Ads to start it.',
      vars(item)
    );

  const refused = (item: AdApprovalItem, refusal: AdApprovalRefusal) => {
    if ('checks' in refusal) {
      const count = refusal.checks.filter(
        ({ ok, blocking }) => !ok && blocking
      ).length;
      return count === 1
        ? t(
            'approvals_ad_checks_toast_one',
            '1 thing to fix before it goes out.'
          )
        : count
        ? t(
            'approvals_ad_checks_toast',
            '{{count}} things to fix before it goes out.',
            { count }
          )
        : t('ads_checks_failed', 'This campaign cannot go out yet.');
    }
    if (refusal.reason === 'OVER_LIMIT') {
      return t(
        'ads_over_limit',
        'This budget does not fit the spending limit. The most that fits is {{max}} a day.',
        { max: adMoney(item, refusal.maxDailyCents ?? 0) }
      );
    }
    if (refusal.reason === 'NO_ACCOUNT') {
      return t('ads_no_account', 'Connect an ad account first');
    }
    return t(
      'ads_sync_unavailable',
      'Could not start now, try again in a minute.'
    );
  };

  return { decided, refused, conflict, notStarted };
};
