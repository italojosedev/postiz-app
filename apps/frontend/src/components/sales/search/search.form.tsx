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
  SalesSearchBody,
  UsageMeterView,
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
import { SearchProgress } from '@gitroom/frontend/components/sales/search/search.progress';
import { MobileSearch } from '@gitroom/frontend/components/sales/search/mobile.search';

const RADII = [1, 5, 15, 30, 50];
const LIMITS = [20, 40, 60];
const ESTIMATE_DEBOUNCE_MS = 400;
// the longest text ProspectSearchDto accepts
const SEARCH_TEXT_MAX = 120;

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

  // the estimate follows the size of the search, once typing settles
  const estimateRef = useRef(actions.estimate);
  estimateRef.current = actions.estimate;
  useEffect(() => {
    if (!connected) {
      return;
    }
    let current = true;
    const timer = setTimeout(async () => {
      const result = await estimateRef.current(limit);
      if (current && result.ok) {
        setEstimate(result.data);
      }
    }, ESTIMATE_DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [limit, connected]);

  const fillFromPlan = () => {
    if (!plan) {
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

  const body = (): SalesSearchBody => ({
    text: text.trim(),
    limit,
    ...(city.trim() ? { city: city.trim(), radiusKm } : {}),
    ...(planId ? { planId } : {}),
  });

  const titled = sources ? withSourceTitles(sources) : [];
  const meters = titled.filter((meter) =>
    estimate?.lines.some((line) => line.sku === meter.sku)
  );
  const line = estimate && mainLine(estimate);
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

  const submit = async () => {
    setBusy(true);
    const result = await start();
    setBusy(false);
    const refused = result && 'refused' in result && result.refused;
    if (!refused) {
      return;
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
      </div>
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
            value={radiusKm}
            onChange={(event) => setRadiusKm(Number(event.target.value))}
          >
            {RADII.map((km) => (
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
            {t('sales_scraper_turn_on', 'Turn on the free scraper in Sources')}
          </Link>
        )}
      </div>
      {line && (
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
      {meters.length > 0 && (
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
        {!connected && scraperOn && (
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
          disabled={!connected || !text.trim() || busy}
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
