'use client';

import { FC, ReactNode, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { SourceBadge } from '@gitroom/frontend/components/sales/source.badge';
import {
  SalesLostReason,
  SalesSettingsView,
  SalesSourcesView,
  SalesStage,
  UsageMeterView,
  useSalesActions,
  useSalesSettings,
  useSalesSources,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { failureReason } from '@gitroom/frontend/components/sales/sales.format';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import {
  UsageMeter,
  withSourceTitles,
} from '@gitroom/frontend/components/sales/usage.meter';
import { useStageLabels } from '@gitroom/frontend/components/sales/pipeline/stage.column';
import {
  LOST_REASONS,
  useLostReasonLabels,
} from '@gitroom/frontend/components/sales/pipeline/lost.reason.modal';

const QUOTAS_URL = 'https://console.cloud.google.com/google/maps-apis/quotas';

// the stages a card goes stale in; WON and LOST are closed
const OPEN_STAGES: SalesStage[] = [
  'NEW',
  'IN_SEQUENCE',
  'REPLIED',
  'MEETING',
  'QUALIFIED',
  'PROPOSAL',
  'NEGOTIATION',
];

const Card: FC<{
  title: string;
  note?: string;
  aside?: ReactNode;
  children: ReactNode;
}> = ({ title, note, aside, children }) => (
  <section className="flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColor p-[16px]">
    <div className="flex items-start justify-between gap-[8px]">
      <div className="flex flex-col">
        <h4 className="text-[15px] font-[600]">{title}</h4>
        {!!note && (
          <span className="text-[13px] text-textItemBlur">{note}</span>
        )}
      </div>
      {aside}
    </div>
    {children}
  </section>
);

const Row: FC<{
  id: string;
  label: string;
  hint?: string;
  value: string;
  disabled: boolean;
  placeholder?: string;
  suffix?: string;
  onChange: (value: string) => void;
}> = ({ id, label, hint, value, disabled, placeholder, suffix, onChange }) => (
  <div className="flex items-center justify-between gap-[12px]">
    <label htmlFor={id} className="flex flex-col text-[14px]">
      {label}
      {!!hint && (
        <small className="text-[12px] text-textItemBlur">{hint}</small>
      )}
    </label>
    <div className="flex items-center gap-[6px]">
      <input
        id={id}
        type="number"
        min={0}
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={clsx(inputClass, '!w-[110px] text-right')}
      />
      {!!suffix && (
        <span className="text-[12px] text-textItemBlur">{suffix}</span>
      )}
    </div>
  </div>
);

const GoogleCard: FC<{
  google: SalesSourcesView['google'];
  admin: boolean;
  onChanged: () => Promise<unknown>;
}> = ({ google, admin, onChanged }) => {
  const t = useT();
  const toaster = useToaster();
  const actions = useSalesActions();
  const [apiKey, setApiKey] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const invalid = google.status === 'INVALID';
  // a connected key is never shown again; an invalid one is typed again
  const needsKey = !google.connected || invalid;

  const connect = async () => {
    setBusy(true);
    setReason('');
    const result = await actions.saveGoogleKey(apiKey.trim());
    setBusy(false);
    if (!result.ok) {
      setReason(
        failureReason(result) ||
          t('sales_key_failed', 'Could not save the key.')
      );
      return;
    }
    if (result.data && result.data.ok === false) {
      setReason(result.data.reason);
      return;
    }
    setApiKey('');
    await onChanged();
    toaster.show(t('sales_key_connected', 'Google key connected.'), 'success');
  };

  const test = async () => {
    setTesting(true);
    setReason('');
    const result = await actions.testGoogleKey();
    setTesting(false);
    if (!result.ok) {
      setReason(
        failureReason(result) ||
          t('sales_key_test_failed', 'Could not test the key.')
      );
      return;
    }
    await onChanged();
    if (result.data?.reason) {
      setReason(result.data.reason);
      return;
    }
    toaster.show(t('sales_key_works', 'The Google key works.'), 'success');
  };

  const remove = async () => {
    const approved = await deleteDialog(
      t(
        'sales_remove_key_note',
        'Remove the Google key? Searches stop until a new key is connected.'
      ),
      t('sales_remove_key_yes', 'Yes, remove it'),
      t('sales_remove_key', 'Remove key')
    );
    if (!approved) {
      return;
    }
    const result = await actions.removeGoogleKey();
    if (!result.ok) {
      toaster.show(
        failureReason(result) ||
          t('sales_remove_key_failed', 'Could not remove the key.'),
        'warning'
      );
      return;
    }
    await onChanged();
  };

  return (
    <Card
      title={t('sales_google_places', 'Google Places')}
      note={t(
        'sales_google_note',
        'Searches use your organization’s own Google key. Google bills that key.'
      )}
      aside={
        <span
          data-testid="google-status"
          className={clsx(
            'text-[13px] whitespace-nowrap',
            invalid
              ? 'text-[#f97066]'
              : google.connected
              ? 'text-[#32d583]'
              : 'text-textItemBlur'
          )}
        >
          {invalid
            ? t('sales_key_invalid', 'Key invalid')
            : google.connected
            ? t('sales_connected', 'Connected')
            : t('sales_not_connected', 'Not connected')}
        </span>
      }
    >
      {google.connected && (
        <div className="flex flex-wrap items-center justify-between gap-[8px] rounded-[10px] border border-newTableBorder p-[12px]">
          <span className="text-[13px] text-textItemBlur">
            {t('sales_key_saved', 'Key saved and hidden · Places API (New)')}
          </span>
          {admin && (
            <div className="flex gap-[8px]">
              <button
                type="button"
                disabled={testing}
                onClick={test}
                className="h-[34px] rounded-[8px] bg-btnSimple px-[14px] text-[13px] disabled:opacity-60"
              >
                {testing
                  ? t('sales_testing', 'Testing…')
                  : t('sales_test_again', 'Test again')}
              </button>
              <button
                type="button"
                onClick={remove}
                className="h-[34px] rounded-[8px] border border-newTableBorder px-[14px] text-[13px]"
              >
                {t('sales_remove', 'Remove')}
              </button>
            </div>
          )}
        </div>
      )}
      {admin && needsKey && (
        <div className="flex flex-col gap-[8px]">
          <label htmlFor="google-key" className="text-[13px] font-[500]">
            {t('sales_google_key', 'Google API key')}
          </label>
          <div className="flex gap-[8px]">
            <input
              id="google-key"
              type="password"
              autoComplete="off"
              className={inputClass}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
            <button
              type="button"
              disabled={busy || !apiKey.trim()}
              onClick={connect}
              className="h-[40px] rounded-[8px] bg-btnPrimary px-[16px] text-[14px] text-white disabled:opacity-60"
            >
              {t('sales_connect', 'Connect')}
            </button>
          </div>
        </div>
      )}
      {!!reason && (
        <span role="alert" className="text-[13px] text-[#f97066]">
          {reason}
        </span>
      )}
      <small className="text-[12px] text-textItemBlur">
        {t(
          'sales_key_stored',
          'Your Google key is stored encrypted and never shown again after you save it.'
        )}
      </small>
    </Card>
  );
};

// 6.3: each organization turns the free scraper on after this notice
const ScraperCard: FC<{
  scraper: NonNullable<SalesSourcesView['scraper']>;
  admin: boolean;
  onChanged: () => Promise<unknown>;
}> = ({ scraper, admin, onChanged }) => {
  const t = useT();
  const toaster = useToaster();
  const actions = useSalesActions();
  const [busy, setBusy] = useState(false);

  const change = async (on: boolean) => {
    if (on) {
      const approved = await deleteDialog(
        t(
          'sales_scraper_notice',
          'This collects data from Google Maps without Google’s permission, which goes against Google’s terms. Your organization chooses to use it.'
        ),
        t('sales_scraper_yes', 'Yes, turn it on'),
        t('sales_scraper_title', 'Free scraper')
      );
      if (!approved) {
        return;
      }
    }
    setBusy(true);
    const result = await actions.setScraper(on);
    setBusy(false);
    if (!result.ok) {
      toaster.show(
        failureReason(result) ||
          t('sales_scraper_failed', 'Could not change the free scraper.'),
        'warning'
      );
      return;
    }
    await onChanged();
  };

  return (
    <Card
      title={t('sales_scraper_title', 'Free scraper')}
      note={t(
        'sales_scraper_note',
        'Used after the free Google quota of the month is used up, or when there is no Google key.'
      )}
      aside={
        <input
          type="checkbox"
          role="switch"
          aria-label={t('sales_scraper_title', 'Free scraper')}
          checked={scraper.on}
          disabled={!admin || busy}
          onChange={(event) => change(event.target.checked)}
        />
      }
    >
      <p className="flex gap-[10px] rounded-[10px] border border-[#ffac30]/45 bg-[#ffac30]/10 px-[14px] py-[12px] text-[13px]">
        {t(
          'sales_scraper_notice',
          'This collects data from Google Maps without Google’s permission, which goes against Google’s terms. Your organization chooses to use it.'
        )}
      </p>
      {scraper.on && (
        <div className="flex items-center gap-[10px] text-[13px]">
          <span className="flex-1">
            {t(
              'sales_scraper_on_by',
              'Turned on by {{name}} on {{date}} · results are marked “Source: scraper”',
              {
                name: scraper.optInBy || t('sales_someone', 'someone'),
                date: scraper.optInAt
                  ? new Date(scraper.optInAt).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                    })
                  : '',
              }
            )}
          </span>
          <SourceBadge
            source="scraper"
            label={t('sales_source_scraper', 'Scraper')}
          />
        </div>
      )}
    </Card>
  );
};

