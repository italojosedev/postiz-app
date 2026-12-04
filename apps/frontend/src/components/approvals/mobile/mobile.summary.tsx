'use client';

import { FC } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  CampaignStatus,
  CampaignView,
  useCampaignSummary,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import {
  formatMoney,
  formatRender,
} from '@gitroom/frontend/components/approvals/campaign.format';
import { passReasonLabel } from '@gitroom/frontend/components/approvals/mobile/pass.sheet';
import { CheckmarkIcon } from '@gitroom/frontend/components/ui/icons';

// The classes are written in full so Tailwind finds them
const pills: Partial<Record<CampaignStatus, string>> = {
  APPROVED: 'bg-[#32d583]/15 text-[#32d583]',
  BOOSTED: 'bg-newTableTextFocused/15 text-newTableTextFocused',
  REWORKING: 'bg-[#ffac30]/15 text-[#ffac30]',
  PASSED: 'bg-[#f97066]/15 text-[#f97066]',
};

export const MobileSummary: FC<{ orgIds: string[] | null }> = ({ orgIds }) => {
  const t = useT();
  const router = useRouter();
  const { data } = useCampaignSummary(orgIds);
  const rows = (data || []).filter((c) => !!pills[c.status]);

  const labels: Partial<Record<CampaignStatus, string>> = {
    APPROVED: t('campaign_status_approved', 'Approved'),
    BOOSTED: t('campaign_status_boosted', 'Boosted'),
    REWORKING: t('campaign_status_reworked', 'Reworked'),
    PASSED: t('campaign_status_passed', 'Passed'),
  };

  const detail = (c: CampaignView) => {
    if (c.status === 'REWORKING') {
      return t(
        'campaign_version_preparing',
        '{{org}} · version {{n}} is being prepared',
        { org: c.organization.name, n: c.version + 1 }
      );
    }
    if (c.status === 'PASSED') {
      return `${c.organization.name} · ${
        c.passReason ? passReasonLabel(t, c.passReason) : ''
      }`;
    }
    // The boost doubles the budget, derived from the status
    const budget = c.status === 'BOOSTED' ? c.budgetCents * 2 : c.budgetCents;
    return `${c.organization.name} · ${formatMoney(budget)} · ${formatRender(
      t,
      c.renderMinutes
    )}`;
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-[20px] overflow-y-auto text-newTextColor">
      <div className="flex flex-col items-center gap-[8px] pt-[12px] text-center">
        <span className="w-[72px] h-[72px] rounded-full bg-[#32d583]/15 text-[#32d583] flex items-center justify-center">
          <CheckmarkIcon width={32} height={24} />
        </span>
        <h2 className="text-[24px] font-semibold">
          {t('campaign_all_caught_up', 'All caught up')}
        </h2>
        <p className="text-[15px] text-textItemBlur">
          {t(
            'campaign_none_waiting',
            'No campaigns are waiting for you.'
          )}
        </p>
      </div>
      <div className="grid grid-cols-4 gap-[8px]">
        {(Object.keys(labels) as CampaignStatus[]).map((status) => (
          <div
            key={status}
            data-testid={`campaign-counter-${labels[status]}`}
            className="rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[10px] py-[10px] text-[12px] text-textItemBlur"
          >
            {labels[status]}
            <b className="block text-[26px] leading-[32px] font-semibold text-newTextColor">
              {rows.filter((c) => c.status === status).length}
            </b>
          </div>
        ))}
      </div>
      {!!rows.length && (
        <div className="flex flex-col">
          <small className="text-[13px] text-textItemBlur mb-[4px]">
            {t('campaign_decided_today', 'Decided today')}
          </small>
          {rows.map((c) => (
            <div
              key={c.id}
              className="flex items-center justify-between gap-[8px] py-[12px] border-b border-newTableBorder last:border-b-0"
            >
              <div className="min-w-0">
                <b className="block text-[16px] font-semibold">{c.name}</b>
                <small className="block text-[13px] text-textItemBlur">
                  {detail(c)}
                </small>
              </div>
              <span
                className={`shrink-0 h-[24px] px-[10px] rounded-full text-[12px] flex items-center ${
                  pills[c.status]
                }`}
              >
                {c.status === 'REWORKING'
                  ? t('campaign_status_reworking', 'Reworking')
                  : labels[c.status]}
              </span>
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => router.push('/launches')}
        className="mt-auto h-[48px] rounded-[8px] bg-btnSimple text-[15px] font-semibold"
      >
        {t('campaign_open_calendar', 'Open the calendar')}
      </button>
    </div>
  );
};
