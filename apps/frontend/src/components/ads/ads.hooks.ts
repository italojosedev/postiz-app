'use client';

import { useCallback } from 'react';
import useSWR from 'swr';
import { useMediaQuery } from '@mantine/hooks';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { pendingDeployments } from '@gitroom/frontend/components/ads/ads.format';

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

// The lines of an agent draft, see AdDraftLine of the backend ads.repository
export type AdDraftLineKey =
  | 'name'
  | 'objective'
  | 'dailyBudget'
  | 'landingUrl'
  | 'audience'
  | 'platforms'
  | 'copyShort'
  | 'copyLong'
  | 'copyAggressive'
  | 'assets';

// Why a line the agent did not reason about has its value; the screen
// translates it (Ruling B-2)
export type AdDraftNote =
  | 'BRIEF_URL'
  | 'PRODUCT_URL'
  | 'PLATFORMS_ALL'
  | 'ASSETS_PRODUCT'
  | 'ASSETS_NEWEST'
  | 'BUDGET_MINIMUM'
  | 'BUDGET_LOWERED';

export type AdDraftFailureReason =
  | 'NO_AUDIENCE'
  | 'NO_LANDING'
  | 'NO_MEDIA'
  | 'LIMIT_FULL'
  | 'TIMEOUT'
  | 'ERROR';

// value: name string, objective AdObjective, dailyBudget cents, landingUrl
// string, audience AdAudience, platforms AdPlatform[], a copy its text (the
// copy in copyId), assets mediaId[]. writtenAt (ISO) is when it was written
export interface AdDraftLineView {
  key: AdDraftLineKey;
  author: AdAuthor;
  value: unknown;
  originalAi: unknown;
  rationale: string;
  note: AdDraftNote | null;
  editedById: string | null;
  writtenAt: string;
  copyId?: string;
  editedBy: { id: string; name: string } | null;
}

export interface AdDraftSources {
  brandVoice: boolean;
  positioning: boolean;
  productId: string | null;
  productName: string | null;
  mediaCount: number | null;
}

// null for a campaign written by hand. startedAt and from (1-based) are the
// run that wrote last, or writes now
export interface AdDraftView {
  startedAt: string | null;
  from: number;
  sources: AdDraftSources | null;
  lines: AdDraftLineView[];
  // line is 1-based, as people see it
  failure: {
    line: number;
    key: AdDraftLineKey;
    reason: AdDraftFailureReason;
  } | null;
}

export type AdSyncStatus = 'PENDING' | 'SYNCED' | 'FAILED';

// Mirrors AdSyncErrorReason of the backend ads.provider.interface
export type AdSyncErrorReason =
  | 'ACCOUNT_EXPIRED'
  | 'NOT_ENOUGH_TEXT'
  | 'NO_ASSET'
  | 'REJECTED'
  | 'RATE_LIMITED'
  | 'ERROR';

// A text a platform writes itself; one that is not sent says why
export interface AdDeployedText {
  kind: 'HEADLINE' | 'DESCRIPTION' | 'KEYWORD';
  text: string;
  max: number;
  sent: boolean;
  reason: 'TOO_LONG' | 'NOT_ALLOWED' | null;
}

// Mirrors AdDeploymentView of the backend AdsService: how the campaign was
// translated for one platform. nativeType is the platform's own name for
// what runs ('' until its first sync)
export interface AdDeploymentView {
  platform: AdPlatform;
  account: { id: string; name: string; status: 'CONNECTED' | 'EXPIRED' };
  dailyBudgetCents: number;
  nativeType: string;
  texts: AdDeployedText[];
  interests: { label: string; ids: string[] }[];
  syncStatus: AdSyncStatus;
  syncError: AdSyncErrorReason | null;
  syncedAt: string | null;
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
  brief: string | null;
  draft: AdDraftView | null;
  // Only on accounts still there (connected or expired)
  deployments: AdDeploymentView[];
  // The platforms the organization has a connected account on
  connectedPlatforms: AdPlatform[];
  // The results of the range (in the list only); null without a deployment
  metrics: AdMetricsNumbers | null;
  // C3-12: the loss alert waiting for a choice, while the campaign is active
  losingMoney: AdLosingMoneyView | null;
  // C5-10: the proposal of the next version while it is open
  proposal: { id: string; status: AdProposalStatus; version: number } | null;
}

