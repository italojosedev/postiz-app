'use client';

import { FC, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AdCampaignView,
  AdFilterStatus,
  AdMadeBy,
  AdRange,
  useAdAccounts,
  useAdCampaigns,
  useAdCounts,
  useAdLimits,
  useAdOrganizations,
  useAdSalesSources,
  useAdSummary,
  useIsMobile,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  summaryRoas,
  summarySpend,
} from '@gitroom/frontend/components/ads/ads.format';
import {
  AdsRail,
  adTabCount,
  useAdTabLabels,
} from '@gitroom/frontend/components/ads/list/ads.rail';
import {
  AdsTable,
  campaignHref,
} from '@gitroom/frontend/components/ads/list/ads.table';
import { MobileAdsList } from '@gitroom/frontend/components/ads/list/mobile.ads.list';
import {
  LimitReachedBanner,
  LimitReachedFooter,
} from '@gitroom/frontend/components/ads/list/limit.banner';
import { AdRangeSelect } from '@gitroom/frontend/components/ads/detail/telemetry.tab';
import {
  ConnectSteps,
  missingConnection,
} from '@gitroom/frontend/components/ads/list/connect.steps';

// Active variants are the variants of the APPROVED and ACTIVE campaigns
const countApprovedVariants = (...lists: (AdCampaignView[] | undefined)[]) =>
  lists
    .flatMap((campaigns) => campaigns || [])
    .reduce((sum, c) => sum + c.variants.length, 0);

const Tile: FC<{
  label: string;
  value: string | number;
  testId?: string;
}> = ({ label, value, testId }) => (
  <div
    data-testid={testId}
    className="rounded-[12px] border border-newTableBorder px-[16px] py-[12px] flex flex-col gap-[4px]"
  >
    <span className="text-[12px] text-textItemBlur">{label}</span>
    <b className="text-[28px] leading-[1.1] font-semibold">{value}</b>
  </div>
);

