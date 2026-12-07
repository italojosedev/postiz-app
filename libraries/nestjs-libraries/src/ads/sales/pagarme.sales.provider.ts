import { Injectable } from '@nestjs/common';
import { AdSalesGateway } from '@prisma/client';
import {
  AdsGatewayEvent,
  AdsHookRequest,
  AdsPaidOrder,
  AdsSalesConnected,
  AdsSalesField,
  AdsSalesProvider,
} from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';

// Empty and blank values count as absent
const clean = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

// Pagar.me sends times without an offset; they are read as UTC
const toDate = (value: unknown): Date | null => {
  const text = clean(value);
  if (!text) {
    return null;
  }
  const date = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(text) ? text : `${text}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
};

@Injectable()
export class PagarmeSalesProvider implements AdsSalesProvider {
  gateway: AdSalesGateway = AdSalesGateway.PAGARME;
  name = 'Pagar.me';
  fields: AdsSalesField[] = [];
  pastesUrl = true;

  async connect(): Promise<AdsSalesConnected> {
    // Nothing to check: the person adds the hook URL in the Pagar.me dashboard
    return {
      externalId: '',
      name: this.name,
      hookSecret: null,
      remoteHookId: null,
    };
  }

  async disconnect(): Promise<void> {
    // Nothing was created on Pagar.me
  }

  // Pagar.me does not sign its hooks: the secret URL token is the trust
  verify(): boolean {
    return true;
  }

  async events(request: AdsHookRequest): Promise<AdsGatewayEvent[]> {
    const event = request.body as any;
    const data = event?.data;
    if (!data) {
      return [];
    }

    if (event.type === 'charge.refunded') {
      if (!data.order?.id) {
        return [];
      }
      return [
        {
          kind: 'REFUNDED',
          externalId: String(data.order.id),
          refundedCents: Number(data.amount) || 0,
        },
      ];
    }

    if (event.type !== 'order.paid' || !data.id) {
      return [];
    }
    const paidAt = toDate(data.charges?.[0]?.paid_at) || toDate(data.closed_at);
    if (!paidAt) {
      return [];
    }
    // An amount that is not a whole number of centavos above 0 is no order
    const amountCents = Number(data.amount);
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      return [];
    }

    // Only the tracking fields are read; the customer block is never touched
    const metadata = data.metadata || {};
    const order: AdsPaidOrder = {
      externalId: String(data.id),
      paidAt,
      amountCents,
      currency: String(data.currency || '').toUpperCase(),
      refundedCents: 0,
      utm: {
        source: clean(metadata.utm_source),
        campaign: clean(metadata.utm_campaign),
        content: clean(metadata.utm_content),
      },
      referrer: clean(metadata.referrer),
    };
    return [{ kind: 'PAID', order }];
  }
}
