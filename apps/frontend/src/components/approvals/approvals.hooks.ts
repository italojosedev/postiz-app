'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
import dayjs from 'dayjs';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import type {
  AdAssetKind,
  AdCheck,
  AdCurrency,
  AdObjective,
  AdPlatform,
} from '@gitroom/frontend/components/ads/ads.hooks';

export type CampaignStatus =
  | 'AWAITING'
  | 'REWORKING'
  | 'APPROVED'
  | 'BOOSTED'
  | 'PASSED'
  | 'FAILED';

export type CampaignPassReason =
  | 'BUDGET_TOO_HIGH'
  | 'COPY_NOT_GOOD'
  | 'WRONG_BRAND_VOICE';

export interface CampaignChange {
  label: string;
  from: string;
  to: string;
}

export interface CampaignFailure {
  at: string;
  channels: {
    integrationId: string;
    problem: 'DISCONNECTED' | 'INVALID_POST' | 'HELD_BACK';
  }[];
}

// Mirrors CampaignView of the backend CampaignsService
export interface CampaignView {
  id: string;
  organization: { id: string; name: string };
  name: string;
  status: CampaignStatus;
  publishDate: string;
  version: number;
  copy: string;
  imagePrompt: string | null;
  imageUrl: string | null;
  budgetCents: number;
  videoSeconds: number | null;
  renderMinutes: number | null;
  channels: {
    integrationId: string;
    kind: 'POST' | 'POST_AND_AD' | 'NEWSLETTER';
    time: string;
    name: string;
    picture: string | null;
    providerIdentifier: string;
    scheduledAt: string;
  }[];
  changes: CampaignChange[];
  reworkNote: string | null;
  passReason: CampaignPassReason | null;
  decidedAt: string | null;
  failure: CampaignFailure | null;
  // C6-4: the Ads amount left this month, in the organization's ads currency
  currency: AdCurrency;
  remainingCents: number | null;
  renderPosition: number | null;
  workerLastSeenAt: string | null;
  renderWaiting: boolean;
}

export type AdApprovalKind = 'CAMPAIGN' | 'PROPOSAL' | 'CHANGES';

// Mirrors AdApprovalItem of the backend AdsService (C6-2): one Ads decision
// waiting in Approvals. id is the campaign, for every Ads endpoint
export interface AdApprovalItem {
  kind: AdApprovalKind;
  key: string;
  id: string;
  organization: { id: string; name: string };
  name: string;
  currency: AdCurrency;
  objective: AdObjective | null;
  platforms: AdPlatform[];
  createdByAi: boolean;
  version: number;
  dailyBudgetCents: number;
  copy: string | null;
  image: { path: string; thumbnail: string | null; kind: AdAssetKind } | null;
  copies: number;
  assets: number;
  changes: { key: 'budget' | 'copies' | 'assets'; from: number; to: number }[];
  remainingCents: number | null;
  waitingSince: string;
  expectedUpdatedAt: string;
}

// Mirrors DraftApprovalItem of the backend CampaignsService: a draft post
// waiting in Approvals. id is the first post of its thread; content is the
// HTML the editor saved
export interface DraftApprovalItem {
  id: string;
  organization: { id: string; name: string };
  publishDate: string;
  content: string;
  media: { path: string; thumbnail: string | null }[];
  comments: number;
  channel: {
    integrationId: string;
    name: string;
    picture: string | null;
    providerIdentifier: string;
  };
  expectedUpdatedAt: string;
}

export interface ApprovalOrganization {
  id: string;
  name: string;
}

export type CampaignCounts = Record<CampaignStatus, number>;

export type CampaignDecisionResult =
  | { ok: true; campaign: CampaignView }
  | { ok: false; status: number };

// An approve Ads refused before anything changed, or a start refused after
export type AdApprovalRefusal =
  | { reason: 'OVER_LIMIT'; maxDailyCents: number | null }
  | { reason: 'NO_ACCOUNT' }
  | { reason: 'SYNC_UNAVAILABLE' }
  | { checks: AdCheck[] };

export type AdApprovalResult =
  | { ok: true }
  | { ok: false; status: number }
  | { ok: false; refusal: AdApprovalRefusal };

// An approve of a draft refused before anything changed
export interface DraftApprovalRefusal {
  problem: 'DISCONNECTED' | 'INVALID_POST';
  reason: string | null;
}

