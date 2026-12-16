'use client';

import { useCallback } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

export type SalesStage =
  | 'NEW'
  | 'IN_SEQUENCE'
  | 'REPLIED'
  | 'MEETING'
  | 'QUALIFIED'
  | 'PROPOSAL'
  | 'NEGOTIATION'
  | 'WON'
  | 'LOST';
export type SalesWinBackStage =
  | 'ELIGIBLE'
  | 'REQUALIFY'
  | 'NEW_OFFER'
  | 'IN_SEQUENCE'
  | 'REENGAGED'
  | 'REOPENED'
  | 'CLOSED';
export type SalesPipeline = 'NEW_BUSINESS' | 'WIN_BACK';
export type SalesLostReason =
  | 'PRICE'
  | 'TIMING'
  | 'NO_ANSWER'
  | 'COMPETITOR'
  | 'NOT_ICP'
  | 'OTHER'
  | 'OPTED_OUT';
export type SalesPeriod = 'MONTH' | 'QUARTER';
export type SalesCandidateShow = 'pending' | 'all' | 'discarded';

export type FitKey =
  | 'no_website'
  | 'site_down'
  | 'low_rating'
  | 'icp_category'
  | 'in_radius'
  | 'new_company'
  | 'has_phone'
  | 'has_email';
export type FitDisqualified =
  | 'closed'
  | 'out_of_icp'
  | 'customer'
  | 'suppressed';
export type FitParts = { key: FitKey; points: number }[];

// Mirrors the views of the backend SalesService and ProspectService
export interface UsageMeterView {
  sku: string;
  label: string;
  used: number;
  freeCap: number;
  hardLimit: number | null;
  state: 'ok' | 'near' | 'full';
}

export interface SalesSourcesView {
  google: {
    connected: boolean;
    status: 'CONNECTED' | 'INVALID' | null;
    updatedAt: string | null;
    // the widest radius around a city it searches, in km
    maxRadiusKm: number;
  };
  usage: UsageMeterView[];
  // the paid CNPJ sources; their titles label the usage meters
  cnpjSearch?: {
    provider: string;
    title: string;
    plans: ('free' | 'paid')[];
    signupUrl: string | null;
    connected: boolean;
    status: 'CONNECTED' | 'INVALID' | null;
    updatedAt: string | null;
    isDefault: boolean;
  }[];
  // the free scraper: offered only when the instance has it, per organization
  scraper?: {
    available: boolean;
    on: boolean;
    optInAt: string | null;
    optInBy: string | null;
    maxRadiusKm: number;
  };
}

export interface SalesSettingsView {
  currency: 'BRL' | 'USD';
  readyFit: number;
  readyEngagement: number;
  staleDays: Partial<Record<SalesStage, number>>;
  winBackDays: Partial<Record<SalesLostReason, number | null>>;
  skuLimits: Record<string, number>;
}

export interface SalesMemberView {
  id: string;
  name: string | null;
  picture: string | null;
}

export interface CompanySignals {
  noWebsite: boolean;
  siteDown: boolean;
  notHttps: boolean;
  rating: number | null;
  reviewsCount: number | null;
  openedMonthsAgo: number | null;
  hasPhone: boolean;
  hasEmail: boolean;
}

export interface SalesDealView {
  id: string;
  pipeline: SalesPipeline;
  stage: SalesStage | null;
  winBackStage: SalesWinBackStage | null;
  valueCents: number | null;
  currency: string;
  owner: { id: string; name: string | null; picture: string | null };
  company: {
    id: string;
    name: string;
    city: string | null;
    signals: CompanySignals;
  };
  contact: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
  } | null;
  plan: { id: string; name: string } | null;
  fitScore: number;
  fitParts: { parts: FitParts; disqualified: FitDisqualified | null };
  engagement: number;
  nextAction: string | null;
  nextActionAt: string | null;
  stageChangedAt: string;
  stale: boolean;
  ready: boolean;
  lostReason: string | null;
  lostNote: string | null;
  winBackOf: { id: string } | null;
  reopenedFrom: { id: string } | null;
}

export interface SalesActivityView {
  id: string;
  kind: string;
  body: string | null;
  meta: unknown;
  byId: string | null;
  at: string;
}

