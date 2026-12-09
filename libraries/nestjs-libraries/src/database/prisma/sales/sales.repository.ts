import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import {
  Prisma,
  SalesPipeline,
  SalesStage,
  SalesSuppressionKind,
} from '@prisma/client';

export type CompanyKeys = {
  placeId?: string;
  cnpj?: string;
  phoneKey?: string;
  domainKey?: string;
};

export type DealFilter = {
  pipeline: SalesPipeline;
  ownerId?: string;
  planId?: string;
  minFit?: number;
};

const ACTIVITIES_SHOWN = 50;

@Injectable()
export class SalesRepository {
  constructor(
    private _company: PrismaRepository<'salesCompany'>,
    private _contact: PrismaRepository<'salesContact'>,
    private _deal: PrismaRepository<'salesDeal'>,
    private _activity: PrismaRepository<'salesActivity'>,
    private _suppression: PrismaRepository<'salesSuppression'>,
    private _plan: PrismaRepository<'salesPlan'>,
    private _settings: PrismaRepository<'salesSettings'>,
    private _userOrganization: PrismaRepository<'userOrganization'>
  ) {}

  // The first live match, trying the keys from the strongest to the weakest
  async findCompany(orgId: string, keys: CompanyKeys) {
    const tries: Prisma.SalesCompanyWhereInput[] = [];
    if (keys.placeId) tries.push({ placeId: keys.placeId });
    if (keys.cnpj) tries.push({ cnpj: keys.cnpj });
    if (keys.phoneKey) tries.push({ phoneKey: keys.phoneKey });
    if (keys.domainKey) tries.push({ domainKey: keys.domainKey });

    for (const key of tries) {
      const found = await this._company.model.salesCompany.findFirst({
        where: { ...key, organizationId: orgId, deletedAt: null },
      });
      if (found) {
        return found;
      }
    }

    return null;
  }

  // Every live company that has one of these keys, for a whole import file
  findCompanies(
    orgId: string,
    keys: {
      cnpjs: (string | null)[];
      phoneKeys: (string | null)[];
      domainKeys: (string | null)[];
    }
  ) {
    const only = (list: (string | null)[]) =>
      list.filter((key): key is string => !!key);
    const or: Prisma.SalesCompanyWhereInput[] = [
      { cnpj: { in: only(keys.cnpjs) } },
      { phoneKey: { in: only(keys.phoneKeys) } },
      { domainKey: { in: only(keys.domainKeys) } },
    ];

    return this._company.model.salesCompany.findMany({
      where: { organizationId: orgId, deletedAt: null, OR: or },
    });
  }

  createCompany(
    orgId: string,
    data: Omit<Prisma.SalesCompanyUncheckedCreateInput, 'organizationId'>
  ) {
    return this._company.model.salesCompany.create({
      data: { ...data, organizationId: orgId },
    });
  }

  async updateCompany(
    orgId: string,
    id: string,
    data: Prisma.SalesCompanyUncheckedUpdateManyInput
  ) {
    const { count } = await this._company.model.salesCompany.updateMany({
      where: { id, organizationId: orgId, deletedAt: null },
      data,
    });

    return count === 1;
  }

