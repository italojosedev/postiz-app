'use client';

import { FC, ReactNode, useState } from 'react';
import { useRouter } from 'next/navigation';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import {
  AdActionResult,
  AdOrganization,
  adSourceActions,
  AdSalesSourceView,
  useAdOrganizations,
  useAdSalesGateways,
  useAdSalesSources,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdCount } from '@gitroom/frontend/components/ads/ads.format';
import {
  connectionColumns,
  GatewayMenu,
  SourceIcon,
  StatusDot,
} from '@gitroom/frontend/components/ads/connections/connect.menu';

dayjs.extend(relativeTime);

export const ordersHref = (id: string) => `/ads/connections/sales/${id}`;

const rowClass =
  'rounded-[12px] border border-newTableBorder bg-newTableHeader px-[16px] py-[14px]';
const dashedClass =
  'rounded-[12px] border border-dashed border-newTableBorder px-[16px] py-[14px]';
const cardClass =
  'flex items-start gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px]';

// The organizations without a source of their own, once both are loaded
export const withoutSource = (
  organizations: AdOrganization[] | undefined,
  sources: { organization: { id: string } }[] | undefined
) =>
  organizations && sources
    ? organizations.filter(
        ({ id }) => !sources.some(({ organization }) => organization.id === id)
      )
    : [];

// C3-15: asks first, then removes the source and reads the list again
export const useDisconnectSource = (
  call: (id: string) => Promise<AdActionResult<unknown>>,
  refresh: () => unknown,
  question: (name: string) => string
) => {
  const t = useT();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);

  const disconnect = async ({ id, name }: { id: string; name: string }) => {
    if (
      !(await deleteDialog(
        question(name),
        t('ads_disconnect_yes', 'Yes, disconnect'),
        t('ads_source_disconnect_title', 'Disconnect the source?'),
        t('ads_disconnect_no', 'No, keep it'),
        true
      ))
    ) {
      return;
    }
    setBusy(true);
    try {
      const result = await call(id);
      if (!result.ok) {
        toaster.show(
          t('ads_source_disconnect_failed', 'Could not disconnect the source.'),
          'warning'
        );
        return;
      }
      await refresh();
      toaster.show(
        t('ads_source_disconnected', 'Source disconnected'),
        'success'
      );
    } finally {
      setBusy(false);
    }
  };

  return { busy, disconnect };
};

// A section under Ad accounts: title, what it is for, its connect button and,
// on desktop, the column names
export const SourcesSection: FC<{
  title: string;
  subtitle: string;
  action: ReactNode;
  columns: string[];
  mobile?: boolean;
  children: ReactNode;
}> = ({ title, subtitle, action, columns, mobile, children }) => (
  <section aria-label={title} className="flex flex-col gap-[12px]">
    <div className="flex items-center gap-[12px]">
      <div className="flex flex-1 flex-col gap-[4px]">
        <h2
          className={
            mobile ? 'text-[15px] font-semibold' : 'text-[20px] font-semibold'
          }
        >
          {title}
        </h2>
        <span
          className={`${
            mobile ? 'text-[12px]' : 'text-[14px]'
          } text-textItemBlur`}
        >
          {subtitle}
        </span>
      </div>
      {action}
    </div>
    {!mobile && (
      <div
        className={`${connectionColumns} px-[16px] text-[13px] text-textItemBlur`}
      >
        <span />
        {columns.map((column) => (
          <span key={column}>{column}</span>
        ))}
        <span />
      </div>
    )}
    {children}
  </section>
);

// The dashed row of the organizations without a source
export const NoSourceRow: FC<{
  title: string;
  note: string;
  organizations: string;
  mobile?: boolean;
  connect: ReactNode;
}> = ({ title, note, organizations, mobile, connect }) =>
  mobile ? (
    <div data-testid="no-source" className={`flex gap-[12px] ${dashedClass}`}>
      <span className="h-[36px] w-[36px] shrink-0 rounded-[8px] bg-newColColor" />
      <div className="flex min-w-0 flex-1 flex-col text-textItemBlur">
        <span className="text-[15px]">{title}</span>
        <small className="text-[12px]">{note}</small>
      </div>
      {connect}
    </div>
  ) : (
    <div
      data-testid="no-source"
      className={`${connectionColumns} ${dashedClass}`}
    >
      <span className="h-[36px] w-[36px] rounded-[8px] bg-newColColor" />
      <div className="flex min-w-0 flex-col text-textItemBlur">
        <span className="text-[15px]">{title}</span>
        <small className="text-[12px]">{note}</small>
      </div>
      <span className="col-span-4 truncate text-[14px]">{organizations}</span>
      <span className="justify-self-end">{connect}</span>
    </div>
  );

export const connectLinkClass = 'text-[13px] text-newTextColor underline';

