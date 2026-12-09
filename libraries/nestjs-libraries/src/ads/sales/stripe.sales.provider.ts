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

const STRIPE_API = 'https://api.stripe.com/v1';
const STRIPE_EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'charge.refunded',
];
const STRIPE_TOLERANCE_SECONDS = 300;
const KEY_REFUSED = 'Stripe did not accept this key.';
const KEY_WITHOUT_WEBHOOKS =
  'This key cannot create webhooks. Give it Write access to Webhook Endpoints.';

// Empty and blank values count as absent
const clean = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

@Injectable()
export class StripeSalesProvider implements AdsSalesProvider {
  gateway: AdSalesGateway = AdSalesGateway.STRIPE;
  name = 'Stripe';
  fields: AdsSalesField[] = ['apiKey'];
  pastesUrl = false;

  private async _call(path: string, apiKey: string, init: RequestInit = {}) {
    const response = await fetch(`${STRIPE_API}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(init.body
          ? { 'Content-Type': 'application/x-www-form-urlencoded' }
          : {}),
      },
    });
    const body = await response.json().catch(() => ({}));
    return { status: response.status, ok: response.ok, body };
  }

  async connect(input: AdsSalesConnectInput): Promise<AdsSalesConnected> {
    const apiKey = input.apiKey || '';
    if (apiKey.startsWith('sk_')) {
      throw new AdsSalesKeyError(
        'NOT_RESTRICTED',
        'Paste a restricted key (rk_…), not a secret key.'
      );
    }

    const params = new URLSearchParams();
    params.set('url', input.hookUrl);
    STRIPE_EVENTS.forEach((event) => params.append('enabled_events[]', event));
    params.set('description', 'Postiz Ads');
    const created = await this._call('/webhook_endpoints', apiKey, {
      method: 'POST',
      body: params.toString(),
    });
    if (
      created.status === 401 ||
      created.body?.error?.type === 'authentication_error'
    ) {
      throw new AdsSalesKeyError('KEY_REFUSED', KEY_REFUSED);
    }
    if (created.status === 403) {
      throw new AdsSalesKeyError('KEY_REFUSED', KEY_WITHOUT_WEBHOOKS);
    }
    if (!created.ok || !created.body?.id || !created.body?.secret) {
      throw new Error(`Stripe answered ${created.status}`);
    }

    // A restricted key may not read the account; the label is then "Stripe"
    const account = await this._call('/account', apiKey).catch(() => null);
    const readable = account?.ok ? account.body : null;
    return {
      externalId: readable?.id || '',
      name:
        clean(readable?.business_profile?.name) ||
        clean(readable?.settings?.dashboard?.display_name) ||
        this.name,
      hookSecret: created.body.secret,
      remoteHookId: created.body.id,
    };
  }

  async disconnect(source: {
    apiKey: string | null;
    remoteHookId: string | null;
  }): Promise<void> {
    if (!source.apiKey || !source.remoteHookId) {
      return;
    }
    try {
      await this._call(
        `/webhook_endpoints/${encodeURIComponent(source.remoteHookId)}`,
        source.apiKey,
        { method: 'DELETE' }
      );
    } catch (err) {
      // Best effort: the source is disconnected in Postiz either way
    }
  }

  verify(request: AdsHookRequest, hookSecret: string | null): boolean {
    const header = request.headers['stripe-signature'];
    if (!hookSecret || !header || !request.rawBody) {
      return false;
    }

    let timestamp = '';
    const signatures: string[] = [];
    for (const part of header.split(',')) {
      const [key, ...rest] = part.split('=');
      const value = rest.join('=').trim();
      if (key.trim() === 't') {
        timestamp = value;
      } else if (key.trim() === 'v1') {
        signatures.push(value);
      }
    }
    const seconds = Number(timestamp);
    if (
      !timestamp ||
      !Number.isFinite(seconds) ||
      Math.abs(Date.now() / 1000 - seconds) > STRIPE_TOLERANCE_SECONDS
    ) {
      return false;
    }

    const expected = createHmac('sha256', hookSecret)
      .update(`${timestamp}.`)
      .update(request.rawBody)
      .digest();
    return signatures.some((signature) => {
      const candidate = Buffer.from(signature, 'hex');
      return (
        candidate.length === expected.length &&
        timingSafeEqual(candidate, expected)
      );
    });
  }

  async events(request: AdsHookRequest): Promise<AdsGatewayEvent[]> {
    const event = request.body as any;
    const object = event?.data?.object;
    if (!object) {
      return [];
    }

    if (event.type === 'charge.refunded') {
      if (!object.payment_intent) {
        return [];
      }
      return [
        {
          kind: 'REFUNDED',
          externalId: String(object.payment_intent),
          refundedCents: Number(object.amount_refunded) || 0,
        },
      ];
    }

    const paid =
      (event.type === 'checkout.session.completed' &&
        object.payment_status === 'paid') ||
      event.type === 'checkout.session.async_payment_succeeded';
    if (!paid) {
      return [];
    }

    // Only the tracking fields are read; nothing about the customer
    const metadata = object.metadata || {};
    const attribution = object.marketing_attributions?.[0] || {};
    const order: AdsPaidOrder = {
      externalId: String(object.payment_intent || object.id),
      paidAt: new Date(Number(event.created) * 1000),
      amountCents: Number(object.amount_total) || 0,
      currency: String(object.currency || '').toUpperCase(),
      refundedCents: 0,
      utm: {
        source: clean(metadata.utm_source) || clean(attribution.utm_source),
        campaign:
          clean(metadata.utm_campaign) || clean(object.client_reference_id),
        content: clean(metadata.utm_content) || clean(attribution.utm_content),
      },
      referrer: clean(metadata.referrer),
    };
    return [{ kind: 'PAID', order }];
  }
}
