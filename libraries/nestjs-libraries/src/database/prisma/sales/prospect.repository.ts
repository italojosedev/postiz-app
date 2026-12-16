import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { Prisma, ProspectSourceStatus, SalesReview } from '@prisma/client';
import { ProspectBounds } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';

export type ProspectSearchQuery = {
  text: string;
  city?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  // The box of the city around a centre that came from IBGE
  bounds?: ProspectBounds;
  limit: number;
  origin?: string;
  legalBasis?: string;
  jobId?: string;
  // A search by CNAE and city
  cnaes?: string[];
  municipalityCode?: string;
  municipalityName?: string;
  state?: string;
};

export type CandidateShow = 'pending' | 'all' | 'discarded';

@Injectable()
export class ProspectRepository {
  constructor(
    private _account: PrismaRepository<'prospectSourceAccount'>,
    private _usage: PrismaRepository<'prospectUsage'>,
    private _search: PrismaRepository<'prospectSearch'>,
    private _candidate: PrismaRepository<'prospectCandidate'>
  ) {}

  getAccount(orgId: string, provider: string) {
    return this._account.model.prospectSourceAccount.findFirst({
      where: { organizationId: orgId, provider, deletedAt: null },
      select: { id: true, status: true, credentials: true },
    });
  }

  // The credentials arrive already encrypted by the service
  saveAccount(
    orgId: string,
    provider: string,
    encrypted: string,
    status: ProspectSourceStatus
  ) {
    return this._account.model.prospectSourceAccount.upsert({
      where: { organizationId_provider: { organizationId: orgId, provider } },
      create: {
        organizationId: orgId,
        provider,
        credentials: encrypted,
        status,
      },
      update: { credentials: encrypted, status, deletedAt: null },
      select: { id: true },
    });
  }

  // The organization turns the scraper on: no credentials, who and when kept
  saveScraperOptIn(orgId: string, provider: string, userId: string) {
    const data = {
      credentials: '',
      status: 'CONNECTED' as const,
      scraperOptInAt: new Date(),
      scraperOptInById: userId,
    };

    return this._account.model.prospectSourceAccount.upsert({
      where: { organizationId_provider: { organizationId: orgId, provider } },
      create: { organizationId: orgId, provider, ...data },
      update: { ...data, deletedAt: null },
      select: { id: true },
    });
  }

  async softDeleteAccount(orgId: string, provider: string) {
    await this._account.model.prospectSourceAccount.updateMany({
      where: { organizationId: orgId, provider, deletedAt: null },
      data: { deletedAt: new Date() },
    });
  }

  // Only an account that is still there: a removed key is never brought back
  async setAccountStatus(
    orgId: string,
    provider: string,
    status: ProspectSourceStatus
  ) {
    await this._account.model.prospectSourceAccount.updateMany({
      where: { organizationId: orgId, provider, deletedAt: null },
      data: { status },
    });
  }

  async deleteAccount(orgId: string, provider: string) {
    await this._account.model.prospectSourceAccount.deleteMany({
      where: { organizationId: orgId, provider },
    });
  }

  // Never selects the credentials
  accounts(orgId: string) {
    return this._account.model.prospectSourceAccount.findMany({
      where: { organizationId: orgId, deletedAt: null },
      select: {
        provider: true,
        status: true,
        updatedAt: true,
        scraperOptInAt: true,
        scraperOptInById: true,
      },
    });
  }

  usage(orgId: string, month: string) {
    return this._usage.model.prospectUsage.findMany({
      where: { organizationId: orgId, month },
      select: { provider: true, sku: true, count: true },
    });
  }

  async addUsage(
    orgId: string,
    provider: string,
    month: string,
    lines: { sku: string; count: number }[]
  ) {
    for (const { sku, count } of lines) {
      await this._usage.model.prospectUsage.upsert({
        where: {
          organizationId_provider_sku_month: {
            organizationId: orgId,
            provider,
            sku,
            month,
          },
        },
        create: { organizationId: orgId, provider, sku, month, count },
        update: { count: { increment: count } },
        select: { id: true },
      });
    }
  }

  createSearch(
    orgId: string,
    userId: string,
    data: { planId?: string; query: ProspectSearchQuery; provider: string }
  ) {
    return this._search.model.prospectSearch.create({
      data: {
        organizationId: orgId,
        createdById: userId,
        planId: data.planId,
        provider: data.provider,
        query: data.query,
      },
      select: { id: true },
    });
  }

  getSearch(orgId: string, id: string) {
    return this._search.model.prospectSearch.findFirst({
      where: { id, organizationId: orgId },
    });
  }

  // For the search workflow, which only carries the id
  getSearchById(id: string) {
    return this._search.model.prospectSearch.findUnique({
      where: { id },
    });
  }

