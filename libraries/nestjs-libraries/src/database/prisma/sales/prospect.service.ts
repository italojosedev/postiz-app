import { HttpException, Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { createHash } from 'crypto';
import {
  Prisma,
  ProspectSearch,
  SalesLostReason,
  SalesPlan,
  SalesStage,
  SalesSuppressionKind,
} from '@prisma/client';
import { ApplicationFailure, TypedSearchAttributes } from '@temporalio/common';
import { TemporalService } from 'nestjs-temporal-core';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import {
  CandidateShow,
  ProspectRepository,
  ProspectSearchQuery,
} from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.repository';
import { SalesRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.repository';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import {
  CnpjLookupResult,
  distanceKm,
  kmFromCentre,
  ProspectBounds,
  ProspectSourceAbstract,
  ProspectSourceError,
  RawCandidate,
} from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';
import { PLACES_SKUS } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import {
  CNPJ_SEARCH_CNAES_MAX,
  CNPJ_SEARCH_LIMIT_MAX,
  ProspectSearchDto,
  SEARCH_LIMIT_MAX,
  SEARCH_RADIUS_MAX_KM,
} from '@gitroom/nestjs-libraries/dtos/sales/prospect.search.dto';
import {
  ProspectAcceptDto,
  ProspectDiscardDto,
} from '@gitroom/nestjs-libraries/dtos/sales/prospect.review.dto';
import type { SalesSettingsDto } from '@gitroom/nestjs-libraries/dtos/sales/sales.settings.dto';
import { getSsrfSafeFetch } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { organizationId } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';
import { truncateForTemporal } from '@gitroom/nestjs-libraries/integrations/social.abstract';

// One definition of the free caps, kept next to the provider that bills them
export { PLACES_SKUS };

export const WEBSITE_TIMEOUT_MS = 5000;
export const WEBSITE_MAX_BYTES = 512_000;
export { SEARCH_LIMIT_MAX, CNPJ_SEARCH_LIMIT_MAX };
export const SEARCH_STALE_MINUTES = 30;

// Hosts many businesses share (a profile, a chat link, a link page): never
// the business's own site, so never a domain to dedupe or suppress by
export const SHARED_HOSTS = [
  'instagram.com',
  'facebook.com',
  'fb.com',
  'm.facebook.com',
  'wa.me',
  'api.whatsapp.com',
  'whatsapp.com',
  'linktr.ee',
  'linkedin.com',
  'tiktok.com',
  'youtube.com',
  'x.com',
  'twitter.com',
  'sites.google.com',
  'google.com',
  'g.page',
  'maps.app.goo.gl',
  'goo.gl',
  'bit.ly',
  'ifood.com.br',
  'business.site',
];

export const FIT_POINTS = {
  no_website: 20,
  site_down: 10,
  low_rating: 15,
  icp_category: 20,
  in_radius: 10,
  new_company: 10,
  has_phone: 5,
  has_email: 10,
};

// Defaults of the settings, an organization overrides them one by one.
// They live here (not in sales.service.ts) because that service injects this one
export const STALE_DAYS: Partial<Record<SalesStage, number>> = {
  NEW: 7,
  IN_SEQUENCE: 21,
  REPLIED: 3,
  MEETING: 7,
  QUALIFIED: 7,
  PROPOSAL: 10,
  NEGOTIATION: 14,
};

export const WIN_BACK_DAYS: Record<SalesLostReason, number | null> = {
  PRICE: 60,
  TIMING: 90,
  NO_ANSWER: 120,
  COMPETITOR: 180,
  NOT_ICP: null,
  OTHER: null,
  OPTED_OUT: null,
};

const NEAR_RATIO = 0.8;
const KEY_ROLE = 'search';
const SCRAPER_ROLE = 'scraper';
const CNPJ_ROLE = 'cnpj';
const CNPJ_SEARCH_ROLE = 'cnpj-search';
const ADMIN_ROLES = ['ADMIN', 'SUPERADMIN'];
// thrown as non retryable: a retry would bill the source again for nothing
const STOP = 'prospect_search_stop';
const FAILURE_MAX = 2_000;
const LOW_RATING = 4;
const FEW_REVIEWS = 10;
const NEW_COMPANY_MONTHS = 12;
const SCRUB_BATCH = 500;

export type UsageMeterView = {
  sku: string;
  label: string;
  used: number;
  freeCap: number;
  // null: a paid-only SKU (no free cap) with no limit set by an admin
  hardLimit: number | null;
  state: 'ok' | 'near' | 'full';
};

export type SalesSourcesView = {
  google: {
    connected: boolean;
    status: 'CONNECTED' | 'INVALID' | null;
    updatedAt: string | null;
    maxRadiusKm: number;
  };
  usage: UsageMeterView[];
  cnpjSearch: {
    provider: string;
    title: string;
    plans: ('free' | 'paid')[];
    signupUrl: string | null;
    connected: boolean;
    status: 'CONNECTED' | 'INVALID' | null;
    updatedAt: string | null;
    isDefault: boolean;
  }[];
  scraper: {
    available: boolean;
    on: boolean;
    optInAt: string | null;
    optInBy: string | null;
    maxRadiusKm: number;
  };
};

export type ProspectEstimate = {
  lines: {
    sku: string;
    needed: number;
    used: number;
    freeCap: number;
    hardLimit: number | null;
  }[];
  passesFree: boolean;
  passesHard: boolean;
  noKey: boolean;
};

export type FitKey = keyof typeof FIT_POINTS;
export type FitDisqualified =
  | 'closed'
  | 'out_of_icp'
  | 'customer'
  | 'suppressed';

export type FitResult = {
  score: number;
  parts: { key: FitKey; points: number }[];
  disqualified: FitDisqualified | null;
};

export type CompanySignals = {
  noWebsite: boolean;
  siteDown: boolean;
  notHttps: boolean;
  rating: number | null;
  reviewsCount: number | null;
  openedMonthsAgo: number | null;
  hasPhone: boolean;
  hasEmail: boolean;
};

export type WebsiteCheck = {
  ok: boolean;
  https: boolean;
  status: number | null;
  cnpj: string | null;
};

export type ProspectSearchView = {
  id: string;
  status: 'RUNNING' | 'DONE' | 'FAILED';
  found: number;
  enriched: number;
  failure: string | null;
  query: ProspectSearchQuery;
  planId: string | null;
  createdAt: string;
};

export type StartSearchResult =
  | { id: string }
  | {
      ok: false;
      reason: 'NO_KEY' | 'PASSES_FREE' | 'HARD_LIMIT';
      estimate: ProspectEstimate;
    };

// No phone, e-mail or contact name: the review list does not show them, and a
// person deleted on request must not be readable here
export type CandidateView = {
  id: string;
  name: string;
  address: string;
  city: string;
  categories: string[];
  rating: number | null;
  reviewsCount: number | null;
  website: string | null;
  signals: CompanySignals | null;
  fitScore: number;
  fitParts: FitResult['parts'];
  disqualified: FitDisqualified | null;
  review: 'PENDING' | 'ACCEPTED' | 'DISCARDED';
  duplicateOfDealId: string | null;
  source: CompanySource;
};

// The `source` of a company a search makes: the provider's companySource,
// "csv" for an import
export type CompanySource = 'google' | 'csv' | 'cnpj' | 'scraper';

type PlanIcp = {
  categories?: string[];
  city?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  exclude?: string[];
};

// A candidate while it is enriched: what the sources said about it so far
export type EnrichedCandidate = RawCandidate & CnpjLookupResult;

const isBlank = (value: unknown) =>
  value == null || value === '' || (Array.isArray(value) && !value.length);

// `base` with the values it lacks taken from `more`
const fillMissing = <T extends object>(base: T, more: object | null = {}) => {
  const out = { ...base } as Record<string, unknown>;
  for (const [key, value] of Object.entries(more || {})) {
    if (isBlank(out[key]) && !isBlank(value)) {
      out[key] = value;
    }
  }
  return out as T;
};

// acme.com.br, as people type a website -> https://acme.com.br
const withScheme = (url: string, scheme: 'http' | 'https') =>
  /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `${scheme}://${url}`;

// https://www.Acme.com.br/contato and acme.com.br -> acme.com.br
const hostOf = (url: string) => {
  try {
    return (
      new URL(withScheme(url, 'http')).hostname
        .toLowerCase()
        .replace(/^www\./, '') || null
    );
  } catch (err) {
    return null;
  }
};

// pt-br.facebook.com is Facebook too
const isSharedHost = (host: string) =>
  SHARED_HOSTS.includes(host) ||
  host.endsWith('.facebook.com') ||
  host.endsWith('.instagram.com');

// "São Paulo " and "sao paulo" compare equal
const plain = (text?: string | null) =>
  (text || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();

// "Beauty_Salon" and "beauty salon" compare equal
const words = (text?: string | null) =>
  plain(text).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');

// "salon" is in "beauty salon"; "bar" is not in "barber shop"
const hasWords = (text: string, part: string) =>
  !!part && ` ${text} `.includes(` ${part} `);

// TEXT_SEARCH_PRO -> Text Search Pro
const labelOf = (sku: string) =>
  sku
    .toLowerCase()
    .split('_')
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');

@Injectable()
export class ProspectService {
  constructor(
    private _prospectRepository: ProspectRepository,
    private _salesRepository: SalesRepository,
    private _prospectSourceManager: ProspectSourceManager,
    private _temporalService: TemporalService,
    private _ibgeDirectory: IbgeDirectory
  ) {}

  private _month() {
    return dayjs().format('YYYY-MM');
  }

  // The provider that searches with the organization's own key
  private _searchSource() {
    return this._prospectSourceManager.byRole(KEY_ROLE)!;
  }

  // The provider that searches with a job, the free scraper
  private _scraperSource() {
    return this._prospectSourceManager.byRole(SCRAPER_ROLE);
  }

  // The providers that search companies by CNAE and city
  private _cnpjSources() {
    return this._prospectSourceManager
      .list()
      .filter((source) => source.roles.includes(CNPJ_SEARCH_ROLE));
  }

  private _companySource(provider: string): CompanySource {
    return provider === 'csv'
      ? 'csv'
      : this._prospectSourceManager.get(provider)?.companySource ?? 'google';
  }

  async sources(orgId: string): Promise<SalesSourcesView> {
    const { identifier, maxRadiusKm } = this._searchSource();
    const [accounts, { cnpjProvider }] = await Promise.all([
      this._prospectRepository.accounts(orgId),
      this._salesRepository.getSettings(orgId),
    ]);
    const account = accounts.find((a) => a.provider === identifier);
    const scraper = this._scraperSource();
    const optIn = accounts.find((a) => a.provider === scraper?.identifier);
    const optInBy = optIn?.scraperOptInById
      ? (await this._salesRepository.members(orgId)).find(
          (member) => member.id === optIn.scraperOptInById
        )?.name
      : null;

    return {
      google: {
        connected: !!account,
        status: account?.status ?? null,
        updatedAt: account?.updatedAt.toISOString() ?? null,
        maxRadiusKm: maxRadiusKm ?? SEARCH_RADIUS_MAX_KM,
      },
      usage: await this._meters(orgId),
      cnpjSearch: this._cnpjSources().map((source) => {
        const connected = accounts.find(
          (a) => a.provider === source.identifier
        );
        return {
          provider: source.identifier,
          title: source.title,
          plans: source.plans ?? [],
          signupUrl: source.signupUrl ?? null,
          connected: !!connected,
          status: connected?.status ?? null,
          updatedAt: connected?.updatedAt.toISOString() ?? null,
          isDefault: !!connected && cnpjProvider === source.identifier,
        };
      }),
      scraper: {
        available: !!scraper?.instance.isAvailable?.(),
        on: !!optIn,
        optInAt: optIn?.scraperOptInAt?.toISOString() ?? null,
        optInBy: optInBy ?? null,
        maxRadiusKm: scraper?.maxRadiusKm ?? SEARCH_RADIUS_MAX_KM,
      },
    };
  }

  // Admin only: the organization chooses to use the scraper, and who and
  // when is kept
  async setScraper(orgId: string, userId: string, on: boolean) {
    await this.assertAdmin(orgId, userId);

    const scraper = this._scraperSource();
    if (on && !scraper?.instance.isAvailable?.()) {
      throw new HttpException('The free scraper is not available', 400);
    }

    if (on) {
      await this._prospectRepository.saveScraperOptIn(
        orgId,
        scraper!.identifier,
        userId
      );
    } else if (scraper) {
      await this._prospectRepository.softDeleteAccount(
        orgId,
        scraper.identifier
      );
    }

    return this.sources(orgId);
  }

  // ADMIN or SUPERADMIN of the organization, for the admin-only service
  // methods of every sales service
  async assertAdmin(orgId: string, userId: string) {
    const role = await this._salesRepository.memberRole(orgId, userId);
    if (!role || !ADMIN_ROLES.includes(role)) {
      throw new HttpException(
        'Only an admin of this organization can do this.',
        403
      );
    }
  }

  // A provider the organization connects with its own key
  private _keySource(provider: string) {
    const source = this._prospectSourceManager.get(provider);
    if (!source) {
      throw new HttpException('Source not found', 404);
    }
    if (!source.needsKey) {
      throw new HttpException('This source takes no key', 400);
    }

    return source;
  }

  // Admin only: checks the key against the source, then keeps it encrypted
  async saveSourceKey(
    orgId: string,
    userId: string,
    provider: string,
    apiKey: string
  ) {
    await this.assertAdmin(orgId, userId);
    return this._saveKey(orgId, this._keySource(provider), apiKey);
  }

  // Admin only: checks the stored key again; the key itself never leaves
  async testSourceKey(orgId: string, userId: string, provider: string) {
    await this.assertAdmin(orgId, userId);
    return this._testKey(orgId, this._keySource(provider));
  }

  // Admin only
  async removeSourceKey(orgId: string, userId: string, provider: string) {
    await this.assertAdmin(orgId, userId);
    await this._removeKey(orgId, this._keySource(provider).identifier);
  }

  // Admin only: the CNPJ source a search by CNAE and city uses when it names
  // none; null clears it
  async setCnpjProvider(
    orgId: string,
    userId: string,
    provider: string | null
  ) {
    await this.assertAdmin(orgId, userId);
    if (
      provider &&
      (!this._cnpjSources().some((s) => s.identifier === provider) ||
        !(await this._prospectRepository.getAccount(orgId, provider)))
    ) {
      throw new HttpException('Connect this source first', 400);
    }

    await this._salesRepository.saveSettings(orgId, {
      cnpjProvider: provider,
    });
    return this.sources(orgId);
  }

  saveGoogleKey(orgId: string, apiKey: string) {
    return this._saveKey(orgId, this._searchSource(), apiKey);
  }

  testGoogleKey(orgId: string) {
    return this._testKey(orgId, this._searchSource());
  }

  removeGoogleKey(orgId: string) {
    return this._removeKey(orgId, this._searchSource().identifier);
  }

  private async _saveKey(
    orgId: string,
    {
      identifier,
      instance,
    }: { identifier: string; instance: ProspectSourceAbstract },
    apiKey: string
  ) {
    const check = await instance.checkConnection(apiKey);
    if (!check.ok) {
      return check;
    }

    await this._prospectRepository.saveAccount(
      orgId,
      identifier,
      AuthService.fixedEncryption(apiKey),
      'CONNECTED'
    );

    return { ok: true as const };
  }

  private async _testKey(
    orgId: string,
    {
      identifier,
      title,
      instance,
    }: { identifier: string; title: string; instance: ProspectSourceAbstract }
  ) {
    const account = await this._prospectRepository.getAccount(
      orgId,
      identifier
    );
    if (!account) {
      throw new HttpException(`No ${title} key is connected`, 404);
    }

    const check = await instance.checkConnection(
      AuthService.fixedDecryption(account.credentials)
    );
    await this._prospectRepository.setAccountStatus(
      orgId,
      identifier,
      check.ok ? 'CONNECTED' : 'INVALID'
    );

    return {
      ...(await this.sources(orgId)),
      reason: 'reason' in check ? check.reason : null,
    };
  }

  // A removed default CNPJ source is no longer the default
  private async _removeKey(orgId: string, provider: string) {
    await this._prospectRepository.deleteAccount(orgId, provider);
    const { cnpjProvider } = await this._salesRepository.getSettings(orgId);
    if (cnpjProvider === provider) {
      await this._salesRepository.saveSettings(orgId, { cnpjProvider: null });
    }
  }

  async settings(orgId: string) {
    const stored = await this._salesRepository.getSettings(orgId);
    // a paid-only SKU has no default limit: none is set until an admin sets one
    const caps = Object.fromEntries(
      Object.entries(this._caps()).filter(([, freeCap]) => freeCap > 0)
    );

    return {
      currency: stored.currency as 'BRL' | 'USD',
      readyFit: stored.readyFit,
      readyEngagement: stored.readyEngagement,
      staleDays: { ...STALE_DAYS, ...(stored.staleDays as object) },
      winBackDays: { ...WIN_BACK_DAYS, ...(stored.winBackDays as object) },
      skuLimits: { ...caps, ...(stored.skuLimits as object) } as Record<
        string,
        number
      >,
    };
  }

  async saveSettings(orgId: string, body: SalesSettingsDto) {
    await this._salesRepository.saveSettings(orgId, {
      currency: body.currency,
      readyFit: body.readyFit,
      readyEngagement: body.readyEngagement,
      staleDays: body.staleDays,
      winBackDays: body.winBackDays,
      skuLimits: body.skuLimits,
    });

    return this.settings(orgId);
  }

  // Google's search unless another provider is named
  async estimate(
    orgId: string,
    limit: number,
    provider?: string
  ): Promise<ProspectEstimate> {
    const source = provider
      ? this._prospectSourceManager.get(provider)
      : this._searchSource();
    if (!source) {
      throw new HttpException('Source not found', 400);
    }
    const { identifier, instance } = source;
    const [account, meters] = await Promise.all([
      this._prospectRepository.getAccount(orgId, identifier),
      this._meters(orgId),
    ]);

    // The provider says which calls a search of this size makes
    const lines = (instance.callsNeeded?.(limit) ?? []).flatMap(
      ({ sku, count }) =>
        meters
          .filter((m) => m.sku === sku)
          .map(({ used, freeCap, hardLimit }) => ({
            sku,
            needed: count,
            used,
            freeCap,
            hardLimit,
          }))
    );

    return {
      lines,
      // a paid-only SKU has no free tier to pass, and no limit unless set
      passesFree: lines.some(
        (l) => l.freeCap > 0 && l.used + l.needed > l.freeCap
      ),
      passesHard: lines.some(
        (l) => l.hardLimit != null && l.used + l.needed > l.hardLimit
      ),
      noKey: !account,
    };
  }

  // The source a search would run on and what it would use of its quota,
  // resolved the way startSearch does
  async estimateSearch(
    orgId: string,
    body: ProspectSearchDto
  ): Promise<{
    provider: string;
    estimate: ProspectEstimate;
    city: { code: string; name: string; state: string } | null;
  }> {
    const cnpj = body.mode === 'cnpj';
    if (!cnpj) {
      this._assertRadius(this._searchSource(), body);
    }
    const provider = cnpj
      ? await this._cnpjProvider(orgId, body.provider)
      : this._searchSource().identifier;
    // the city a search by CNAE runs in, as startSearch resolves it
    const city = cnpj
      ? await this._ibgeDirectory.municipality(body.municipalityCode!)
      : null;
    if (cnpj && !city) {
      throw new HttpException('City not found', 400);
    }

    return {
      provider,
      estimate: await this.estimate(orgId, body.limit, provider),
      city,
    };
  }

  // How many of `count` calls may still be made this month before the
  // organization's hard limit for the SKU, 0 when there is no room left
  async assertWithinHard(
    orgId: string,
    provider: string,
    sku: string,
    count: number
  ) {
    const freeCap = this._prospectSourceManager.get(provider)?.skus[sku] ?? 0;
    const { skuLimits } = await this._salesRepository.getSettings(orgId);
    const hardLimit = this._hardLimit(
      freeCap,
      (skuLimits as Record<string, number>)[sku]
    );
    if (hardLimit == null) {
      return count;
    }

    const used = (await this._prospectRepository.usage(orgId, this._month()))
      .filter((u) => u.provider === provider && u.sku === sku)
      .reduce((sum, u) => sum + u.count, 0);

    return Math.max(0, Math.min(count, hardLimit - used));
  }

  async startSearch(
    orgId: string,
    userId: string,
    body: ProspectSearchDto
  ): Promise<StartSearchResult> {
    if (body.mode === 'cnpj') {
      return this._startCnpjSearch(orgId, userId, body);
    }
    if (body.limit > SEARCH_LIMIT_MAX) {
      throw new HttpException(
        `A search on Google Maps finds at most ${SEARCH_LIMIT_MAX} businesses`,
        400
      );
    }

    const estimate = await this.estimate(orgId, body.limit);
    // the free scraper takes over when there is no key or the free quota is used
    const useScraper =
      body.confirm === 'use_scraper' && (estimate.noKey || estimate.passesFree);
    const scraper = useScraper ? this._scraperSource() : undefined;
    if (
      useScraper &&
      (!scraper?.instance.isAvailable?.() ||
        !(await this._prospectRepository.getAccount(orgId, scraper.identifier)))
    ) {
      throw new HttpException('Turn on the free scraper in Sources first', 400);
    }

    const reason = useScraper ? null : this._refusal(estimate, body.confirm);
    if (reason) {
      return { ok: false, reason, estimate };
    }

    const source = scraper ?? this._searchSource();
    this._assertRadius(source, body);
    const centre = await this._centre(body);

    return this._start(orgId, userId, {
      planId: body.planId,
      provider: source.identifier,
      query: {
        text: body.text,
        city: body.city,
        lat: centre?.lat,
        lng: centre?.lng,
        bounds: centre?.bounds,
        radiusKm: body.radiusKm,
        limit: body.limit,
      },
      workflow: scraper
        ? 'salesScraperSearchWorkflow'
        : 'salesProspectSearchWorkflow',
    });
  }

  // Each source searches up to its own radius around a city
  private _assertRadius(
    source: { maxRadiusKm?: number },
    body: ProspectSearchDto
  ) {
    const maxRadiusKm = source.maxRadiusKm ?? SEARCH_RADIUS_MAX_KM;
    if (body.radiusKm && body.radiusKm > maxRadiusKm) {
      throw new HttpException(
        `This source searches at most ${maxRadiusKm} km around the city`,
        400
      );
    }
  }

  // The centre of a search with a radius: the coordinates the caller sent, or
  // the IBGE area of the city typed, when that is one city. Without one (an
  // unknown or ambiguous city, IBGE down) the search runs by the city's name
  private async _centre(
    body: ProspectSearchDto
  ): Promise<{ lat: number; lng: number; bounds?: ProspectBounds } | null> {
    if (body.lat != null && body.lng != null) {
      return { lat: body.lat, lng: body.lng };
    }
    if (!body.radiusKm || !body.city) {
      return null;
    }

    const found = await this._ibgeDirectory.centre(body.city).catch(() => null);
    return found?.status === 'found'
      ? { lat: found.lat, lng: found.lng, bounds: found.bounds }
      : null;
  }

  // The cities inside the radius of a search, nearest first, for a source
  // that searches city by city. None when IBGE cannot be read
  private async _cities(query: ProspectSearchQuery) {
    if (query.lat == null || query.lng == null || !query.radiusKm) {
      return [];
    }

    const cities = await this._ibgeDirectory
      .nearby(
        { lat: query.lat, lng: query.lng, bounds: query.bounds },
        query.radiusKm
      )
      .catch(() => []);
    return cities.map(({ name, state }) => ({ name, state }));
  }

  // A search with a centre and a radius keeps the places inside it, nearest
  // first. A place with no coordinates stays: it cannot be placed
  private _insideRadius(query: ProspectSearchQuery, found: RawCandidate[]) {
    if (query.lat == null || query.lng == null || !query.radiusKm) {
      return found;
    }

    const centre = { lat: query.lat, lng: query.lng, bounds: query.bounds };
    return found
      .map((place) => ({
        place,
        km:
          place.lat != null && place.lng != null
            ? kmFromCentre({ lat: place.lat, lng: place.lng }, centre)
            : null,
      }))
      .filter(({ km }) => km == null || km <= query.radiusKm!)
      .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity))
      .map(({ place }) => place);
  }

  // The IBGE cities and CNAEs the search by CNAE and city picks from. A list
  // that cannot be read is a 503
  municipalities(q: string) {
    return this._ibgeDirectory.municipalities(q);
  }

  cnaes(q: string) {
    return this._ibgeDirectory.cnaes(q);
  }

  // Where the city typed for a search on Google Maps is, so the form shows
  // the centre of the radius. The coordinates stay on the server
  async centre(q: string) {
    const found = await this._ibgeDirectory.centre(q);
    return found.status === 'found'
      ? { status: found.status, municipality: found.municipality }
      : found;
  }

  // A search by CNAE and city, through the organization's CNPJ source, runs
  // in the same workflow as a search on Google
  private async _startCnpjSearch(
    orgId: string,
    userId: string,
    body: ProspectSearchDto
  ): Promise<StartSearchResult> {
    const cnaes = [...new Set(body.cnaes || [])];
    if (
      !cnaes.length ||
      cnaes.length > CNPJ_SEARCH_CNAES_MAX ||
      !body.municipalityCode
    ) {
      throw new HttpException('Pick 1 to 5 CNAEs and a city', 400);
    }
    if (body.limit > CNPJ_SEARCH_LIMIT_MAX) {
      throw new HttpException(
        `A search by CNAE finds at most ${CNPJ_SEARCH_LIMIT_MAX} companies`,
        400
      );
    }

    const provider = await this._cnpjProvider(orgId, body.provider);
    const estimate = await this.estimate(orgId, body.limit, provider);
    const reason = this._refusal(estimate, body.confirm);
    if (reason) {
      return { ok: false, reason, estimate };
    }

    const city = await this._ibgeDirectory.municipality(body.municipalityCode);
    if (!city) {
      throw new HttpException('City not found', 400);
    }

    return this._start(orgId, userId, {
      planId: body.planId,
      provider,
      query: {
        text: cnaes.join(', '),
        city: city.name,
        limit: body.limit,
        cnaes,
        municipalityCode: city.code,
        municipalityName: city.name,
        state: city.state,
      },
      workflow: 'salesProspectSearchWorkflow',
    });
  }

  // The source named, else the organization's default, else the only one
  // connected
  private async _cnpjProvider(orgId: string, requested?: string) {
    const [accounts, { cnpjProvider }] = await Promise.all([
      this._prospectRepository.accounts(orgId),
      this._salesRepository.getSettings(orgId),
    ]);
    const connected = this._cnpjSources()
      .map((source) => source.identifier)
      .filter((identifier) => accounts.some((a) => a.provider === identifier));
    const provider = requested
      ? connected.find((identifier) => identifier === requested)
      : connected.find((identifier) => identifier === cnpjProvider) ??
        (connected.length === 1 ? connected[0] : undefined);
    if (!provider) {
      throw new HttpException('Connect a CNPJ source in Sources first', 400);
    }

    return provider;
  }

  // Why a search with a key does not start yet, or null
  private _refusal(
    estimate: ProspectEstimate,
    confirm?: ProspectSearchDto['confirm']
  ) {
    return estimate.noKey
      ? ('NO_KEY' as const)
      : estimate.passesFree && confirm !== 'continue_on_key'
      ? ('PASSES_FREE' as const)
      : estimate.passesHard
      ? ('HARD_LIMIT' as const)
      : null;
  }

  // Creates the search and starts its workflow
  private async _start(
    orgId: string,
    userId: string,
    data: {
      planId?: string;
      provider: string;
      query: ProspectSearchQuery;
      workflow: 'salesProspectSearchWorkflow' | 'salesScraperSearchWorkflow';
    }
  ): Promise<StartSearchResult> {
    if (
      data.planId &&
      !(await this._salesRepository.getPlan(orgId, data.planId))
    ) {
      throw new HttpException('Plan not found', 404);
    }

    const client = this._temporalService.client.getRawClient();
    if (!client) {
      throw new HttpException('Search is not available', 503);
    }

    const { id } = await this._prospectRepository.createSearch(orgId, userId, {
      planId: data.planId,
      provider: data.provider,
      query: data.query,
    });

    try {
      await client.workflow.start(data.workflow, {
        workflowId: `sales_search_${id}`,
        taskQueue: 'main',
        args: [{ searchId: id }],
        typedSearchAttributes: new TypedSearchAttributes([
          {
            key: organizationId,
            value: orgId,
          },
        ]),
      });
    } catch (err) {
      // no workflow means nothing will ever finish the search
      console.error(`Prospect search ${id} could not start:`, err);
      await this.failSearch({
        searchId: id,
        reason: 'Could not start the search',
        customer: true,
      });
      throw new HttpException('Search is not available', 503);
    }

    return { id };
  }

  async getSearch(orgId: string, id: string): Promise<ProspectSearchView> {
    const search = await this._prospectRepository.getSearch(orgId, id);
    if (!search) {
      throw new HttpException('Search not found', 404);
    }

    return this._searchView(
      await this._failIfStale(orgId, search),
      await this._prospectRepository.countCandidates(id, true)
    );
  }

  async searches(orgId: string): Promise<ProspectSearchView[]> {
    const searches = await Promise.all(
      (
        await this._prospectRepository.listSearches(orgId)
      ).map((search) => this._failIfStale(orgId, search))
    );
    const enriched = new Map(
      (
        await this._prospectRepository.countEnriched(
          orgId,
          searches.map((search) => search.id)
        )
      ).map((group) => [group.searchId, group._count])
    );

    return searches.map((search) =>
      this._searchView(search, enriched.get(search.id) ?? 0)
    );
  }

  // its workflow died (worker restart, Temporal down): stop the polling
  private async _failIfStale(orgId: string, search: ProspectSearch) {
    if (
      search.status !== 'RUNNING' ||
      !dayjs(search.createdAt).isBefore(
        dayjs().subtract(SEARCH_STALE_MINUTES, 'minute')
      )
    ) {
      return search;
    }

    await this.failSearch({
      searchId: search.id,
      reason: 'The search did not finish',
      customer: true,
    });
    return (await this._prospectRepository.getSearch(orgId, search.id))!;
  }

  private _searchView(
    search: ProspectSearch,
    enriched: number
  ): ProspectSearchView {
    return {
      id: search.id,
      status: search.status,
      found: search.found,
      enriched,
      failure: search.failure,
      query: search.query as ProspectSearchQuery,
      planId: search.planId,
      createdAt: search.createdAt.toISOString(),
    };
  }

  // Workflow step: one call to the source, then one candidate per new place
  async runSearch({ searchId }: { searchId: string }) {
    const search = await this._prospectRepository.getSearchById(searchId);
    if (!search) {
      return { candidateIds: [] as string[] };
    }

    const orgId = search.organizationId;
    const query = search.query as ProspectSearchQuery;
    const source = await this._connected(orgId, search.provider);
    if (!source?.instance.search) {
      return this._stopSearch(
        searchId,
        'The source of this search is not connected'
      );
    }

    const limit = await this._limitWithinHard(
      orgId,
      search.provider,
      source.instance,
      query.limit
    );
    if (!limit) {
      return this._stopSearch(
        searchId,
        'The monthly limit set in Sources is reached'
      );
    }

    let found: RawCandidate[];
    try {
      const result = await source.instance.search(source.apiKey, {
        ...query,
        limit,
      });
      await this._addUsage(orgId, search.provider, result.usage);
      found = result.candidates;
    } catch (err) {
      if (!(err instanceof ProspectSourceError)) {
        throw err;
      }

      // the pages the source answered are billed even though it failed
      await this._addUsage(orgId, search.provider, err.usage);
      return this._stopSearch(searchId, err.message);
    }

    return this._saveCandidates(
      orgId,
      searchId,
      this._insideRadius(query, found)
    );
  }

  // The same rules for every source: one candidate per new place, none for a
  // place discarded before, a retried step keeps the ones already created
  private async _saveCandidates(
    orgId: string,
    searchId: string,
    found: RawCandidate[]
  ) {
    const places = [
      ...new Map(found.map((place) => [place.sourceRef, place])).values(),
    ];
    const [discarded, existing] = await Promise.all([
      this._prospectRepository.discardedRefs(
        orgId,
        places.map((place) => place.sourceRef)
      ),
      this._prospectRepository.candidates(orgId, searchId, 'all'),
    ]);
    // a retried step keeps the candidates the first attempt created
    const skip = new Set([
      ...discarded,
      ...existing.map((candidate) => candidate.sourceRef),
    ]);
    const created = await this._prospectRepository.createCandidates(
      orgId,
      searchId,
      places
        .filter((place) => !skip.has(place.sourceRef))
        .map((place) => ({
          sourceRef: place.sourceRef,
          raw: place as unknown as Prisma.InputJsonValue,
        }))
    );

    const candidateIds = [...existing.map((c) => c.id), ...created];
    await this._prospectRepository.updateSearch(searchId, {
      found: candidateIds.length,
    });

    return { candidateIds };
  }

  // Workflow step of a job source: starts the job and keeps its id on the search
  async startScraper({ searchId }: { searchId: string }) {
    const search = await this._prospectRepository.getSearchById(searchId);
    if (!search) {
      return { jobId: null };
    }

    const query = search.query as ProspectSearchQuery;
    if (query.jobId) {
      // a retried step does not start a second job
      return { jobId: query.jobId };
    }

    const source = await this._jobSource(search.organizationId, search);
    try {
      const { jobId } = await source.instance.startJob!(source.apiKey, {
        ...query,
        municipalities: await this._cities(query),
      });
      await this._prospectRepository.updateSearch(searchId, {
        query: { ...query, jobId } as Prisma.InputJsonValue,
      });

      return { jobId };
    } catch (err) {
      if (!(err instanceof ProspectSourceError)) {
        throw err;
      }

      return this._stopSearch(searchId, err.message);
    }
  }

  // Workflow step: where the job is. A failed job ends the search
  async checkScraper({ searchId }: { searchId: string }) {
    const search = await this._prospectRepository.getSearchById(searchId);
    const jobId = (search?.query as ProspectSearchQuery | undefined)?.jobId;
    if (!search || !jobId) {
      return { status: 'failed' as const };
    }

    const source = await this._jobSource(search.organizationId, search);
    const status = await source.instance.jobStatus!(source.apiKey, jobId);
    if (status === 'failed') {
      return this._stopSearch(searchId, 'The scraper did not finish');
    }

    return { status };
  }

  // Workflow step: the rows of the finished job become candidates, with the
  // rules of runSearch
  async collectScraper({ searchId }: { searchId: string }) {
    const search = await this._prospectRepository.getSearchById(searchId);
    const query = search?.query as ProspectSearchQuery | undefined;
    if (!search || !query?.jobId) {
      return { candidateIds: [] as string[] };
    }

    const orgId = search.organizationId;
    const existing = await this._prospectRepository.candidates(
      orgId,
      searchId,
      'all'
    );
    if (existing.length) {
      // the job is deleted once read: a retried step keeps what it created
      return { candidateIds: existing.map((candidate) => candidate.id) };
    }

    const source = await this._jobSource(orgId, search);
    let found: RawCandidate[];
    try {
      found = await source.instance.jobResults!(source.apiKey, query.jobId);
    } catch (err) {
      if (!(err instanceof ProspectSourceError)) {
        throw err;
      }

      return this._stopSearch(searchId, err.message);
    }

    return this._saveCandidates(
      orgId,
      searchId,
      this._insideRadius(query, found).slice(0, query.limit)
    );
  }

  // The source of a job search, or the search ends: it was turned off or the
  // instance lost its URL since the search started
  private async _jobSource(orgId: string, search: ProspectSearch) {
    const source = await this._connected(orgId, search.provider);
    if (
      !source?.instance.startJob ||
      !source.instance.isAvailable?.() ||
      !(await this._prospectRepository.getAccount(orgId, search.provider))
    ) {
      return this._stopSearch(
        search.id,
        'The source of this search is not connected'
      );
    }

    return source;
  }

  // Workflow step: details, website, CNPJ, dedupe and Fit of one candidate
  async enrichCandidate({ candidateId }: { candidateId: string }) {
    const candidate = await this._prospectRepository.getCandidate(candidateId);
    const search =
      candidate &&
      (await this._prospectRepository.getSearchById(candidate.searchId));
    if (!candidate || !search) {
      return;
    }

    const orgId = candidate.organizationId;
    let company = candidate.raw as unknown as EnrichedCandidate;

    const source = await this._connected(orgId, search.provider);
    if (!source) {
      return this._stopSearch(
        search.id,
        'The source of this search is not connected'
      );
    }

    if (source.instance.details) {
      for (const { sku, count } of source.instance.detailsCalls?.(1) ?? []) {
        if (
          (await this.assertWithinHard(orgId, search.provider, sku, count)) <
          count
        ) {
          return this._stopSearch(
            search.id,
            `The monthly limit of ${labelOf(sku)} is reached`
          );
        }
      }

      let details: Awaited<
        ReturnType<NonNullable<ProspectSourceAbstract['details']>>
      >;
      try {
        details = await source.instance.details(source.apiKey, [
          candidate.sourceRef,
        ]);
      } catch (err) {
        if (!(err instanceof ProspectSourceError)) {
          throw err;
        }

        // the source refused the key (billing, quota): every other candidate
        // would fail the same way, so the search ends with its reason
        await this._addUsage(orgId, search.provider, err.usage);
        return this._stopSearch(search.id, err.message);
      }
      await this._addUsage(orgId, search.provider, details.usage);
      if (!details.candidates.length) {
        throw new Error(`${source.title} sent no details`);
      }
      company = fillMissing(company, details.candidates[0]);
    }

    // what the source found with the place: the scraper's e-mails from the
    // site, a CNPJ source's e-mail, legal name and opening date
    const extra = company.extra as
      | {
          emails?: string[];
          email?: string;
          legalName?: string;
          openedAt?: string;
        }
      | undefined;
    company = fillMissing(company, {
      email: extra?.emails?.[0] ?? extra?.email,
      legalName: extra?.legalName,
      openedAt: extra?.openedAt,
    });

    const enriched = await this.enrichCompanyData(company);
    company = enriched.company;
    const { website, cnpj, signals } = enriched;

    const phoneKey = this.normalizeKey('PHONE', company.phone);
    const emailKey = this.normalizeKey('EMAIL', company.email);
    const domainKey = this.normalizeKey('DOMAIN', website);
    const match = await this._salesRepository.findCompany(orgId, {
      // the ref of a CNPJ source is the CNPJ, never a place
      placeId:
        this._companySource(search.provider) === 'cnpj'
          ? undefined
          : candidate.sourceRef,
      cnpj: cnpj || undefined,
      phoneKey: phoneKey ?? undefined,
      domainKey: domainKey ?? undefined,
    });
    const deals = match
      ? (await this._salesRepository.getCompany(orgId, match.id))?.deals ?? []
      : [];
    const live = deals.find((deal) =>
      deal.pipeline === 'NEW_BUSINESS'
        ? deal.stage !== 'WON' && deal.stage !== 'LOST'
        : deal.winBackStage !== 'CLOSED' && deal.winBackStage !== 'REOPENED'
    );

    const plan = search.planId
      ? await this._salesRepository.getPlan(orgId, search.planId)
      : null;
    const fit = this.fitFor({ ...company, signals }, plan, {
      customer: deals.some((deal) => deal.stage === 'WON'),
      suppressed: await this.suppressed(orgId, {
        PHONE: phoneKey,
        EMAIL: emailKey,
        DOMAIN: domainKey,
      }),
    });

    await this._prospectRepository.updateCandidate(candidateId, {
      raw: { ...company, signals } as unknown as Prisma.InputJsonValue,
      fitScore: fit.score,
      fitParts: { parts: fit.parts, disqualified: fit.disqualified },
      companyId: match?.id ?? null,
      duplicateOfDealId: live?.id ?? null,
    });
  }

  // Website check, CNPJ lookup and signals of a company, for a new candidate
  // and for a refresh of a saved company
  async enrichCompanyData(company: EnrichedCandidate) {
    // an Instagram profile or a WhatsApp link is not a site of their own
    const websiteHost = company.website ? hostOf(company.website) : null;
    const website =
      websiteHost && isSharedHost(websiteHost) ? null : company.website;
    const site = website ? await this.checkWebsite(website) : null;
    const cnpj =
      site?.cnpj ||
      (company.cnpj ? CnpjLookupProvider.normalize(company.cnpj) : null);
    const found = cnpj
      ? fillMissing({ ...company, cnpj }, await this._lookupCnpj(cnpj))
      : company;
    // a company with no trade name goes by its legal name
    const enriched = fillMissing(found, { name: found.legalName });

    return {
      company: enriched,
      website,
      cnpj,
      signals: this.signalsFor(enriched, website, site),
    };
  }

  // Workflow step. A search already failed (a stop, the stale rule) stays so
  async finishSearch({ searchId }: { searchId: string }) {
    await this._prospectRepository.closeSearch(searchId, {
      status: 'DONE',
      found: await this._prospectRepository.countCandidates(searchId),
      finishedAt: new Date(),
    });
  }

  // Workflow step, also used when the workflow could not start or died.
  // "customer" says the reason was written for the customer to read; anything
  // else (a database error, a timeout) is logged and never shown
  async failSearch({
    searchId,
    reason,
    customer = false,
  }: {
    searchId: string;
    reason: string;
    customer?: boolean;
  }) {
    if (!customer) {
      console.error(`Prospect search ${searchId} failed:`, reason);
    }

    // only a RUNNING search: a finished one keeps its result
    await this._prospectRepository.closeSearch(searchId, {
      status: 'FAILED',
      failure: customer
        ? truncateForTemporal(reason, FAILURE_MAX)
        : 'The search failed',
      finishedAt: new Date(),
    });
  }

  // A GET of a URL that came from a source: SSRF-safe, 5 s, 512 KB at most
  async checkWebsite(url: string): Promise<WebsiteCheck> {
    // a website typed without a scheme is tried over https
    const full = withScheme(url.trim(), 'https');
    const failed: WebsiteCheck = {
      ok: false,
      https: full.startsWith('https'),
      status: null,
      cnpj: null,
    };

    try {
      const target = new URL(full);
      if (target.protocol !== 'http:' && target.protocol !== 'https:') {
        return failed;
      }

      const res = await getSsrfSafeFetch()(target.toString(), {
        signal: AbortSignal.timeout(WEBSITE_TIMEOUT_MS),
      });
      // a PDF or an image answering 200 is not a website; an HTML page cut at
      // WEBSITE_MAX_BYTES still is
      const type = res.headers.get('content-type') || '';
      const isHtml =
        type.includes('text/html') || type.includes('application/xhtml+xml');
      const body = await this._readUpTo(res, isHtml ? WEBSITE_MAX_BYTES : 0);

      return {
        ok: res.ok && isHtml,
        https: (res.url || target.toString()).startsWith('https:'),
        status: res.status,
        cnpj: isHtml ? CnpjLookupProvider.extract(body) : null,
      };
    } catch (err) {
      return failed;
    }
  }

  // A finished search of imported rows, scored already, for the review list.
  // It starts no workflow
  async saveImport(
    orgId: string,
    userId: string,
    data: {
      planId?: string;
      query: ProspectSearchQuery;
      rows: { sourceRef: string; raw: RawCandidate; fit: FitResult }[];
    }
  ) {
    const { id } = await this._prospectRepository.createSearch(orgId, userId, {
      planId: data.planId,
      query: data.query,
      provider: 'csv',
    });
    await this._prospectRepository.createScoredCandidates(
      orgId,
      id,
      data.rows.map(({ sourceRef, raw, fit }) => ({
        sourceRef,
        raw: raw as unknown as Prisma.InputJsonValue,
        fitScore: fit.score,
        fitParts: { parts: fit.parts, disqualified: fit.disqualified },
      }))
    );
    await this._prospectRepository.updateSearch(id, {
      status: 'DONE',
      found: data.rows.length,
      finishedAt: new Date(),
    });

    return id;
  }

  // ---- Review: accept and discard ----

  async candidates(
    orgId: string,
    searchId: string,
    show: CandidateShow
  ): Promise<CandidateView[]> {
    const search = await this._prospectRepository.getSearch(orgId, searchId);
    if (!search) {
      throw new HttpException('Search not found', 404);
    }

    const views = (
      await this._prospectRepository.candidates(orgId, searchId, show)
    ).map((candidate): CandidateView => {
      const raw = candidate.raw as unknown as EnrichedCandidate & {
        signals?: CompanySignals;
      };
      // a candidate whose enrichment failed has no Fit parts yet
      const fit = (candidate.fitParts || {}) as Partial<
        Pick<FitResult, 'parts' | 'disqualified'>
      >;
      return {
        id: candidate.id,
        name: raw.name,
        address: raw.address,
        city: raw.city,
        categories: raw.categories || [],
        rating: raw.rating ?? null,
        reviewsCount: raw.reviewsCount ?? null,
        website: raw.website ?? null,
        signals: raw.signals ?? null,
        fitScore: candidate.fitScore,
        fitParts: fit.parts || [],
        disqualified: fit.disqualified ?? null,
        review: candidate.review,
        duplicateOfDealId: candidate.duplicateOfDealId,
        source: this._companySource(search.provider),
      };
    });

    // the disqualified go last; the order by Fit is kept inside each group
    return [
      ...views.filter((view) => !view.disqualified),
      ...views.filter((view) => view.disqualified),
    ];
  }

  async accept(
    orgId: string,
    userId: string,
    body: ProspectAcceptDto
  ): Promise<{ accepted: string[]; skipped: string[] }> {
    if (
      body.planId &&
      !(await this._salesRepository.getPlan(orgId, body.planId))
    ) {
      throw new HttpException('Plan not found', 404);
    }

    // one id at a time: only the call that flips PENDING gets the id, so a
    // candidate is never turned into two deals, and one failure does not
    // strand the rest of the batch
    const accepted: string[] = [];
    const skipped: string[] = [];
    for (const id of body.ids) {
      const [claimed] = await this._prospectRepository.review(
        orgId,
        [id],
        'ACCEPTED',
        userId
      );
      if (!claimed) {
        skipped.push(id);
        continue;
      }

      try {
        await this._createFromCandidate(orgId, userId, id, body.planId);
        accepted.push(id);
      } catch (err) {
        console.error('Accepting a prospect candidate failed', id, err);
        // nothing was made for it: offer it again instead of losing it
        await this._prospectRepository.updateCandidate(id, {
          review: 'PENDING',
          reviewedById: null,
          reviewedAt: null,
        });
        skipped.push(id);
      }
    }

    return { accepted, skipped };
  }

  async discard(
    orgId: string,
    userId: string,
    body: ProspectDiscardDto
  ): Promise<{ discarded: string[] }> {
    const discarded = await this._prospectRepository.review(
      orgId,
      body.ids,
      'DISCARDED',
      userId
    );

    if (body.reason) {
      for (const id of discarded) {
        const candidate = await this._prospectRepository.getCandidate(id);
        await this._prospectRepository.updateCandidate(id, {
          raw: {
            ...(candidate!.raw as object),
            discardReason: body.reason,
          },
        });
      }
    }

    return { discarded };
  }

  // After a deletion on request: the phone, e-mail and contact name the
  // sources gave are removed from every candidate of that company (by its
  // link or its place) or with one of those phones or e-mails
  async scrubCandidates(
    orgId: string,
    match: {
      companyId?: string;
      placeId?: string | null;
      PHONE: (string | null)[];
      EMAIL: (string | null)[];
    }
  ) {
    const phones = new Set(match.PHONE.filter(Boolean));
    const emails = new Set(match.EMAIL.filter(Boolean));
    let after: string | undefined;

    while (true) {
      const page = await this._prospectRepository.candidatesPage(
        orgId,
        SCRUB_BATCH,
        after
      );

      for (const candidate of page) {
        const { phone, email, contactName, ...rest } = (candidate.raw ||
          {}) as Record<string, unknown> & {
          phone?: string;
          email?: string;
          contactName?: string;
        };
        const matches =
          (!!match.companyId && candidate.companyId === match.companyId) ||
          (!!match.placeId && candidate.sourceRef === match.placeId) ||
          phones.has(this.normalizeKey('PHONE', phone)) ||
          emails.has(this.normalizeKey('EMAIL', email));
        if (matches && (phone || email || contactName)) {
          await this._prospectRepository.updateCandidate(candidate.id, {
            raw: rest as Prisma.InputJsonValue,
          });
        }
      }

      if (page.length < SCRUB_BATCH) {
        return;
      }
      after = page[page.length - 1].id;
    }
  }

  // The company (found or new), its contact and a NEW deal for one candidate
  private async _createFromCandidate(
    orgId: string,
    userId: string,
    candidateId: string,
    planId?: string
  ) {
    const candidate = (await this._prospectRepository.getCandidate(
      candidateId
    ))!;
    const search = (await this._prospectRepository.getSearchById(
      candidate.searchId
    ))!;
    const query = search.query as ProspectSearchQuery;
    const raw = candidate.raw as unknown as EnrichedCandidate & {
      contactName?: string;
      signals?: CompanySignals;
    };
    const companySource = this._companySource(search.provider);
    // the ref of a place source is the place; a CNPJ source's is the CNPJ
    const isPlace = companySource === 'google' || companySource === 'scraper';
    const source = {
      source: companySource,
      sourceRef: companySource === 'csv' ? query.origin : candidate.sourceRef,
      sourceFetchedAt: new Date(),
      legalBasis: query.legalBasis || 'LEGITIMATE_INTEREST',
    };

    const phoneKey = this.normalizeKey('PHONE', raw.phone);
    const emailKey = this.normalizeKey('EMAIL', raw.email);
    const domainKey = this.normalizeKey('DOMAIN', raw.website);
    const cnpj = raw.cnpj ? CnpjLookupProvider.normalize(raw.cnpj) : null;
    const keys = {
      placeId: isPlace ? candidate.sourceRef : undefined,
      cnpj: cnpj || undefined,
      phoneKey: phoneKey ?? undefined,
      domainKey: domainKey ?? undefined,
    };

    let company = await this._salesRepository.findCompany(orgId, keys);
    if (!company) {
      try {
        company = await this._salesRepository.createCompany(orgId, {
          name: raw.name,
          legalName: raw.legalName,
          cnpj,
          placeId: keys.placeId,
          address: raw.address,
          city: raw.city,
          lat: raw.lat,
          lng: raw.lng,
          phone: raw.phone,
          phoneKey,
          website: raw.website,
          domainKey,
          rating: raw.rating,
          reviewsCount: raw.reviewsCount,
          categories: raw.categories || [],
          cnae: raw.cnae,
          openedAt: raw.openedAt ? new Date(raw.openedAt) : undefined,
          signals: (raw.signals || {}) as unknown as Prisma.InputJsonValue,
          ...source,
        });
      } catch (err) {
        // another accept made the same company a moment ago
        company = await this._salesRepository.findCompany(orgId, keys);
        if (!company) {
          throw err;
        }
      }
    }

    // the link a deletion on request follows to clean the candidate up
    await this._prospectRepository.updateCandidate(candidateId, {
      companyId: company.id,
    });

    const known = (await this._salesRepository.getCompany(orgId, company.id))!;
    const contactPhone = (await this.suppressed(orgId, {
      PHONE: phoneKey,
      EMAIL: null,
      DOMAIN: null,
    }))
      ? null
      : phoneKey;
    const contactEmail = (await this.suppressed(orgId, {
      PHONE: null,
      EMAIL: emailKey,
      DOMAIN: null,
    }))
      ? null
      : emailKey;
    let contactId =
      known.contacts.find(
        (contact) =>
          (contactEmail && contact.emailKey === contactEmail) ||
          (contactPhone && contact.phoneKey === contactPhone)
      )?.id ?? null;
    if (!contactId && (contactPhone || contactEmail)) {
      contactId = (
        await this._salesRepository.createContact(orgId, {
          companyId: company.id,
          name: raw.contactName,
          // a CSV column the import keeps with the row
          role: (raw.extra as { role?: string } | undefined)?.role,
          email: contactEmail ? raw.email!.trim() : null,
          emailKey: contactEmail,
          phone: contactPhone ? raw.phone : null,
          phoneKey: contactPhone,
          source: source.source,
          legalBasis: source.legalBasis,
        })
      ).id;
    }

    // the plan the reviewer chose may not be the one the search scored with
    const dealPlanId = planId ?? search.planId ?? null;
    let fit = {
      score: candidate.fitScore,
      parts: candidate.fitParts,
    } as { score: number; parts: Prisma.InputJsonValue | null | undefined };
    if (dealPlanId !== search.planId && raw.signals) {
      const plan = dealPlanId
        ? await this._salesRepository.getPlan(orgId, dealPlanId)
        : null;
      const scored = this.fitFor({ ...raw, signals: raw.signals }, plan, {
        customer: known.deals.some((deal) => deal.stage === 'WON'),
        suppressed: await this.suppressed(orgId, {
          PHONE: phoneKey,
          EMAIL: emailKey,
          DOMAIN: domainKey,
        }),
      });
      fit = {
        score: scored.score,
        parts: { parts: scored.parts, disqualified: scored.disqualified },
      };
    }

    const deal = await this._salesRepository.createDeal(orgId, {
      companyId: company.id,
      contactId,
      planId: dealPlanId,
      pipeline: 'NEW_BUSINESS',
      stage: 'NEW',
      ownerId: userId,
      fitScore: fit.score,
      fitParts: fit.parts ?? Prisma.DbNull,
    });
    await this._salesRepository.addActivity(orgId, {
      dealId: deal.id,
      kind: 'CREATED',
      byId: userId,
    });
  }

  // Fit against the plan's ICP; without a plan the ICP rows score 0
  fitFor(
    company: RawCandidate & { signals: CompanySignals },
    plan: SalesPlan | null,
    ctx: { customer: boolean; suppressed: boolean }
  ): FitResult {
    const { signals } = company;
    const icp = (plan?.icp || {}) as PlanIcp;
    // a source's category id with the names people give it
    const names = this._categoryNames();
    const categories = (company.categories || [])
      .flatMap((id) => [id, ...(names[id.toLowerCase()] || [])])
      .map(words);
    // a CNAE code (5611-2/01) matches the source's main CNAE, its first category
    const cnae = (company.categories?.[0] || '').replace(/\D/g, '');
    const inList = (list?: string[]) =>
      !!plan &&
      (list || []).some((c) => {
        const code = c.replace(/[\s./-]/g, '');
        return /^\d+$/.test(code)
          ? code === cnae
          : categories.some((name) => hasWords(name, words(c)));
      });
    const centre =
      icp.lat != null && icp.lng != null && icp.radiusKm ? icp : null;
    const inRadius = !plan
      ? false
      : centre
      ? company.lat != null &&
        company.lng != null &&
        distanceKm(
          { lat: company.lat, lng: company.lng },
          { lat: centre.lat!, lng: centre.lng! }
        ) <= centre.radiusKm!
      : !!plain(icp.city) && plain(icp.city) === plain(company.city);

    const hits: Record<FitKey, boolean> = {
      no_website: signals.noWebsite,
      site_down: signals.siteDown || signals.notHttps,
      low_rating:
        (signals.rating != null && signals.rating < LOW_RATING) ||
        (signals.reviewsCount != null && signals.reviewsCount < FEW_REVIEWS),
      icp_category: inList(icp.categories),
      in_radius: inRadius,
      new_company:
        signals.openedMonthsAgo != null &&
        signals.openedMonthsAgo < NEW_COMPANY_MONTHS,
      has_phone: signals.hasPhone,
      has_email: signals.hasEmail,
    };
    const parts = (Object.keys(FIT_POINTS) as FitKey[]).map((key) => ({
      key,
      points: hits[key] ? FIT_POINTS[key] : 0,
    }));
    const disqualified: FitDisqualified | null =
      company.businessStatus === 'CLOSED_PERMANENTLY'
        ? 'closed'
        : inList(icp.exclude)
        ? 'out_of_icp'
        : ctx.customer
        ? 'customer'
        : ctx.suppressed
        ? 'suppressed'
        : null;

    return {
      score: disqualified
        ? 0
        : Math.min(
            100,
            parts.reduce((sum, part) => sum + part.points, 0)
          ),
      parts,
      disqualified,
    };
  }

  // The form two values must share to be the same e-mail, phone or domain
  normalizeKey(
    kind: SalesSuppressionKind,
    value?: string | null
  ): string | null {
    const text = (value || '').trim();
    if (!text) {
      return null;
    }

    if (kind === 'EMAIL') {
      const email = text.toLowerCase();
      return /^[^\s@]+@[^\s@]+$/.test(email) ? email : null;
    }

    if (kind === 'PHONE') {
      const digits = text.replace(/\D/g, '');
      if (digits.length < 10) {
        return null;
      }
      return digits.length <= 11 ? `55${digits}` : digits;
    }

    const host = hostOf(text);
    return host && !isSharedHost(host) ? host : null;
  }

  hashKey(kind: SalesSuppressionKind, key: string) {
    return createHash('sha256').update(`${kind}:${key}`).digest('hex');
  }

  // What a person sees of a hashed value: j***@acme.com.br, +55 11 ****-4321
  hintFor(kind: SalesSuppressionKind, key: string) {
    if (kind === 'EMAIL') {
      const [user, domain] = key.split('@');
      return `${user.slice(0, 1)}***@${domain}`;
    }

    if (kind === 'PHONE') {
      return `+${key.slice(0, 2)} ${key.slice(2, 4)} ****-${key.slice(-4)}`;
    }

    return key;
  }

  // The provider of a search, with the organization's key when it needs one
  private async _connected(orgId: string, provider: string) {
    const source = this._prospectSourceManager.get(provider);
    if (!source) {
      return null;
    }

    const account = await this._prospectRepository.getAccount(orgId, provider);
    if (source.needsKey && !account) {
      return null;
    }

    return {
      ...source,
      apiKey:
        source.needsKey && account
          ? AuthService.fixedDecryption(account.credentials)
          : '',
    };
  }

  private _addUsage(
    orgId: string,
    provider: string,
    lines: { sku: string; count: number }[]
  ) {
    return this._prospectRepository.addUsage(
      orgId,
      provider,
      this._month(),
      lines
    );
  }

  // The largest search, up to `limit`, whose calls all fit the hard limits
  private async _limitWithinHard(
    orgId: string,
    provider: string,
    instance: ProspectSourceAbstract,
    limit: number
  ) {
    const room: Record<string, number> = {};
    for (const { sku } of instance.callsNeeded?.(limit) ?? []) {
      room[sku] = await this.assertWithinHard(
        orgId,
        provider,
        sku,
        Number.MAX_SAFE_INTEGER
      );
    }

    const fits = (size: number) =>
      (instance.callsNeeded?.(size) ?? []).every(
        ({ sku, count }) => count <= room[sku]
      );
    let allowed = limit;
    while (allowed > 0 && !fits(allowed)) {
      allowed--;
    }

    return allowed;
  }

  // Ends the search with a reason a retry cannot change
  private async _stopSearch(searchId: string, reason: string): Promise<never> {
    await this.failSearch({ searchId, reason, customer: true });
    throw ApplicationFailure.nonRetryable(
      truncateForTemporal(reason, FAILURE_MAX),
      STOP
    );
  }

  // A lookup service that is down never fails the enrichment
  private async _lookupCnpj(cnpj: string) {
    const lookup = this._prospectSourceManager.byRole(CNPJ_ROLE)?.instance;
    return (await lookup?.lookupCnpj?.(cnpj).catch(() => null)) ?? null;
  }

  async suppressed(
    orgId: string,
    keys: Record<SalesSuppressionKind, string | null>
  ) {
    for (const kind of Object.keys(keys) as SalesSuppressionKind[]) {
      const key = keys[kind];
      if (
        key &&
        (
          await this._salesRepository.suppressed(orgId, kind, [
            this.hashKey(kind, key),
          ])
        ).length
      ) {
        return true;
      }
    }

    return false;
  }

  // True when any of the stored keys is on the opt-out list: one read per kind
  async anySuppressed(
    orgId: string,
    keys: Record<SalesSuppressionKind, (string | null)[]>
  ) {
    for (const kind of Object.keys(keys) as SalesSuppressionKind[]) {
      const hashes = keys[kind]
        .filter((key): key is string => !!key)
        .map((key) => this.hashKey(kind, key));
      if (
        hashes.length &&
        (await this._salesRepository.suppressed(orgId, kind, hashes)).length
      ) {
        return true;
      }
    }

    return false;
  }

  // `website` is the business's own site, never a shared host
  signalsFor(
    company: EnrichedCandidate,
    website: string | null | undefined,
    site: WebsiteCheck | null
  ): CompanySignals {
    const opened = company.openedAt ? dayjs(company.openedAt) : null;
    return {
      noWebsite: !website,
      siteDown: !!site && !site.ok,
      notHttps: !!site && !site.https,
      rating: company.rating ?? null,
      reviewsCount: company.reviewsCount ?? null,
      openedMonthsAgo: opened?.isValid() ? dayjs().diff(opened, 'month') : null,
      hasPhone: !!this.normalizeKey('PHONE', company.phone),
      hasEmail: !!company.email,
    };
  }

  // The first `max` bytes of the body; the rest is never downloaded
  private async _readUpTo(res: Response, max: number) {
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (reader && size < max) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        chunks.push(value);
        size += value.byteLength;
      }
    } finally {
      await reader?.cancel().catch(() => undefined);
    }

    return Buffer.concat(chunks).subarray(0, max).toString('utf8');
  }

  // The category names every source knows, by category id
  private _categoryNames() {
    return Object.assign(
      {},
      ...this._prospectSourceManager
        .list()
        .map(
          ({ identifier }) =>
            this._prospectSourceManager
              .get(identifier)
              ?.instance.categoryNames?.() ?? {}
        )
    ) as Record<string, string[]>;
  }

  // The free monthly cap of every SKU of the providers that have one
  private _caps() {
    return Object.assign(
      {},
      ...this._prospectSourceManager.list().map((source) => source.skus)
    ) as Record<string, number>;
  }

  // The limit an admin set, else the free cap; null for a paid-only SKU (no
  // free cap) with no limit set
  private _hardLimit(freeCap: number, set?: number) {
    return set ?? (freeCap > 0 ? freeCap : null);
  }

  // A paid-only SKU has a meter only once its provider is connected
  private async _meters(orgId: string): Promise<UsageMeterView[]> {
    const [usage, settings, accounts] = await Promise.all([
      this._prospectRepository.usage(orgId, this._month()),
      this.settings(orgId),
      this._prospectRepository.accounts(orgId),
    ]);
    const skus = this._prospectSourceManager
      .list()
      .flatMap(({ identifier, skus }) =>
        Object.entries(skus)
          .filter(
            ([, freeCap]) =>
              freeCap > 0 || accounts.some((a) => a.provider === identifier)
          )
          .map(([sku, freeCap]) => ({ sku, freeCap }))
      );

    return skus.map(({ sku, freeCap }) => {
      const used = usage
        .filter((u) => u.sku === sku)
        .reduce((sum, u) => sum + u.count, 0);
      const hardLimit = this._hardLimit(freeCap, settings.skuLimits[sku]);
      // without a limit (paid-only) a meter is never near or full
      const state =
        hardLimit == null
          ? 'ok'
          : used >= hardLimit
          ? 'full'
          : used >=
            NEAR_RATIO *
              (freeCap > 0 ? Math.min(freeCap, hardLimit) : hardLimit)
          ? 'near'
          : 'ok';

      return { sku, label: labelOf(sku), used, freeCap, hardLimit, state };
    });
  }
}
