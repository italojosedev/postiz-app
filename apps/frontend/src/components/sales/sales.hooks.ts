'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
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
  hardLimit: number;
  state: 'ok' | 'near' | 'full';
}

export interface SalesSourcesView {
  google: {
    connected: boolean;
    status: 'CONNECTED' | 'INVALID' | null;
    updatedAt: string | null;
  };
  usage: UsageMeterView[];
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
    hardLimit: number;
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
  source: 'google' | 'csv';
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
  text: string;
  limit: number;
  city?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  planId?: string;
  confirm?: 'continue_on_key';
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

export const useSalesActions = () => {
  const fetch = useFetch();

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
    estimate: (limit: number) =>
      call<SalesEstimate>('/sales/searches/estimate', 'POST', { limit }),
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
