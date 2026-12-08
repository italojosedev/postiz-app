'use client';

import { FC, useState } from 'react';
import clsx from 'clsx';
import { useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AdFilterStatus,
  useAdAccounts,
  useAdCampaigns,
  useAdCounts,
  useAdLimits,
  useAdOrganizations,
  useAdSalesSources,
  useAdSummary,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  formatAdMoney,
  summaryRoas,
  summarySpend,
} from '@gitroom/frontend/components/ads/ads.format';
import { AdStatus } from '@gitroom/frontend/components/ads/ads.status';
import {
  adTabCount,
  adTabs,
  useAdTabLabels,
} from '@gitroom/frontend/components/ads/list/ads.rail';
import {
  alarmed,
  CampaignMadeBy,
  campaignHref,
  CampaignRoas,
  PlatformIcons,
  VersionChip,
} from '@gitroom/frontend/components/ads/list/ads.table';
import {
  LimitReachedBanner,
  LimitReachedFooter,
} from '@gitroom/frontend/components/ads/list/limit.banner';
import { ChevronDownIcon } from '@gitroom/frontend/components/ui/icons';
import {
  ConnectSteps,
  missingConnection,
} from '@gitroom/frontend/components/ads/list/connect.steps';

const OrganizationFilter: FC<{
  orgIds: string[] | null;
  onChange: (orgIds: string[] | null) => void;
}> = ({ orgIds, onChange }) => {
  const t = useT();
  const { data } = useAdOrganizations();
  const [open, setOpen] = useState(false);
  const all = t('ads_all_organizations', 'All organizations');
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

const MoreMenu: FC = () => {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        aria-label={t('ads_more', 'More')}
        onClick={() => setOpen(!open)}
        className="w-[36px] h-[36px] rounded-full bg-btnSimple text-newTextColor text-[18px] leading-none"
      >
        ⋯
      </button>
      {open && (
        <div className="absolute end-0 z-30 mt-[6px] min-w-[180px] rounded-[10px] border border-newTableBorder bg-newBgColorInner py-1 text-[13px] text-newTextColor">
          <button
            type="button"
            className="block w-full text-start px-3 py-[8px]"
            onClick={() => router.push('/ads/limits')}
          >
            {t('ads_spending_limits', 'Spending limits')}
          </button>
          <button
            type="button"
            className="block w-full text-start px-3 py-[8px]"
            onClick={() => router.push('/ads/connections')}
          >
            {t('ads_connections', 'Connections')}
          </button>
        </div>
      )}
    </div>
  );
};

