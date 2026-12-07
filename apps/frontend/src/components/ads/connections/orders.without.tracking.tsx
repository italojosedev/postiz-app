'use client';

import { FC, ReactNode, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AdCurrency,
  AdOrdersView,
  AdRange,
  useAdOrdersWithoutTracking,
  useAdSalesGateways,
  useIsMobile,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  formatAdCount,
  formatAdMoney,
} from '@gitroom/frontend/components/ads/ads.format';
import { AdRangeSelect } from '@gitroom/frontend/components/ads/detail/telemetry.tab';
import { useTrackingHelp } from '@gitroom/frontend/components/ads/connections/tracking.help';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';

// C3-18: the first rows; "Show all" shows the rest the API sent
const FIRST_ROWS = 7;

type Order = AdOrdersView['orders'][number];

// The host of the page the buyer came from, without "www."
const cameFrom = (referrer: string | null) => {
  if (!referrer) {
    return null;
  }
  try {
    return new URL(referrer).host.replace(/^www\./, '');
  } catch {
    return referrer;
  }
};

// An order's amount; a currency the browser cannot format reads as plain text
const orderAmount = (order: Order) => {
  try {
    return formatAdMoney(order.amountCents, order.currency as AdCurrency);
  } catch {
    return `${(order.amountCents / 100).toFixed(2)} ${order.currency}`;
  }
};

const Tile: FC<{
  label: string;
  value: string;
  testId: string;
  warn?: boolean;
}> = ({ label, value, testId, warn }) => (
  <div
    data-testid={testId}
    className={`flex flex-col gap-[4px] rounded-[12px] border px-[16px] py-[12px] ${
      warn ? 'border-[#ffac30]' : 'border-newTableBorder'
    }`}
  >
    <span className="text-[12px] text-textItemBlur">{label}</span>
    <b className="text-[24px] font-semibold leading-[1.1]">{value}</b>
  </div>
);

const Explained: FC<{
  icon: ReactNode;
  title: string;
  children: ReactNode;
}> = ({ icon, title, children }) => (
  <li className="flex gap-[10px] text-[13px] leading-[1.5] text-textItemBlur">
    <span aria-hidden="true" className="w-[14px] shrink-0 text-center">
      {icon}
    </span>
    <span>
      <b className="font-semibold text-newTextColor">{title}</b> {children}
    </span>
  </li>
);