export interface SalesDealDetailView extends SalesDealView {
  activities: SalesActivityView[];
  // the sequence the deal is in now, "step position of steps"
  enrollment: {
    id: string;
    sequence: { id: string; name: string };
    position: number;
    steps: number;
  } | null;
}

export interface SalesContactView {
  id: string;
  name: string | null;
  role: string | null;
  email: string | null;
  emailStatus: string | null;
  phone: string | null;
  whatsappOptInAt: string | null;
  whatsappOptInSource: string | null;
  source: string;
  legalBasis: string;
}

export interface SalesCompanyView {
  id: string;
  name: string;
  legalName: string | null;
  cnpj: string | null;
  address: string | null;
  city: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviewsCount: number | null;
  categories: string[];
  cnae: string | null;
  openedAt: string | null;
  signals: CompanySignals;
  source: string;
  sourceRef: string | null;
  sourceFetchedAt: string;
  legalBasis: string;
  // the company, a contact or its domain is on the opt-out list
  suppressed: boolean;
  createdAt: string;
  updatedAt: string;
  contacts: SalesContactView[];
  deals: {
    id: string;
    pipeline: SalesPipeline;
    stage: SalesStage | null;
    winBackStage: SalesWinBackStage | null;
    valueCents: number | null;
    fitScore: number;
    stageChangedAt: string;
  }[];
  activities: SalesActivityView[];
}

export interface SalesPlanRates {
  reply: number;
  meeting: number;
  proposal: number;
  won: number;
}

export interface SalesPlanIcp {
  categories: string[];
  city?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  exclude: string[];
}

export interface SalesPlanView {
  id: string;
  name: string;
  preset: string | null;
  goalCents: number | null;
  ticketCents: number | null;
  currency: string;
  period: SalesPeriod;
  cycleDays: number | null;
  rates: SalesPlanRates;
  icp: SalesPlanIcp;
  markdown: string;
  updatedAt: string;
  actual: {
    contacts: number;
    replies: number;
    meetings: number;
    proposals: number;
    won: number;
  };
}

export interface SalesPlanBody {
  name: string;
  preset?: string;
  goalCents?: number;
  ticketCents?: number;
  currency: string;
  period: SalesPeriod;
  cycleDays?: number;
  rates: SalesPlanRates;
  icp: SalesPlanIcp;
  markdown: string;
}

export interface SalesSearchQuery {
  text: string;
  city?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  limit: number;
  origin?: string;
  legalBasis?: string;
}

export interface SalesSearchView {
  id: string;
  status: 'RUNNING' | 'DONE' | 'FAILED';
  found: number;
  enriched: number;
  failure: string | null;
  query: SalesSearchQuery;
  planId: string | null;
  createdAt: string;
}

export interface SalesEstimate {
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
}

export type SalesStartSearchResult =
  | { id: string }
  | {
      ok: false;
      reason: 'NO_KEY' | 'PASSES_FREE' | 'HARD_LIMIT';
      estimate: SalesEstimate;
    };

export interface SalesCandidateView {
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
  fitParts: FitParts;
  disqualified: FitDisqualified | null;
  review: 'PENDING' | 'ACCEPTED' | 'DISCARDED';
  duplicateOfDealId: string | null;
  source: 'google' | 'csv' | 'scraper' | 'cnpj';
}

export interface SalesSuppressionView {
  id: string;
  kind: 'EMAIL' | 'PHONE' | 'DOMAIN';
  valueHint: string;
  reason: string;
  by: { name: string | null } | null;
  at: string;
}

export interface SalesImportRow {
  company?: string;
  website?: string;
  phone?: string;
  email?: string;
  city?: string;
  cnpj?: string;
  contactName?: string;
  role?: string;
}

export interface SalesImportBody {
  source: 'csv';
  origin: string;
  legalBasis: string;
  planId?: string;
  rows: SalesImportRow[];
}

export interface SalesImportPreview {
  rows: {
    index: number;
    status: 'new' | 'existing' | 'suppressed' | 'invalid';
    reason?: string;
  }[];
  counts: {
    new: number;
    existing: number;
    suppressed: number;
    invalid: number;
  };
}