export type DraftApprovalResult =
  | { ok: true }
  | { ok: false; status: number }
  | { ok: false; refusal: DraftApprovalRefusal };

// null means "no filter" (the orgs param is left out); an empty list means
// every organization is unchecked, so the hooks below skip the request
const noOrgs = (orgIds: string[] | null) => !!orgIds && !orgIds.length;

const orgsQuery = (orgIds: string[] | null) =>
  orgIds ? `orgs=${encodeURIComponent(orgIds.join(','))}` : '';

const withQuery = (path: string, ...params: string[]) => {
  const query = params.filter(Boolean).join('&');
  return query ? `${path}?${query}` : path;
};

export const useApprovalOrganizations = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/campaigns/organizations')).json();
  }, []);
  return useSWR<ApprovalOrganization[]>('approvals-organizations', load);
};

// Provider identifier -> display name, from the list the Add Channel grid uses
export const useProviderNames = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    const { social = [] } = await (await fetch('/integrations')).json();
    return Object.fromEntries(
      social.map((p: { identifier: string; name: string }) => [
        p.identifier,
        p.name,
      ])
    );
  }, []);
  return useSWR<Record<string, string>>('approvals-provider-names', load);
};

export const useCampaigns = (
  statuses: CampaignStatus[],
  orgIds: string[] | null
) => {
  const fetch = useFetch();
  const url = withQuery(
    '/campaigns',
    `status=${statuses.join(',')}`,
    orgsQuery(orgIds)
  );
  const load = useCallback(async () => {
    return (await fetch(url)).json();
  }, [url]);
  return useSWR<CampaignView[]>(
    noOrgs(orgIds) ? null : `campaigns-${url}`,
    load
  );
};

// The approved or boosted campaigns whose video waits for an offline render worker
export const useRenderWaitingCampaigns = (orgIds: string[] | null) => {
  const fetch = useFetch();
  const url = withQuery(
    '/campaigns',
    'status=APPROVED,BOOSTED',
    'renderWaiting=true',
    orgsQuery(orgIds)
  );
  const load = useCallback(async () => {
    return (await fetch(url)).json();
  }, [url]);
  return useSWR<CampaignView[]>(
    noOrgs(orgIds) ? null : `campaigns-${url}`,
    load
  );
};

export const useCampaignCounts = (orgIds: string[] | null) => {
  const fetch = useFetch();
  const url = withQuery('/campaigns/counts', orgsQuery(orgIds));
  const load = useCallback(async () => {
    return (await fetch(url)).json();
  }, [url]);
  return useSWR<CampaignCounts>(
    noOrgs(orgIds) ? null : `campaigns-${url}`,
    load
  );
};

// The campaigns of today, in the browser timezone
export const useCampaignSummary = (orgIds: string[] | null) => {
  const fetch = useFetch();
  const from = dayjs().startOf('day');
  const url = withQuery(
    '/campaigns/summary',
    `from=${encodeURIComponent(from.toISOString())}`,
    `to=${encodeURIComponent(from.add(1, 'day').startOf('day').toISOString())}`,
    orgsQuery(orgIds)
  );
  const load = useCallback(async () => {
    return (await fetch(url)).json();
  }, [url]);
  return useSWR<CampaignView[]>(
    noOrgs(orgIds) ? null : `campaigns-${url}`,
    load
  );
};

// The key of useAdApprovals. An ad decision revalidates it through the hook's
// own mutate, which answers the list it fetched, and leaves it out of the
// "campaigns-" mutate so it is fetched once
export const isAdApprovalsKey = (key: unknown) =>
  typeof key === 'string' && key.startsWith('campaigns-ads-');

// C6-1: the Ads decisions waiting, oldest first. C6-9: the key starts with
// "campaigns-", so a post-campaign decision refreshes them too; an ad
// decision uses the hook's own mutate (isAdApprovalsKey). A failed answer is
// an SWR error, never data: the post campaigns still show
export const useAdApprovals = (orgIds: string[] | null) => {
  const fetch = useFetch();
  const url = withQuery('/ads/approvals', orgsQuery(orgIds));
  const load = useCallback(async () => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The ads approvals answered ${response.status}`);
    }
    return response.json();
  }, [url]);
  return useSWR<AdApprovalItem[]>(
    noOrgs(orgIds) ? null : `campaigns-ads-${url}`,
    load
  );
};

// The draft posts waiting, by publish date. The key starts with "campaigns-"
// like the ads one; a draft decision uses the hook's own mutate, which
// answers the list it fetched. A failed answer is an SWR error, never data
export const useDraftApprovals = (orgIds: string[] | null) => {
  const fetch = useFetch();
  const url = withQuery('/campaigns/drafts', orgsQuery(orgIds));
  const load = useCallback(async () => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The draft approvals answered ${response.status}`);
    }
    return response.json();
  }, [url]);
  return useSWR<DraftApprovalItem[]>(
    noOrgs(orgIds) ? null : `campaigns-drafts-${url}`,
    load
  );
};

