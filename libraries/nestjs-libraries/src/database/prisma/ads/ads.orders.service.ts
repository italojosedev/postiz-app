import { Injectable, Logger } from '@nestjs/common';
import { AdMatch } from '@prisma/client';
import {
  AdsLeadInput,
  AdsMatchResult,
  AdsSalesRepository,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sales.repository';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import { AdsSalesProviderManager } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.manager';
import {
  AdsHookRequest,
  AdsPaidOrder,
} from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';

const LEAD_ID_MAX = 200;

// An ISO 4217 code, as the screens format money with it
const CURRENCY_CODE = /^[A-Z]{3}$/;

// A lead field as text, trimmed; '' counts as absent
const leadText = (value: unknown) => {
  const text =
    typeof value === 'string' || typeof value === 'number'
      ? String(value).trim()
      : '';

  return text || null;
};

// Only the kind of the error: its message may carry what was sent
const errorName = (err: unknown) =>
  err instanceof Error ? err.name : 'Unknown error';

@Injectable()
export class AdsOrdersService {
  private readonly _logger = new Logger(AdsOrdersService.name);

  constructor(
    private _adsSalesRepository: AdsSalesRepository,
    private _adsRepository: AdsRepository,
    private _adsProviderManager: AdsProviderManager,
    private _adsSalesProviderManager: AdsSalesProviderManager,
    private _encryptionService: EncryptionService
  ) {}

  private async _decrypt(value: string | null) {
    return value ? this._encryptionService.decrypt(value) : null;
  }

  // C3-7, in this order. A lead has no currency, so the first step is skipped
  // (adsCurrency null)
  async match(
    orgId: string,
    adsCurrency: string | null,
    fields: { currency?: string; utm: AdsPaidOrder['utm'] }
  ): Promise<AdsMatchResult> {
    const nothing: Omit<AdsMatchResult, 'match'> = {
      adCampaignId: null,
      platform: null,
      variantCode: null,
    };
    if (fields.currency !== undefined && fields.currency !== adsCurrency) {
      return { match: AdMatch.OTHER_CURRENCY, ...nothing };
    }

    const { source, campaign: trackingKey, content } = fields.utm;
    if (!trackingKey && !content) {
      return { match: AdMatch.NO_TRACKING, ...nothing };
    }

    const campaign = trackingKey
      ? await this._adsRepository.campaignByTrackingKey(orgId, trackingKey)
      : null;
    if (!campaign) {
      return { match: AdMatch.NOT_FROM_POSTIZ, ...nothing };
    }

    const provider = this._adsProviderManager
      .list()
      .find((p) => p.utmSource === source);
    const platform = provider?.platform ?? null;
    if (provider && !provider.variantTracked) {
      return {
        match: AdMatch.MATCHED,
        adCampaignId: campaign.id,
        platform,
        variantCode: '',
      };
    }

    const variant = campaign.variants.find((v) => v.code === content);

    return {
      match: variant ? AdMatch.MATCHED : AdMatch.VARIANT_MISSING,
      adCampaignId: campaign.id,
      platform,
      variantCode: variant?.code ?? null,
    };
  }

  // Called by the gateway's webhook: never throws. true when the request was
  // trusted and read
  async receiveSales(token: string, request: AdsHookRequest) {
    let sourceId = 'unknown';
    try {
      const source = await this._adsSalesRepository.sourceByToken(token);
      if (!source) {
        this._logger.warn('Ad sales hook with an unknown token');
        return false;
      }

      sourceId = source.id;
      const provider = this._adsSalesProviderManager.get(source.gateway);
      if (!provider.verify(request, await this._decrypt(source.hookSecret))) {
        this._logger.warn(
          `Ad sales hook of source ${source.id}: the request is not signed by the gateway`
        );
        return false;
      }

      const org = await this._adsRepository.orgLimit(source.organizationId);
      if (!org) {
        this._logger.warn(
          `Ad sales hook of source ${source.id}: the organization is gone`
        );
        return false;
      }

      const events = await provider.events(
        request,
        await this._decrypt(source.apiKey)
      );
      for (const event of events) {
        if (event.kind === 'REFUNDED') {
          const known = await this._adsSalesRepository.refund(
            source.id,
            event.externalId,
            event.refundedCents
          );
          if (!known) {
            this._logger.warn(
              `Ad sales hook of source ${source.id}: a refund for an order Postiz never received was ignored`
            );
          }
          continue;
        }

        const order: AdsPaidOrder = {
          ...event.order,
          currency: String(event.order.currency || '').toUpperCase(),
        };
        if (Number.isNaN(order.paidAt.getTime())) {
          this._logger.warn(
            `Ad sales hook of source ${source.id}: a paid order without a readable paid time was skipped`
          );
          continue;
        }
        if (!CURRENCY_CODE.test(order.currency)) {
          this._logger.warn(
            `Ad sales hook of source ${source.id}: a paid order without a readable currency was skipped`
          );
          continue;
        }

        const match = await this.match(source.organizationId, org.adsCurrency, {
          currency: order.currency,
          utm: order.utm,
        });
        await this._adsSalesRepository.saveOrder(
          source.id,
          source.organizationId,
          order,
          match
        );
        await this._adsSalesRepository.touchOrder(source.id, order.paidAt);
      }

      return true;
    } catch (err) {
      this._logger.error(
        `Ad sales hook of source ${sourceId} failed: ${errorName(err)}`
      );
      return false;
    }
  }

  // C3-8: called by the person's form or CRM, never throws. Only the five
  // lead fields are read, from a JSON or form body or from the query
  async receiveLead(token: string, request: AdsHookRequest) {
    let sourceId = 'unknown';
    try {
      const source = await this._adsSalesRepository.leadSourceByToken(token);
      if (!source) {
        this._logger.warn('Ad lead hook with an unknown token');
        return false;
      }

      sourceId = source.id;
      const body =
        request.body && typeof request.body === 'object'
          ? (request.body as Record<string, unknown>)
          : {};
      const field = (name: string) =>
        leadText(body[name] ?? request.query[name]);

      const leadId = field('lead_id');
      if (!leadId || leadId.length > LEAD_ID_MAX) {
        this._logger.warn(
          `Ad lead hook of source ${source.id}: a lead without a usable lead_id was ignored`
        );
        return false;
      }

      // An unreadable created_at counts from when the lead arrived
      const createdAt = new Date(field('created_at') ?? NaN);
      const lead: AdsLeadInput = {
        leadId,
        createdAt: Number.isNaN(createdAt.getTime()) ? new Date() : createdAt,
        utm: {
          source: field('utm_source'),
          campaign: field('utm_campaign'),
          content: field('utm_content'),
        },
      };
      const match = await this.match(source.organizationId, null, {
        utm: lead.utm,
      });
      await this._adsSalesRepository.saveLead(
        source.id,
        source.organizationId,
        lead,
        match
      );
      await this._adsSalesRepository.touchLead(source.id, lead.createdAt);

      return true;
    } catch (err) {
      this._logger.error(
        `Ad lead hook of source ${sourceId} failed: ${errorName(err)}`
      );
      return false;
    }
  }
}
