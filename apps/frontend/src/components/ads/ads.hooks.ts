'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
import { useMediaQuery } from '@mantine/hooks';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

export type AdCampaignStatus =
  | 'DRAFTING'
  | 'DRAFT'
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'ACTIVE'
  | 'PAUSED'
  | 'OFF_LIMIT'
  | 'ENDED';

export type AdObjective = 'SALES' | 'LEAD_GENERATION' | 'AWARENESS';
export type AdPlatform = 'META' | 'GOOGLE_ADS';
export type AdCurrency = 'USD' | 'BRL';
export type AdAuthor = 'HUMAN' | 'AI';
export type AdAssetKind = 'IMAGE' | 'VIDEO';

export interface AdAudience {
  ageMin: number | null;
  ageMax: number | null;
  interests: {
    label: string;
    platformIds?: Partial<Record<AdPlatform, string[]>>;
  }[];
}

// Mirrors AdCampaignView of the backend AdsService
export interface AdCampaignView {
  id: string;
  organization: { id: string; name: string };
  currency: AdCurrency;
  name: string;
  objective: AdObjective | null;
  status: AdCampaignStatus;
  trackingKey: string;
  landingUrl: string;
  platforms: AdPlatform[];
  audience: AdAudience;
  dailyBudgetCents: number;
  pendingDailyBudgetCents: number | null;
  version: number;
  createdByAi: boolean;
  createdBy: { id: string; name: string } | null;
  editedBy: { id: string; name: string }[];
  approvedBy: { id: string; name: string } | null;
  approvedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  copies: {
    id: string;
    name: string;
    text: string;
    author: AdAuthor;
    authorName: string | null;
    originalAiText: string | null;
    enabled: boolean;
    pending: boolean;
    locked: boolean;
  }[];
  assets: {
    id: string;
    label: string;
    mediaId: string;
    name: string;
    path: string;
    thumbnail: string | null;
    kind: AdAssetKind;
    enabled: boolean;
    pending: boolean;
  }[];
  variants: { id: string; code: string; copyId: string; assetId: string }[];
  hasPendingChanges: boolean;
}

export interface AdCheck {
  key:
    | 'name'
    | 'objective'
    | 'platforms'
    | 'budget'
    | 'landing'
    | 'variants'
    | 'google_length'
    | 'platform_connected';
  ok: boolean;
  blocking: boolean;
  params?: Record<string, string | number>;
}

// Mirrors AdLimitView of the backend AdsService
export interface AdLimitView {
  organization: { id: string; name: string };
  currency: AdCurrency;
  limitCents: number | null;
  warnPercent: number;
  spentCents: number;
  committedDailyCents: number;
  runningCount: number;
  daysLeft: number;
  resetsOn: string;
  currencyLocked: boolean;
}

export type AdDecision =
  | { ok: true; campaign: AdCampaignView }
  | { ok: false; checks: AdCheck[]; campaign: AdCampaignView }
  | { ok: false; reason: 'OVER_LIMIT'; maxDailyCents: number | null };

// Short keys the screen translates, see AdRunningResult of the backend
export interface AdRunningResult {
  campaign: AdCampaignView;
  applied: string[];
  pending: string[];
}

export interface AdOrganization {
  id: string;
  name: string;
  adsCurrency: AdCurrency;
  adsMonthlyLimitCents: number | null;
  adsWarnPercent: number;
}

export interface AdCounts {
  status: Record<AdCampaignStatus, number>;
  madeBy: { AI: number; HUMAN: number };
}

export interface AdMediaPage {
  pages: number;
  results: {
    id: string;
    name: string;
    path: string;
    thumbnail: string | null;
    kind: AdAssetKind;
  }[];
}

export interface AdDraftBody {
  organizationId: string;
  name: string;
  objective?: AdObjective | null;
  landingUrl: string;
  platforms: AdPlatform[];
  audience: AdAudience;
  dailyBudgetCents: number;
  copies: { id?: string; name: string; text: string }[];
  assets: { id?: string; mediaId: string }[];
}

export interface AdRunningBody {
  dailyBudgetCents: number;
  copies: { id?: string; name: string; text: string; enabled: boolean }[];
  assets: { id?: string; mediaId: string; enabled: boolean }[];
  audience: AdAudience;
}

export interface AdLimitsBody {
  rows: {
    organizationId: string;
    limitCents: number | null;
    warnPercent: number;
    currency: AdCurrency;
  }[];
}

export type AdFilterStatus = AdCampaignStatus | 'ALL';
export type AdMadeBy = 'AI' | 'HUMAN';

// 2xx answers come back as data, whatever the union inside says; only an HTTP
// failure (404, 409, 400) is { ok: false, status }
export type AdActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; body?: unknown };

// null means "no filter" (the orgs param is left out); an empty list means
// every organization is unchecked, so the hooks below skip the request
const noOrgs = (orgIds: string[] | null) => !!orgIds && !orgIds.length;