export interface SalesImportResult {
  searchId: string;
  added: number;
  contactsAdded: number;
  suppressed: number;
  invalid: number;
}

export interface SalesDealFilter {
  pipeline: SalesPipeline;
  owner?: string;
  plan?: string;
  minFit?: number;
}

export interface SalesDealUpdateBody {
  valueCents?: number;
  ownerId?: string;
  nextAction?: string;
  nextActionAt?: string;
  planId?: string | null;
}

export interface SalesStageBody {
  from: SalesStage | SalesWinBackStage;
  to: SalesStage | SalesWinBackStage;
  lostReason?: SalesLostReason;
  lostNote?: string;
}

export interface SalesManualBody {
  company: {
    name: string;
    website?: string;
    phone?: string;
    city?: string;
    cnpj?: string;
  };
  contact?: { name?: string; role?: string; email?: string; phone?: string };
  planId?: string;
  valueCents?: number;
  source: 'manual';
  legalBasis: string;
}

export interface SalesSearchBody {
  mode?: 'places' | 'cnpj';
  text?: string;
  provider?: string;
  cnaes?: string[];
  municipalityCode?: string;
  limit: number;
  city?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  planId?: string;
  confirm?: 'continue_on_key' | 'use_scraper';
}

// Mirrors the views of SalesMailboxService, SalesSequenceService,
// SalesOutboxService, SalesReplyService and SalesPrivacyService
export type SalesDnsStatus = 'pass' | 'missing' | 'unknown';

export interface SalesMailboxView {
  id: string;
  address: string;
  fromName: string;
  hosts: {
    smtpHost: string;
    smtpPort: number;
    imapHost: string;
    imapPort: number;
  } | null;
  dailyCap: number;
  sentToday: number;
  status: 'ACTIVE' | 'PAUSED' | 'INVALID';
  statusReason: string | null;
  dns: {
    spf: SalesDnsStatus;
    dkim: SalesDnsStatus;
    dmarc: SalesDnsStatus;
    checkedAt: string;
  } | null;
  dkimSelector: string | null;
  bounceRate7d: number;
  timezone: string;
  lastPolledAt: string | null;
}

export interface SalesMailboxSummary {
  mailboxes: number;
  sentToday: number;
  totalCap: number;
  bounceRate7d: number;
  repliesToday: number;
  lastPolledAt: string | null;
}

export interface SalesMailboxBody {
  address: string;
  fromName: string;
  smtpHost: string;
  smtpPort: number;
  imapHost: string;
  imapPort: number;
  password: string;
  dkimSelector?: string;
}

export interface SalesMailboxUpdateBody {
  fromName?: string;
  dailyCap?: number;
  dkimSelector?: string | null;
}

export interface SalesSequenceListItem {
  id: string;
  name: string;
  locale: string;
  planId: string | null;
  steps: number;
  activeEnrollments: number;
  replies: number;
}

export interface SalesSequenceStepBody {
  kind: 'EMAIL' | 'TASK';
  dayOffset: number;
  subject?: string;
  body: string;
  asReply?: boolean;
}

export interface SalesSequenceBody {
  name: string;
  locale: 'pt' | 'en';
  planId?: string;
  steps: SalesSequenceStepBody[];
}

export interface SalesDefaultStep {
  kind: 'EMAIL' | 'TASK';
  dayOffset: number;
  subject: string | null;
  body: string;
  asReply: boolean;
}

export interface SalesSequenceView {
  id: string;
  name: string;
  locale: string;
  planId: string | null;
  steps: (SalesSequenceStepBody & {
    id: string;
    position: number;
    subject: string | null;
    asReply: boolean;
  })[];
  warning: string | null;
}

export interface SalesSequencePreviewStep {
  position: number;
  kind: string;
  dayOffset: number;
  asReply: boolean;
  subject: string;
  body: string;
  links: string[];
  missing: string[];
}

export type SalesEnrollSkipReason =
  | 'NO_EMAIL'
  | 'SUPPRESSED'
  | 'ALREADY_ACTIVE'
  | 'ALREADY_ENROLLED'
  | 'CLOSED'
  | 'NO_MAILBOX'
  | 'COULD_NOT_START';

