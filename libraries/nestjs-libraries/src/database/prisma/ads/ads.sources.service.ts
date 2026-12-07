import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AdCurrency, AdMatch, AdSalesGateway } from '@prisma/client';
import { AdsSalesRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sales.repository';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { adRange } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.metrics.service';
import { AdsSalesProviderManager } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.manager';
import {
  AdsSalesField,
  AdsSalesKeyError,
} from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { AdRange } from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';
import {
  AdLeadSourceConnectDto,
  AdSalesSourceConnectDto,
} from '@gitroom/nestjs-libraries/dtos/ads/ad.sources.dto';

type AdminOrgs = Awaited<ReturnType<AdsRepository['adminOrgs']>>;

const DAY = 24 * 60 * 60 * 1000;

// C3-16: the tracking-coverage line looks at the last 20 orders
const RECENT_ORDERS = 20;

// #24 shows what the API sends, at most this many rows
const ORDER_ROWS = 500;

export interface AdSalesGatewayView {
  gateway: AdSalesGateway;
  name: string;
  fields: AdsSalesField[];
  pastesUrl: boolean;
}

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
  // Only for the gateways where the person pastes it
  hookUrl: string | null;
}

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

// First 7 and last 4: enough to tell two accounts apart, not to use one
const maskExternalId = (externalId: string) =>
  externalId.length > 11
    ? `${externalId.slice(0, 7)} … ${externalId.slice(-4)}`
    : externalId;

// Only the kind of the error: its message may carry the key
const errorName = (err: unknown) =>
  err instanceof Error ? err.name : 'Unknown error';

const hookUrl = (kind: 'sales' | 'leads', token: string) =>
  `${process.env.NEXT_PUBLIC_BACKEND_URL}/ads-hooks/${kind}/${token}`;

@Injectable()
export class AdsSourcesService {
  private readonly _logger = new Logger(AdsSourcesService.name);

  constructor(
    private _adsSalesRepository: AdsSalesRepository,
    private _adsRepository: AdsRepository,
    private _adsSalesProviderManager: AdsSalesProviderManager,
    private _encryptionService: EncryptionService
  ) {}

  // Only the admins of an organization reach its sources
  private async _orgs(userId: string) {
    const orgs = await this._adsRepository.adminOrgs(userId);
    if (!orgs.length) {
      throw new NotFoundException();
    }

    return orgs;
  }

  private async _names(ids: (string | null)[]) {
    const known = [...new Set(ids.filter((id): id is string => !!id))];
    const rows = known.length ? await this._adsRepository.userNames(known) : [];

    return new Map(rows.map((row) => [row.id, row.name]));
  }

  private async _views(orgs: AdminOrgs) {
    const rows = await this._adsSalesRepository.sourcesOf(
      orgs.map((org) => org.id)
    );
    const to = new Date();
    const from = new Date(to.getTime() - 30 * DAY);
    const counts = await this._adsSalesRepository.orderCounts(
      rows.map((row) => row.id),
      from,
      to
    );
    const names = await this._names(rows.map((row) => row.connectedById));

    return Promise.all(
      rows.map(async (row): Promise<AdSalesSourceView> => {
        const org = orgs.find((o) => o.id === row.organizationId)!;

        return {
          id: row.id,
          organization: { id: org.id, name: org.name },
          gateway: row.gateway,
          name: row.name,
          externalLabel: maskExternalId(row.externalId),
          currency: org.adsCurrency,
          connectedBy:
            (row.connectedById && names.get(row.connectedById)) || null,
          connectedAt: row.connectedAt.toISOString(),
          lastOrderAt: row.lastOrderAt?.toISOString() ?? null,
          orders30: counts[row.id].total,
          matched30: counts[row.id].matched,
          recent: await this._adsSalesRepository.recentTracked(
            row.id,
            RECENT_ORDERS
          ),
          hookUrl: this._adsSalesProviderManager.get(row.gateway).pastesUrl
            ? hookUrl('sales', row.hookToken)
            : null,
        };
      })
    );
  }

  async gateways(userId: string): Promise<AdSalesGatewayView[]> {
    await this._orgs(userId);

    return this._adsSalesProviderManager.list().map((provider) => ({
      gateway: provider.gateway,
      name: provider.name,
      fields: provider.fields,
      pastesUrl: provider.pastesUrl,
    }));
  }

  async list(userId: string) {
    return this._views(await this._orgs(userId));
  }

  async connect(
    userId: string,
    body: AdSalesSourceConnectDto
  ): Promise<AdSalesSourceConnectResult> {
    const orgs = await this._orgs(userId);
    const org = orgs.find((o) => o.id === body.organizationId);
    if (!org) {
      throw new NotFoundException();
    }

    if (await this._adsSalesRepository.activeSource(org.id)) {
      return { ok: false, reason: 'ALREADY_CONNECTED' };
    }

    const provider = this._adsSalesProviderManager.get(body.gateway);
    const hookToken = makeId(32);
    const apiKey = body.apiKey || null;
    let connected: Awaited<ReturnType<typeof provider.connect>>;
    try {
      connected = await provider.connect({
        apiKey,
        hookSecret: body.hookSecret || null,
        hookUrl: hookUrl('sales', hookToken),
      });
    } catch (err) {
      if (err instanceof AdsSalesKeyError) {
        return { ok: false, reason: err.reason, message: err.message };
      }
      this._logger.warn(
        `${provider.name} refused a connection: ${errorName(err)}`
      );

      return { ok: false, reason: 'KEY_REFUSED' };
    }

    const created = await this._adsSalesRepository.createSource({
      organizationId: org.id,
      gateway: body.gateway,
      name: connected.name,
      externalId: connected.externalId,
      hookToken,
      apiKey: apiKey ? await this._encryptionService.encrypt(apiKey) : null,
      hookSecret: connected.hookSecret
        ? await this._encryptionService.encrypt(connected.hookSecret)
        : null,
      remoteHookId: connected.remoteHookId,
      connectedById: userId,
    });

    const view = (await this._views([org])).find((v) => v.id === created.id)!;

    return { ok: true, source: view };
  }