// #12 / #32 (C3-15): one row per connected gateway, a dashed row per
// organization without one
export const SalesSources: FC<{ mobile?: boolean }> = ({ mobile }) => {
  const t = useT();
  const router = useRouter();
  const fetch = useFetch();
  const { data: sources, mutate } = useAdSalesSources();
  const { data: organizations } = useAdOrganizations();
  const { data: gateways } = useAdSalesGateways();
  const { busy, disconnect } = useDisconnectSource(
    (id) => adSourceActions(fetch).disconnect(id),
    () => mutate(),
    (name) =>
      t(
        'ads_sales_disconnect_confirm',
        'Disconnect {{name}}? Orders stop arriving. Past results stay in Postiz.',
        { name }
      )
  );

  const gatewayName = (source: AdSalesSourceView) =>
    gateways?.find(({ gateway }) => gateway === source.gateway)?.name ||
    source.gateway;
  const withTracking = (source: AdSalesSourceView) =>
    t('ads_with_tracking', '{{n}} with tracking', {
      n: formatAdCount(source.matched30, source.currency),
    });
  const withoutLink = (source: AdSalesSourceView) => {
    const without = source.orders30 - source.matched30;
    return (
      without > 0 && (
        <button
          type="button"
          onClick={() => router.push(ordersHref(source.id))}
          className="text-start underline"
        >
          {t('ads_without_tracking', '{{n}} without tracking', {
            n: formatAdCount(without, source.currency),
          })}
        </button>
      )
    );
  };
  const status = (source: AdSalesSourceView) =>
    source.lastOrderAt ? (
      <StatusDot ok>{t('ads_source_receiving', 'Receiving')}</StatusDot>
    ) : (
      <StatusDot ok={false}>
        {t('ads_first_order_waiting', 'Waiting for the first order')}
      </StatusDot>
    );
  const lastOrder = (source: AdSalesSourceView) =>
    source.lastOrderAt
      ? t('ads_last_order', 'Last order {{ago}}', {
          ago: dayjs(source.lastOrderAt).fromNow(),
        })
      : '';
  const connect = (organizationId?: string) => (
    <GatewayMenu
      organizationId={organizationId}
      trigger={(open) => (
        <button type="button" onClick={open} className={connectLinkClass}>
          {t('ads_connect', 'Connect')}
        </button>
      )}
    />
  );
  const missing = withoutSource(organizations, sources);

  return (
    <SourcesSection
      mobile={mobile}
      title={t('ads_sales_sources', 'Sales sources')}
      subtitle={
        mobile
          ? t(
              'ads_sales_sources_short',
              'The only source for purchases and ROAS.'
            )
          : t(
              'ads_sales_sources_subtitle',
              'The payment gateway that confirms each purchase. It is the only source for purchases and ROAS.'
            )
      }
      action={
        !mobile && (
          <GatewayMenu
            trigger={(open) => (
              <button
                type="button"
                onClick={open}
                className="h-[44px] rounded-[8px] bg-btnSimple px-[20px] text-[14px] font-semibold"
              >
                {t('ads_connect_gateway', 'Connect a gateway')}
              </button>
            )}
          />
        )
      }
      columns={[
        t('ads_column_account', 'Account'),
        t('ads_column_organization', 'Organization'),
        t('ads_column_connected_by', 'Connected by'),
        t('ads_column_orders', 'Orders, 30 days'),
        t('ads_column_status', 'Status'),
      ]}
    >
      {(sources || []).map((source) =>
        mobile ? (
          <div key={source.id} className={cardClass}>
            <SourceIcon name={gatewayName(source)} />
            <div className="flex min-w-0 flex-1 flex-col">
              <b className="truncate text-[15px] font-semibold">
                {source.name}
              </b>
              <small className="text-[12px] text-textItemBlur">
                {[
                  gatewayName(source),
                  source.organization.name,
                  t(
                    'ads_orders_with_tracking',
                    '{{n}} orders, {{m}} with tracking',
                    {
                      n: formatAdCount(source.orders30, source.currency),
                      m: formatAdCount(source.matched30, source.currency),
                    }
                  ),
                ].join(' · ')}
              </small>
              <small className="flex flex-wrap gap-[4px] text-[12px] text-textItemBlur">
                {lastOrder(source)}
                {withoutLink(source)}
              </small>
            </div>
            {status(source)}
          </div>
        ) : (
          <div key={source.id} className={`${connectionColumns} ${rowClass}`}>
            <SourceIcon name={gatewayName(source)} />
            <div className="flex min-w-0 flex-col">
              <b className="truncate text-[15px] font-semibold">
                {source.name}
              </b>
              <small className="truncate text-[12px] text-textItemBlur">
                {[gatewayName(source), source.externalLabel, source.currency]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>
            <span className="truncate text-[14px]">
              {source.organization.name}
            </span>
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-[14px]">
                {source.connectedBy || t('ads_none', '—')}
              </span>
              <small className="text-[12px] text-textItemBlur">
                {dayjs(source.connectedAt).format('MMM D')}
              </small>
            </div>
            <div className="flex flex-col text-[14px]">
              <span>{formatAdCount(source.orders30, source.currency)}</span>
              <small className="text-[12px] text-textItemBlur">
                {withTracking(source)}
              </small>
              <small className="text-[12px]">{withoutLink(source)}</small>
            </div>
            <div className="flex flex-col">
              {status(source)}
              <small className="ps-[14px] text-[12px] text-textItemBlur">
                {lastOrder(source)}
              </small>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => disconnect(source)}
              className="justify-self-end text-[13px] text-textItemBlur"
            >
              {t('ads_disconnect', 'Disconnect')}
            </button>
          </div>
        )
      )}
      {missing.map((org) => (
        <NoSourceRow
          key={org.id}
          mobile={mobile}
          title={
            mobile
              ? t('ads_org_no_sales_source', '{{org}} has no sales source', {
                  org: org.name,
                })
              : t('ads_no_sales_source', 'No sales source')
          }
          note={t(
            'ads_no_sales_source_note',
            'Only Awareness campaigns can run without one.'
          )}
          organizations={org.name}
          connect={connect(org.id)}
        />
      ))}
    </SourcesSection>
  );
};