  listSearches(orgId: string, take = 20) {
    return this._search.model.prospectSearch.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  updateSearch(id: string, data: Prisma.ProspectSearchUncheckedUpdateInput) {
    return this._search.model.prospectSearch.update({
      where: { id },
      data,
      select: { id: true },
    });
  }

  // Ends a search that is still RUNNING: whoever ends it first wins, and a
  // missing search is no error
  async closeSearch(
    id: string,
    data: Prisma.ProspectSearchUncheckedUpdateManyInput
  ) {
    const { count } = await this._search.model.prospectSearch.updateMany({
      where: { id, status: 'RUNNING' },
      data,
    });

    return count === 1;
  }

  async createCandidates(
    orgId: string,
    searchId: string,
    rows: { sourceRef: string; raw: Prisma.InputJsonValue }[]
  ) {
    const ids: string[] = [];
    for (const { sourceRef, raw } of rows) {
      const { id } = await this._candidate.model.prospectCandidate.create({
        data: { organizationId: orgId, searchId, sourceRef, raw },
        select: { id: true },
      });
      ids.push(id);
    }

    return ids;
  }

  // Candidates that come scored, in one write
  createScoredCandidates(
    orgId: string,
    searchId: string,
    rows: {
      sourceRef: string;
      raw: Prisma.InputJsonValue;
      fitScore: number;
      fitParts: Prisma.InputJsonValue;
    }[]
  ) {
    return this._candidate.model.prospectCandidate.createMany({
      data: rows.map((row) => ({
        ...row,
        organizationId: orgId,
        searchId,
      })),
    });
  }

  getCandidate(id: string) {
    return this._candidate.model.prospectCandidate.findUnique({
      where: { id },
    });
  }

  updateCandidate(
    id: string,
    data: Prisma.ProspectCandidateUncheckedUpdateInput
  ) {
    return this._candidate.model.prospectCandidate.update({
      where: { id },
      data,
      select: { id: true },
    });
  }

  // The origin typed on the import whose accepted candidate made the company
  async importOrigin(orgId: string, companyId: string) {
    const candidate = await this._candidate.model.prospectCandidate.findFirst({
      where: { organizationId: orgId, companyId, review: SalesReview.ACCEPTED },
      orderBy: { createdAt: 'asc' },
      select: { search: { select: { query: true } } },
    });
    const origin = (candidate?.search.query as ProspectSearchQuery | null)
      ?.origin;

    return origin || null;
  }

  // `enriched` counts only the candidates the search already scored
  countCandidates(searchId: string, enriched = false) {
    return this._candidate.model.prospectCandidate.count({
      where: {
        searchId,
        ...(enriched ? { fitParts: { not: Prisma.DbNull } } : {}),
      },
    });
  }

  // The enriched count of many searches in one query, for the search list
  countEnriched(orgId: string, searchIds: string[]) {
    return this._candidate.model.prospectCandidate.groupBy({
      by: ['searchId'],
      where: {
        organizationId: orgId,
        searchId: { in: searchIds },
        fitParts: { not: Prisma.DbNull },
      },
      _count: true,
    });
  }

  candidates(orgId: string, searchId: string, show: CandidateShow) {
    const review =
      show === 'pending'
        ? SalesReview.PENDING
        : show === 'discarded'
        ? SalesReview.DISCARDED
        : undefined;

    return this._candidate.model.prospectCandidate.findMany({
      where: { organizationId: orgId, searchId, review },
      orderBy: [{ fitScore: 'desc' }, { createdAt: 'asc' }],
    });
  }

  // One page of the organization's candidates, in id order, for a sweep over
  // all of them
  candidatesPage(orgId: string, take: number, afterId?: string) {
    return this._candidate.model.prospectCandidate.findMany({
      where: {
        organizationId: orgId,
        ...(afterId ? { id: { gt: afterId } } : {}),
      },
      orderBy: { id: 'asc' },
      take,
      select: { id: true, companyId: true, sourceRef: true, raw: true },
    });
  }

  // Places the organization already discarded, so a new search skips them
  async discardedRefs(orgId: string, refs: string[]) {
    const rows = await this._candidate.model.prospectCandidate.findMany({
      where: {
        organizationId: orgId,
        sourceRef: { in: refs },
        review: SalesReview.DISCARDED,
      },
      select: { sourceRef: true },
      distinct: ['sourceRef'],
    });

    return rows.map(({ sourceRef }) => sourceRef);
  }

  // One guarded update per id, so two reviewers racing on the same candidate
  // never both get it: only the call that flipped PENDING gets the id back
  async review(
    orgId: string,
    ids: string[],
    to: 'ACCEPTED' | 'DISCARDED',
    userId: string
  ) {
    const changed: string[] = [];
    for (const id of ids) {
      const { count } =
        await this._candidate.model.prospectCandidate.updateMany({
          where: { id, organizationId: orgId, review: SalesReview.PENDING },
          data: { review: to, reviewedById: userId, reviewedAt: new Date() },
        });
      if (count === 1) {
        changed.push(id);
      }
    }

    return changed;
  }
}
