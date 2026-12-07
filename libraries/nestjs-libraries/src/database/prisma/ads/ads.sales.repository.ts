import { Injectable } from '@nestjs/common';
import {
  AdMatch,
  AdObjective,
  AdPlatform,
  AdSalesGateway,
  Prisma,
} from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { AdsPaidOrder } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';

export interface AdsMatchResult {
  match: AdMatch;
  adCampaignId: string | null;
  platform: AdPlatform | null;
  variantCode: string | null;
}

export interface AdsLeadInput {
  leadId: string;
  createdAt: Date;
  utm: {
    source: string | null;
    campaign: string | null;
    content: string | null;
  };
}

export interface AdsConfirmed {
  purchases: number;
  revenueCents: number;
}

export interface AdsConfirmedBreakdown extends AdsConfirmed {
  platform: AdPlatform | null;
  variantCode: string | null;
}

// Never the keys: those are read only by the *WithSecrets methods
const sourceSelect = {
  id: true,
  organizationId: true,
  gateway: true,
  name: true,
  externalId: true,
  hookToken: true,
  remoteHookId: true,
  connectedById: true,
  connectedAt: true,
  lastOrderAt: true,
} satisfies Prisma.AdSalesSourceSelect;

const sourceSecretsSelect = {
  ...sourceSelect,
  apiKey: true,
  hookSecret: true,
} satisfies Prisma.AdSalesSourceSelect;

const leadSourceSelect = {
  id: true,
  organizationId: true,
  name: true,
  hookToken: true,
  connectedById: true,
  connectedAt: true,
  lastLeadAt: true,
} satisfies Prisma.AdLeadSourceSelect;

@Injectable()
export class AdsSalesRepository {
  constructor(
    private _source: PrismaRepository<'adSalesSource'>,
    private _order: PrismaRepository<'adOrder'>,
    private _leadSource: PrismaRepository<'adLeadSource'>,
    private _lead: PrismaRepository<'adLead'>
  ) {}

  // A purchase: matched, and not refunded in full
  private _purchases(from: Date, to: Date): Prisma.AdOrderWhereInput {
    return {
      match: AdMatch.MATCHED,
      paidAt: { gte: from, lt: to },
      refundedCents: {
        lt: this._order.model.adOrder.fields.amountCents,
      },
    };
  }

  createSource(data: {
    organizationId: string;
    gateway: AdSalesGateway;
    name: string;
    externalId: string;
    hookToken: string;
    apiKey: string | null;
    hookSecret: string | null;
    remoteHookId: string | null;
    connectedById: string | null;
  }) {
    return this._source.model.adSalesSource.create({
      data,
      select: sourceSelect,
    });
  }

  activeSource(organizationId: string) {
    return this._source.model.adSalesSource.findFirst({
      where: { organizationId, deletedAt: null },
      select: sourceSelect,
    });
  }

  // Retired ones too, null when the organization never had one. One is
  // connected at a time, after the last was retired, so the newest is the
  // connected one when there is one
  newestSource(organizationId: string) {
    return this._source.model.adSalesSource.findFirst({
      where: { organizationId },
      orderBy: { connectedAt: 'desc' },
      select: sourceSelect,
    });
  }

  // Retired ones too: their orders stay in the view
  sourceOf(id: string) {
    return this._source.model.adSalesSource.findUnique({
      where: { id },
      select: sourceSelect,
    });
  }

  sourceByToken(hookToken: string) {
    return this._source.model.adSalesSource.findFirst({
      where: { hookToken, deletedAt: null },
      select: sourceSecretsSelect,
    });
  }

  sourceWithSecrets(id: string) {
    return this._source.model.adSalesSource.findUnique({
      where: { id },
      select: sourceSecretsSelect,
    });
  }

  retireSource(id: string) {
    return this._source.model.adSalesSource.update({
      where: { id },
      data: { apiKey: null, hookSecret: null, deletedAt: new Date() },
      select: { id: true },
    });
  }