  async getCompany(orgId: string, id: string) {
    const company = await this._company.model.salesCompany.findFirst({
      where: { id, organizationId: orgId, deletedAt: null },
      include: {
        contacts: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
        deals: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!company) {
      return null;
    }

    const activities = await this._activity.model.salesActivity.findMany({
      where: {
        organizationId: orgId,
        OR: [
          { dealId: { in: company.deals.map((deal) => deal.id) } },
          { contactId: { in: company.contacts.map((contact) => contact.id) } },
        ],
      },
      orderBy: { at: 'desc' },
      take: ACTIVITIES_SHOWN,
    });

    return { ...company, activities };
  }

  // The unique keys go with it, so the same place or CNPJ can be added again
  async softDeleteCompany(orgId: string, id: string) {
    const { count } = await this._company.model.salesCompany.updateMany({
      where: { id, organizationId: orgId, deletedAt: null },
      data: { deletedAt: new Date(), placeId: null, cnpj: null },
    });

    return count === 1;
  }

  createContact(
    orgId: string,
    data: Omit<Prisma.SalesContactUncheckedCreateInput, 'organizationId'>
  ) {
    return this._contact.model.salesContact.create({
      data: { ...data, organizationId: orgId },
    });
  }

  async updateContact(
    orgId: string,
    id: string,
    data: Prisma.SalesContactUncheckedUpdateManyInput
  ) {
    const { count } = await this._contact.model.salesContact.updateMany({
      where: { id, organizationId: orgId, deletedAt: null },
      data,
    });

    return count === 1;
  }

  getContact(orgId: string, id: string) {
    return this._contact.model.salesContact.findFirst({
      where: { id, organizationId: orgId, deletedAt: null },
    });
  }

  // A deleted contact no longer shows on the deals that pointed at it
  async clearDealContact(orgId: string, contactId: string) {
    await this._deal.model.salesDeal.updateMany({
      where: { organizationId: orgId, contactId },
      data: { contactId: null },
    });
  }

  async softDeleteContact(orgId: string, id: string) {
    const { count } = await this._contact.model.salesContact.updateMany({
      where: { id, organizationId: orgId, deletedAt: null },
      data: { deletedAt: new Date() },
    });

    return count === 1;
  }

  createDeal(
    orgId: string,
    data: Omit<Prisma.SalesDealUncheckedCreateInput, 'organizationId'>
  ) {
    return this._deal.model.salesDeal.create({
      data: { ...data, organizationId: orgId },
    });
  }

  getDeal(orgId: string, id: string) {
    return this._deal.model.salesDeal.findFirst({
      where: { id, organizationId: orgId, deletedAt: null },
      include: {
        company: true,
        contact: true,
        plan: { select: { id: true, name: true, deletedAt: true } },
        activities: { orderBy: { at: 'desc' }, take: ACTIVITIES_SHOWN },
      },
    });
  }

  listDeals(orgId: string, filter: DealFilter) {
    return this._deal.model.salesDeal.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        pipeline: filter.pipeline,
        ownerId: filter.ownerId,
        planId: filter.planId,
        fitScore:
          filter.minFit === undefined ? undefined : { gte: filter.minFit },
      },
      include: {
        company: {
          select: { id: true, name: true, city: true, signals: true },
        },
        contact: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            deletedAt: true,
          },
        },
        plan: { select: { id: true, name: true, deletedAt: true } },
      },
      orderBy: { stageChangedAt: 'desc' },
    });
  }

  // What a list of replies shows of their deals
  dealCards(orgId: string, ids: string[]) {
    return this._deal.model.salesDeal.findMany({
      where: { id: { in: ids }, organizationId: orgId, deletedAt: null },
      select: {
        id: true,
        pipeline: true,
        stage: true,
        winBackStage: true,
        company: { select: { id: true, name: true } },
        contact: {
          select: { id: true, name: true, legalBasis: true, deletedAt: true },
        },
      },
    });
  }

  // Only the call that still sees `from` in the field moves the deal
  async moveDeal(
    orgId: string,
    id: string,
    field: 'stage' | 'winBackStage',
    from: SalesStage | string,
    to: SalesStage | string,
    data: Prisma.SalesDealUncheckedUpdateManyInput
  ) {
    const { count } = await this._deal.model.salesDeal.updateMany({
      where: { id, organizationId: orgId, deletedAt: null, [field]: from },
      data: { stageChangedAt: new Date(), ...data, [field]: to },
    });

    return count === 1;
  }

  async updateDeal(
    orgId: string,
    id: string,
    data: Prisma.SalesDealUncheckedUpdateManyInput
  ) {
    const { count } = await this._deal.model.salesDeal.updateMany({
      where: { id, organizationId: orgId, deletedAt: null },
      data,
    });

    return count === 1;
  }

  // Lost deals that have no win-back deal yet, oldest first
  // `after` is the last row of the previous batch, so rows that stay out of
  // the win-back (delay not due, reason never) are not read again
  async lostDealsForWinBack(
    now: Date,
    take: number,
    after?: { stageChangedAt: Date; id: string }
  ) {
    const rows = await this._deal.model.salesDeal.findMany({
      where: {
        pipeline: SalesPipeline.NEW_BUSINESS,
        stage: SalesStage.LOST,
        deletedAt: null,
        lostReason: { not: null },
        stageChangedAt: { lte: now },
        winBack: null,
        ...(after
          ? {
              OR: [
                { stageChangedAt: { gt: after.stageChangedAt } },
                { stageChangedAt: after.stageChangedAt, id: { gt: after.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ stageChangedAt: 'asc' }, { id: 'asc' }],
      take,
      select: {
        id: true,
        organizationId: true,
        companyId: true,
        contactId: true,
        ownerId: true,
        planId: true,
        valueCents: true,
        currency: true,
        lostReason: true,
        stageChangedAt: true,
      },
    });

    return rows.map((row) => ({ ...row, lostReason: row.lostReason! }));
  }

  addActivity(
    orgId: string,
    data: {
      dealId?: string;
      contactId?: string;
      kind: string;
      body?: string;
      meta?: Prisma.InputJsonValue;
      byId?: string;
    }
  ) {
    return this._activity.model.salesActivity.create({
      data: { ...data, organizationId: orgId },
      select: { id: true },
    });
  }

  // The first activity of these kinds written on the deal after a time
  firstActivityAfter(
    orgId: string,
    dealId: string,
    kinds: string[],
    after: Date
  ) {
    return this._activity.model.salesActivity.findFirst({
      where: {
        organizationId: orgId,
        dealId,
        kind: { in: kinds },
        at: { gt: after },
      },
      orderBy: { at: 'asc' },
      select: { at: true },
    });
  }

  // The activities of the deal (null: of no deal) whose meta has this value
  // at this key, oldest first
  activitiesWith(
    orgId: string,
    dealId: string | null,
    meta: { key: string; value: string },
    kinds?: string[]
  ) {
    return this._activity.model.salesActivity.findMany({
      where: {
        organizationId: orgId,
        dealId,
        kind: kinds ? { in: kinds } : undefined,
        meta: { path: [meta.key], equals: meta.value },
      },
      orderBy: { at: 'asc' },
    });
  }

  async suppressed(
    orgId: string,
    kind: SalesSuppressionKind,
    hashes: string[]
  ) {
    const rows = await this._suppression.model.salesSuppression.findMany({
      where: { organizationId: orgId, kind, valueHash: { in: hashes } },
      select: { valueHash: true },
    });

    return rows.map(({ valueHash }) => valueHash);
  }

  // The same lookup, with when each value went on the list
  suppressedSince(orgId: string, kind: SalesSuppressionKind, hashes: string[]) {
    return this._suppression.model.salesSuppression.findMany({
      where: { organizationId: orgId, kind, valueHash: { in: hashes } },
      select: { valueHash: true, at: true },
    });
  }

  // A value that is already on the list is skipped quietly
  async addSuppression(
    orgId: string,
    data: {
      kind: SalesSuppressionKind;
      valueHash: string;
      valueHint: string;
      reason: string;
      byId?: string;
    }
  ) {
    await this._suppression.model.salesSuppression.createMany({
      data: { ...data, organizationId: orgId },
      skipDuplicates: true,
    });
  }

  listSuppression(orgId: string) {
    return this._suppression.model.salesSuppression.findMany({
      where: { organizationId: orgId },
      orderBy: { at: 'desc' },
    });
  }

  listPlans(orgId: string) {
    return this._plan.model.salesPlan.findMany({
      where: { organizationId: orgId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  getPlan(orgId: string, id: string) {
    return this._plan.model.salesPlan.findFirst({
      where: { id, organizationId: orgId, deletedAt: null },
    });
  }

  createPlan(
    orgId: string,
    data: Omit<Prisma.SalesPlanUncheckedCreateInput, 'organizationId'>
  ) {
    return this._plan.model.salesPlan.create({
      data: { ...data, organizationId: orgId },
    });
  }

  async updatePlan(
    orgId: string,
    id: string,
    data: Prisma.SalesPlanUncheckedUpdateManyInput
  ) {
    const { count } = await this._plan.model.salesPlan.updateMany({
      where: { id, organizationId: orgId, deletedAt: null },
      data,
    });

    return count === 1;
  }

  async softDeletePlan(orgId: string, id: string) {
    const { count } = await this._plan.model.salesPlan.updateMany({
      where: { id, organizationId: orgId, deletedAt: null },
      data: { deletedAt: new Date() },
    });

    return count === 1;
  }

  planCounts(orgId: string, planId: string, since: Date) {
    return this._deal.model.salesDeal.groupBy({
      by: ['furthestStage', 'stage'],
      where: {
        organizationId: orgId,
        planId,
        pipeline: 'NEW_BUSINESS',
        deletedAt: null,
        createdAt: { gte: since },
      },
      _count: true,
    });
  }

  getSettings(orgId: string) {
    return this._settings.model.salesSettings.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId },
      update: {},
    });
  }

  saveSettings(
    orgId: string,
    data: Omit<Prisma.SalesSettingsUncheckedUpdateInput, 'organizationId'>
  ) {
    return this._settings.model.salesSettings.upsert({
      where: { organizationId: orgId },
      create: {
        ...(data as Prisma.SalesSettingsUncheckedCreateInput),
        organizationId: orgId,
      },
      update: data,
    });
  }

  // The member's own time zone, null when they never set one
  async memberTimezone(orgId: string, userId: string) {
    const row = await this._userOrganization.model.userOrganization.findFirst({
      where: { organizationId: orgId, userId, disabled: false },
      select: { user: { select: { timezoneName: true } } },
    });

    return row?.user.timezoneName ?? null;
  }

  // The member's role in the organization, null when not an enabled member
  async memberRole(orgId: string, userId: string) {
    const row = await this._userOrganization.model.userOrganization.findFirst({
      where: { organizationId: orgId, userId, disabled: false },
      select: { role: true },
    });

    return row?.role ?? null;
  }

  // Enabled members of the organization
  async members(orgId: string) {
    const rows = await this._userOrganization.model.userOrganization.findMany({
      where: { organizationId: orgId, disabled: false },
      select: {
        user: {
          select: { id: true, name: true, picture: { select: { path: true } } },
        },
      },
    });

    return rows.map(({ user }) => ({
      id: user.id,
      name: user.name,
      picture: user.picture?.path ?? null,
    }));
  }
}
