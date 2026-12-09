'use client';

import { FC } from 'react';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import {
  AdLeadSourceView,
  adSourceActions,
  useAdLeadSources,
  useAdOrganizations,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  connectionColumns,
  StatusDot,
} from '@gitroom/frontend/components/ads/connections/connect.menu';
import { useConnectSource } from '@gitroom/frontend/components/ads/connections/connect.source.dialog';
import {
  connectLinkClass,
  NoSourceRow,
  SourcesSection,
  useDisconnectSource,
  withoutSource,
} from '@gitroom/frontend/components/ads/connections/sales.sources';

export const LeadIcon: FC = () => (
  <span
    aria-hidden="true"
    className="flex h-[24px] w-[24px] items-center justify-center rounded-[6px] bg-newColColor text-newTextColor"
  >
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="5" r="3" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M2.5 14.5c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  </span>
);

// #12 / #32 (C3-15): the form or CRM of each organization; one dashed row
// names every organization without one
export const LeadSources: FC<{ mobile?: boolean }> = ({ mobile }) => {
  const t = useT();
  const fetch = useFetch();
  const connectSource = useConnectSource();
  const { data: sources, mutate } = useAdLeadSources();
  const { data: organizations } = useAdOrganizations();
  const { busy, disconnect } = useDisconnectSource(
    (id) => adSourceActions(fetch).disconnectLead(id),
    () => mutate(),
    (name) =>
      t(
        'ads_lead_disconnect_confirm',
        'Disconnect {{name}}? Leads stop arriving. Past results stay in Postiz.',
        { name }
      )
  );
  const missing = withoutSource(organizations, sources);
  const webhook = t('ads_lead_webhook', 'Webhook');

  const status = (source: AdLeadSourceView) =>
    source.lastLeadAt ? (
      <StatusDot ok>{t('ads_source_receiving', 'Receiving')}</StatusDot>
    ) : (
      <StatusDot ok={false}>
        {t('ads_first_lead_waiting', 'Waiting for the first lead')}
      </StatusDot>
    );
  const lastLead = (source: AdLeadSourceView) =>
    source.lastLeadAt
      ? t('ads_last_lead', 'Last lead {{ago}}', {
          ago: dayjs(source.lastLeadAt).fromNow(),
        })
      : '';

  return (
    <SourcesSection
      mobile={mobile}
      title={t('ads_lead_sources', 'Lead sources')}
      subtitle={
        mobile
          ? t(
              'ads_lead_sources_short',
              'Needed only for Lead generation campaigns.'
            )
          : t(
              'ads_lead_sources_subtitle',
              'The form or CRM that confirms each sign-up. Needed only for Lead generation campaigns.'
            )
      }
      action={
        !mobile && (
          <button
            type="button"
            onClick={() => connectSource.lead()}
            className="h-[44px] rounded-[8px] bg-btnSimple px-[20px] text-[14px] font-semibold"
          >
            {t('ads_connect_lead_source', 'Connect a lead source')}
          </button>
        )
      }
      columns={[
        t('ads_column_source', 'Source'),
        t('ads_column_organization', 'Organization'),
        t('ads_column_connected_by', 'Connected by'),
        t('ads_column_leads', 'Leads, 30 days'),
        t('ads_column_status', 'Status'),
      ]}
    >
      {(sources || []).map((source) =>
        mobile ? (
          <div
            key={source.id}
            className="flex items-start gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px]"
          >
            <LeadIcon />
            <div className="flex min-w-0 flex-1 flex-col">
              <b className="truncate text-[15px] font-semibold">
                {source.name}
              </b>
              <small className="text-[12px] text-textItemBlur">
                {[
                  webhook,
                  source.organization.name,
                  t(
                    'ads_leads_with_tracking',
                    '{{n}} leads, {{m}} with tracking',
                    {
                      n: source.leads30,
                      m: source.matched30,
                    }
                  ),
                ].join(' · ')}
              </small>
              {!!source.lastLeadAt && (
                <small className="text-[12px] text-textItemBlur">
                  {lastLead(source)}
                </small>
              )}
            </div>
            {status(source)}
          </div>
        ) : (
          <div
            key={source.id}
            className={`${connectionColumns} rounded-[12px] border border-newTableBorder bg-newTableHeader px-[16px] py-[14px]`}
          >
            <LeadIcon />
            <div className="flex min-w-0 flex-col">
              <b className="truncate text-[15px] font-semibold">
                {source.name}
              </b>
              <small className="text-[12px] text-textItemBlur">{webhook}</small>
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
              <span>{source.leads30}</span>
              <small className="text-[12px] text-textItemBlur">
                {t('ads_with_tracking', '{{n}} with tracking', {
                  n: source.matched30,
                })}
              </small>
            </div>
            <div className="flex flex-col">
              {status(source)}
              <small className="ps-[14px] text-[12px] text-textItemBlur">
                {lastLead(source)}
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
      {!!missing.length && (
        <NoSourceRow
          mobile={mobile}
          title={t('ads_no_lead_source', 'No lead source')}
          note={
            mobile
              ? missing.map(({ name }) => name).join(', ')
              : t(
                  'ads_no_lead_source_note',
                  'Only Lead generation campaigns need one.'
                )
          }
          organizations={missing.map(({ name }) => name).join(', ')}
          connect={
            <button
              type="button"
              onClick={() => connectSource.lead(missing[0].id)}
              className={connectLinkClass}
            >
              {t('ads_connect', 'Connect')}
            </button>
          }
        />
      )}
    </SourcesSection>
  );
};