  sourcesOf(organizationIds: string[]) {
    return this._source.model.adSalesSource.findMany({
      where: { organizationId: { in: organizationIds }, deletedAt: null },
      orderBy: { connectedAt: 'asc' },
      select: sourceSelect,
    });
  }

  // Deleted sources count: "never had one" is what hides the numbers
  async everHadSource(organizationIds: string[]) {
    const rows = await this._source.model.adSalesSource.findMany({
      where: { organizationId: { in: organizationIds } },
      distinct: ['organizationId'],
      select: { organizationId: true },
    });

    return new Set(rows.map((row) => row.organizationId));
  }

  async touchOrder(sourceId: string, at: Date) {
    await this._source.model.adSalesSource.updateMany({
      where: {
        id: sourceId,
        OR: [{ lastOrderAt: null }, { lastOrderAt: { lt: at } }],
      },
      data: { lastOrderAt: at },
    });
  }

  // The first paidAt and match stay; a refund only grows
  async saveOrder(
    sourceId: string,
    organizationId: string,
    order: AdsPaidOrder,
    match: AdsMatchResult
  ) {
    await this._order.model.adOrder.upsert({
      where: {
        salesSourceId_externalId: {
          salesSourceId: sourceId,
          externalId: order.externalId,
        },
      },
      create: {
        organizationId,
        salesSourceId: sourceId,
        externalId: order.externalId,
        paidAt: order.paidAt,
        amountCents: order.amountCents,
        currency: order.currency,
        refundedCents: order.refundedCents,
        utmSource: order.utm.source,
        utmCampaign: order.utm.campaign,
        utmContent: order.utm.content,
        referrer: order.referrer,
        match: match.match,
        adCampaignId: match.adCampaignId,
        platform: match.platform,
        variantCode: match.variantCode,
      },
      update: {},
      select: { id: true },
    });
    await this.refund(sourceId, order.externalId, order.refundedCents);
  }

  // false when Postiz never received the order
  async refund(sourceId: string, externalId: string, refundedCents: number) {
    const order = await this._order.model.adOrder.findUnique({
      where: {
        salesSourceId_externalId: { salesSourceId: sourceId, externalId },
      },
      select: { id: true },
    });
    if (!order) {
      return false;
    }

    await this._order.model.adOrder.updateMany({
      where: { id: order.id, refundedCents: { lt: refundedCents } },
      data: { refundedCents },
    });

    return true;
  }

  // Newest first; onlyUnmatched leaves out what Postiz credited to an ad
  ordersOf(
    sourceId: string,
    from: Date,
    to: Date,
    take: number,
    onlyUnmatched = false
  ) {
    return this._order.model.adOrder.findMany({
      where: {
        salesSourceId: sourceId,
        paidAt: { gte: from, lt: to },
        ...(onlyUnmatched ? { match: { not: AdMatch.MATCHED } } : {}),
      },
      orderBy: { paidAt: 'desc' },
      take,
      select: {
        id: true,
        externalId: true,
        paidAt: true,
        amountCents: true,
        currency: true,
        refundedCents: true,
        utmSource: true,
        utmCampaign: true,
        utmContent: true,
        referrer: true,
        match: true,
        adCampaignId: true,
      },
    });
  }

  async orderCounts(sourceIds: string[], from: Date, to: Date) {
    const rows = await this._order.model.adOrder.groupBy({
      by: ['salesSourceId', 'match'],
      where: {
        salesSourceId: { in: sourceIds },
        paidAt: { gte: from, lt: to },
      },
      _count: { _all: true },
    });
    const result: Record<string, { total: number; matched: number }> = {};
    for (const id of sourceIds) {
      result[id] = { total: 0, matched: 0 };
    }
    for (const row of rows) {
      result[row.salesSourceId].total += row._count._all;
      if (row.match === AdMatch.MATCHED) {
        result[row.salesSourceId].matched += row._count._all;
      }
    }

    return result;
  }