export interface SalesEnrollResult {
  enrolled: string[];
  skipped: { dealId: string; reason: SalesEnrollSkipReason }[];
}

export type SalesOutboxState = 'ready' | 'held' | 'blocked';

export interface SalesOutboxFilter {
  sequenceId?: string;
  mailboxId?: string;
  show?: 'ready' | 'held';
}

export interface SalesOutboxItem {
  id: string;
  status: string;
  state: SalesOutboxState;
  reason: string | null;
  missing: string[];
  sequence: { id: string; name: string };
  position: number;
  dayOffset: number | null;
  asReply: boolean;
  toEmail: string;
  subject: string;
  body: string;
  edited: boolean;
  dueAt: string;
  approvedAt: string | null;
  contact: { name: string | null };
  company: { name: string };
  source: string;
  legalBasis: string;
  mailbox: { id: string; address: string } | null;
}

export interface SalesOutboxView {
  groups: {
    sequence: { id: string; name: string };
    items: SalesOutboxItem[];
  }[];
  counts: { ready: number; held: number; blocked: number };
  kpis: {
    waiting: number;
    sentToday: number;
    totalCap: number;
    repliesToday: number;
  };
}

export type SalesReplyKind =
  | 'NEW'
  | 'INTERESTED'
  | 'NOT_NOW'
  | 'OPT_OUT'
  | 'OUT_OF_OFFICE'
  | 'BOUNCE';

// Copied from SalesReplyService: the days an opt-out detected from words can
// be undone, and the kinds a person can still classify or link
export const OPT_OUT_UNDO_DAYS = 7;
export const REPLY_CLASSIFIABLE: SalesReplyKind[] = [
  'NEW',
  'INTERESTED',
  'NOT_NOW',
];

export interface SalesReplyFilter {
  kind?: SalesReplyKind;
  days?: number;
}

export interface SalesReplyView {
  id: string;
  kind: SalesReplyKind;
  detected: string | null;
  fromEmail: string;
  subject: string;
  snippet: string;
  receivedAt: string;
  mailboxId: string;
  enrollmentId: string | null;
  outboxMessageId: string | null;
  classifiedById: string | null;
  deal: {
    id: string;
    pipeline: SalesPipeline;
    stage: SalesStage | null;
    winBackStage: SalesWinBackStage | null;
  } | null;
  company: { id: string; name: string } | null;
  contact: { id: string; name: string | null; legalBasis: string } | null;
}

export interface SalesReplyDetailView extends SalesReplyView {
  repliedSubject: string | null;
  activities: SalesActivityView[];
}

export interface SalesIbgeMunicipality {
  code: string;
  name: string;
  state: string;
}

export interface SalesIbgeCnae {
  code: string;
  label: string;
}

// Where the city typed for a search on Google Maps is: the centre of its radius
export type SalesIbgeCentre =
  | { status: 'found'; municipality: SalesIbgeMunicipality }
  | { status: 'ambiguous'; options: SalesIbgeMunicipality[] }
  | { status: 'not_found' };

export interface SalesPrivacyLookup {
  email?: string;
  phone?: string;
  cnpj?: string;
  domain?: string;
}

export interface SalesErasureCounts {
  companies: number;
  contacts: number;
  deals: number;
  candidates: number;
  messages: number;
  replies: number;
}

export interface SalesErasureView {
  id: string;
  kind: 'PERSON' | 'DELETED_ROWS' | 'EVERYTHING';
  hint: string | null;
  counts: SalesErasureCounts;
  status: 'RUNNING' | 'DONE' | 'FAILED';
  failure: string | null;
  by: { name: string | null } | null;
  createdAt: string;
  finishedAt: string | null;
}

export type SalesActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; body?: any };

// What a failed GET throws, so a screen can tell a 403 (Sales is off) apart
export class SalesRequestError extends Error {
  constructor(public status: number) {
    super(`Sales request failed with ${status}`);
  }
}

const useSalesLoad = () => {
  const fetch = useFetch();
  return useCallback(
    async (path: string) => {
      const response = await fetch(path);
      if (!response.ok) {
        throw new SalesRequestError(response.status);
      }
      return response.json();
    },
    [fetch]
  );
};

const queryOf = (params: Record<string, string | number | undefined>) => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined) {
      query.set(key, String(value));
    }
  });
  return query.toString();
};