const orgsQuery = (orgIds: string[] | null) =>
  orgIds ? `orgs=${encodeURIComponent(orgIds.join(','))}` : '';

const withQuery = (path: string, ...params: string[]) => {
  const query = params.filter(Boolean).join('&');
  return query ? `${path}?${query}` : path;
};

// Same breakpoint as the Approvals screen, read synchronously so a phone never
// mounts the desktop layout first
export const useIsMobile = () => {
  const query = '(max-width: 1025px)';
  return useMediaQuery(query, window.matchMedia(query).matches, {
    getInitialValueInEffect: false,
  });
};

export const useAdOrganizations = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/ads/organizations')).json();
  }, []);
  return useSWR<AdOrganization[]>('ads-organizations', load);
};

export const useAdCampaigns = (filter: {
  status: AdFilterStatus;
  orgIds: string[] | null;
  madeBy: AdMadeBy | null;
}) => {
  const fetch = useFetch();
  const url = withQuery(
    '/ads',
    filter.status === 'ALL' ? '' : `status=${filter.status}`,
    orgsQuery(filter.orgIds),
    filter.madeBy ? `madeBy=${filter.madeBy}` : ''
  );
  const load = useCallback(async () => {
    return (await fetch(url)).json();
  }, [url]);
  return useSWR<AdCampaignView[]>(
    noOrgs(filter.orgIds) ? null : `ads-${url}`,
    load
  );
};

export const useAdCounts = (
  orgIds: string[] | null,
  madeBy: AdMadeBy | null
) => {
  const fetch = useFetch();
  const url = withQuery(
    '/ads/counts',
    orgsQuery(orgIds),
    madeBy ? `madeBy=${madeBy}` : ''
  );
  const load = useCallback(async () => {
    return (await fetch(url)).json();
  }, [url]);
  return useSWR<AdCounts>(noOrgs(orgIds) ? null : `ads-${url}`, load);
};

export const useAdCampaign = (id: string | null) => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch(`/ads/${id}`)).json();
  }, [id]);
  return useSWR<AdCampaignView>(id ? `ads-/ads/${id}` : null, load);
};

export const useAdLimits = (orgIds: string[] | null) => {
  const fetch = useFetch();
  const url = withQuery('/ads/limits', orgsQuery(orgIds));
  const load = useCallback(async () => {
    return (await fetch(url)).json();
  }, [url]);
  return useSWR<AdLimitView[]>(noOrgs(orgIds) ? null : `ads-${url}`, load);
};

// The Media of the organization chosen in the form, not of the current one
export const useAdMedia = (orgId: string | null, page: number) => {
  const fetch = useFetch();
  const url = withQuery(
    '/ads/media',
    `org=${encodeURIComponent(orgId || '')}`,
    `page=${page}`
  );
  const load = useCallback(async () => {
    return (await fetch(url)).json();
  }, [url]);
  return useSWR<AdMediaPage>(orgId ? `ads-media-${url}` : null, load);
};

// Does not mutate SWR and shows no toast: callers revalidate with SWR `mutate`
// (the keys of the campaigns, counts, campaign and limits hooks above start
// with "ads-") and own the feedback.
export const useAdActions = () => {
  const fetch = useFetch();

  const call = useCallback(
    async <T>(
      path: string,
      method: 'POST' | 'PUT',
      body?: object
    ): Promise<AdActionResult<T>> => {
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
      return { ok: true, data: await response.json() };
    },
    []
  );

  return {
    create: (body: AdDraftBody) => call<AdCampaignView>('/ads', 'POST', body),
    update: (id: string, body: AdDraftBody) =>
      call<AdCampaignView>(`/ads/${id}`, 'PUT', body),
    send: (id: string) => call<AdDecision>(`/ads/${id}/send`, 'POST'),
    approve: (id: string) => call<AdDecision>(`/ads/${id}/approve`, 'POST'),
    backToDraft: (id: string) =>
      call<AdCampaignView>(`/ads/${id}/back-to-draft`, 'POST'),
    pause: (id: string) => call<AdCampaignView>(`/ads/${id}/pause`, 'POST'),
    resume: (id: string) => call<AdDecision>(`/ads/${id}/resume`, 'POST'),
    end: (id: string) => call<AdCampaignView>(`/ads/${id}/end`, 'POST'),
    saveRunning: (id: string, body: AdRunningBody) =>
      call<AdRunningResult>(`/ads/${id}/running`, 'PUT', body),
    approveChanges: (id: string) =>
      call<AdDecision>(`/ads/${id}/changes/approve`, 'POST'),
    discardChanges: (id: string) =>
      call<AdCampaignView>(`/ads/${id}/changes/discard`, 'POST'),
    saveLimits: (body: AdLimitsBody) =>
      call<AdLimitView[]>('/ads/limits', 'PUT', body),
    checkLanding: (organizationId: string, url: string) =>
      call<{ ok: boolean; status: number | null }>(
        '/ads/check-landing',
        'POST',
        {
          organizationId,
          url,
        }
      ),
  };
};