export const MobileAdsList: FC = () => {
  const t = useT();
  const router = useRouter();
  const labels = useAdTabLabels();
  const [tab, setTab] = useState<AdFilterStatus>('ALL');
  const [orgIds, setOrgIds] = useState<string[] | null>(null);
  // "No campaigns yet" is about the whole account, never about the filters
  const { data: total } = useAdCounts(null, null);
  const { data: counts } = useAdCounts(orgIds, null);
  const { data: approved } = useAdCampaigns({
    status: 'APPROVED',
    orgIds,
    madeBy: null,
  });
  const { data: active } = useAdCampaigns({
    status: 'ACTIVE',
    orgIds,
    madeBy: null,
  });
  // #17 has no range picker: the phone reads the last 7 days
  const { data: summary } = useAdSummary(orgIds, '7d');
  // C2-14: the organizations at their limit, and the platforms turned off
  const { data: limits } = useAdLimits(orgIds);
  const reached = (limits || []).filter((limit) => !!limit.reached);
  const { data: off } = useAdCampaigns({
    status: 'OFF_LIMIT',
    orgIds: reached.map(({ organization }) => organization.id),
    madeBy: null,
  });
  const { data } = useAdCampaigns({
    status: tab,
    orgIds,
    madeBy: null,
    range: '7d',
  });
  const rows = data || [];
  const none = t('ads_none', '—');
  const empty = !!total && adTabCount(total, 'ALL') === 0;
  // C3-14: #10 instead of "No campaigns yet" while a connection is missing
  const { data: organizations } = useAdOrganizations();
  const { data: accounts } = useAdAccounts();
  const { data: salesSources } = useAdSalesSources();
  const selected = orgIds || (organizations || []).map(({ id }) => id);
  const steps = empty && missingConnection(selected, accounts, salesSources);
  const variants = [...(approved || []), ...(active || [])].reduce(
    (sum, c) => sum + c.variants.length,
    0
  );

  const tiles = [
    {
      label: t('ads_metrics_spend_range', 'Spend, {{range}}', {
        range: t('ads_range_short_7d', '7 days'),
      }),
      value: summarySpend(summary) ?? none,
    },
    { label: t('ads_tile_roas', 'ROAS'), value: summaryRoas(summary) ?? none },
    {
      label: t('ads_tile_purchases', 'Purchases'),
      value: summary?.purchases ?? none,
    },
    { label: t('ads_tile_variants', 'Active variants'), value: variants },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-[12px] p-[16px] text-newTextColor">
      <div className="flex items-center justify-between gap-[8px]">
        <span className="flex items-center gap-[8px]">
          <img src="/logo.svg" alt="" className="w-[28px] h-[28px]" />
          <b className="text-[18px] font-semibold">{t('ads', 'Ads')}</b>
        </span>
        <span className="flex items-center gap-[8px]">
          <OrganizationFilter orgIds={orgIds} onChange={setOrgIds} />
          <MoreMenu />
          <button
            type="button"
            aria-label={t('ads_new_campaign', 'New campaign')}
            onClick={() => router.push('/ads/new')}
            className="w-[36px] h-[36px] rounded-full bg-btnPrimary text-white text-[22px] leading-none"
          >
            +
          </button>
        </span>
      </div>
      {reached.map((limit) => (
        <LimitReachedBanner
          key={limit.organization.id}
          limit={limit}
          offCampaigns={off || []}
          onSee={() => setTab('OFF_LIMIT')}
          onRaise={() => router.push('/ads/limits')}
          mobile
        />
      ))}
      <div className="grid grid-cols-2 gap-[10px]">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[14px] py-[10px] flex flex-col gap-[2px]"
          >
            <span className="text-[12px] text-textItemBlur">{tile.label}</span>
            <b className="text-[24px] font-semibold">{tile.value}</b>
          </div>
        ))}
      </div>
      {summary?.purchases === null && (
        <span className="text-[12px] text-textItemBlur">
          {t(
            'ads_metrics_purchases_wait',
            'Purchases appear once a sales source is connected'
          )}
        </span>
      )}
      <div className="flex gap-[4px] overflow-x-auto rounded-full border border-newTableBorder bg-newBgColorInner p-[4px]">
        {adTabs.map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setTab(status)}
            className={clsx(
              'shrink-0 h-[32px] px-[14px] rounded-full text-[13px] whitespace-nowrap',
              tab === status
                ? 'bg-white text-black font-semibold'
                : 'text-textItemBlur'
            )}
          >
            {labels[status]} {adTabCount(counts, status)}
          </button>
        ))}
      </div>
      {steps ? (
        <ConnectSteps orgIds={selected} mobile />
      ) : empty ? (
        <div className="flex flex-col items-start gap-[12px] py-[16px]">
          <b className="text-[16px] font-semibold">
            {t('ads_no_campaigns', 'No campaigns yet')}
          </b>
        </div>
      ) : data && !rows.length ? (
        <span className="text-[14px] text-textItemBlur">
          {t('ads_none_here', 'No campaigns in {{tab}}.', {
            tab: labels[tab],
          })}
        </span>
      ) : (
        rows.map((campaign) => (
          <button
            key={campaign.id}
            type="button"
            onClick={() => router.push(campaignHref(campaign))}
            className={clsx(
              'rounded-[14px] border bg-newBgColorInner p-[14px] flex flex-col gap-[10px] text-start',
              alarmed(campaign) ? 'border-[#f97066]' : 'border-newTableBorder'
            )}
          >
            <span className="flex items-center justify-between gap-[8px]">
              <span className="flex items-center gap-[8px] min-w-0">
                <b className="text-[16px] font-semibold truncate">
                  {campaign.name}
                </b>
                <VersionChip version={campaign.version} />
              </span>
              <AdStatus
                status={campaign.status}
                hasPendingChanges={campaign.hasPendingChanges}
                losingMoney={!!campaign.losingMoney}
              />
            </span>
            <span className="flex items-center justify-between gap-[8px]">
              <span className="flex items-center gap-[8px] min-w-0 text-[13px] text-textItemBlur">
                <span className="truncate">{campaign.organization.name}</span>
                <CampaignMadeBy campaign={campaign} />
              </span>
              <PlatformIcons platforms={campaign.platforms} />
            </span>
            <span className="grid grid-cols-3 gap-[8px] border-t border-newTableBorder pt-[10px] text-[12px] text-textItemBlur">
              <span className="flex flex-col">
                {t('ads_daily', 'Daily')}
                <b className="text-[15px] text-newTextColor">
                  {formatAdMoney(campaign.dailyBudgetCents, campaign.currency, {
                    whole: true,
                  })}
                </b>
              </span>
              <span className="flex flex-col">
                {t('ads_column_spend', 'Spend')}
                <b className="text-[15px] text-newTextColor">
                  {campaign.metrics
                    ? formatAdMoney(
                        campaign.metrics.spendCents,
                        campaign.currency
                      )
                    : none}
                </b>
              </span>
              <span className="flex flex-col">
                {t('ads_column_roas', 'ROAS')}
                <CampaignRoas campaign={campaign} className="text-[15px]" />
              </span>
            </span>
          </button>
        ))
      )}
      {reached.map((limit) => (
        <LimitReachedFooter key={limit.organization.id} limit={limit} />
      ))}
    </div>
  );
};