export const useSalesSources = () => {
  const load = useSalesLoad();
  return useSWR<SalesSourcesView>('/sales/sources', load);
};

export const useSalesSettings = () => {
  const load = useSalesLoad();
  return useSWR<SalesSettingsView>('/sales/settings', load);
};

export const useSalesMembers = () => {
  const load = useSalesLoad();
  return useSWR<SalesMemberView[]>('/sales/members', load);
};

export const useSalesDeals = (filter: SalesDealFilter) => {
  const load = useSalesLoad();
  const key = `/sales/deals?${queryOf({ ...filter })}`;
  return useSWR<SalesDealView[]>(key, load);
};

export const useSalesDeal = (id?: string) => {
  const load = useSalesLoad();
  return useSWR<SalesDealDetailView>(id ? `/sales/deals/${id}` : null, load);
};

export const useSalesSearches = () => {
  const load = useSalesLoad();
  return useSWR<SalesSearchView[]>('/sales/searches', load);
};

// Polls while the search is running, so the page stops once it is DONE or FAILED
export const useSalesSearch = (id?: string) => {
  const load = useSalesLoad();
  return useSWR<SalesSearchView>(id ? `/sales/searches/${id}` : null, load, {
    refreshInterval: (data) => (data?.status === 'RUNNING' ? 2000 : 0),
  });
};

export const useSalesCandidates = (
  id?: string,
  show: SalesCandidateShow = 'pending'
) => {
  const load = useSalesLoad();
  return useSWR<SalesCandidateView[]>(
    id ? `/sales/searches/${id}/candidates?show=${show}` : null,
    load
  );
};

export const useSalesCompany = (id?: string) => {
  const load = useSalesLoad();
  return useSWR<SalesCompanyView>(id ? `/sales/companies/${id}` : null, load);
};

export const useSalesPlans = () => {
  const load = useSalesLoad();
  return useSWR<SalesPlanView[]>('/sales/plans', load);
};

export const useSalesPlan = (id?: string) => {
  const load = useSalesLoad();
  return useSWR<SalesPlanView>(id ? `/sales/plans/${id}` : null, load);
};

export const useSalesSuppression = () => {
  const load = useSalesLoad();
  return useSWR<SalesSuppressionView[]>('/sales/suppression', load);
};

export const useMailboxes = () => {
  const load = useSalesLoad();
  return useSWR<SalesMailboxView[]>('/sales/mailboxes', load);
};

// The mailbox actions refresh this key too: it starts with /sales/mailboxes
export const useMailboxSummary = () => {
  const load = useSalesLoad();
  return useSWR<SalesMailboxSummary>('/sales/mailboxes/summary', load);
};

export const useSequences = () => {
  const load = useSalesLoad();
  return useSWR<SalesSequenceListItem[]>('/sales/sequences', load);
};

export const useSequence = (id?: string) => {
  const load = useSalesLoad();
  return useSWR<SalesSequenceView>(id ? `/sales/sequences/${id}` : null, load);
};

// The four starting steps of a new sequence, in its language
export const useDefaultSequence = (locale: string) => {
  const load = useSalesLoad();
  return useSWR<SalesDefaultStep[]>(
    `/sales/sequences/default?locale=${locale}`,
    load
  );
};

export const useSequencePreview = (id?: string, dealId?: string) => {
  const load = useSalesLoad();
  return useSWR<SalesSequencePreviewStep[]>(
    id && dealId ? `/sales/sequences/${id}/preview?dealId=${dealId}` : null,
    load
  );
};

export const useOutbox = (filters: SalesOutboxFilter) => {
  const load = useSalesLoad();
  const key = `/sales/outbox?${queryOf({ ...filters })}`;
  return useSWR<SalesOutboxView>(key, load);
};

export const useReplies = (filters: SalesReplyFilter) => {
  const load = useSalesLoad();
  const key = `/sales/replies?${queryOf({ ...filters })}`;
  return useSWR<SalesReplyView[]>(key, load);
};

export const useReply = (id?: string) => {
  const load = useSalesLoad();
  return useSWR<SalesReplyDetailView>(id ? `/sales/replies/${id}` : null, load);
};

