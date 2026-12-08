import { AdSalesGateway } from '@prisma/client';

export type AdsSalesField = 'apiKey' | 'hookSecret';

export interface AdsSalesConnectInput {
  apiKey: string | null;
  hookSecret: string | null;
  hookUrl: string;
}

export interface AdsSalesConnected {
  externalId: string;
  name: string;
  // What to store: Stripe returns its own, the others echo the input
  hookSecret: string | null;
  remoteHookId: string | null;
}

export interface AdsHookRequest {
  rawBody: Buffer | undefined;
  body: unknown;
  headers: Record<string, string | undefined>;
  query: Record<string, string | undefined>;
}

export interface AdsPaidOrder {
  externalId: string;
  paidAt: Date;
  amountCents: number;
  currency: string;
  refundedCents: number;
  utm: {
    source: string | null;
    campaign: string | null;
    content: string | null;
  };
  referrer: string | null;
}

export type AdsGatewayEvent =
  | { kind: 'PAID'; order: AdsPaidOrder }
  | { kind: 'REFUNDED'; externalId: string; refundedCents: number };

export interface AdsSalesProvider {
  gateway: AdSalesGateway;
  // How people call the gateway, for the messages they read
  name: string;
  // What the person pastes
  fields: AdsSalesField[];
  // The person adds the hook URL themselves
  pastesUrl: boolean;
  // Throws AdsSalesKeyError
  connect(input: AdsSalesConnectInput): Promise<AdsSalesConnected>;
  disconnect(source: {
    apiKey: string | null;
    remoteHookId: string | null;
  }): Promise<void>;
  verify(request: AdsHookRequest, hookSecret: string | null): boolean;
  // [] = nothing to do
  events(
    request: AdsHookRequest,
    apiKey: string | null
  ): Promise<AdsGatewayEvent[]>;
}

export class AdsSalesKeyError extends Error {
  constructor(
    public reason: 'KEY_REFUSED' | 'NOT_RESTRICTED',
    message: string
  ) {
    super(message);
  }
}