// Mirrors AdLosingMoneyView of the backend AdsService: what the newest
// LOSING_MONEY alert measured over its 48 hours
export interface AdLosingMoneyView {
  at: string;
  roas: number;
  spentCents: number;
  revenueCents: number;
}

// Mirrors AD_LOSING_MONEY_CHOICES of the backend ad.campaign.dto; V2 turns
// the campaign off and starts the proposal of the next version (C5-3)
export type AdLosingMoneyChoice = 'KEEP' | 'TURN_OFF' | 'V2';

// Mirrors AdLosingMoneyResult of the backend AdsRoasService: NO_ALERT when
// the alert was already answered or the campaign is no longer active
export type AdLosingMoneyResult =
  | { ok: true }
  | { ok: false; reason: 'NO_ALERT' };

// Mirrors AdProposalStatus of the backend schema; WORKING, ON_HOLD, STOPPED
// and READY are open
export type AdProposalStatus =
  | 'WORKING'
  | 'ON_HOLD'
  | 'STOPPED'
  | 'READY'
  | 'DISCARDED'
  | 'APPROVED';

// Mirrors AdProposalStep and AdProposalFailure of the backend
// ads.proposal.repository. at (ISO) is when the step last changed; params are
// what its line says (nativeType, reason, tries, written, total, over).
// failure.step is 1-based
export type AdProposalStepKey = 'OFF' | 'READ' | 'COPIES' | 'CUT' | 'LIMITS';

export type AdProposalFailReason =
  | AdSyncErrorReason
  | 'WORKER_OFFLINE'
  | 'WORKER_FAILED'
  | 'TIMEOUT'
  | 'UNAVAILABLE';

export interface AdProposalStep {
  key: AdProposalStepKey;
  platform: AdPlatform | null;
  state: 'NEXT' | 'RUNNING' | 'DONE' | 'FAILED' | 'SKIPPED';
  at: string | null;
  tries: number;
  params: Record<string, string | number>;
}

export interface AdProposalFailure {
  step: number;
  key: AdProposalStepKey;
  platform: AdPlatform | null;
  reason: AdProposalFailReason;
  at: string;
}

// Mirrors AdProposalView of the backend AdsProposalService (C5-10): the open
// proposal, its rows against the version it replaces. notOff: the platforms
// where the version it replaces may still run
export interface AdProposalView {
  id: string;
  campaignId: string;
  version: number;
  fromVersion: number;
  status: AdProposalStatus;
  startedAt: string;
  startedBy: { id: string; name: string } | null;
  updatedAt: string;
  steps: AdProposalStep[];
  failure: AdProposalFailure | null;
  results: {
    from: string;
    to: string;
    days: number;
    variants: number;
    platforms: number;
    spentCents: number;
    revenueCents: number;
    purchases: number;
    roas: number | null;
  } | null;
  findings: { title: string; body: string; evidence: string }[];
  copies: {
    id: string;
    name: string;
    text: string;
    author: AdAuthor;
    authorName: string | null;
    originalAiText: string | null;
    change: 'KEPT' | 'REWRITTEN' | 'REPLACED' | 'NEW';
    from: { id: string; name: string; text: string } | null;
  }[];
  assets: {
    id: string;
    label: string;
    mediaId: string;
    name: string;
    path: string;
    thumbnail: string | null;
    kind: AdAssetKind;
    change: 'KEPT' | 'REPLACED' | 'NEW';
    from: {
      id: string;
      label: string;
      name: string;
      path: string;
      thumbnail: string | null;
    } | null;
    cutSeconds: number | null;
  }[];
  removed: { kind: 'COPY' | 'ASSET'; id: string; name: string }[];
  dailyBudgetCents: number;
  agentDailyBudgetCents: number | null;
  fromDailyBudgetCents: number;
  budgetChange: 'KEPT' | 'LOWERED' | 'RAISED';
  cut: {
    fromLabel: string;
    label: string;
    seconds: number;
    state: 'WAITING' | 'DONE' | 'FAILED';
  } | null;
  editedBy: { id: string; name: string }[];
  variants: {
    code: string;
    copyId: string;
    assetId: string;
    carried: boolean;
  }[];
  turnedOffBy: { id: string; name: string } | null;
  turnedOffAt: string | null;
  notOff: AdPlatform[];
}