type CnpjSource = NonNullable<SalesSourcesView['cnpjSearch']>[number];

// One CNPJ data provider: its own key, usage and the default choice
const CnpjCard: FC<{
  source: CnpjSource;
  meters: UsageMeterView[];
  admin: boolean;
  onChanged: () => Promise<unknown>;
}> = ({ source, meters, admin, onChanged }) => {
  const t = useT();
  const toaster = useToaster();
  const actions = useSalesActions();
  const [apiKey, setApiKey] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const invalid = source.status === 'INVALID';
  // a connected key is never shown again; an invalid one is typed again
  const needsKey = !source.connected || invalid;
  const meter = meters.find((item) => item.sku === `${source.provider}-search`);

  const connect = async () => {
    setBusy(true);
    setReason('');
    const result = await actions.saveSourceKey(source.provider, apiKey.trim());
    setBusy(false);
    if (!result.ok) {
      setReason(
        failureReason(result) ||
          t('sales_key_failed', 'Could not save the key.')
      );
      return;
    }
    setApiKey('');
    await onChanged();
    toaster.show(
      t('sales_source_key_connected', '{{title}} connected.', {
        title: source.title,
      }),
      'success'
    );
  };

  const test = async () => {
    setTesting(true);
    setReason('');
    const result = await actions.testSourceKey(source.provider);
    setTesting(false);
    if (!result.ok) {
      setReason(
        failureReason(result) ||
          t('sales_key_test_failed', 'Could not test the key.')
      );
      return;
    }
    await onChanged();
    if (result.data?.reason) {
      setReason(result.data.reason);
      return;
    }
    toaster.show(
      t('sales_source_key_works', 'The {{title}} key works.', {
        title: source.title,
      }),
      'success'
    );
  };

  const remove = async () => {
    const approved = await deleteDialog(
      t(
        'sales_remove_source_key_note',
        'Remove the {{title}} key? CNPJ searches with it stop until a new key is connected.',
        { title: source.title }
      ),
      t('sales_remove_key_yes', 'Yes, remove it'),
      t('sales_remove_key', 'Remove key')
    );
    if (!approved) {
      return;
    }
    const result = await actions.removeSourceKey(source.provider);
    if (!result.ok) {
      toaster.show(
        failureReason(result) ||
          t('sales_remove_key_failed', 'Could not remove the key.'),
        'warning'
      );
      return;
    }
    await onChanged();
  };

  const makeDefault = async () => {
    setReason('');
    const result = await actions.setCnpjProvider(source.provider);
    if (!result.ok) {
      setReason(
        failureReason(result) ||
          t('sales_cnpj_default_failed', 'Could not change the default source.')
      );
    }
  };

  return (
    <Card
      title={source.title}
      aside={
        <span
          data-testid={`${source.provider}-status`}
          className={clsx(
            'text-[13px] whitespace-nowrap',
            invalid
              ? 'text-[#f97066]'
              : source.connected
              ? 'text-[#32d583]'
              : 'text-textItemBlur'
          )}
        >
          {invalid
            ? t('sales_key_invalid', 'Key invalid')
            : source.connected
            ? t('sales_connected', 'Connected')
            : t('sales_not_connected', 'Not connected')}
        </span>
      }
    >
      <div className="flex flex-wrap items-center gap-[8px]">
        {source.plans.includes('free') && (
          <span className="rounded-full bg-[#32d583]/15 px-[8px] py-[2px] text-[11px] font-[600] text-[#32d583]">
            {t('sales_plan_free', 'Free plan')}
          </span>
        )}
        {source.plans.includes('paid') && (
          <span className="rounded-full bg-btnSimple px-[8px] py-[2px] text-[11px] font-[600] text-textItemBlur">
            {t('sales_plan_paid', 'Paid')}
          </span>
        )}
        {!!source.signupUrl && (
          <a
            href={source.signupUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[13px] underline"
          >
            {t('sales_create_account', 'Create an account')}
          </a>
        )}
      </div>
      {source.connected && (
        <div className="flex flex-wrap items-center justify-between gap-[8px] rounded-[10px] border border-newTableBorder p-[12px]">
          <span className="text-[13px] text-textItemBlur">
            {t('sales_key_hidden', 'Key saved and hidden')}
          </span>
          {admin && (
            <div className="flex gap-[8px]">
              <button
                type="button"
                disabled={testing}
                onClick={test}
                className="h-[34px] rounded-[8px] bg-btnSimple px-[14px] text-[13px] disabled:opacity-60"
              >
                {testing
                  ? t('sales_testing', 'Testing…')
                  : t('sales_test_again', 'Test again')}
              </button>
              <button
                type="button"
                onClick={remove}
                className="h-[34px] rounded-[8px] border border-newTableBorder px-[14px] text-[13px]"
              >
                {t('sales_remove', 'Remove')}
              </button>
            </div>
          )}
        </div>
      )}
      {admin && needsKey && (
        <div className="flex flex-col gap-[8px]">
          <label
            htmlFor={`cnpj-key-${source.provider}`}
            className="text-[13px] font-[500]"
          >
            {t('sales_source_key', '{{title}} key', { title: source.title })}
          </label>
          <div className="flex gap-[8px]">
            <input
              id={`cnpj-key-${source.provider}`}
              type="password"
              autoComplete="off"
              className={inputClass}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
            <button
              type="button"
              disabled={busy || !apiKey.trim()}
              onClick={connect}
              className="h-[40px] rounded-[8px] bg-btnPrimary px-[16px] text-[14px] text-white disabled:opacity-60"
            >
              {t('sales_connect', 'Connect')}
            </button>
          </div>
        </div>
      )}
      {source.connected && meter && <UsageMeter meter={meter} />}
      {!!reason && (
        <span role="alert" className="text-[13px] text-[#f97066]">
          {reason}
        </span>
      )}
      <label className="flex items-center gap-[8px] text-[13px]">
        <input
          type="radio"
          name="cnpj-provider"
          checked={source.isDefault}
          disabled={!admin || !source.connected || invalid}
          onChange={makeDefault}
        />
        {t('sales_use_for_cnpj', 'Use for CNPJ searches')}
      </label>
    </Card>
  );
};

type Form = {
  currency: 'BRL' | 'USD';
  readyFit: string;
  readyEngagement: string;
  staleDays: Record<string, string>;
  winBackDays: Record<string, string>;
  skuLimits: Record<string, string>;
};

const toText = (value?: number | null) =>
  value === null || value === undefined ? '' : String(value);

const toForm = (settings: SalesSettingsView): Form => ({
  currency: settings.currency,
  readyFit: toText(settings.readyFit),
  readyEngagement: toText(settings.readyEngagement),
  staleDays: Object.fromEntries(
    OPEN_STAGES.map((stage) => [stage, toText(settings.staleDays[stage])])
  ),
  winBackDays: Object.fromEntries(
    LOST_REASONS.map((reason) => [reason, toText(settings.winBackDays[reason])])
  ),
  skuLimits: Object.fromEntries(
    Object.entries(settings.skuLimits).map(([sku, limit]) => [
      sku,
      toText(limit),
    ])
  ),
});

const SettingsForm: FC<{
  settings: SalesSettingsView;
  sources: SalesSourcesView;
  admin: boolean;
  onSaved: () => Promise<unknown>;
}> = ({ settings, sources, admin, onSaved }) => {
  const t = useT();
  const toaster = useToaster();
  const mobile = useIsMobile();
  const actions = useSalesActions();
  const stages = useStageLabels();
  const reasons = useLostReasonLabels();
  const [form, setForm] = useState(() => toForm(settings));
  const [saving, setSaving] = useState(false);
  const readOnly = !admin;
  const days = t('sales_days', 'days');
  const meters = withSourceTitles(sources);

  const setGroup =
    (group: 'staleDays' | 'winBackDays' | 'skuLimits') =>
    (key: string) =>
    (value: string) =>
      setForm({ ...form, [group]: { ...form[group], [key]: value } });

  const save = async () => {
    const whole = (value: string) =>
      value.trim() === '' ? NaN : Number(value);
    const readyFit = whole(form.readyFit);
    const readyEngagement = whole(form.readyEngagement);
    const staleDays = Object.fromEntries(
      OPEN_STAGES.map((stage) => [stage, whole(form.staleDays[stage])])
    );
    // an empty win-back field means "never"
    const winBackDays = Object.fromEntries(
      LOST_REASONS.map((reason) => [
        reason,
        form.winBackDays[reason].trim() === ''
          ? null
          : Number(form.winBackDays[reason]),
      ])
    );
    const skuLimits = Object.fromEntries(
      Object.entries(form.skuLimits).map(([sku, limit]) => [sku, whole(limit)])
    );
    const numbers = [
      readyFit,
      readyEngagement,
      ...Object.values(staleDays),
      ...Object.values(winBackDays).filter((value) => value !== null),
      ...Object.values(skuLimits),
    ] as number[];
    if (!numbers.every((value) => Number.isInteger(value) && value >= 0)) {
      toaster.show(
        t('sales_settings_invalid', 'Fill every number with a whole value.'),
        'warning'
      );
      return;
    }
    setSaving(true);
    const result = await actions.saveSettings({
      currency: form.currency,
      readyFit,
      readyEngagement,
      staleDays,
      winBackDays,
      skuLimits,
    } as SalesSettingsView);
    setSaving(false);
    if (!result.ok) {
      toaster.show(
        failureReason(result) ||
          t('sales_settings_failed', 'Could not save the settings.'),
        'warning'
      );
      return;
    }
    await onSaved();
    toaster.show(t('sales_settings_saved', 'Settings saved.'), 'success');
  };

  return (
    <>
      <div className="flex items-start justify-between gap-[12px]">
        <div className="flex flex-col">
          <h3 className="text-[18px]">
            {t('sales_sources_title', 'Sources and settings')}
          </h3>
          <span className="text-[13px] text-textItemBlur">
            {t(
              'sales_sources_note',
              'Where businesses come from, what it costs, and how deals are scored.'
            )}
          </span>
        </div>
        {admin && (
          <button
            type="button"
            disabled={saving}
            onClick={save}
            className="h-[40px] rounded-[8px] bg-btnPrimary px-[16px] text-[14px] text-white disabled:opacity-60"
          >
            {t('sales_save_settings', 'Save settings')}
          </button>
        )}
      </div>
      {readOnly && (
        <span className="text-[13px] text-textItemBlur">
          {t(
            'sales_admin_only_settings',
            'Only an admin can change sources and settings.'
          )}
        </span>
      )}
      {!!sources.cnpjSearch?.length && (
        <section className="flex flex-col gap-[12px]">
          <div className="flex flex-col">
            <h4 className="text-[15px] font-[600]">
              {t('sales_cnpj_title', 'CNPJ search (CNAE + city)')}
            </h4>
            <span className="text-[13px] text-textItemBlur">
              {t(
                'sales_cnpj_note',
                'Data from the Receita Federal registry. Phones and e-mails are often the accountant’s.'
              )}
            </span>
          </div>
          <div
            className={clsx(
              'grid gap-[14px] items-start',
              mobile ? 'grid-cols-1' : 'grid-cols-3'
            )}
          >
            {sources.cnpjSearch.map((source) => (
              <CnpjCard
                key={source.provider}
                source={source}
                meters={meters}
                admin={admin}
                onChanged={onSaved}
              />
            ))}
          </div>
        </section>
      )}
      <div
        className={clsx(
          'grid gap-[14px] items-start',
          mobile ? 'grid-cols-1' : 'grid-cols-2'
        )}
      >
        <div className="flex flex-col gap-[14px]">
          <GoogleCard
            google={sources.google}
            admin={admin}
            onChanged={onSaved}
          />
          {sources.scraper?.available && (
            <ScraperCard
              scraper={sources.scraper}
              admin={admin}
              onChanged={onSaved}
            />
          )}
          <Card
            title={t('sales_usage_title', 'Usage this month')}
            note={t('sales_usage_card_note', 'Counted by Postiz')}
          >
            {meters.map((meter) => (
              <UsageMeter key={meter.sku} meter={meter} />
            ))}
            <small className="text-[12px] text-textItemBlur">
              {t(
                'sales_quota_note',
                'Google’s free calls belong to your whole Google billing account. Set a quota in Google Cloud too.'
              )}{' '}
              <a
                href={QUOTAS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                {t('sales_quota_link', 'Open Google Cloud quotas')}
              </a>
            </small>
          </Card>
          <Card
            title={t('sales_limits_title', 'Monthly limit per SKU')}
            note={t(
              'sales_limits_note',
              'Above the limit Postiz refuses to call the source with this key until an admin raises it. A source without a limit is only counted.'
            )}
          >
            {meters.map((meter) => (
              <Row
                key={meter.sku}
                id={`limit-${meter.sku}`}
                label={meter.label}
                hint={t('sales_free_cap', 'Free cap {{cap}}', {
                  cap: meter.freeCap,
                })}
                value={form.skuLimits[meter.sku] ?? toText(meter.hardLimit)}
                disabled={readOnly}
                onChange={setGroup('skuLimits')(meter.sku)}
              />
            ))}
          </Card>
        </div>
        <div className="flex flex-col gap-[14px]">
          <Card
            title={t('sales_scores_title', 'Scores')}
            note={t(
              'sales_scores_note',
              'A deal is “Ready for a call” when both pass.'
            )}
          >
            <Row
              id="ready-fit"
              label={t('sales_fit_at_least', 'Fit at least')}
              value={form.readyFit}
              disabled={readOnly}
              onChange={(value) => setForm({ ...form, readyFit: value })}
            />
            <Row
              id="ready-engagement"
              label={t('sales_engagement_at_least', 'Engagement at least')}
              value={form.readyEngagement}
              disabled={readOnly}
              onChange={(value) => setForm({ ...form, readyEngagement: value })}
            />
          </Card>
          <Card
            title={t('sales_stale_title', 'Stale after')}
            note={t('sales_stale_note', 'Days a card may stay in a stage.')}
          >
            {OPEN_STAGES.map((stage) => (
              <Row
                key={stage}
                id={`stale-${stage}`}
                label={stages[stage]}
                suffix={days}
                value={form.staleDays[stage]}
                disabled={readOnly}
                onChange={setGroup('staleDays')(stage)}
              />
            ))}
          </Card>
          <Card
            title={t('sales_win_back_title', 'Win back after')}
            note={t(
              'sales_win_back_note',
              'Per lost reason. Lost deals are never changed; a new win-back deal is created. Empty means never.'
            )}
          >
            {LOST_REASONS.map((reason: SalesLostReason) => (
              <Row
                key={reason}
                id={`winback-${reason}`}
                label={reasons[reason]}
                placeholder={t('sales_never', 'Never')}
                suffix={days}
                value={form.winBackDays[reason]}
                disabled={readOnly}
                onChange={setGroup('winBackDays')(reason)}
              />
            ))}
          </Card>
          <Card title={t('sales_currency', 'Currency')}>
            <select
              aria-label={t('sales_currency', 'Currency')}
              className={inputClass}
              disabled={readOnly}
              value={form.currency}
              onChange={(event) =>
                setForm({
                  ...form,
                  currency: event.target.value as 'BRL' | 'USD',
                })
              }
            >
              <option value="BRL">BRL</option>
              <option value="USD">USD</option>
            </select>
          </Card>
        </div>
      </div>
      <div className="flex gap-[16px]">
        <Link
          href="/sales/settings/mailboxes"
          className="text-[13px] underline self-start"
        >
          {t('sales_mailboxes', 'Mailboxes')}
        </Link>
        <Link
          href="/sales/settings/opt-outs"
          className="text-[13px] underline self-start"
        >
          {t('sales_opt_out_link', 'Opt-out list')}
        </Link>
      </div>
    </>
  );
};

// S#9 and mobile 26: the Google key, usage and limits, and the pipeline rules
export const SourcesSettings: FC = () => {
  const t = useT();
  const user = useUser();
  const admin = user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';
  const sources = useSalesSources();
  const settings = useSalesSettings();
  const failed = sources.error || settings.error;

  const body = failed ? (
    <div className="rounded-[10px] border border-[#f97066]/50 p-[12px] text-[#f97066]">
      {t('sales_settings_load_failed', 'The settings could not be loaded.')}
    </div>
  ) : sources.data && settings.data ? (
    <SettingsForm
      settings={settings.data}
      sources={sources.data}
      admin={admin}
      onSaved={() => Promise.all([sources.mutate(), settings.mutate()])}
    />
  ) : (
    <span className="text-textItemBlur">{t('sales_loading', 'Loading…')}</span>
  );

  return (
    <SalesLayout active="settings">
      <div className="flex flex-col gap-[14px]">
        {body}
        <Link href="/sales/privacy" className="text-[13px] text-textItemBlur">
          {t('sales_privacy_link', 'Privacy and data erasure (LGPD)')}
        </Link>
      </div>
    </SalesLayout>
  );
};