  // C3-15: the gateway is told to stop sending, best effort, then the keys go
  async disconnect(userId: string, id: string) {
    const orgs = await this._orgs(userId);
    const active = (
      await this._adsSalesRepository.sourcesOf(orgs.map((org) => org.id))
    ).find((source) => source.id === id);
    if (!active) {
      throw new NotFoundException();
    }

    const source = await this._adsSalesRepository.sourceWithSecrets(id);
    const provider = this._adsSalesProviderManager.get(active.gateway);
    try {
      await provider.disconnect({
        apiKey: source?.apiKey
          ? await this._encryptionService.decrypt(source.apiKey)
          : null,
        remoteHookId: active.remoteHookId,
      });
    } catch (err) {
      this._logger.warn(
        `${provider.name} did not remove its webhook: ${errorName(err)}`
      );
    }
    await this._adsSalesRepository.retireSource(id);

    return { ok: true };
  }

  // C3-18: what was paid and is not credited to an ad. A retired source
  // keeps its orders
  async orders(
    userId: string,
    id: string,
    range: AdRange
  ): Promise<AdOrdersView> {
    const orgs = await this._orgs(userId);
    const source = await this._adsSalesRepository.sourceOf(id);
    const org = orgs.find((o) => o.id === source?.organizationId);
    if (!source || !org) {
      throw new NotFoundException();
    }

    const { from, to } = adRange(range);
    const counts = (await this._adsSalesRepository.orderCounts([id], from, to))[
      id
    ];
    const unmatched = await this._adsSalesRepository.unmatchedTotals(
      id,
      from,
      to
    );
    const rows = await this._adsSalesRepository.ordersOf(
      id,
      from,
      to,
      ORDER_ROWS,
      true
    );
    const campaigns = new Map(
      (
        await this._adsRepository.campaignNames(
          [...new Set(rows.map((row) => row.adCampaignId))].filter(
            (campaignId): campaignId is string => !!campaignId
          )
        )
      ).map((campaign) => [campaign.id, campaign.name])
    );

    return {
      source: {
        id: source.id,
        name: source.name,
        gateway: source.gateway,
        organization: { id: org.id, name: org.name },
      },
      currency: org.adsCurrency,
      range: { from: from.toISOString(), to: to.toISOString() },
      paid: counts.total,
      matched: counts.matched,
      without: counts.total - counts.matched,
      notCreditedCents: unmatched.reduce(
        (sum, row) =>
          sum + (row._sum.amountCents ?? 0) - (row._sum.refundedCents ?? 0),
        0
      ),
      variantMissing:
        unmatched.find((row) => row.match === AdMatch.VARIANT_MISSING)?._count
          ._all ?? 0,
      orders: rows.map((row) => ({
        externalId: row.externalId,
        paidAt: row.paidAt.toISOString(),
        amountCents: row.amountCents,
        currency: row.currency,
        match: row.match,
        campaignName: row.adCampaignId
          ? campaigns.get(row.adCampaignId) ?? null
          : null,
        utmCampaign: row.utmCampaign,
        referrer: row.referrer,
      })),
    };
  }

  private async _leadViews(orgs: AdminOrgs) {
    const rows = await this._adsSalesRepository.leadSourcesOf(
      orgs.map((org) => org.id)
    );
    const to = new Date();
    const from = new Date(to.getTime() - 30 * DAY);
    const counts = await this._adsSalesRepository.leadCounts(
      rows.map((row) => row.id),
      from,
      to
    );
    const names = await this._names(rows.map((row) => row.connectedById));

    return rows.map((row): AdLeadSourceView => {
      const org = orgs.find((o) => o.id === row.organizationId)!;

      return {
        id: row.id,
        organization: { id: org.id, name: org.name },
        name: row.name,
        connectedBy:
          (row.connectedById && names.get(row.connectedById)) || null,
        connectedAt: row.connectedAt.toISOString(),
        lastLeadAt: row.lastLeadAt?.toISOString() ?? null,
        leads30: counts[row.id].total,
        matched30: counts[row.id].matched,
        hookUrl: hookUrl('leads', row.hookToken),
      };
    });
  }

  async listLeads(userId: string) {
    return this._leadViews(await this._orgs(userId));
  }

  async connectLead(
    userId: string,
    body: AdLeadSourceConnectDto
  ): Promise<AdLeadSourceConnectResult> {
    const orgs = await this._orgs(userId);
    const org = orgs.find((o) => o.id === body.organizationId);
    if (!org) {
      throw new NotFoundException();
    }

    if (await this._adsSalesRepository.activeLeadSource(org.id)) {
      return { ok: false, reason: 'ALREADY_CONNECTED' };
    }

    const created = await this._adsSalesRepository.createLeadSource({
      organizationId: org.id,
      name: body.name.trim(),
      hookToken: makeId(32),
      connectedById: userId,
    });
    const view = (await this._leadViews([org])).find(
      (v) => v.id === created.id
    )!;

    return { ok: true, source: view };
  }

  async disconnectLead(userId: string, id: string) {
    const orgs = await this._orgs(userId);
    const active = (
      await this._adsSalesRepository.leadSourcesOf(orgs.map((org) => org.id))
    ).find((source) => source.id === id);
    if (!active) {
      throw new NotFoundException();
    }

    await this._adsSalesRepository.retireLeadSource(id);

    return { ok: true };
  }
}
