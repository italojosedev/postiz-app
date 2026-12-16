'use client';

import { FC, ReactNode, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import {
  SalesEstimate,
  SalesIbgeCnae,
  SalesIbgeMunicipality,
  SalesSearchBody,
  SalesStartSearchResult,
  UsageMeterView,
  useIbgeCentre,
  useSalesActions,
  useSalesPlans,
  useSalesSearches,
  useSalesSources,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { useIsMobile } from '@gitroom/frontend/components/ads/ads.hooks';
import { serverMessage } from '@gitroom/frontend/components/ads/ads.format';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import {
  UsageMeter,
  withSourceTitles,
} from '@gitroom/frontend/components/sales/usage.meter';
import { SourceBadge } from '@gitroom/frontend/components/sales/source.badge';
import {
  mainLine,
  QuotaDialog,
  QuotaReason,
} from '@gitroom/frontend/components/sales/search/quota.dialog';
import {
  CnaePicker,
  CNAE_MAX,
  useSettled,
} from '@gitroom/frontend/components/sales/search/cnae.picker';
import { CityPicker } from '@gitroom/frontend/components/sales/search/city.picker';
import { SearchProgress } from '@gitroom/frontend/components/sales/search/search.progress';
import { MobileSearch } from '@gitroom/frontend/components/sales/search/mobile.search';

// each source offers the ones up to its own widest radius
const RADII = [1, 5, 15, 30, 50, 100];
const LIMITS = [20, 40, 60];
const CNPJ_LIMITS = [50, 100, 200];
const ESTIMATE_DEBOUNCE_MS = 400;
// the longest text ProspectSearchDto accepts
const SEARCH_TEXT_MAX = 120;

// 56.11-2/01 -> 5611201, as the search takes it
const cnaeDigits = (value: string) => value.replace(/[\s./-]/g, '');

// "Enterprise (phone, website, rating)" is named "Enterprise" in a sentence
const skuName = (label: string) => label.split(' (')[0];

const Field: FC<{ label: string; htmlFor: string; children: ReactNode }> = ({
  label,
  htmlFor,
  children,
}) => (
  <div className="flex flex-col gap-[4px] flex-1 min-w-[120px]">
    <label htmlFor={htmlFor} className="text-[13px] font-[500]">
      {label}
    </label>
    {children}
  </div>
);

// S#2 / #21: what to look for, where, how many, then the estimate of what the
// search costs on the Google key before anything runs
export const SearchForm: FC = () => {
  const t = useT();
  const router = useRouter();
  const toaster = useToaster();
  const modals = useModals();
  const user = useUser();
  const admin = user?.role === 'ADMIN' || user?.role === 'SUPERADMIN';
  const actions = useSalesActions();
  const { data: sources } = useSalesSources();
  const { data: plans } = useSalesPlans();
  const [mode, setMode] = useState<'places' | 'cnpj'>('places');
  const [cnaes, setCnaes] = useState<SalesIbgeCnae[]>([]);
  const [municipality, setMunicipality] =
    useState<SalesIbgeMunicipality | null>(null);
  const [cnpjLimit, setCnpjLimit] = useState(200);
  const [chosenProvider, setChosenProvider] = useState('');
  const [planId, setPlanId] = useState('');
  const [text, setText] = useState('');
  const [city, setCity] = useState('');
  const [radiusKm, setRadiusKm] = useState(5);
  const [limit, setLimit] = useState(60);
  const [estimate, setEstimate] = useState<SalesEstimate>();
  const [busy, setBusy] = useState(false);
  const connected = !!sources?.google.connected;
  const scraper = sources?.scraper;
  const scraperOn = !!scraper?.available && scraper.on;
  // available but off: only an admin can turn it on
  const scraperOff = !!scraper?.available && !scraper.on && admin;
  const plan = plans?.find((p) => p.id === planId);
  const cnpj = mode === 'cnpj';
  // with no Google key the search runs on the scraper; 50 km until the
  // sources load
  const maxRadiusKm =
    (!connected && scraperOn
      ? scraper?.maxRadiusKm
      : sources?.google.maxRadiusKm) ?? 50;
  const radii = RADII.filter((km) => km <= maxRadiusKm);
  const radius = Math.min(radiusKm, radii[radii.length - 1]);
  const centreCity = useSettled(cnpj ? '' : city);
  const { data: centre } = useIbgeCentre(centreCity);
  const cnpjSources = (sources?.cnpjSearch || []).filter(
    (source) => source.connected && source.status !== 'INVALID'
  );
  // the default one, until another is picked
  const provider =
    cnpjSources.find((source) => source.provider === chosenProvider) ||
    cnpjSources.find((source) => source.isDefault) ||
    cnpjSources[0];
  const providerId = provider?.provider;

  // the estimate follows the size of the search, once typing settles
  const estimateRef = useRef(actions.estimate);
  estimateRef.current = actions.estimate;
  useEffect(() => {
    if (cnpj ? !providerId : !connected) {
      return;
    }
    let current = true;
    const timer = setTimeout(async () => {
      const result = await (cnpj
        ? estimateRef.current(cnpjLimit, providerId)
        : estimateRef.current(limit));
      if (current) {
        setEstimate(result.ok ? result.data : undefined);
      }
    }, ESTIMATE_DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [limit, cnpjLimit, providerId, connected, cnpj]);

  const fillFromPlan = () => {
    if (!plan) {
      return;
    }
    if (cnpj) {
      // the categories that are CNAE codes; the name comes with the picker
      const codes = plan.icp.categories
        .map(cnaeDigits)
        .filter((code) => /^\d{7}$/.test(code))
        .slice(0, CNAE_MAX);
      setCnaes(codes.map((code) => ({ code, label: '' })));
      return;
    }
    // the categories that fit the search text, whole ones only
    setText(
      plan.icp.categories.reduce((text, category) => {
        const next = text ? `${text}, ${category}` : category;
        return next.length <= SEARCH_TEXT_MAX ? next : text;
      }, '')
    );
    if (plan.icp.city) {
      setCity(plan.icp.city);
    }
    if (plan.icp.radiusKm && RADII.includes(plan.icp.radiusKm)) {
      setRadiusKm(plan.icp.radiusKm);
    }
  };

  const body = (): SalesSearchBody =>
    cnpj
      ? {
          mode: 'cnpj',
          provider: provider?.provider,
          cnaes: cnaes.map((item) => item.code),
          municipalityCode: municipality?.code,
          limit: cnpjLimit,
          ...(planId ? { planId } : {}),
        }
      : placesBody();

  const placesBody = (): SalesSearchBody => ({
    text: text.trim(),
    limit,
    ...(city.trim() ? { city: city.trim(), radiusKm: radius } : {}),
    ...(planId ? { planId } : {}),
  });

  const titled = sources ? withSourceTitles(sources) : [];
  const meters = titled.filter((meter) =>
    estimate?.lines.some((line) => line.sku === meter.sku)
  );
  const line = estimate && mainLine(estimate);
  const cnpjMeter = titled.find(
    (meter) => meter.sku === `${provider?.provider}-search`
  );
  const cnpjLine = estimate?.lines.find(
    (item) => item.sku === `${providerId}-search`
  );
  const label = skuName(
    titled.find((meter) => meter.sku === line?.sku)?.label || line?.sku || ''
  );

  // Starts the search; answers the reason the server still holds it back
  const start = async (confirm?: 'continue_on_key' | 'use_scraper') => {
    const result = await actions.startSearch({
      ...body(),
      ...(confirm ? { confirm } : {}),
    });
    if (!result.ok) {
      toaster.show(
        ('body' in result && serverMessage(result.body)) ||
          t('sales_search_failed', 'The search could not start.'),
        'warning'
      );
      return undefined;
    }
    if ('id' in result.data) {
      router.push(`/sales/search/${result.data.id}`);
      return { started: true as const };
    }
    return { refused: result.data };
  };

  // the free scraper answers instead of Google, only after the person chose it
  const useScraper = async (close?: () => void) => {
    setBusy(true);
    const result = await start('use_scraper');
    setBusy(false);
    if (result && 'started' in result) {
      close?.();
    }
  };

  // a CNPJ search past the free quota waits for the person, as on Google
  const submitRefusedCnpj = (
    refused: Extract<SalesStartSearchResult, { ok: false }>
  ) => {
    if (refused.reason === 'HARD_LIMIT') {
      return toaster.show(
        t(
          'sales_cnpj_hard_limit',
          'This source reached its monthly limit. An admin can raise it in Sources.'
        ),
        'warning'
      );
    }
    if (refused.reason === 'NO_KEY') {
      return toaster.show(
        t('sales_cnpj_no_key', 'Connect a CNPJ source in Sources first'),
        'warning'
      );
    }
    modals.openModal({
      title: t(
        'sales_cnpj_quota_title',
        'This search passes your free quota of {{title}}',
        { title: provider?.title || '' }
      ),
      withCloseButton: true,
      children: (close) => (
        <QuotaDialog
          reason={refused.reason as QuotaReason}
          estimate={refused.estimate}
          limit={cnpjLimit}
          label={cnpjMeter?.label || provider?.title || ''}
          close={close}
          continueLabel={t(
            'sales_cnpj_continue_on_key',
            'Continue on my {{title}} key',
            { title: provider?.title || '' }
          )}
          onContinue={async () => {
            const again = await start('continue_on_key');
            if (again && 'started' in again) {
              close();
              return undefined;
            }
            return again && again.refused.reason === 'HARD_LIMIT'
              ? 'HARD_LIMIT'
              : undefined;
          }}
        />
      ),
    });
  };

  const submit = async () => {
    setBusy(true);
    const result = await start();
    setBusy(false);
    const refused = result && 'refused' in result && result.refused;
    if (!refused) {
      return;
    }
    if (cnpj) {
      return submitRefusedCnpj(refused);
    }
    if (refused.reason === 'NO_KEY') {
      return toaster.show(
        t('sales_no_key', 'Connect a Google key in Settings first.'),
        'warning'
      );
    }
    modals.openModal({
      title: t(
        'sales_quota_title',
        'This search passes your free Google quota'
      ),
      withCloseButton: true,
      children: (close) => (
        <QuotaDialog
          reason={refused.reason as QuotaReason}
          estimate={refused.estimate}
          limit={limit}
          label={label}
          close={close}
          scraperOff={scraperOff}
          onUseScraper={scraperOn ? () => useScraper(close) : undefined}
          onContinue={async () => {
            const again = await start('continue_on_key');
            if (again && 'started' in again) {
              close();
              return undefined;
            }
            return again && again.refused.reason === 'HARD_LIMIT'
              ? 'HARD_LIMIT'
              : undefined;
          }}
        />
      ),
    });
  };

  return (
    <div className="flex flex-col gap-[16px] rounded-[12px] border border-newTableBorder p-[16px]">
      <div className="flex flex-col">
        <b className="text-[15px]">{t('sales_new_search', 'New search')}</b>
        <span className="text-[12px] text-textItemBlur">
          {t(
            'sales_new_search_note',
            'The plan fills what to look for and where. You can change both.'
          )}
        </span>
      </div>
      <div
        role="radiogroup"
        aria-label={t('sales_search_mode', 'Where to look')}
        className="inline-flex gap-[4px] self-start rounded-[8px] border border-newTableBorder p-[4px]"
      >
        {(['places', 'cnpj'] as const).map((item) => (
          <button
            key={item}
            type="button"
            role="radio"
            aria-checked={mode === item}
            onClick={() => {
              setMode(item);
              setEstimate(undefined);
            }}
            className={
              mode === item
                ? 'h-[32px] rounded-[6px] bg-btnPrimary px-[12px] text-[13px] text-white'
                : 'h-[32px] rounded-[6px] px-[12px] text-[13px]'
            }
          >
            {item === 'places'
              ? t('sales_mode_places', 'Google Maps')
              : t('sales_mode_cnpj', 'CNPJ (CNAE + city)')}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-[12px]">
        <Field label={t('sales_plan', 'Sales plan')} htmlFor="search-plan">
          <select
            id="search-plan"
            className={inputClass}
            value={planId}
            onChange={(event) => setPlanId(event.target.value)}
          >
            <option value="">{t('sales_no_plan', 'No plan')}</option>
            {(plans || []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </Field>
        {!cnpj && (
          <Field
            label={t('sales_what_to_look_for', 'What to look for')}
            htmlFor="search-text"
          >
            <input
              id="search-text"
              className={inputClass}
              value={text}
              maxLength={SEARCH_TEXT_MAX}
              onChange={(event) => setText(event.target.value)}
            />
            <button
              type="button"
              disabled={!plan}
              onClick={fillFromPlan}
              className="self-start text-[12px] underline disabled:no-underline disabled:opacity-50"
            >
              {t('sales_use_plan_icp', 'Use plan ICP')}
            </button>
          </Field>
        )}
        {cnpj && (
          <div className="flex flex-1 items-end pb-[6px]">
            <button
              type="button"
              disabled={!plan}
              onClick={fillFromPlan}
              className="text-[12px] underline disabled:no-underline disabled:opacity-50"
            >
              {t('sales_use_plan_icp', 'Use plan ICP')}
            </button>
          </div>
        )}
      </div>
      {cnpj && (
        <>
          <CnaePicker id="search-cnae" value={cnaes} onChange={setCnaes} />
          <div className="flex flex-wrap gap-[12px]">
            <div className="flex-[2] min-w-[200px]">
              <CityPicker
                id="search-municipality"
                value={municipality}
                onChange={setMunicipality}
              />
            </div>
            <Field
              label={t('sales_at_most', 'At most')}
              htmlFor="search-cnpj-limit"
            >
              <select
                id="search-cnpj-limit"
                className={inputClass}
                value={cnpjLimit}
                onChange={(event) => setCnpjLimit(Number(event.target.value))}
              >
                {CNPJ_LIMITS.map((count) => (
                  <option key={count} value={count}>
                    {t('sales_businesses_count', '{{count}} businesses', {
                      count,
                    })}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {provider ? (
            <Field
              label={t('sales_source', 'Source')}
              htmlFor="search-cnpj-source"
            >
              <select
                id="search-cnpj-source"
                className={inputClass}
                value={provider.provider}
                onChange={(event) => setChosenProvider(event.target.value)}
              >
                {cnpjSources.map((source) => (
                  <option key={source.provider} value={source.provider}>
                    {source.title}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            sources && (
              <Link href="/sales/settings" className="text-[13px] underline">
                {t(
                  'sales_connect_cnpj_source',
                  'Connect a CNPJ source in Sources'
                )}
              </Link>
            )
          )}
          {!!cnpjMeter && (
            <div className="rounded-[8px] border border-btnPrimary/50 bg-btnPrimary/10 px-[14px] py-[12px] text-[13px]">
              <b className="font-[600]">
                {cnpjLine
                  ? t(
                      'sales_cnpj_estimate_needs',
                      'Up to {{limit}} businesses · uses {{needed}} of your {{cap}} free {{label}} records this month',
                      {
                        limit: cnpjLimit,
                        needed: new Intl.NumberFormat('en-US').format(
                          cnpjLine.needed
                        ),
                        cap: new Intl.NumberFormat('en-US').format(
                          cnpjLine.freeCap
                        ),
                        label: cnpjMeter.label,
                      }
                    )
                  : t(
                      'sales_cnpj_estimate',
                      'Up to {{limit}} businesses · {{label}} counts one record per business',
                      { limit: cnpjLimit, label: cnpjMeter.label }
                    )}
              </b>
              <UsageMeter meter={cnpjMeter} />
            </div>
          )}
          <p className="rounded-[8px] border border-[#ffac30]/45 bg-[#ffac30]/10 px-[14px] py-[12px] text-[13px]">
            {t(
              'sales_cnpj_phones_note',
              'Phones and e-mails in the registry are often the accountant’s. Check before you reach out.'
            )}
          </p>
        </>
      )}
      {!cnpj && (
        <>
          <div className="flex flex-wrap gap-[12px]">
            <Field label={t('sales_where', 'Where')} htmlFor="search-city">
              <input
                id="search-city"
                className={inputClass}
                value={city}
                maxLength={120}
                onChange={(event) => setCity(event.target.value)}
              />
            </Field>
            <Field label={t('sales_radius', 'Radius')} htmlFor="search-radius">
              <select
                id="search-radius"
                className={inputClass}
                value={radius}
                onChange={(event) => setRadiusKm(Number(event.target.value))}
              >
                {radii.map((km) => (
                  <option key={km} value={km}>{`${km} km`}</option>
                ))}
              </select>
            </Field>
            <Field label={t('sales_at_most', 'At most')} htmlFor="search-limit">
              <select
                id="search-limit"
                className={inputClass}
                value={limit}
                onChange={(event) => setLimit(Number(event.target.value))}
              >
                {LIMITS.map((count) => (
                  <option key={count} value={count}>
                    {t('sales_businesses_count', '{{count}} businesses', {
                      count,
                    })}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {!!centreCity && centreCity === city.trim() && centre && (
            <span className="text-[12px] text-textItemBlur">
              {centre.status === 'found'
                ? t(
                    'sales_search_centre',
                    'Centre: {{city}} ({{state}}), radius of {{radius}} km',
                    {
                      city: centre.municipality.name,
                      state: centre.municipality.state,
                      radius,
                    }
                  )
                : centre.status === 'ambiguous'
                ? t(
                    'sales_search_centre_ambiguous',
                    'More than one city has this name: type "City, UF" to use the radius.'
                  )
                : t(
                    'sales_search_centre_not_found',
                    'City not found in IBGE: the search uses the name only, with no radius.'
                  )}
            </span>
          )}
          <div className="flex flex-col gap-[4px]">
            <span className="text-[13px] font-[500]">
              {t('sales_source', 'Source')}
            </span>
            <div className="rounded-[8px] border border-newTableBorder px-[12px] py-[10px] text-[14px]">
              {t('sales_source_google', 'Google Places · your key')}
            </div>
            {sources && !connected && (
              <Link href="/sales/settings" className="text-[13px] underline">
                {t('sales_connect_key', 'Connect a Google key in Settings')}
              </Link>
            )}
            {sources && !connected && scraperOff && (
              <Link href="/sales/settings" className="text-[13px] underline">
                {t(
                  'sales_scraper_turn_on',
                  'Turn on the free scraper in Sources'
                )}
              </Link>
            )}
          </div>
        </>
      )}
      {!cnpj && line && (
        <div className="rounded-[8px] border border-btnPrimary/50 bg-btnPrimary/10 px-[14px] py-[12px] text-[13px]">
          <b className="font-[600]">
            {t(
              'sales_estimate',
              'About {{limit}} businesses · uses {{needed}} of your {{cap}} free {{label}} calls this month (Google)',
              {
                limit,
                needed: new Intl.NumberFormat('en-US').format(line.needed),
                cap: new Intl.NumberFormat('en-US').format(line.freeCap),
                label,
              }
            )}
          </b>
          <p className="text-textItemBlur">
            {t(
              'sales_estimate_note',
              'Counted by Postiz. Google counts free calls for your whole Google billing account, including use outside Postiz.'
            )}
          </p>
        </div>
      )}
      {!cnpj && meters.length > 0 && (
        <div className="flex flex-col gap-[12px]">
          {meters.map((meter: UsageMeterView) => (
            <UsageMeter key={meter.sku} meter={meter} />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-[12px] justify-between">
        <span className="flex-1 min-w-[200px] text-[12px] text-textItemBlur">
          {t(
            'sales_search_note',
            'Results open in a review list. Website checks and CNPJ lookups run for every business found.'
          )}
        </span>
        {!cnpj && !connected && scraperOn && (
          <button
            type="button"
            disabled={!text.trim() || busy}
            onClick={() => useScraper()}
            className="h-[44px] px-[24px] rounded-[8px] bg-btnSimple disabled:opacity-50"
          >
            {t('sales_use_scraper', 'Use the free scraper')}
          </button>
        )}
        <button
          type="button"
          disabled={
            busy ||
            (cnpj
              ? !provider || !cnaes.length || !municipality
              : !connected || !text.trim())
          }
          onClick={submit}
          className="h-[44px] px-[32px] rounded-[8px] bg-btnPrimary text-white font-[600] disabled:opacity-50"
        >
          {t('sales_search', 'Search')}
        </button>
      </div>
    </div>
  );
};

// The searches of the organization, newest first: running ones show progress,
// the others lead to their review list
export const RecentSearches: FC = () => {
  const t = useT();
  const { data: searches } = useSalesSearches();

  if (!searches?.length) {
    return null;
  }

  return (
    <div className="flex flex-col gap-[10px]">
      <b className="text-[15px]">
        {t('sales_recent_searches', 'Recent searches')}
      </b>
      {searches.map((item) => (
        <div
          key={item.id}
          className="flex flex-wrap items-center gap-[12px] rounded-[10px] border border-newTableBorder p-[12px] text-[13px]"
        >
          <div className="flex-1 min-w-[160px] flex flex-col gap-[4px]">
            <b className="text-[14px]">
              {item.query.origin ||
                [item.query.text, item.query.city].filter(Boolean).join(' · ')}
            </b>
            <SourceBadge
              source={item.query.origin ? 'csv' : 'google'}
              label={
                item.query.origin
                  ? t('sales_source_csv', 'CSV')
                  : t('sales_source_google_maps', 'Google Maps')
              }
            />
          </div>
          <div className="flex-1 min-w-[160px]">
            {item.status === 'RUNNING' && <SearchProgress search={item} />}
            {item.status === 'DONE' && (
              <span>
                {t('sales_found', '{{count}} found', { count: item.found })}
              </span>
            )}
            {item.status === 'FAILED' && (
              <span className="text-[#f97066]">
                {item.failure ||
                  t('sales_search_not_finished', 'The search did not finish')}
              </span>
            )}
          </div>
          <Link href={`/sales/search/${item.id}`} className="underline">
            {item.status === 'FAILED'
              ? t('sales_try_again', 'Try again')
              : t('sales_review', 'Review')}
          </Link>
        </div>
      ))}
    </div>
  );
};

// S#2 (desktop) and #21 (mobile)
export const FindBusinesses: FC = () => {
  const t = useT();
  const mobile = useIsMobile();

  return (
    <SalesLayout active="find">
      {mobile ? (
        <MobileSearch>
          <SearchForm />
          <RecentSearches />
        </MobileSearch>
      ) : (
        <>
          <div className="flex flex-col">
            <h3 className="text-[18px]">
              {t('sales_find', 'Find businesses')}
            </h3>
            <span className="text-[13px] text-textItemBlur">
              {t(
                'sales_find_sub',
                'Search Google Maps for businesses that match a plan. You review every result before anything happens.'
              )}
            </span>
          </div>
          <SearchForm />
          <RecentSearches />
        </>
      )}
    </SalesLayout>
  );
};