  // What is not credited to an ad, by the reason it is not
  async unmatchedTotals(sourceId: string, from: Date, to: Date) {
    return this._order.model.adOrder.groupBy({
      by: ['match'],
      where: {
        salesSourceId: sourceId,
        paidAt: { gte: from, lt: to },
        match: { not: AdMatch.MATCHED },
      },
      _count: { _all: true },
      _sum: { amountCents: true, refundedCents: true },
    });
  }

  // Of the newest orders, how many carry a campaign or a variant in the link
  async recentTracked(sourceId: string, take: number) {
    const rows = await this._order.model.adOrder.findMany({
      where: { salesSourceId: sourceId },
      orderBy: { paidAt: 'desc' },
      take,
      select: { utmCampaign: true, utmContent: true },
    });

    return {
      total: rows.length,
      tracked: rows.filter((row) => row.utmCampaign || row.utmContent).length,
    };
  }

  async confirmed(campaignIds: string[], from: Date, to: Date) {
    const rows = await this._order.model.adOrder.groupBy({
      by: ['adCampaignId'],
      where: {
        ...this._purchases(from, to),
        adCampaignId: { in: campaignIds },
      },
      _count: { _all: true },
      _sum: { amountCents: true, refundedCents: true },
    });
    const result: Record<string, AdsConfirmed> = {};
    for (const row of rows) {
      result[row.adCampaignId!] = this._total(row);
    }

    return result;
  }

  async confirmedBreakdown(
    campaignId: string,
    from: Date,
    to: Date
  ): Promise<AdsConfirmedBreakdown[]> {
    const rows = await this._order.model.adOrder.groupBy({
      by: ['platform', 'variantCode'],
      where: { ...this._purchases(from, to), adCampaignId: campaignId },
      _count: { _all: true },
      _sum: { amountCents: true, refundedCents: true },
    });

    return rows.map((row) => ({
      platform: row.platform,
      variantCode: row.variantCode,
      ...this._total(row),
    }));
  }

  // Revenue per UTC hour of paidAt, oldest first
  async revenueHours(campaignId: string, from: Date, to: Date) {
    const rows = await this._order.model.adOrder.findMany({
      where: { ...this._purchases(from, to), adCampaignId: campaignId },
      select: { paidAt: true, amountCents: true, refundedCents: true },
    });
    const hours = new Map<number, number>();
    for (const row of rows) {
      const hour = Math.floor(row.paidAt.getTime() / 3600000) * 3600000;
      hours.set(
        hour,
        (hours.get(hour) ?? 0) + row.amountCents - row.refundedCents
      );
    }

    return [...hours.entries()]
      .sort(([a], [b]) => a - b)
      .map(([hour, revenueCents]) => ({ hour: new Date(hour), revenueCents }));
  }

  // With an objective, of its campaigns only
  async confirmedByOrg(
    organizationIds: string[],
    from: Date,
    to: Date,
    objective?: AdObjective
  ) {
    const rows = await this._order.model.adOrder.groupBy({
      by: ['organizationId'],
      where: {
        ...this._purchases(from, to),
        organizationId: { in: organizationIds },
        ...(objective ? { adCampaign: { objective } } : {}),
      },
      _count: { _all: true },
      _sum: { amountCents: true, refundedCents: true },
    });
    const result: Record<string, AdsConfirmed> = {};
    for (const row of rows) {
      result[row.organizationId] = this._total(row);
    }

    return result;
  }

  createLeadSource(data: {
    organizationId: string;
    name: string;
    hookToken: string;
    connectedById: string | null;
  }) {
    return this._leadSource.model.adLeadSource.create({
      data,
      select: leadSourceSelect,
    });
  }

  activeLeadSource(organizationId: string) {
    return this._leadSource.model.adLeadSource.findFirst({
      where: { organizationId, deletedAt: null },
      select: leadSourceSelect,
    });
  }

  leadSourceByToken(hookToken: string) {
    return this._leadSource.model.adLeadSource.findFirst({
      where: { hookToken, deletedAt: null },
      select: leadSourceSelect,
    });
  }