const DesktopAdsList: FC = () => {
  const t = useT();
  const router = useRouter();
  const labels = useAdTabLabels();
  const [tab, setTab] = useState<AdFilterStatus>('ALL');
  const [range, setRange] = useState<AdRange>('7d');
  const [unchecked, setUnchecked] = useState<string[]>([]);
  const [uncheckedMadeBy, setUncheckedMadeBy] = useState<AdMadeBy[]>([]);

  const { data: organizations } = useAdOrganizations();
  const checked = (organizations || [])
    .filter((org) => !unchecked.includes(org.id))
    .map((org) => org.id);
  const orgIds = unchecked.length ? checked : null;
  // one side unchecked filters to the other; both unchecked shows nothing
  const madeBy: AdMadeBy | null =
    uncheckedMadeBy.length === 1
      ? uncheckedMadeBy[0] === 'AI'
        ? 'HUMAN'
        : 'AI'
      : null;
  const nothing = (!!orgIds && !orgIds.length) || uncheckedMadeBy.length === 2;

  // "No campaigns yet" is about the whole account, never about the filters
  const { data: total } = useAdCounts(null, null);
  const { data: counts } = useAdCounts(orgIds, madeBy);
  const { data: approved } = useAdCampaigns({
    status: 'APPROVED',
    orgIds,
    madeBy,
  });
  const { data: active } = useAdCampaigns({
    status: 'ACTIVE',
    orgIds,
    madeBy,
  });
  const { data: summary } = useAdSummary(orgIds, range);
  // C2-14: the organizations at their limit, and the platforms turned off
  const { data: limits } = useAdLimits(orgIds);
  const reached = (limits || []).filter((limit) => !!limit.reached);
  const { data: off } = useAdCampaigns({
    status: 'OFF_LIMIT',
    orgIds: reached.map(({ organization }) => organization.id),
    madeBy: null,
  });
  const { data } = useAdCampaigns({ status: tab, orgIds, madeBy, range });
  const rows = nothing ? [] : data || [];
  const empty = !!total && adTabCount(total, 'ALL') === 0;
  // C3-14: #10 instead of "No campaigns yet" while a connection is missing
  const { data: accounts } = useAdAccounts();
  const { data: salesSources } = useAdSalesSources();
  const steps = empty && missingConnection(checked, accounts, salesSources);
  const none = t('ads_none', '—');

  const toggleOrganization = (id: string) =>
    setUnchecked((ids) =>
      ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]
    );
  const toggleMadeBy = (by: AdMadeBy) =>
    setUncheckedMadeBy((list) =>
      list.includes(by) ? list.filter((b) => b !== by) : [...list, by]
    );
  const create = () => router.push('/ads/new');

  return (
    <div className="flex flex-1 min-h-0 gap-[1px] bg-newBgColor">
      <AdsRail
        tab={tab}
        onTab={setTab}
        counts={counts}
        organizations={organizations || []}
        unchecked={unchecked}
        onToggle={toggleOrganization}
        uncheckedMadeBy={uncheckedMadeBy}
        onToggleMadeBy={toggleMadeBy}
        onLimits={() => router.push('/ads/limits')}
        onConnections={() => router.push('/ads/connections')}
        reached={reached}
      />
      <section className="flex-1 min-w-0 bg-newBgColorInner p-[20px] flex flex-col gap-[16px] overflow-y-auto text-newTextColor">
        <div className="flex items-start justify-between gap-[16px]">
          <div className="flex flex-col">
            <h2 className="text-[20px] font-semibold">
              {t('ads_campaigns', 'Campaigns')}
            </h2>
            <span className="text-[14px] text-textItemBlur">
              {t(
                'ads_list_subtitle',
                'One campaign, written once, running on every ad platform you connected.'
              )}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-[12px]">
            {!empty && <AdRangeSelect value={range} onChange={setRange} />}
            <button
              type="button"
              onClick={create}
              className="h-[44px] px-[20px] rounded-[8px] bg-btnPrimary text-white text-[14px] font-semibold"
            >
              {t('ads_new_campaign', 'New campaign')}
            </button>
          </div>
        </div>
        {reached.map((limit) => (
          <LimitReachedBanner
            key={limit.organization.id}
            limit={limit}
            offCampaigns={off || []}
            onSee={() => setTab('OFF_LIMIT')}
            onRaise={() => router.push('/ads/limits')}
          />
        ))}
        {steps ? (
          <ConnectSteps orgIds={checked} />
        ) : empty ? (
          <div className="flex flex-col items-start gap-[12px] py-[24px]">
            <b className="text-[16px] font-semibold">
              {t('ads_no_campaigns', 'No campaigns yet')}
            </b>
            <button
              type="button"
              onClick={create}
              className="h-[44px] px-[20px] rounded-[8px] bg-btnPrimary text-white text-[14px] font-semibold"
            >
              {t('ads_new_campaign', 'New campaign')}
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-4 gap-[12px]">
              <Tile
                testId="tile-spend"
                label={t('ads_tile_spend', 'Spend')}
                value={nothing ? none : summarySpend(summary) ?? none}
              />
              <Tile
                testId="tile-purchases"
                label={t('ads_tile_purchases', 'Purchases')}
                value={nothing ? none : summary?.purchases ?? none}
              />
              <Tile
                testId="tile-roas"
                label={t('ads_tile_roas', 'ROAS')}
                value={nothing ? none : summaryRoas(summary) ?? none}
              />
              <Tile
                testId="tile-variants"
                label={t('ads_tile_variants', 'Active variants')}
                value={nothing ? 0 : countApprovedVariants(approved, active)}
              />
            </div>
            {summary?.purchases === null && (
              <span className="text-[12px] text-textItemBlur">
                {t(
                  'ads_metrics_purchases_wait',
                  'Purchases appear once a sales source is connected'
                )}
              </span>
            )}
            {rows.length ? (
              <AdsTable
                rows={rows}
                onSelect={(campaign) => router.push(campaignHref(campaign))}
              />
            ) : (
              <span className="text-[14px] text-textItemBlur">
                {t('ads_none_here', 'No campaigns in {{tab}}.', {
                  tab: labels[tab],
                })}
              </span>
            )}
          </>
        )}
        {!!reached.length && (
          <div className="mt-auto flex flex-col gap-[4px]">
            {reached.map((limit) => (
              <LimitReachedFooter key={limit.organization.id} limit={limit} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export const AdsList: FC = () => {
  const mobile = useIsMobile();
  return mobile ? <MobileAdsList /> : <DesktopAdsList />;
};