// The body of PUT /ads/:id/proposal (C5-10): an omitted row is removed, a row
// without an id is new
export interface AdProposalEditBody {
  expectedUpdatedAt: string;
  dailyBudgetCents: number;
  copies: { id?: string; name: string; text: string }[];
  assets: { id?: string; mediaId: string }[];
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
    | 'platform_connected'
    | 'sales_source'
    | 'lead_source';
  ok: boolean;
  blocking: boolean;
  params?: Record<string, string | number>;
}

// Mirrors AdLimitReached of the backend AdsService (C2-14): the cut of this
// month, while campaigns are still off for it
export interface AdLimitReached {
  at: string;
  limitCents: number;
  offCount: number;
}

// Mirrors AdLimitView of the backend AdsService
export interface AdLimitView {
  organization: { id: string; name: string };
  currency: AdCurrency;
  limitCents: number | null;
  warnPercent: number;
  spentCents: number;
  committedDailyCents: number;
  activeDailyCents: number;
  runningCount: number;
  daysLeft: number;
  resetsOn: string;
  currencyLocked: boolean;
  reached: AdLimitReached | null;
}

// C2-11: a range ends now and starts at the local midnight (server time
// zone) of its first day
export type AdRange = 'today' | '7d' | '30d' | 'month';

// Mirrors AdMetricsNumbers of the backend AdsMetricsService: money in minor
// units; clicks are link clicks, CPC is null without clicks. C3-10:
// purchases, revenue and ROAS are null outside Sales campaigns, leads and
// cost per lead outside Lead generation ones, and both when the organization
// never had a source to confirm them; ROAS is null without spend
export interface AdMetricsNumbers {
  spendCents: number;
  impressions: number;
  clicks: number;
  cpcCents: number | null;
  purchases: number | null;
  revenueCents: number | null;
  roas: number | null;
  leads: number | null;
  cplCents: number | null;
}

// Mirrors AdMetricsView of the backend AdsMetricsService. pulledAt is null
// before the first pull. A byVariant row with code '' is a platform total:
// what the platform cannot split by variant
export interface AdMetricsView {
  currency: AdCurrency;
  range: { from: string; to: string };
  pulledAt: string | null;
  objective: AdObjective | null;
  // The name of the gateway that confirms the purchases
  gateway: string | null;
  platforms: AdPlatform[];
  totals: AdMetricsNumbers;
  byPlatform: (AdMetricsNumbers & {
    platform: AdPlatform;
    nativeType: string;
  })[];
  byVariant: (AdMetricsNumbers & {
    platform: AdPlatform;
    code: string;
    copyName: string | null;
    assetLabel: string | null;
  })[];
  // What each platform says it sold: never a purchase (Sales only)
  claims: { platform: AdPlatform; claimedPurchases: number }[];
  // C3-19: per UTC hour of the range, the ROAS of the 48 hours ending there;
  // empty unless a Sales campaign with a sales source
  roasHours: { hour: string; roas: number | null }[];
}

// Mirrors the summary of the backend AdsMetricsService (C2-12): one amount
// per currency of the organizations asked for. C3-20: purchases and ROAS of
// the Sales campaigns, null when no organization ever had a sales source
export interface AdSummary {
  spend: { currency: AdCurrency; cents: number }[];
  purchases: number | null;
  roas: { currency: AdCurrency; roas: number | null }[];
}

export type AdDecision =
  | { ok: true; campaign: AdCampaignView }
  | { ok: false; checks: AdCheck[]; campaign: AdCampaignView }
  | { ok: false; reason: 'OVER_LIMIT'; maxDailyCents: number | null }
  | { ok: false; reason: 'NO_ACCOUNT' }
  | { ok: false; reason: 'SYNC_UNAVAILABLE' };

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
  // A copy written with AI is sent with author AI and the text the agent wrote
  // (Ruling B-7); any other copy as { id, name, text }
  copies: {
    id?: string;
    name: string;
    text: string;
    author?: AdAuthor;
    originalAiText?: string;
  }[];
  assets: { id?: string; mediaId: string }[];
}

