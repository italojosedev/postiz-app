import { Injectable } from '@nestjs/common';
import { AdSalesGateway } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'crypto';
import {
  AdsGatewayEvent,
  AdsHookRequest,
  AdsPaidOrder,
  AdsSalesConnected,
  AdsSalesConnectInput,
  AdsSalesField,
  AdsSalesKeyError,
  AdsSalesProvider,
} from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';

const MERCADOPAGO_API = 'https://api.mercadopago.com';
const KEY_REFUSED = 'Mercado Pago did not accept this access token.';
const SECRET_MISSING = 'Paste the secret signature of your webhook.';
const COUNTED_STATUSES = ['approved', 'refunded', 'charged_back'];

// Empty and blank values count as absent
const clean = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

@Injectable()
export class MercadoPagoSalesProvider implements AdsSalesProvider {
  gateway: AdSalesGateway = AdSalesGateway.MERCADOPAGO;
  name = 'Mercado Pago';
  fields: AdsSalesField[] = ['apiKey', 'hookSecret'];
  pastesUrl = true;

  private async _call(path: string, apiKey: string) {
    const response = await fetch(`${MERCADOPAGO_API}${path}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const body = await response.json().catch(() => ({}));
    return { status: response.status, ok: response.ok, body };
  }

  async connect(input: AdsSalesConnectInput): Promise<AdsSalesConnected> {
    const hookSecret = clean(input.hookSecret);
    if (!hookSecret) {
      throw new AdsSalesKeyError('KEY_REFUSED', SECRET_MISSING);
    }

    const me = await this._call('/users/me', input.apiKey || '');
    if (me.status === 401 || me.status === 403) {
      throw new AdsSalesKeyError('KEY_REFUSED', KEY_REFUSED);
    }
    if (!me.ok || !me.body?.id) {
      throw new Error(`Mercado Pago answered ${me.status}`);
    }

    return {
      externalId: String(me.body.id),
      name: clean(me.body.nickname) || this.name,
      hookSecret,
      remoteHookId: null,
    };
  }

  async disconnect(): Promise<void> {
    // The person added the hook in Mercado Pago and removes it there
  }

  verify(request: AdsHookRequest, hookSecret: string | null): boolean {
    const header = request.headers['x-signature'];
    if (!hookSecret || !header) {
      return false;
    }

    let timestamp = '';
    let signature = '';
    for (const part of header.split(',')) {
      const [key, ...rest] = part.split('=');
      const value = rest.join('=').trim();
      if (key.trim() === 'ts') {
        timestamp = value;
      } else if (key.trim() === 'v1') {
        signature = value;
      }
    }
    if (!timestamp || !signature) {
      return false;
    }

    // Parts whose value is absent are left out of the manifest
    const id = clean(request.query['data.id']);
    const requestId = clean(request.headers['x-request-id']);
    const manifest =
      (id ? `id:${id.toLowerCase()};` : '') +
      (requestId ? `request-id:${requestId};` : '') +
      `ts:${timestamp};`;

    const expected = createHmac('sha256', hookSecret).update(manifest).digest();
    const candidate = Buffer.from(signature, 'hex');
    return (
      candidate.length === expected.length &&
      timingSafeEqual(candidate, expected)
    );
  }

  async events(
    request: AdsHookRequest,
    apiKey: string | null
  ): Promise<AdsGatewayEvent[]> {
    try {
      const body = request.body as any;
      const type = clean(body?.type) || clean(request.query.type);
      const rawId = request.query['data.id'] ?? body?.data?.id;
      const id = clean(String(rawId ?? ''));
      if (type !== 'payment' || !id || !apiKey) {
        return [];
      }

      // The notification only says which payment; the payment is read from Mercado Pago
      const read = await this._call(
        `/v1/payments/${encodeURIComponent(id)}`,
        apiKey
      );
      const payment = read.body;
      if (!read.ok || !COUNTED_STATUSES.includes(payment?.status)) {
        return [];
      }
      const paidAt = new Date(payment.date_approved);
      if (Number.isNaN(paidAt.getTime())) {
        return [];
      }
      // An amount that is not a whole number of cents above 0 is no order
      const amountCents = Math.round(Number(payment.transaction_amount) * 100);
      if (!Number.isInteger(amountCents) || amountCents <= 0) {
        return [];
      }

      // Only the tracking fields are read; nothing about the payer
      const metadata = payment.metadata || {};
      const order: AdsPaidOrder = {
        externalId: String(payment.id),
        paidAt,
        amountCents,
        currency: String(payment.currency_id || '').toUpperCase(),
        refundedCents: 0,
        utm: {
          source: clean(metadata.utm_source),
          campaign:
            clean(metadata.utm_campaign) || clean(payment.external_reference),
          content: clean(metadata.utm_content),
        },
        referrer: clean(metadata.referrer),
      };
      const events: AdsGatewayEvent[] = [{ kind: 'PAID', order }];

      // A chargeback leaves transaction_amount_refunded empty: the whole
      // payment went back to the buyer
      if (payment.status === 'charged_back') {
        events.push({
          kind: 'REFUNDED',
          externalId: order.externalId,
          refundedCents: order.amountCents,
        });
        return events;
      }

      const refunded = Number(payment.transaction_amount_refunded);
      if (refunded > 0) {
        events.push({
          kind: 'REFUNDED',
          externalId: order.externalId,
          refundedCents: Math.round(refunded * 100),
        });
      }
      return events;
    } catch (err) {
      // Mercado Pago retries the notification; nothing is stored now
      return [];
    }
  }
}
