'use client';

import { FC, ReactNode, useId, useState } from 'react';
import dayjs from 'dayjs';
import copy from 'copy-to-clipboard';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import {
  AD_LEAD_SOURCES_KEY,
  AD_SALES_SOURCES_KEY,
  adSourceActions,
  AdLeadSourceView,
  AdSalesGateway,
  AdSalesGatewayView,
  AdSalesSourceConnectBody,
  AdSalesSourceView,
  useAdLeadSources,
  useAdOrganizations,
  useAdSalesSources,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { useTrackingHelp } from '@gitroom/frontend/components/ads/connections/tracking.help';

// C3-16: the dialog reads the new source again this often until it closes
const REFRESH_MS = 5000;

type Field = AdSalesGatewayView['fields'][number];

interface GatewayCopy {
  fields: Partial<Record<Field, { label: string; helper: string }>>;
  reads: string;
  cannot: string;
  // What to do in the gateway, in order, before the fields are filled
  steps?: string[];
  // Where the person adds the hook address, for the gateways that paste it
  where?: string;
}

const useGatewayCopy = (): Record<AdSalesGateway, GatewayCopy> => {
  const t = useT();
  return {
    STRIPE: {
      fields: {
        apiKey: {
          label: t('ads_stripe_key', 'Restricted key'),
          helper: t(
            'ads_stripe_key_helper',
            'Create it in Stripe → Developers → API keys → Create restricted key, with Write on Webhook Endpoints.'
          ),
        },
      },
      reads: t(
        'ads_stripe_reads',
        'Postiz reads the amount, the time and the tracking fields of each order.'
      ),
      cannot: t(
        'ads_stripe_cannot',
        'It cannot charge, refund or pay out, and it never sees card or customer data.'
      ),
    },
    PAGARME: {
      fields: {},
      reads: t(
        'ads_pagarme_reads',
        'Postiz only receives the orders Pagar.me sends to this address.'
      ),
      cannot: t(
        'ads_pagarme_cannot',
        'It cannot charge, refund or read anything else.'
      ),
      where: t(
        'ads_pagarme_where',
        'Add it in Pagar.me → Settings → Webhooks, with the events order.paid and charge.refunded.'
      ),
    },
    MERCADOPAGO: {
      fields: {
        apiKey: {
          label: t('ads_mercadopago_key', 'Production access token'),
          helper: t(
            'ads_mercadopago_key_helper',
            'In Mercado Pago → Your integrations → your application → Production credentials.'
          ),
        },
        hookSecret: {
          label: t('ads_mercadopago_secret', 'Webhook secret signature'),
          helper: t(
            'ads_mercadopago_secret_helper',
            'In Mercado Pago → Your integrations → your application → Webhooks, once the notification is saved.'
          ),
        },
      },
      // The signature belongs to the application and never expires, so the
      // webhook is saved with any address first and its address replaced later
      steps: [
        t(
          'ads_mercadopago_step_save',
          'In Mercado Pago → Your integrations → your application → Webhooks, save the notification with your own site address for now. This reveals the secret signature.'
        ),
        t(
          'ads_mercadopago_step_paste',
          'Paste the production access token and the secret signature here, then connect.'
        ),
        t(
          'ads_mercadopago_step_replace',
          'Copy the Postiz address shown after connecting, and replace your site address with it in Mercado Pago → Webhooks. The signature stays the same.'
        ),
      ],
      reads: t(
        'ads_mercadopago_reads',
        'Postiz reads each payment Mercado Pago tells it about.'
      ),
      cannot: t(
        'ads_mercadopago_cannot',
        'It cannot charge, refund or pay out, and it never stores customer data.'
      ),
      where: t(
        'ads_mercadopago_where',
        'Replace your site address with this one in Mercado Pago → Webhooks, with the topic Payments. The signature stays the same.'
      ),
    },
  };
};

const primaryClass =
  'h-[44px] rounded-[8px] bg-btnPrimary px-[24px] text-[14px] font-semibold text-white disabled:opacity-50';
const secondaryClass =
  'h-[44px] rounded-[8px] bg-btnSimple px-[24px] text-[14px] font-semibold';

const OrganizationSelect: FC<{
  value: string;
  onChange: (id: string) => void;
  disabled: boolean;
}> = ({ value, onChange, disabled }) => {
  const t = useT();
  const id = useId();
  const { data } = useAdOrganizations();
  return (
    <div className="flex flex-col gap-[6px] text-[14px]">
      <label htmlFor={id}>{t('ads_connect_it_to', 'Connect it to')}</label>
      <select
        id={id}
        className={inputClass}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {(data || []).map((org) => (
          <option key={org.id} value={org.id}>
            {org.name}
          </option>
        ))}
      </select>
    </div>
  );
};

// The address the person pastes in the gateway or the form
const HookAddress: FC<{ label: string; url: string; children?: ReactNode }> = ({
  label,
  url,
  children,
}) => {
  const t = useT();
  const toaster = useToaster();
  return (
    <div className="flex flex-col gap-[6px] text-[14px]">
      {label}
      <div className="flex items-center gap-[8px]">
        <code className="min-w-0 flex-1 break-all rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[10px] text-[12px]">
          {url}
        </code>
        <button
          type="button"
          onClick={() => {
            copy(url);
            toaster.show(t('ads_address_copied', 'Address copied'), 'success');
          }}
          className={secondaryClass}
        >
          {t('ads_copy', 'Copy')}
        </button>
      </div>
      {children}
    </div>
  );
};

// done: green check; waiting: spinner; warn: amber
const Step: FC<{
  state: 'done' | 'waiting' | 'warn';
  title: string;
  children?: ReactNode;
}> = ({ state, title, children }) => (
  <li
    data-state={state}
    className="flex gap-[10px] border-b border-newTableBorder px-[14px] py-[12px] last:border-b-0"
  >
    {state === 'waiting' ? (
      <i
        aria-hidden="true"
        className="mt-[3px] block h-[14px] w-[14px] shrink-0 animate-spin rounded-full border-2 border-textItemBlur border-t-transparent"
      />
    ) : (
      <span
        aria-hidden="true"
        className={`w-[14px] shrink-0 text-center text-[13px] leading-[20px] ${
          state === 'done' ? 'text-[#32d583]' : 'text-[#ffac30]'
        }`}
      >
        {state === 'done' ? '✓' : '⚠'}
      </span>
    )}
    <div className="flex min-w-0 flex-col gap-[2px]">
      <b className="text-[14px] font-semibold">{title}</b>
      {children && (
        <span className="text-[12px] text-textItemBlur">{children}</span>
      )}
    </div>
  </li>
);

const Checklist: FC<{ children: ReactNode }> = ({ children }) => (
  <ul className="rounded-[10px] border border-newTableBorder">{children}</ul>
);

const Permissions: FC<{ reads: string; cannot: string }> = ({
  reads,
  cannot,
}) => (
  <div className="flex flex-col gap-[6px] text-[13px]">
    <span className="flex gap-[8px]">
      <span aria-hidden="true" className="text-[#32d583]">
        ✓
      </span>
      {reads}
    </span>
    <span className="flex gap-[8px] text-textItemBlur">
      <span aria-hidden="true">⊘</span>
      {cannot}
    </span>
  </div>
);

const receivedAt = (date: string) => dayjs(date).format('MMM D, h:mm A');

// #21 for any gateway (C3-16). The key is sent once and never kept: the
// fields are emptied as soon as Connect is pressed, whatever the answer
export const ConnectSourceDialog: FC<{
  gateway: AdSalesGatewayView;
  organizationId?: string;
  close: () => void;
}> = ({ gateway, organizationId, close }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const { mutate } = useSWRConfig();
  const help = useTrackingHelp();
  const copyOf = useGatewayCopy()[gateway.gateway];
  const id = useId();
  const { data: organizations } = useAdOrganizations();
  const [orgId, setOrgId] = useState(organizationId || '');
  const [values, setValues] = useState<Partial<Record<Field, string>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState<AdSalesSourceView | null>(null);
  const { data: sources } = useAdSalesSources(
    connected ? REFRESH_MS : undefined
  );

  const selected = orgId || organizations?.[0]?.id || '';
  const orgName = organizations?.find(({ id }) => id === selected)?.name || '';
  const source =
    (connected && sources?.find(({ id }) => id === connected.id)) || connected;
  const missing = gateway.fields.some((field) => !values[field]?.trim());

  const submit = async () => {
    const body: AdSalesSourceConnectBody = {
      organizationId: selected,
      gateway: gateway.gateway,
    };
    for (const field of gateway.fields) {
      body[field] = values[field]?.trim();
    }
    setValues({});
    setError('');
    setBusy(true);
    try {
      const result = await adSourceActions(fetch).connect(body);
      if (!result.ok) {
        toaster.show(
          t('ads_source_connect_failed', 'Could not connect. Try again.'),
          'warning'
        );
        return;
      }
      const answer = result.data;
      if ('source' in answer) {
        setConnected(answer.source);
        await mutate(AD_SALES_SOURCES_KEY);
        return;
      }
      const { reason, message } = answer;
      setError(
        reason === 'NOT_RESTRICTED'
          ? t(
              'ads_key_not_restricted',
              'This is a secret key. Paste a restricted key instead.'
            )
          : reason === 'KEY_REFUSED'
          ? message ||
            t('ads_key_refused', '{{gateway}} did not accept this key.', {
              gateway: gateway.name,
            })
          : t(
              'ads_sales_source_exists',
              '{{org}} already has a sales source. Disconnect it first.',
              { org: orgName }
            )
      );
    } finally {
      setBusy(false);
    }
  };

  const errorLine = !!error && (
    <p role="alert" className="text-[13px] text-[#f97066]">
      {error}
    </p>
  );
  const missingTracking = source
    ? source.recent.total - source.recent.tracked
    : 0;
  const helpLink = (
    <button
      type="button"
      onClick={() => help(gateway.gateway)}
      className="underline"
    >
      {t('ads_tracking_help', 'How to pass them at checkout')}
    </button>
  );

  return (
    <div className="flex flex-col gap-[16px] text-newTextColor">
      <p className="text-[14px] text-textItemBlur">
        {t(
          'ads_connect_gateway_intro',
          '{{gateway}} tells Postiz about each paid order. Postiz reads the tracking link saved with the order and credits the purchase to the right ad variant.',
          { gateway: gateway.name }
        )}
      </p>
      <OrganizationSelect
        value={selected}
        onChange={setOrgId}
        disabled={!!source}
      />
      {!source && !!copyOf.steps?.length && (
        <ol className="flex list-decimal flex-col gap-[6px] ps-[18px] text-[13px] text-textItemBlur">
          {copyOf.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      {!source &&
        gateway.fields.map((field, index) => {
          const copyField = copyOf.fields[field];
          return (
            <div key={field} className="flex flex-col gap-[6px] text-[14px]">
              <label htmlFor={`${id}-${field}`}>
                {copyField?.label || field}
              </label>
              <input
                id={`${id}-${field}`}
                type="password"
                autoComplete="off"
                className={inputClass}
                value={values[field] || ''}
                onChange={(e) =>
                  setValues({ ...values, [field]: e.target.value })
                }
              />
              {copyField?.helper && (
                <small className="text-[12px] text-textItemBlur">
                  {copyField.helper}
                </small>
              )}
              {index === 0 && errorLine}
            </div>
          );
        })}
      {!source && !gateway.fields.length && errorLine}
      {source && (
        <>
          {!!source.hookUrl && (
            <HookAddress
              label={t(
                'ads_sales_address',
                'Send each paid order to this address'
              )}
              url={source.hookUrl}
            >
              {copyOf.where && (
                <small className="text-[12px] text-textItemBlur">
                  {copyOf.where}
                </small>
              )}
            </HookAddress>
          )}
          <Checklist>
            {gateway.fields.includes('apiKey') && (
              <Step state="done" title={t('ads_key_accepted', 'Key accepted')}>
                {[source.name, source.externalLabel, source.currency]
                  .filter(Boolean)
                  .join(' · ')}
              </Step>
            )}
            {gateway.pastesUrl ? (
              <Step
                state="done"
                title={t('ads_address_created', 'Address created for {{org}}', {
                  org: source.organization.name,
                })}
              />
            ) : (
              <Step
                state="done"
                title={t('ads_webhook_created', 'Webhook created')}
              >
                {t(
                  'ads_webhook_created_note',
                  'Postiz listens for paid and refunded orders. Nothing to copy or paste.'
                )}
              </Step>
            )}
            {source.lastOrderAt ? (
              <Step
                state="done"
                title={t('ads_first_order_received', 'Test order received')}
              >
                {receivedAt(source.lastOrderAt)}
              </Step>
            ) : (
              <Step
                state="waiting"
                title={t(
                  'ads_first_order_waiting',
                  'Waiting for the first order'
                )}
              >
                {t(
                  'ads_first_order_waiting_note',
                  'Your checkout has to save the tracking fields with the order.'
                )}{' '}
                {helpLink}
              </Step>
            )}
            {source.recent.total > 0 && (
              <Step
                state={missingTracking ? 'warn' : 'done'}
                title={t(
                  'ads_tracking_coverage',
                  '{{n}} of your last {{m}} orders carry the tracking link',
                  { n: source.recent.tracked, m: source.recent.total }
                )}
              >
                {!!missingTracking && (
                  <>
                    {t(
                      'ads_tracking_coverage_missing',
                      '{{n}} came without it and cannot be matched to an ad. Your checkout has to save the tracking fields with the order.',
                      { n: missingTracking }
                    )}{' '}
                    {helpLink}
                  </>
                )}
              </Step>
            )}
          </Checklist>
        </>
      )}
      <Permissions reads={copyOf.reads} cannot={copyOf.cannot} />
      <div className="flex justify-end gap-[12px]">
        {source ? (
          <button type="button" onClick={close} className={primaryClass}>
            {t('ads_finish', 'Finish')}
          </button>
        ) : (
          <>
            <button type="button" onClick={close} className={secondaryClass}>
              {t('ads_cancel', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={busy || missing || !selected}
              onClick={submit}
              className={primaryClass}
            >
              {t('ads_connect', 'Connect')}
            </button>
          </>
        )}
      </div>
    </div>
  );
};

const LEAD_FIELDS = [
  'lead_id',
  'created_at',
  'utm_source',
  'utm_campaign',
  'utm_content',
];

// #27 (C3-16): Finish is enabled once the address exists
export const ConnectLeadDialog: FC<{
  organizationId?: string;
  close: () => void;
}> = ({ organizationId, close }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const { mutate } = useSWRConfig();
  const id = useId();
  const { data: organizations } = useAdOrganizations();
  const [orgId, setOrgId] = useState(organizationId || '');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState<AdLeadSourceView | null>(null);
  const { data: sources } = useAdLeadSources(
    connected ? REFRESH_MS : undefined
  );

  const selected = orgId || organizations?.[0]?.id || '';
  const orgName = organizations?.find(({ id }) => id === selected)?.name || '';
  const source =
    (connected && sources?.find(({ id }) => id === connected.id)) || connected;

  const submit = async () => {
    setError('');
    setBusy(true);
    try {
      const result = await adSourceActions(fetch).connectLead({
        organizationId: selected,
        name: name.trim(),
      });
      if (!result.ok) {
        toaster.show(
          t('ads_source_connect_failed', 'Could not connect. Try again.'),
          'warning'
        );
        return;
      }
      if ('source' in result.data) {
        setConnected(result.data.source);
        await mutate(AD_LEAD_SOURCES_KEY);
        return;
      }
      setError(
        t(
          'ads_lead_source_exists',
          '{{org}} already has a lead source. Disconnect it first.',
          { org: orgName }
        )
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-[16px] text-newTextColor">
      <p className="text-[14px] text-textItemBlur">
        {t(
          'ads_connect_lead_intro',
          'A payment gateway confirms sales, not sign-ups. For Lead generation campaigns, your form or CRM tells Postiz about each new lead, and only those count toward cost per lead.'
        )}
      </p>
      <OrganizationSelect
        value={selected}
        onChange={setOrgId}
        disabled={!!source}
      />
      {source ? (
        <>
          <HookAddress
            label={t('ads_lead_address', 'Send each new lead to this address')}
            url={source.hookUrl}
          >
            <span className="flex flex-wrap items-center gap-[6px] text-[12px] text-textItemBlur">
              {t('ads_lead_fields', 'With these fields:')}
              {LEAD_FIELDS.map((field) => (
                <code
                  key={field}
                  className="rounded-[4px] bg-newColColor px-[6px] py-[1px]"
                >
                  {field}
                </code>
              ))}
            </span>
          </HookAddress>
          <Checklist>
            <Step
              state="done"
              title={t('ads_address_created', 'Address created for {{org}}', {
                org: source.organization.name,
              })}
            >
              {t(
                'ads_lead_address_note',
                'It only accepts leads; it cannot be used to read anything.'
              )}
            </Step>
            {source.lastLeadAt ? (
              <Step
                state="done"
                title={t('ads_first_lead_received', 'Test lead received')}
              >
                {receivedAt(source.lastLeadAt)}
              </Step>
            ) : (
              <Step
                state="waiting"
                title={t(
                  'ads_first_lead_waiting',
                  'Waiting for the first lead'
                )}
              >
                {t(
                  'ads_first_lead_waiting_note',
                  'Submit your own form once to test it. This step turns green when the lead arrives.'
                )}
              </Step>
            )}
          </Checklist>
        </>
      ) : (
        <div className="flex flex-col gap-[6px] text-[14px]">
          <label htmlFor={`${id}-name`}>{t('ads_lead_name', 'Name')}</label>
          <input
            id={`${id}-name`}
            className={inputClass}
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {!!error && (
            <p role="alert" className="text-[13px] text-[#f97066]">
              {error}
            </p>
          )}
        </div>
      )}
      <p className="text-[13px] text-textItemBlur">
        {t(
          'ads_lead_privacy',
          'Postiz stores the lead id and the tracking fields. It does not need the name, e-mail or phone of the person, so do not send them.'
        )}
      </p>
      <div className="flex justify-end gap-[12px]">
        {source ? (
          <button type="button" onClick={close} className={primaryClass}>
            {t('ads_finish', 'Finish')}
          </button>
        ) : (
          <>
            <button type="button" onClick={close} className={secondaryClass}>
              {t('ads_cancel', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={busy || !name.trim() || !selected}
              onClick={submit}
              className={primaryClass}
            >
              {t('ads_lead_create', 'Create the address')}
            </button>
          </>
        )}
      </div>
    </div>
  );
};

// Opens the dialogs; organizationId preselects the organization
export const useConnectSource = () => {
  const t = useT();
  const modals = useModals();
  return {
    sales: (gateway: AdSalesGatewayView, organizationId?: string) =>
      modals.openModal({
        title: t('ads_connect_gateway_title', 'Connect {{gateway}}', {
          gateway: gateway.name,
        }),
        withCloseButton: true,
        children: (close: () => void) => (
          <ConnectSourceDialog
            gateway={gateway}
            organizationId={organizationId}
            close={close}
          />
        ),
      }),
    lead: (organizationId?: string) =>
      modals.openModal({
        title: t('ads_connect_lead_source', 'Connect a lead source'),
        withCloseButton: true,
        children: (close: () => void) => (
          <ConnectLeadDialog organizationId={organizationId} close={close} />
        ),
      }),
  };
};
