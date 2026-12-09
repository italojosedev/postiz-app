import { AdPlatform } from '@prisma/client';

export type AdWantedStatus = 'ACTIVE' | 'PAUSED';

export type AdSyncErrorReason =
  | 'ACCOUNT_EXPIRED'
  | 'NOT_ENOUGH_TEXT'
  | 'NO_ASSET'
  | 'REJECTED'
  | 'RATE_LIMITED'
  | 'ERROR';

export interface AdDeployedText {
  kind: 'HEADLINE' | 'DESCRIPTION' | 'KEYWORD';
  text: string;
  max: number;
  sent: boolean;
  reason: 'TOO_LONG' | 'NOT_ALLOWED' | null;
}

export interface AdDeployedInterest {
  label: string;
  ids: string[];
}

export interface AdsAuth {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  userName: string;
}

export interface AdsRemoteAccount {
  externalId: string;
  name: string;
  currency: string;
  country: string | null;
  fundingOk: boolean | null;
}

export interface AdsRemotePage {
  id: string;
  name: string;
}

export interface AdsSyncVariant {
  code: string;
  copyName: string;
  copyText: string;
  asset: { kind: 'IMAGE' | 'VIDEO'; url: string; name: string };
}

export interface AdsSyncState {
  nativeType: string;
  externalIds: Record<string, unknown>;
  texts: AdDeployedText[];
  interests: AdDeployedInterest[];
}

export interface AdsSyncInput {
  account: {
    externalId: string;
    accessToken: string;
    refreshToken: string | null;
    country: string;
    pageId: string | null;
  };
  campaign: {
    name: string;
    objective: 'SALES' | 'LEAD_GENERATION' | 'AWARENESS';
    trackingKey: string;
    landingUrl: string;
    ageMin: number;
    ageMax: number;
    interests: string[];
    wanted: AdWantedStatus;
  };
  dailyBudgetCents: number;
  currency: 'USD' | 'BRL';
  // enabled, non-pending; empty is enough when wanted = PAUSED
  variants: AdsSyncVariant[];
  // what an earlier sync stored ({} / [] the first time)
  state: AdsSyncState;
  // called after every remote object is created
  save(state: AdsSyncState): Promise<void>;
}

export interface AdsInsightHour {
  // UTC start of the hour
  hour: Date;
  // '' when the platform cannot tie it to one variant
  variantCode: string;
  spendCents: number;
  impressions: number;
  clicks: number;
  claimedPurchases: number;
}

export interface AdsInsightsInput {
  account: AdsSyncInput['account'];
  // what the sync stored for this deployment
  state: AdsSyncState;
  // read this many days back, in the account's time zone, up to now
  days: number;
}

export interface AdsProvider {
  platform: AdPlatform;
  // How people call the platform, for the messages they read
  name: string;
  // The ads speak as one of the pages accounts() returns, so an account can
  // only be connected with one of them
  needsPage: boolean;
  // The utm_source its ads carry, so an order can be tied back to it
  utmSource: string;
  // Whether its ads carry a variant code in utm_content
  variantTracked: boolean;
  available(): boolean;
  authUrl(state: string): string;
  authenticate(code: string): Promise<AdsAuth>;
  accounts(
    auth: AdsAuth
  ): Promise<{ accounts: AdsRemoteAccount[]; pages: AdsRemotePage[] }>;
  sync(input: AdsSyncInput): Promise<AdsSyncState>;
  // Spend and results per hour; throws AdsAuthExpiredError / AdsSyncError
  insights(input: AdsInsightsInput): Promise<AdsInsightHour[]>;
}

export class AdsAuthExpiredError extends Error {}

export class AdsSyncError extends Error {
  constructor(public reason: AdSyncErrorReason, message: string) {
    super(message);
  }
}

export const adTrackingUrl = (
  landingUrl: string,
  source: string,
  trackingKey: string,
  code: string
) => {
  const url = new URL(landingUrl);
  url.searchParams.set('utm_source', source);
  url.searchParams.set('utm_campaign', trackingKey);
  url.searchParams.set('utm_content', code);
  return url.toString();
};