  retireLeadSource(id: string) {
    return this._leadSource.model.adLeadSource.update({
      where: { id },
      data: { deletedAt: new Date() },
      select: { id: true },
    });
  }

  leadSourcesOf(organizationIds: string[]) {
    return this._leadSource.model.adLeadSource.findMany({
      where: { organizationId: { in: organizationIds }, deletedAt: null },
      orderBy: { connectedAt: 'asc' },
      select: leadSourceSelect,
    });
  }

  async everHadLeadSource(organizationIds: string[]) {
    const rows = await this._leadSource.model.adLeadSource.findMany({
      where: { organizationId: { in: organizationIds } },
      distinct: ['organizationId'],
      select: { organizationId: true },
    });

    return new Set(rows.map((row) => row.organizationId));
  }

  async touchLead(sourceId: string, at: Date) {
    await this._leadSource.model.adLeadSource.updateMany({
      where: {
        id: sourceId,
        OR: [{ lastLeadAt: null }, { lastLeadAt: { lt: at } }],
      },
      data: { lastLeadAt: at },
    });
  }

  // The first row of a (source, leadId) stays
  async saveLead(
    sourceId: string,
    organizationId: string,
    lead: AdsLeadInput,
    match: AdsMatchResult
  ) {
    await this._lead.model.adLead.upsert({
      where: {
        leadSourceId_leadId: { leadSourceId: sourceId, leadId: lead.leadId },
      },
      create: {
        organizationId,
        leadSourceId: sourceId,
        leadId: lead.leadId,
        createdAt: lead.createdAt,
        utmSource: lead.utm.source,
        utmCampaign: lead.utm.campaign,
        utmContent: lead.utm.content,
        match: match.match,
        adCampaignId: match.adCampaignId,
        platform: match.platform,
        variantCode: match.variantCode,
      },
      update: {},
      select: { id: true },
    });
  }

  async leadCounts(sourceIds: string[], from: Date, to: Date) {
    const rows = await this._lead.model.adLead.groupBy({
      by: ['leadSourceId', 'match'],
      where: {
        leadSourceId: { in: sourceIds },
        createdAt: { gte: from, lt: to },
      },
      _count: { _all: true },
    });
    const result: Record<string, { total: number; matched: number }> = {};
    for (const id of sourceIds) {
      result[id] = { total: 0, matched: 0 };
    }
    for (const row of rows) {
      result[row.leadSourceId].total += row._count._all;
      if (row.match === AdMatch.MATCHED) {
        result[row.leadSourceId].matched += row._count._all;
      }
    }

    return result;
  }

  // Matched leads per campaign
  async leads(campaignIds: string[], from: Date, to: Date) {
    const rows = await this._lead.model.adLead.groupBy({
      by: ['adCampaignId'],
      where: {
        match: AdMatch.MATCHED,
        adCampaignId: { in: campaignIds },
        createdAt: { gte: from, lt: to },
      },
      _count: { _all: true },
    });
    const result: Record<string, number> = {};
    for (const row of rows) {
      result[row.adCampaignId!] = row._count._all;
    }

    return result;
  }

  async leadsBreakdown(campaignId: string, from: Date, to: Date) {
    const rows = await this._lead.model.adLead.groupBy({
      by: ['platform', 'variantCode'],
      where: {
        match: AdMatch.MATCHED,
        adCampaignId: campaignId,
        createdAt: { gte: from, lt: to },
      },
      _count: { _all: true },
    });

    return rows.map((row) => ({
      platform: row.platform,
      variantCode: row.variantCode,
      leads: row._count._all,
    }));
  }

  private _total(row: {
    _count: { _all: number };
    _sum: { amountCents: number | null; refundedCents: number | null };
  }): AdsConfirmed {
    return {
      purchases: row._count._all,
      revenueCents: (row._sum.amountCents ?? 0) - (row._sum.refundedCents ?? 0),
    };
  }
}