// Does not mutate SWR and shows no toast: callers revalidate with SWR `mutate`
// (the keys of the list, counts and summary hooks above start with
// "campaigns-"; the organizations and provider names keys do not, so a decision
// does not refetch them) and own the feedback.
export const useCampaignDecision = () => {
  const fetch = useFetch();

  const decide = useCallback(
    async (path: string, body: object): Promise<CampaignDecisionResult> => {
      const response = await fetch(`/campaigns/${path}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        return { ok: false, status: response.status };
      }
      return { ok: true, campaign: await response.json() };
    },
    []
  );

  return {
    approve: (id: string, excludeIntegrationIds?: string[]) =>
      decide(`${id}/approve`, { excludeIntegrationIds }),
    boost: (id: string, excludeIntegrationIds?: string[]) =>
      decide(`${id}/boost`, { excludeIntegrationIds }),
    pass: (id: string, reason: CampaignPassReason) =>
      decide(`${id}/pass`, { reason }),
    rework: (id: string, note: string) => decide(`${id}/rework`, { note }),
  };
};

const adApprovePaths: Record<AdApprovalKind, string> = {
  CAMPAIGN: 'approve',
  PROPOSAL: 'proposal/approve',
  CHANGES: 'changes/approve',
};

const adPassPaths: Record<AdApprovalKind, string> = {
  CAMPAIGN: 'back-to-draft',
  PROPOSAL: 'proposal/discard',
  CHANGES: 'changes/discard',
};

// C6-3: the Ads endpoint of each gesture, per kind; the same methods the Ads
// screens call. Same contract as useCampaignDecision: no mutate, no toast
export const useAdApprovalDecision = () => {
  const fetch = useFetch();

  const decide = useCallback(
    async (path: string, body?: object): Promise<AdApprovalResult> => {
      const response = await fetch(`/ads/${path}`, {
        method: 'POST',
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) {
        return { ok: false, status: response.status };
      }
      // an approve answers an AdDecision; the others the campaign or proposal
      const data = await response.json();
      if (data?.ok !== false) {
        return { ok: true };
      }
      if ('checks' in data) {
        return { ok: false, refusal: { checks: data.checks } };
      }
      return {
        ok: false,
        refusal:
          data.reason === 'OVER_LIMIT'
            ? { reason: 'OVER_LIMIT', maxDailyCents: data.maxDailyCents }
            : { reason: data.reason },
      };
    },
    []
  );

  return {
    // the item as it showed it: 409 when it changed since
    approve: ({ kind, id, expectedUpdatedAt }: AdApprovalItem) =>
      decide(`${id}/${adApprovePaths[kind]}`, { expectedUpdatedAt }),
    pass: ({ kind, id }: AdApprovalItem) =>
      decide(`${id}/${adPassPaths[kind]}`),
    rework: ({ id }: AdApprovalItem, note: string) =>
      decide(`${id}/proposal/rewrite`, { note }),
  };
};

// The decisions of a draft post. Same contract as useCampaignDecision: no
// mutate, no toast
export const useDraftApprovalDecision = () => {
  const fetch = useFetch();

  const decide = useCallback(
    async (path: string, body: object): Promise<DraftApprovalResult> => {
      const response = await fetch(`/campaigns/drafts/${path}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        return { ok: false, status: response.status };
      }
      const data = await response.json();
      if (data?.ok !== false) {
        return { ok: true };
      }
      return {
        ok: false,
        refusal: { problem: data.problem, reason: data.reason },
      };
    },
    []
  );

  return {
    // the draft as it showed it: 409 when it changed since
    approve: ({ id, expectedUpdatedAt }: DraftApprovalItem) =>
      decide(`${id}/approve`, { expectedUpdatedAt }),
    pass: ({ id, expectedUpdatedAt }: DraftApprovalItem) =>
      decide(`${id}/pass`, { expectedUpdatedAt }),
  };
};
