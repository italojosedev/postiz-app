'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
import dayjs from 'dayjs';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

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
  remainingCents: number | null;
  renderPosition: number | null;
  workerLastSeenAt: string | null;
  renderWaiting: boolean;
}

export interface ApprovalOrganization {
  id: string;
  name: string;
}

export type CampaignCounts = Record<CampaignStatus, number>;

export type CampaignDecisionResult =
  | { ok: true; campaign: CampaignView }
  | { ok: false; status: number };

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