// One copy written with AI for the form, with what the form holds now as
// context; nothing is saved
export interface AdCopyWriteBody {
  organizationId: string;
  name: string;
  // The text to rewrite; without it a new copy is written
  rewrite?: string;
  context: {
    name?: string;
    objective?: AdObjective;
    landingUrl?: string;
    interests?: string[];
    otherCopies: string[];
  };
}

export interface AdWrittenCopy {
  name: string;
  text: string;
  author: 'AI';
  originalAiText: string;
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

// Mirrors AdAccountView of the backend AdsAccountsService; externalId comes
// masked
export interface AdAccountView {
  id: string;
  platform: AdPlatform;
  externalId: string;
  name: string;
  organization: { id: string; name: string };
  currency: AdCurrency;
  country: string;
  pageName: string | null;
  // null once the person who connected it is gone
  connectedBy: { id: string; name: string | null } | null;
  connectedAt: string;
  status: 'CONNECTED' | 'EXPIRED';
  expiredAt: string | null;
  campaigns: { running: number; paused: number };
}

export interface AdPlatformAvailability {
  platform: AdPlatform;
  available: boolean;
}

// CURRENCY is decided on screen, against the organization chosen there
export type AdAccountChoiceReason = 'NO_PAYMENT' | 'CURRENCY' | 'NO_COUNTRY';

// Mirrors AdAccountChoices of the backend AdsAccountsService. fundingOk null:
// the platform does not say whether the account can pay
export interface AdAccountChoices {
  userName: string;
  reconnectId: string | null;
  accounts: {
    externalId: string;
    name: string;
    currency: string;
    country: string | null;
    fundingOk: boolean | null;
    selectable: boolean;
    reason: AdAccountChoiceReason | null;
  }[];
  pages: { id: string; name: string }[];
  // The ads speak as one of the pages, so one must be sent on connect
  needsPage: boolean;
  organizations: { id: string; name: string; currency: string }[];
}

export interface AdAccountConnectBody {
  state: string;
  externalId: string;
  organizationId: string;
  pageId?: string;
}

// Mirrors AdSalesGateway and AdMatch of the backend schema
export type AdSalesGateway = 'STRIPE' | 'PAGARME' | 'MERCADOPAGO';
export type AdMatch =
  | 'MATCHED'
  | 'NO_TRACKING'
  | 'NOT_FROM_POSTIZ'
  | 'VARIANT_MISSING'
  | 'OTHER_CURRENCY';

// Mirrors AdSalesGatewayView of the backend AdsSourcesService: fields is what
// the person pastes; pastesUrl, that they add the hook address themselves
export interface AdSalesGatewayView {
  gateway: AdSalesGateway;
  name: string;
  fields: ('apiKey' | 'hookSecret')[];
  pastesUrl: boolean;
}

// Mirrors AdSalesSourceView of the backend AdsSourcesService; externalLabel
// comes masked, hookUrl only for the gateways where the person pastes it
export interface AdSalesSourceView {
  id: string;
  organization: { id: string; name: string };
  gateway: AdSalesGateway;
  name: string;
  externalLabel: string;
  currency: AdCurrency;
  connectedBy: string | null;
  connectedAt: string;
  lastOrderAt: string | null;
  orders30: number;
  matched30: number;
  recent: { total: number; tracked: number };
  hookUrl: string | null;
}

// Mirrors AdLeadSourceView of the backend AdsSourcesService
export interface AdLeadSourceView {
  id: string;
  organization: { id: string; name: string };
  name: string;
  connectedBy: string | null;
  connectedAt: string;
  lastLeadAt: string | null;
  leads30: number;
  matched30: number;
  hookUrl: string;
}

export interface AdSalesSourceConnectBody {
  organizationId: string;
  gateway: AdSalesGateway;
  apiKey?: string;
  hookSecret?: string;
}

export type AdSalesSourceConnectResult =
  | { ok: true; source: AdSalesSourceView }
  | {
      ok: false;
      reason: 'ALREADY_CONNECTED' | 'KEY_REFUSED' | 'NOT_RESTRICTED';
      message?: string;
    };

export type AdLeadSourceConnectResult =
  | { ok: true; source: AdLeadSourceView }
  | { ok: false; reason: 'ALREADY_CONNECTED' };

// Mirrors AdOrdersView of the backend AdsSourcesService (C3-18): the counts
// of the range, and its orders that are not MATCHED, newest first
export interface AdOrdersView {
  source: {
    id: string;
    name: string;
    gateway: AdSalesGateway;
    organization: { id: string; name: string };
  };
  currency: AdCurrency;
  range: { from: string; to: string };
  paid: number;
  matched: number;
  without: number;
  notCreditedCents: number;
  variantMissing: number;
  orders: {
    externalId: string;
    paidAt: string;
    amountCents: number;
    currency: string;
    match: AdMatch;
    campaignName: string | null;
    utmCampaign: string | null;
    referrer: string | null;
  }[];
}

// How the /ads/accounts/:platform routes and the OAuth redirect name each
// platform
export const adPlatformSlugs: Record<AdPlatform, string> = {
  META: 'meta',
  GOOGLE_ADS: 'google-ads',
};

export const adPlatformFromSlug = (slug: string) =>
  (Object.keys(adPlatformSlugs) as AdPlatform[]).find(
    (platform) => adPlatformSlugs[platform] === slug
  ) ?? null;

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

// range: the results each campaign carries; the server reads 7 days without it
export const useAdCampaigns = (filter: {
  status: AdFilterStatus;
  orgIds: string[] | null;
  madeBy: AdMadeBy | null;
  range?: AdRange;
}) => {
  const fetch = useFetch();
  const url = withQuery(
    '/ads',
    filter.status === 'ALL' ? '' : `status=${filter.status}`,
    orgsQuery(filter.orgIds),
    filter.madeBy ? `madeBy=${filter.madeBy}` : '',
    filter.range ? `range=${filter.range}` : ''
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

// The spend of the range across the organizations, for the list's tiles
export const useAdSummary = (orgIds: string[] | null, range: AdRange) => {
  const fetch = useFetch();
  const url = withQuery('/ads/summary', orgsQuery(orgIds), `range=${range}`);
  const load = useCallback(async () => {
    return (await fetch(url)).json();
  }, [url]);
  return useSWR<AdSummary>(noOrgs(orgIds) ? null : `ads-${url}`, load);
};

// While the agent writes, the lines are read again every 2 seconds; while a
// platform starts or turns off, every 3 seconds
export const useAdCampaign = (id: string | null) => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch(`/ads/${id}`)).json();
  }, [id]);
  return useSWR<AdCampaignView>(id ? `ads-/ads/${id}` : null, load, {
    refreshInterval: (data) =>
      data?.status === 'DRAFTING'
        ? 2000
        : data && pendingDeployments(data).length
        ? 3000
        : 0,
  });
};