// #24: the paid orders of one sales source that no ad is credited with
export const OrdersWithoutTracking: FC = () => {
  const t = useT();
  const router = useRouter();
  const mobile = useIsMobile();
  const help = useTrackingHelp();
  const { id } = useParams<{ id: string }>();
  const [range, setRange] = useState<AdRange>('30d');
  const [all, setAll] = useState(false);
  const { data, error } = useAdOrdersWithoutTracking(id || null, range);
  const { data: gateways } = useAdSalesGateways();

  if (error) {
    return (
      <span className="p-[20px] text-[14px] text-[#f97066]">
        {t('ads_orders_load_failed', 'Could not load the orders.')}
      </span>
    );
  }
  if (!data) {
    return <LoadingComponent />;
  }

  const gateway =
    gateways?.find((one) => one.gateway === data.source.gateway)?.name ||
    data.source.gateway;
  const count = (n: number) => formatAdCount(n, data.currency);
  const rows = all ? data.orders : data.orders.slice(0, FIRST_ROWS);
  const lost = [
    ...new Set(
      data.orders
        .filter(({ match }) => match === 'VARIANT_MISSING')
        .map(({ campaignName }) => campaignName)
        .filter((name): name is string => !!name)
    ),
  ];

  const missing = (order: Order) => {
    switch (order.match) {
      case 'VARIANT_MISSING':
        return t(
          'ads_missing_variant',
          'Variant missing: campaign is {{name}}',
          { name: order.campaignName || t('ads_none', '—') }
        );
      case 'NOT_FROM_POSTIZ':
        return t(
          'ads_missing_not_postiz',
          'Campaign is not from Postiz: “{{utm}}”',
          { utm: order.utmCampaign || '' }
        );
      case 'OTHER_CURRENCY':
        return t(
          'ads_missing_currency',
          'Paid in {{currency}}, the campaigns spend in {{adsCurrency}}',
          { currency: order.currency, adsCurrency: data.currency }
        );
      default:
        return t('ads_missing_tracking', 'No tracking fields at all');
    }
  };

  const panel = (
    <div className="flex flex-col rounded-[12px] border border-newTableBorder">
      <b className="border-b border-newTableBorder px-[20px] py-[14px] text-[15px] font-semibold">
        {t('ads_orders_meaning', 'What this means')}
      </b>
      <ul className="flex flex-col gap-[14px] px-[20px] py-[16px]">
        <Explained
          icon="✓"
          title={t('ads_orders_never_guesses', 'Postiz never guesses.')}
        >
          {t(
            'ads_orders_never_guesses_note',
            'An order without a variant is credited to no ad, so ROAS can be a little low but never inflated.'
          )}
        </Explained>
        <Explained
          icon="ⓘ"
          title={t('ads_orders_not_ads', 'Most of these are not ad sales.')}
        >
          {t(
            'ads_orders_not_ads_note',
            'Direct visits, e-mail and organic search do not carry an ad link. That is expected.'
          )}
        </Explained>
        {data.variantMissing > 0 && (
          <Explained
            icon={<span className="text-[#ffac30]">⚠</span>}
            title={t(
              'ads_orders_lost',
              '{{n}} lost their variant on the way.',
              {
                n: count(data.variantMissing),
              }
            )}
          >
            {lost.length
              ? t(
                  'ads_orders_lost_note',
                  'They came from an ad of {{campaign}}, but the checkout did not save the last tracking field.',
                  { campaign: lost.join(', ') }
                )
              : t(
                  'ads_orders_lost_note_any',
                  'They came from an ad, but the checkout did not save the last tracking field.'
                )}{' '}
            <button
              type="button"
              onClick={() => help(data.source.gateway)}
              className="text-newTextColor underline"
            >
              {t('ads_tracking_help_one', 'How to pass it at checkout')}
            </button>
          </Explained>
        )}
      </ul>
    </div>
  );

  return (
    <section
      className={`flex flex-1 flex-col gap-[16px] overflow-y-auto bg-newBgColorInner text-newTextColor ${
        mobile ? 'px-[16px] pb-[24px] pt-[12px]' : 'p-[20px]'
      }`}
    >
      <div className="flex items-start gap-[12px]">
        <div className="flex flex-1 flex-col gap-[4px]">
          <button
            type="button"
            onClick={() => router.push('/ads/connections')}
            className="text-start text-[13px] text-textItemBlur"
          >
            {t('ads_orders_back', '‹ Connections · {{name}} on {{gateway}}', {
              name: data.source.name,
              gateway,
            })}
          </button>
          <h2 className="text-[20px] font-semibold">
            {t('ads_orders_title', 'Orders without tracking')}
          </h2>
          <span className="text-[14px] text-textItemBlur">
            {t(
              'ads_orders_subtitle',
              'Paid orders {{gateway}} sent that could not be matched to an ad. They count for no campaign.',
              { gateway }
            )}
          </span>
        </div>
        <AdRangeSelect value={range} onChange={setRange} />
      </div>
      <div
        className={`grid gap-[12px] ${mobile ? 'grid-cols-2' : 'grid-cols-4'}`}
      >
        <Tile
          testId="tile-paid"
          label={t('ads_orders_paid', 'Paid orders')}
          value={count(data.paid)}
        />
        <Tile
          testId="tile-matched"
          label={t('ads_orders_matched', 'Matched to an ad variant')}
          value={count(data.matched)}
        />
        <Tile
          testId="tile-without"
          warn
          label={t('ads_orders_without', 'Without tracking')}
          value={count(data.without)}
        />
        <Tile
          testId="tile-revenue"
          label={t('ads_orders_not_credited', 'Revenue not credited to any ad')}
          value={formatAdMoney(data.notCreditedCents, data.currency)}
        />
      </div>
      <div className={`flex gap-[16px] ${mobile ? 'flex-col' : 'items-start'}`}>
        <div className="min-w-0 flex-1 overflow-x-auto rounded-[12px] border border-newTableBorder">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead className="text-start text-textItemBlur">
              <tr className="border-b border-newTableBorder">
                <th className="px-[20px] py-[12px] text-start font-normal">
                  {t('ads_orders_column_order', 'Order')}
                </th>
                <th className="px-[12px] py-[12px] text-start font-normal">
                  {t('ads_orders_column_paid', 'Paid')}
                </th>
                <th className="px-[12px] py-[12px] text-end font-normal">
                  {t('ads_orders_column_amount', 'Amount')}
                </th>
                <th className="px-[12px] py-[12px] text-start font-normal">
                  {t('ads_orders_column_missing', 'What is missing')}
                </th>
                <th className="px-[20px] py-[12px] text-start font-normal">
                  {t('ads_orders_column_from', 'Came from')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((order) => (
                <tr
                  key={order.externalId}
                  data-testid="order-row"
                  className="border-b border-newTableBorder"
                >
                  <td
                    title={order.externalId}
                    className="max-w-[160px] truncate px-[20px] py-[12px] font-mono text-[12px] text-textItemBlur"
                  >
                    {order.externalId}
                  </td>
                  <td className="whitespace-nowrap px-[12px] py-[12px]">
                    {dayjs(order.paidAt).format('MMM D, h:mm A')}
                  </td>
                  <td className="whitespace-nowrap px-[12px] py-[12px] text-end">
                    {orderAmount(order)}
                  </td>
                  <td className="px-[12px] py-[12px]">{missing(order)}</td>
                  <td className="px-[20px] py-[12px] text-textItemBlur">
                    {cameFrom(order.referrer) ||
                      t('ads_orders_not_sent', 'Not sent')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex gap-[4px] px-[20px] py-[12px] text-[13px] text-textItemBlur">
            {data.orders.length ? (
              <>
                {t('ads_orders_showing', 'Showing {{shown}} of {{total}}', {
                  shown: count(rows.length),
                  total: count(data.orders.length),
                })}
                {rows.length < data.orders.length && (
                  <>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => setAll(true)}
                      className="underline"
                    >
                      {t('ads_orders_show_all', 'Show all')}
                    </button>
                  </>
                )}
              </>
            ) : (
              t(
                'ads_orders_none',
                'Every paid order of this range was matched to an ad.'
              )
            )}
          </div>
        </div>
        <div className={mobile ? '' : 'w-[360px] shrink-0'}>{panel}</div>
      </div>
    </section>
  );
};
