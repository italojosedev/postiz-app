'use client';

import { FC, ReactNode } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import {
  AdActionResult,
  AdCampaignView,
  AdDecision,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdMoney } from '@gitroom/frontend/components/ads/ads.format';

// The pieces #6 (proposal.ready) and #9 (proposal.edit) share.

// C5-12 pills: Kept grey, Rewritten / Lowered warning, Replaced / Removed
// danger, New success
const dots = {
  grey: 'bg-textItemBlur',
  warning: 'bg-[#ffac30]',
  danger: 'bg-[#f97066]',
  success: 'bg-[#32d583]',
};

export type ChangeTone = keyof typeof dots;

export const ChangePill: FC<{ tone: ChangeTone; label: string }> = ({
  tone,
  label,
}) => (
  <span className="inline-flex h-[22px] shrink-0 items-center gap-[6px] whitespace-nowrap rounded-full bg-btnSimple px-[8px] text-[11px] font-semibold">
    <i className={clsx('block h-[6px] w-[6px] rounded-full', dots[tone])} />
    {label}
  </span>
);

// A card of the proposal: a title, its note, and an aside on the right
export const ProposalCard: FC<{
  title: string;
  note?: string;
  side?: ReactNode;
  children?: ReactNode;
}> = ({ title, note, side, children }) => (
  <section className="overflow-hidden rounded-[12px] border border-newTableBorder bg-newBgColorInner">
    <div className="flex items-start justify-between gap-[12px] px-[20px] py-[14px]">
      <div className="flex flex-col">
        <b className="text-[15px] font-semibold">{title}</b>
        {note && <span className="text-[12px] text-textItemBlur">{note}</span>}
      </div>
      {side && (
        <span className="shrink-0 text-[13px] text-textItemBlur">{side}</span>
      )}
    </div>
    {children}
  </section>
);

// The header of #6 and #9: the way back, the campaign and its pills
export const ProposalHeader: FC<{
  campaign: AdCampaignView;
  back: { href: string; label: string };
  chip: string;
  pills: ReactNode;
  note?: string;
}> = ({ campaign, back, chip, pills, note }) => (
  <div className="flex flex-col gap-[6px]">
    <Link href={back.href} className="self-start text-[13px] text-textItemBlur">
      {back.label}
    </Link>
    <div className="flex flex-wrap items-center gap-[10px]">
      <h1 className="text-[22px] font-medium">{campaign.name}</h1>
      <span className="shrink-0 rounded-[4px] bg-btnPrimary px-[6px] text-[11px] font-semibold text-white">
        {chip}
      </span>
      <span className="text-[14px] text-textItemBlur">
        {campaign.organization.name}
      </span>
      {pills}
    </div>
    {note && <span className="text-[13px] text-textItemBlur">{note}</span>}
  </div>
);

// "If you approve": what V2 starts with
export const IfYouApprove: FC<{ rows: [string, string][] }> = ({ rows }) => {
  const t = useT();
  return (
    <ProposalCard title={t('ads_proposal_if_approve', 'If you approve')}>
      <div className="flex flex-col px-[20px] pb-[8px]">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex items-center justify-between gap-[12px] border-t border-newTableBorder py-[10px] text-[13px]"
          >
            <span className="text-textItemBlur">{label}</span>
            <b className="text-end font-semibold">{value}</b>
          </div>
        ))}
      </div>
    </ProposalCard>
  );
};

// Approve and launch V2: what the answer means, as the campaign's own Approve
// and Start say it. OVER_LIMIT and NO_ACCOUNT refuse before anything changes,
// so the proposal stays; any other answer comes from Start after the switch,
// so the campaign already runs V2 and opens
export const useProposalDecision = (campaign: AdCampaignView, next: number) => {
  const t = useT();
  const router = useRouter();
  const toaster = useToaster();
  const { mutate } = useSWRConfig();
  const refresh = () =>
    mutate((key) => typeof key === 'string' && key.startsWith('ads-'));

  return async (result: AdActionResult<AdDecision>) => {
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
    const { data } = result;
    if ('reason' in data && data.reason === 'NO_ACCOUNT') {
      toaster.show(
        t('ads_no_account', 'Connect an ad account first'),
        'warning'
      );
      return;
    }
    if ('reason' in data && data.reason === 'OVER_LIMIT') {
      toaster.show(
        t(
          'ads_over_limit',
          'This budget does not fit the spending limit. The most that fits is {{max}} a day.',
          { max: formatAdMoney(data.maxDailyCents ?? 0, campaign.currency) }
        ),
        'warning'
      );
      return;
    }
    await refresh();
    if ('reason' in data) {
      // the platforms are left failed, so Start shows on the campaign
      toaster.show(
        t(
          'ads_sync_unavailable',
          'Could not start now, try again in a minute.'
        ),
        'warning'
      );
    } else if ('checks' in data) {
      toaster.show(
        t('ads_checks_failed', 'This campaign cannot go out yet.'),
        'warning'
      );
    } else {
      toaster.show(
        t(
          'ads_proposal_approved',
          'V{{next}} approved. Starting it on its platforms',
          { next }
        ),
        'success'
      );
    }
    router.push(`/ads/${campaign.id}`);
  };
};