// C5-12: the open proposal of a campaign, null when there is none (an empty
// answer). Read again every 2 seconds while the agent works, every 10 while it
// waits on hold or stopped
export const useAdProposal = (id: string | null) => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    const response = await fetch(`/ads/${id}/proposal`);
    if (!response.ok) {
      throw new Error(`The proposal answered ${response.status}`);
    }
    return response.json().catch((): null => null);
  }, [id]);
  return useSWR<AdProposalView | null>(
    id ? `ads-/ads/${id}/proposal` : null,
    load,
    {
      refreshInterval: (data) =>
        data?.status === 'WORKING'
          ? 2000
          : data?.status === 'ON_HOLD' || data?.status === 'STOPPED'
          ? 10000
          : 0,
    }
  );
};

// The results of one campaign in a range; null for a campaign that never ran
export const useAdMetrics = (id: string | null, range: AdRange) => {
  const fetch = useFetch();
  const url = `/ads/${id}/metrics?range=${range}`;
  const load = useCallback(async () => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The ad results answered ${response.status}`);
    }
    return response.json();
  }, [url]);
  return useSWR<AdMetricsView>(id ? `ads-${url}` : null, load);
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

// The /ads/accounts routes answer 404 to a person who admins no organization,
// read as an empty list; any other failure is an SWR error
const adsAccountsList = async (response: Response) => {
  if (response.status === 404) {
    return [];
  }
  if (!response.ok) {
    throw new Error(`The ad accounts answered ${response.status}`);
  }
  return response.json();
};

// Every ad account of the organizations the person admins
export const useAdAccounts = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return adsAccountsList(await fetch('/ads/accounts'));
  }, []);
  return useSWR<AdAccountView[]>('ads-accounts', load);
};

export const useAdPlatforms = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return adsAccountsList(await fetch('/ads/accounts/platforms'));
  }, []);
  return useSWR<AdPlatformAvailability[]>('ads-platforms', load);
};

// The gateways the server can connect, and what each one needs
export const useAdSalesGateways = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return adsAccountsList(await fetch('/ads/sales-gateways'));
  }, []);
  return useSWR<AdSalesGatewayView[]>('ads-sales-gateways', load);
};

// Connections, #10 and the form checks all read these; a connect dialog
// revalidates them with SWR `mutate`
export const AD_SALES_SOURCES_KEY = 'ads-sales-sources';
export const AD_LEAD_SOURCES_KEY = 'ads-lead-sources';

// refresh: read again every that many ms, while a connect dialog waits for
// the first order
export const useAdSalesSources = (refresh?: number) => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return adsAccountsList(await fetch('/ads/sales-sources'));
  }, []);
  return useSWR<AdSalesSourceView[]>(AD_SALES_SOURCES_KEY, load, {
    refreshInterval: refresh || 0,
  });
};

export const useAdLeadSources = (refresh?: number) => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return adsAccountsList(await fetch('/ads/lead-sources'));
  }, []);
  return useSWR<AdLeadSourceView[]>(AD_LEAD_SOURCES_KEY, load, {
    refreshInterval: refresh || 0,
  });
};

// #24: the paid orders of one sales source that no ad is credited with
export const useAdOrdersWithoutTracking = (
  id: string | null,
  range: AdRange
) => {
  const fetch = useFetch();
  const url = `/ads/sales-sources/${id}/orders?range=${range}`;
  const load = useCallback(async () => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The orders answered ${response.status}`);
    }
    return response.json();
  }, [url]);
  return useSWR<AdOrdersView>(id ? `ads-${url}` : null, load);
};