export const useIbgeMunicipalities = (q: string) => {
  const load = useSalesLoad();
  return useSWR<SalesIbgeMunicipality[]>(
    q ? `/sales/ibge/municipalities?${queryOf({ q })}` : null,
    load
  );
};

export const useIbgeCnaes = (q: string) => {
  const load = useSalesLoad();
  return useSWR<SalesIbgeCnae[]>(
    q ? `/sales/ibge/cnaes?${queryOf({ q })}` : null,
    load
  );
};

export const useIbgeCentre = (q: string) => {
  const load = useSalesLoad();
  return useSWR<SalesIbgeCentre>(
    q ? `/sales/ibge/centre?${queryOf({ q })}` : null,
    load
  );
};

// Polls while an erasure is RUNNING, so the history stops once it is done
export const useErasures = () => {
  const load = useSalesLoad();
  return useSWR<SalesErasureView[]>('/sales/privacy/erasures', load, {
    refreshInterval: (data) =>
      data?.some((erasure) => erasure.status === 'RUNNING') ? 5000 : 0,
  });
};

// The organizations of the user, the same list the organization selector reads
export const useOrganizations = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/user/organizations')).json();
  }, []);
  return useSWR<{ id: string; name: string }[]>('organizations', load);
};

export const useSalesActions = () => {
  const fetch = useFetch();
  const { mutate } = useSWRConfig();

  const call = useCallback(
    async <T>(
      path: string,
      method: 'POST' | 'PUT' | 'DELETE',
      body?: object
    ): Promise<SalesActionResult<T>> => {
      // A network failure resolves like any other failure, status 0
      const response = await fetch(path, {
        method,
        ...(body ? { body: JSON.stringify(body) } : {}),
      }).catch((): null => null);
      if (!response) {
        return { ok: false, status: 0 };
      }
      if (!response.ok) {
        const failed = await response.json().catch(() => undefined);
        return { ok: false, status: response.status, body: failed };
      }
      // some endpoints answer an empty body on success
      return { ok: true, data: await response.json().catch(() => undefined) };
    },
    []
  );

  // A successful action refreshes every list that shows what it changed, so the
  // counts of the nav follow an approval made in another component
  const refresh = useCallback(
    async <T>(
      result: Promise<SalesActionResult<T>>,
      ...prefixes: string[]
    ): Promise<SalesActionResult<T>> => {
      const done = await result;
      if (done.ok) {
        await mutate(
          (key) =>
            typeof key === 'string' &&
            prefixes.some((prefix) => key.startsWith(prefix))
        );
      }
      return done;
    },
    [mutate]
  );

  return {
    // superadmin only, outside the Sales guard
    setEnabled: (enabled: boolean) =>
      call<{ id: string }>('/admin/sales', 'PUT', { enabled }),
    saveGoogleKey: (apiKey: string) =>
      call<{ ok: true } | { ok: false; reason: string }>(
        '/sales/sources/google',
        'PUT',
        { apiKey }
      ),
    testGoogleKey: () =>
      call<SalesSourcesView & { reason: string | null }>(
        '/sales/sources/google/test',
        'POST'
      ),
    removeGoogleKey: () => call<unknown>('/sales/sources/google', 'DELETE'),
    saveSettings: (body: SalesSettingsView) =>
      call<SalesSettingsView>('/sales/settings', 'PUT', body),
    estimate: (limit: number, provider?: string) =>
      call<SalesEstimate>('/sales/searches/estimate', 'POST', {
        limit,
        ...(provider ? { provider } : {}),
      }),
    startSearch: (body: SalesSearchBody) =>
      call<SalesStartSearchResult>('/sales/searches', 'POST', body),
    accept: (ids: string[], planId?: string) =>
      call<{ accepted: string[]; skipped: string[] }>(
        '/sales/candidates/accept',
        'POST',
        { ids, ...(planId ? { planId } : {}) }
      ),
    discard: (ids: string[], reason?: string) =>
      call<{ discarded: string[] }>('/sales/candidates/discard', 'POST', {
        ids,
        ...(reason ? { reason } : {}),
      }),
    createDeal: (body: SalesManualBody) =>
      call<{ id: string }>('/sales/deals', 'POST', body),
    updateDeal: (id: string, body: SalesDealUpdateBody) =>
      call<{ id: string }>(`/sales/deals/${id}`, 'PUT', body),
    moveStage: (id: string, body: SalesStageBody) =>
      call<{ id: string }>(`/sales/deals/${id}/stage`, 'POST', body),
    addNote: (id: string, body: string) =>
      call<{ id: string }>(`/sales/deals/${id}/notes`, 'POST', { body }),
    addToWinBack: (id: string) =>
      call<SalesDealDetailView>(`/sales/deals/${id}/win-back`, 'POST'),
    reopen: (id: string) =>
      call<SalesDealDetailView>(`/sales/deals/${id}/reopen`, 'POST'),
    refreshCompany: (id: string) =>
      call<{ id: string }>(`/sales/companies/${id}/refresh`, 'POST'),
    setCnpj: (id: string, cnpj: string) =>
      call<{ id: string; cnpj: string }>(`/sales/companies/${id}/cnpj`, 'PUT', {
        cnpj,
      }),
    deleteCompany: (id: string) =>
      call<unknown>(`/sales/companies/${id}`, 'DELETE'),
    deleteContact: (id: string) =>
      call<unknown>(`/sales/contacts/${id}`, 'DELETE'),
    previewImport: (body: SalesImportBody) =>
      call<SalesImportPreview>('/sales/import/preview', 'POST', body),
    importRows: (body: SalesImportBody) =>
      call<SalesImportResult>('/sales/import', 'POST', body),
    addSuppression: (body: {
      kind: 'EMAIL' | 'PHONE' | 'DOMAIN';
      value: string;
      reason: string;
    }) => call<unknown>('/sales/suppression', 'POST', body),
    createPlan: (body: SalesPlanBody) =>
      call<SalesPlanView>('/sales/plans', 'POST', body),
    updatePlan: (id: string, body: SalesPlanBody) =>
      call<SalesPlanView>(`/sales/plans/${id}`, 'PUT', body),
    deletePlan: (id: string) =>
      call<{ deleted: true }>(`/sales/plans/${id}`, 'DELETE'),
    saveSourceKey: (provider: string, apiKey: string) =>
      refresh(
        call<unknown>(`/sales/sources/keys/${provider}`, 'PUT', { apiKey }),
        '/sales/sources'
      ),
    testSourceKey: (provider: string) =>
      refresh(
        call<SalesSourcesView & { reason: string | null }>(
          `/sales/sources/keys/${provider}/test`,
          'POST'
        ),
        '/sales/sources'
      ),
    removeSourceKey: (provider: string) =>
      refresh(
        call<unknown>(`/sales/sources/keys/${provider}`, 'DELETE'),
        '/sales/sources'
      ),
    setCnpjProvider: (provider: string | null) =>
      refresh(
        call<unknown>('/sales/settings/cnpj-provider', 'PUT', { provider }),
        '/sales/sources',
        '/sales/settings'
      ),
    setScraper: (on: boolean) =>
      refresh(
        call<unknown>('/sales/sources/scraper', 'PUT', { on }),
        '/sales/sources'
      ),
    findPerson: (body: SalesPrivacyLookup) =>
      call<{ counts: SalesErasureCounts; hints: string[] }>(
        '/sales/privacy/find',
        'POST',
        body
      ),
    erasePerson: (body: SalesPrivacyLookup) =>
      refresh(
        call<{ id: string; counts: SalesErasureCounts }>(
          '/sales/privacy/erase-person',
          'POST',
          body
        ),
        '/sales/privacy'
      ),
    startErase: (kind: 'DELETED_ROWS' | 'EVERYTHING', confirm?: string) =>
      refresh(
        call<{ id: string }>('/sales/privacy/erase', 'POST', {
          kind,
          ...(confirm ? { confirm } : {}),
        }),
        '/sales/privacy'
      ),
    connectMailbox: (body: SalesMailboxBody) =>
      refresh(
        call<SalesMailboxView>('/sales/mailboxes', 'POST', body),
        '/sales/mailboxes'
      ),
    updateMailbox: (id: string, body: SalesMailboxUpdateBody) =>
      refresh(
        call<SalesMailboxView>(`/sales/mailboxes/${id}`, 'PUT', body),
        '/sales/mailboxes'
      ),
    testMailbox: (id: string) =>
      refresh(
        call<SalesMailboxView & { reason: string | null }>(
          `/sales/mailboxes/${id}/test`,
          'POST'
        ),
        '/sales/mailboxes'
      ),
    recheckDns: (id: string) =>
      refresh(
        call<SalesMailboxView>(`/sales/mailboxes/${id}/dns`, 'POST'),
        '/sales/mailboxes'
      ),
    pauseMailbox: (id: string, reason?: string) =>
      refresh(
        call<SalesMailboxView>(
          `/sales/mailboxes/${id}/pause`,
          'POST',
          reason ? { reason } : {}
        ),
        '/sales/mailboxes',
        '/sales/outbox'
      ),
    resumeMailbox: (id: string) =>
      refresh(
        call<SalesMailboxView>(`/sales/mailboxes/${id}/resume`, 'POST'),
        '/sales/mailboxes',
        '/sales/outbox'
      ),
    removeMailbox: (id: string) =>
      refresh(
        call<unknown>(`/sales/mailboxes/${id}`, 'DELETE'),
        '/sales/mailboxes',
        '/sales/outbox'
      ),
    // creates the sequence, or saves the one given by its id
    saveSequence: (body: SalesSequenceBody, id?: string) =>
      refresh(
        id
          ? call<SalesSequenceView>(`/sales/sequences/${id}`, 'PUT', body)
          : call<SalesSequenceView>('/sales/sequences', 'POST', body),
        '/sales/sequences'
      ),
    deleteSequence: (id: string) =>
      refresh(
        call<{ deleted: true }>(`/sales/sequences/${id}`, 'DELETE'),
        '/sales/sequences',
        '/sales/outbox'
      ),
    enroll: (body: {
      sequenceId: string;
      dealIds: string[];
      mailboxId?: string;
    }) =>
      refresh(
        call<SalesEnrollResult>('/sales/enrollments', 'POST', body),
        '/sales/sequences',
        '/sales/outbox',
        '/sales/deals'
      ),
    stopEnrollment: (id: string, reason?: string) =>
      refresh(
        call<{ id: string }>(
          `/sales/enrollments/${id}/stop`,
          'POST',
          reason ? { reason } : {}
        ),
        '/sales/sequences',
        '/sales/outbox',
        '/sales/deals'
      ),
    approve: (ids: string[]) =>
      refresh(
        call<{ approved: string[]; blocked: string[]; skipped: string[] }>(
          '/sales/outbox/approve',
          'POST',
          { ids }
        ),
        '/sales/outbox'
      ),
    skip: (ids: string[]) =>
      refresh(
        call<{ skipped: string[] }>('/sales/outbox/skip', 'POST', { ids }),
        '/sales/outbox'
      ),
    editMessage: (id: string, body: { subject: string; body: string }) =>
      refresh(
        call<{ id: string; subject: string; body: string }>(
          `/sales/outbox/${id}`,
          'PUT',
          body
        ),
        '/sales/outbox'
      ),
    classifyReply: (id: string, kind: 'INTERESTED' | 'NOT_NOW') =>
      refresh(
        call<SalesReplyDetailView>(`/sales/replies/${id}/classify`, 'POST', {
          kind,
        }),
        '/sales/replies'
      ),
    linkReply: (id: string, dealId: string) =>
      refresh(
        call<SalesReplyDetailView>(`/sales/replies/${id}/link`, 'POST', {
          dealId,
        }),
        '/sales/replies'
      ),
    undoOptOut: (id: string) =>
      refresh(
        call<SalesReplyDetailView>(`/sales/replies/${id}/undo-opt-out`, 'POST'),
        '/sales/replies',
        '/sales/outbox'
      ),
  };
};

// The sender of a sales e-mail, for its unsubscribe page: no login
export const useUnsubscribeInfo = (id?: string) => {
  const load = useSalesLoad();
  return useSWR<{ sender: string }>(
    id ? `/public/sales/u/${encodeURIComponent(id)}` : null,
    load,
    { shouldRetryOnError: false, revalidateOnFocus: false }
  );
};