// A network failure resolves like any other failure, status 0
const adsCall = async <T>(
  fetch: ReturnType<typeof useFetch>,
  path: string,
  method: 'POST' | 'PUT' | 'DELETE',
  body?: object
): Promise<AdActionResult<T>> => {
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
};

// Does not mutate SWR and shows no toast: callers revalidate with SWR `mutate`
// (the keys of the campaigns, counts, campaign and limits hooks above start
// with "ads-") and own the feedback.
export const useAdActions = () => {
  const fetch = useFetch();

  const call = useCallback(
    <T>(path: string, method: 'POST' | 'PUT', body?: object) =>
      adsCall<T>(fetch, path, method, body),
    []
  );

  return {
    create: (body: AdDraftBody) => call<AdCampaignView>('/ads', 'POST', body),
    update: (id: string, body: AdDraftBody) =>
      call<AdCampaignView>(`/ads/${id}`, 'PUT', body),
    send: (id: string) => call<AdDecision>(`/ads/${id}/send`, 'POST'),
    approve: (id: string) => call<AdDecision>(`/ads/${id}/approve`, 'POST'),
    start: (id: string) => call<AdDecision>(`/ads/${id}/start`, 'POST'),
    backToDraft: (id: string) =>
      call<AdCampaignView>(`/ads/${id}/back-to-draft`, 'POST'),
    pause: (id: string) => call<AdCampaignView>(`/ads/${id}/pause`, 'POST'),
    resume: (id: string) => call<AdDecision>(`/ads/${id}/resume`, 'POST'),
    end: (id: string) => call<AdCampaignView>(`/ads/${id}/end`, 'POST'),
    losingMoney: (id: string, choice: AdLosingMoneyChoice) =>
      call<AdLosingMoneyResult>(`/ads/${id}/losing-money`, 'POST', { choice }),
    saveRunning: (id: string, body: AdRunningBody) =>
      call<AdRunningResult>(`/ads/${id}/running`, 'PUT', body),
    approveChanges: (id: string) =>
      call<AdDecision>(`/ads/${id}/changes/approve`, 'POST'),
    discardChanges: (id: string) =>
      call<AdCampaignView>(`/ads/${id}/changes/discard`, 'POST'),
    // C5-10: the V2 proposal. Cancel (WORKING, ON_HOLD, STOPPED) and discard
    // (READY) answer the campaign; the others the proposal
    cancelProposal: (id: string) =>
      call<AdCampaignView>(`/ads/${id}/proposal/cancel`, 'POST'),
    discardProposal: (id: string) =>
      call<AdCampaignView>(`/ads/${id}/proposal/discard`, 'POST'),
    retryProposal: (id: string) =>
      call<AdProposalView>(`/ads/${id}/proposal/retry`, 'POST'),
    skipCut: (id: string) =>
      call<AdProposalView>(`/ads/${id}/proposal/skip-cut`, 'POST'),
    finishProposal: (id: string) =>
      call<AdProposalView>(`/ads/${id}/proposal/finish`, 'POST'),
    editProposal: (id: string, body: AdProposalEditBody) =>
      call<AdProposalView>(`/ads/${id}/proposal`, 'PUT', body),
    rewriteProposal: (id: string, note: string) =>
      call<AdProposalView>(`/ads/${id}/proposal/rewrite`, 'POST', { note }),
    // the proposal as the admin reviewed it: 409 when it changed since
    approveProposal: (id: string, expectedUpdatedAt: string) =>
      call<AdDecision>(`/ads/${id}/proposal/approve`, 'POST', {
        expectedUpdatedAt,
      }),
    saveLimits: (body: AdLimitsBody) =>
      call<AdLimitView[]>('/ads/limits', 'PUT', body),
    draft: (body: { organizationId: string; brief: string }) =>
      call<AdCampaignView>('/ads/draft', 'POST', body),
    stopDraft: (id: string) =>
      call<AdCampaignView>(`/ads/${id}/draft/stop`, 'POST'),
    retryDraft: (id: string) =>
      call<AdCampaignView>(`/ads/${id}/draft/retry`, 'POST'),
    draftAgain: (id: string, brief: string) =>
      call<AdCampaignView>(`/ads/${id}/draft/again`, 'POST', { brief }),
    writeCopy: (body: AdCopyWriteBody) =>
      call<AdWrittenCopy>('/ads/copies/write', 'POST', body),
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

// Same contract as useAdActions; the caller passes its useFetch
export const adAccountActions = (fetch: ReturnType<typeof useFetch>) => ({
  auth: (platform: AdPlatform, reconnectId?: string) =>
    adsCall<{ url: string }>(
      fetch,
      `/ads/accounts/${adPlatformSlugs[platform]}/auth`,
      'POST',
      { reconnectId }
    ),
  callback: (platform: AdPlatform, body: { code: string; state: string }) =>
    adsCall<AdAccountChoices>(
      fetch,
      `/ads/accounts/${adPlatformSlugs[platform]}/callback`,
      'POST',
      body
    ),
  connect: (body: AdAccountConnectBody) =>
    adsCall<AdAccountView>(fetch, '/ads/accounts', 'POST', body),
  disconnect: (id: string) =>
    adsCall<AdAccountView[]>(fetch, `/ads/accounts/${id}`, 'DELETE'),
});

// Same contract as useAdActions; the caller passes its useFetch. A refused
// connect is a 2xx with ok false and its reason
export const adSourceActions = (fetch: ReturnType<typeof useFetch>) => ({
  connect: (body: AdSalesSourceConnectBody) =>
    adsCall<AdSalesSourceConnectResult>(
      fetch,
      '/ads/sales-sources',
      'POST',
      body
    ),
  disconnect: (id: string) =>
    adsCall<{ ok: true }>(fetch, `/ads/sales-sources/${id}`, 'DELETE'),
  connectLead: (body: { organizationId: string; name: string }) =>
    adsCall<AdLeadSourceConnectResult>(
      fetch,
      '/ads/lead-sources',
      'POST',
      body
    ),
  disconnectLead: (id: string) =>
    adsCall<{ ok: true }>(fetch, `/ads/lead-sources/${id}`, 'DELETE'),
});
