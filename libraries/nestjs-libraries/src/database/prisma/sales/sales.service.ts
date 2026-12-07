import { HttpException, Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { createHash } from 'crypto';
import {
  Prisma,
  SalesCompany,
  SalesPipeline,
  SalesStage,
  SalesSuppressionKind,
  SalesWinBackStage,
} from '@prisma/client';
import { SalesRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.repository';
import { SalesOutreachRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outreach.repository';
import {
  ENGAGEMENT_POINTS,
  effectiveEngagement,
  engagementAfter,
} from '@gitroom/nestjs-libraries/database/prisma/sales/sales.reply.service';
import {
  CompanySignals,
  EnrichedCandidate,
  FitResult,
  ProspectService,
} from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';
import {
  SalesDealQueryDto,
  SalesDealUpdateDto,
  SalesManualDto,
  SalesNoteDto,
  SalesStageDto,
} from '@gitroom/nestjs-libraries/dtos/sales/sales.deal.dto';
import { SalesPlanDto } from '@gitroom/nestjs-libraries/dtos/sales/sales.plan.dto';
import {
  SalesImportDto,
  SalesSuppressionDto,
} from '@gitroom/nestjs-libraries/dtos/sales/sales.import.dto';

// Lowest to highest: the order a deal travels in, for furthestStage
const STAGE_ORDER: SalesStage[] = [
  'NEW',
  'IN_SEQUENCE',
  'REPLIED',
  'MEETING',
  'QUALIFIED',
  'PROPOSAL',
  'NEGOTIATION',
  'WON',
];
const CLOSED_STAGES: (SalesStage | SalesWinBackStage)[] = [
  'WON',
  'LOST',
  'CLOSED',
  'REOPENED',
];
const DELETED_PLAN = 'Deleted plan';
const DELETED_ON_REQUEST = 'Deleted on request';
const WIN_BACK_BATCH = 500;

const NO_SIGNALS: CompanySignals = {
  noWebsite: false,
  siteDown: false,
  notHttps: false,
  rating: null,
  reviewsCount: null,
  openedMonthsAgo: null,
  hasPhone: false,
  hasEmail: false,
};

type FitStored = {
  parts: FitResult['parts'];
  disqualified: FitResult['disqualified'];
};

type DealRow = Awaited<ReturnType<SalesRepository['listDeals']>>[number];

export type DealView = {
  id: string;
  pipeline: SalesPipeline;
  stage: SalesStage | null;
  winBackStage: SalesWinBackStage | null;
  valueCents: number | null;
  currency: string;
  owner: { id: string; name: string | null; picture: string | null };
  company: {
    id: string;
    name: string;
    city: string | null;
    signals: CompanySignals;
  };
  contact: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
  } | null;
  plan: { id: string; name: string } | null;
  fitScore: number;
  fitParts: FitStored;
  engagement: number;
  nextAction: string | null;
  nextActionAt: string | null;
  stageChangedAt: string;
  stale: boolean;
  ready: boolean;
  lostReason: string | null;
  lostNote: string | null;
  winBackOf: { id: string } | null;
  reopenedFrom: { id: string } | null;
};

export type PlanView = {
  id: string;
  name: string;
  preset: string | null;
  goalCents: number | null;
  ticketCents: number | null;
  currency: string;
  period: 'MONTH' | 'QUARTER';
  cycleDays: number | null;
  rates: { reply: number; meeting: number; proposal: number; won: number };
  icp: SalesPlanDto['icp'];
  markdown: string;
  updatedAt: string;
  actual: {
    contacts: number;
    replies: number;
    meetings: number;
    proposals: number;
    won: number;
  };
};

export type ActivityView = {
  id: string;
  kind: string;
  body: string | null;
  meta: Prisma.JsonValue;
  byId: string | null;
  at: string;
};

const activityView = (row: {
  id: string;
  kind: string;
  body: string | null;
  meta: Prisma.JsonValue;
  byId: string | null;
  at: Date;
}): ActivityView => ({
  id: row.id,
  kind: row.kind,
  body: row.body,
  meta: row.meta,
  byId: row.byId,
  at: row.at.toISOString(),
});

export const isLive = (deal: {
  pipeline: SalesPipeline;
  stage: SalesStage | null;
  winBackStage: SalesWinBackStage | null;
}) => !CLOSED_STAGES.includes((deal.stage ?? deal.winBackStage)!);

// Why the sequence of a won or lost deal stopped
export const DEAL_CLOSED = 'Deal closed';

@Injectable()
export class SalesService {
  constructor(
    private _prospectService: ProspectService,
    private _salesRepository: SalesRepository,
    private _outreachRepository: SalesOutreachRepository
  ) {}

  // ---- Reading ----

  async deals(orgId: string, query: SalesDealQueryDto): Promise<DealView[]> {
    const [rows, members, settings] = await Promise.all([
      this._salesRepository.listDeals(orgId, {
        pipeline: query.pipeline,
        ownerId: query.owner,
        planId: query.plan,
        minFit: query.minFit,
      }),
      this._salesRepository.members(orgId),
      this._prospectService.settings(orgId),
    ]);

    return rows.map((row) => this._view(row, members, settings));
  }

  async deal(orgId: string, id: string) {
    const [row, members, settings, enrollment] = await Promise.all([
      this._salesRepository.getDeal(orgId, id),
      this._salesRepository.members(orgId),
      this._prospectService.settings(orgId),
      this._outreachRepository.activeEnrollmentOf(orgId, id),
    ]);
    if (!row) {
      throw new HttpException('Deal not found', 404);
    }

    return {
      ...this._view(row, members, settings),
      activities: row.activities.map(activityView),
      // position counts the steps already handled; the panel shows the one in
      // progress, "step n of m", never past the last
      enrollment: enrollment && {
        id: enrollment.id,
        sequence: {
          id: enrollment.sequence.id,
          name: enrollment.sequence.name,
        },
        steps: enrollment.sequence._count.steps,
        position: Math.min(
          enrollment.position + 1,
          enrollment.sequence._count.steps
        ),
      },
    };
  }

  members(orgId: string) {
    return this._salesRepository.members(orgId);
  }

  async company(orgId: string, id: string) {
    const company = await this._salesRepository.getCompany(orgId, id);
    if (!company) {
      throw new HttpException('Company not found', 404);
    }

    const { contacts, deals, activities } = company;
    const suppressed = await this._prospectService.anySuppressed(orgId, {
      EMAIL: contacts.map((contact) => contact.emailKey),
      PHONE: [company.phoneKey, ...contacts.map((contact) => contact.phoneKey)],
      DOMAIN: [company.domainKey],
    });

    return {
      id: company.id,
      name: company.name,
      legalName: company.legalName,
      cnpj: company.cnpj,
      address: company.address,
      city: company.city,
      phone: company.phone,
      website: company.website,
      rating: company.rating,
      reviewsCount: company.reviewsCount,
      categories: company.categories,
      cnae: company.cnae,
      openedAt: company.openedAt?.toISOString() ?? null,
      signals: company.signals,
      source: company.source,
      sourceRef: company.sourceRef,
      sourceFetchedAt: company.sourceFetchedAt.toISOString(),
      legalBasis: company.legalBasis,
      createdAt: company.createdAt.toISOString(),
      updatedAt: company.updatedAt.toISOString(),
      suppressed,
      contacts: contacts.map((contact) => ({
        id: contact.id,
        name: contact.name,
        role: contact.role,
        email: contact.email,
        emailStatus: contact.emailStatus,
        phone: contact.phone,
        whatsappOptInAt: contact.whatsappOptInAt?.toISOString() ?? null,
        whatsappOptInSource: contact.whatsappOptInSource,
        source: contact.source,
        legalBasis: contact.legalBasis,
      })),
      deals: deals.map((deal) => ({
        id: deal.id,
        pipeline: deal.pipeline,
        stage: deal.stage,
        winBackStage: deal.winBackStage,
        valueCents: deal.valueCents,
        fitScore: deal.fitScore,
        stageChangedAt: deal.stageChangedAt.toISOString(),
      })),
      activities: activities.map(activityView),
    };
  }

  // ---- Writing ----

  async updateDeal(
    orgId: string,
    userId: string,
    id: string,
    dto: SalesDealUpdateDto
  ) {
    const deal = await this._salesRepository.getDeal(orgId, id);
    if (!deal) {
      throw new HttpException('Deal not found', 404);
    }

    const next: Record<string, string | number | null | undefined> = {
      valueCents: dto.valueCents,
      ownerId: dto.ownerId,
      nextAction: dto.nextAction,
      nextActionAt: dto.nextActionAt
        ? new Date(dto.nextActionAt).toISOString()
        : undefined,
      planId: dto.planId,
    };
    const before: Record<string, string | number | null> = {
      valueCents: deal.valueCents,
      ownerId: deal.ownerId,
      nextAction: deal.nextAction,
      nextActionAt: deal.nextActionAt?.toISOString() ?? null,
      planId: deal.planId,
    };
    const changed = Object.keys(next).filter(
      (field) => next[field] !== undefined && next[field] !== before[field]
    );
    if (!changed.length) {
      return { id };
    }

    if (changed.includes('ownerId')) {
      const members = await this._salesRepository.members(orgId);
      if (!members.some((member) => member.id === dto.ownerId)) {
        throw new HttpException('The owner is not in this organization', 400);
      }
    }

    const data: Prisma.SalesDealUncheckedUpdateManyInput = {};
    if (changed.includes('valueCents')) data.valueCents = dto.valueCents;
    if (changed.includes('ownerId')) data.ownerId = dto.ownerId;
    if (changed.includes('nextAction')) data.nextAction = dto.nextAction;
    if (changed.includes('nextActionAt'))
      data.nextActionAt = new Date(dto.nextActionAt!);
    if (changed.includes('planId')) {
      const plan = dto.planId
        ? await this._salesRepository.getPlan(orgId, dto.planId)
        : null;
      if (dto.planId && !plan) {
        throw new HttpException('Plan not found', 404);
      }

      const fit = await this._fit(
        orgId,
        deal.company,
        plan,
        deal.contact?.emailKey ?? null
      );
      data.planId = dto.planId;
      data.fitScore = fit.score;
      data.fitParts = this._stored(fit) as unknown as Prisma.InputJsonValue;
    }

    if (!(await this._salesRepository.updateDeal(orgId, id, data))) {
      throw new HttpException('Deal not found', 404);
    }

    for (const field of changed) {
      await this._salesRepository.addActivity(orgId, {
        dealId: id,
        kind: 'EDITED',
        meta: { field, from: before[field], to: next[field] ?? null },
        byId: userId,
      });
    }

    return { id };
  }

  async moveStage(
    orgId: string,
    userId: string,
    id: string,
    dto: SalesStageDto
  ) {
    const deal = await this._salesRepository.getDeal(orgId, id);
    if (!deal) {
      throw new HttpException('Deal not found', 404);
    }

    const isNewBusiness = deal.pipeline === SalesPipeline.NEW_BUSINESS;
    const field = isNewBusiness ? 'stage' : 'winBackStage';
    const allowed: string[] = Object.values(
      isNewBusiness ? SalesStage : SalesWinBackStage
    );
    if (!allowed.includes(dto.from) || !allowed.includes(dto.to)) {
      throw new HttpException('This stage is not in the deal pipeline', 400);
    }

    if (dto.from === dto.to) {
      throw new HttpException('The deal is already in this stage', 400);
    }

    // Reopened also creates the new deal, which only Reopen does
    if (dto.to === SalesWinBackStage.REOPENED) {
      throw new HttpException('Use Reopen to reopen this deal', 400);
    }

    if (!isLive(deal)) {
      throw new HttpException('This deal is closed', 409);
    }

    if (dto.to === SalesStage.LOST && !dto.lostReason) {
      throw new HttpException('A lost deal needs a reason', 400);
    }

    const data: Prisma.SalesDealUncheckedUpdateManyInput = {};
    if (isNewBusiness && dto.to !== SalesStage.LOST) {
      const rank = (stage: SalesStage) => STAGE_ORDER.indexOf(stage);
      data.furthestStage =
        rank(dto.to as SalesStage) > rank(deal.furthestStage)
          ? (dto.to as SalesStage)
          : deal.furthestStage;
    }

    if (dto.to === SalesStage.LOST) {
      data.lostReason = dto.lostReason;
      data.lostNote = dto.lostNote;
    }

    // Only the first move to MEETING is worth its points: an earlier STAGE
    // activity to MEETING is the record that they were added
    if (
      dto.to === SalesStage.MEETING &&
      !(
        await this._salesRepository.activitiesWith(
          orgId,
          id,
          { key: 'to', value: SalesStage.MEETING },
          ['STAGE']
        )
      ).length
    ) {
      const now = new Date();
      data.engagement = engagementAfter(
        deal.engagement,
        deal.engagementAt,
        ENGAGEMENT_POINTS.MEETING,
        now
      );
      data.engagementAt = now;
    }

    const moved = await this._salesRepository.moveDeal(
      orgId,
      id,
      field,
      dto.from,
      dto.to,
      data
    );
    if (!moved) {
      throw new HttpException('This deal was moved by someone else', 409);
    }

    await this._salesRepository.addActivity(orgId, {
      dealId: id,
      kind:
        dto.to === SalesStage.WON
          ? 'WON'
          : dto.to === SalesStage.LOST
          ? 'LOST'
          : 'STAGE',
      body: dto.to === SalesStage.LOST ? dto.lostNote : undefined,
      meta: {
        from: dto.from,
        to: dto.to,
        ...(dto.to === SalesStage.LOST ? { reason: dto.lostReason } : {}),
      },
      byId: userId,
    });

    // A closed deal gets no more e-mails: its sequence stops with what was
    // waiting on it
    if (CLOSED_STAGES.includes(dto.to)) {
      const enrollments = await this._outreachRepository.listEnrollments(
        orgId,
        { status: 'ACTIVE', dealId: id }
      );
      for (const enrollment of enrollments) {
        await this._outreachRepository.stopEnrollment(
          orgId,
          enrollment.id,
          DEAL_CLOSED
        );
      }
    }

    return { id };
  }

  // ---- Plans ----

  async plans(orgId: string, now = new Date()): Promise<PlanView[]> {
    const rows = await this._salesRepository.listPlans(orgId);

    return Promise.all(rows.map((row) => this._planView(orgId, row, now)));
  }

  async plan(orgId: string, id: string, now = new Date()) {
    const row = await this._salesRepository.getPlan(orgId, id);
    if (!row) {
      throw new HttpException('Plan not found', 404);
    }

    return this._planView(orgId, row, now);
  }

  async createPlan(
    orgId: string,
    userId: string,
    dto: SalesPlanDto
  ): Promise<PlanView> {
    const row = await this._salesRepository.createPlan(orgId, {
      ...this._planData(dto),
      createdById: userId,
    });

    return this._planView(orgId, row, new Date());
  }

  async updatePlan(
    orgId: string,
    id: string,
    dto: SalesPlanDto
  ): Promise<PlanView> {
    if (
      !(await this._salesRepository.updatePlan(orgId, id, this._planData(dto)))
    ) {
      throw new HttpException('Plan not found', 404);
    }

    return this.plan(orgId, id);
  }

  // Deals keep their planId, they read "Deleted plan"
  async deletePlan(orgId: string, id: string) {
    if (!(await this._salesRepository.softDeletePlan(orgId, id))) {
      throw new HttpException('Plan not found', 404);
    }

    return { deleted: true };
  }

  // ---- Win-back ----

  // The LOST deal is only read: the win-back is a separate deal that points at it.
  // A deal that fails is logged and left for the next run; the others go on
  async sweepWinBack(
    now = new Date()
  ): Promise<{ created: number; failed: number }> {
    // The sweep crosses organizations, each one is read once per run
    const settings = new Map<string, ReturnType<ProspectService['settings']>>();
    let created = 0;
    let failed = 0;
    let after: { stageChangedAt: Date; id: string } | undefined;

    while (true) {
      const batch = await this._salesRepository.lostDealsForWinBack(
        now,
        WIN_BACK_BATCH,
        after
      );

      for (const deal of batch) {
        try {
          if (!settings.has(deal.organizationId)) {
            settings.set(
              deal.organizationId,
              this._prospectService.settings(deal.organizationId)
            );
          }

          const days = (
            (await settings.get(deal.organizationId)!).winBackDays as Record<
              string,
              number | null | undefined
            >
          )[deal.lostReason];
          if (
            days == null ||
            dayjs(deal.stageChangedAt).add(days, 'day').isAfter(now)
          ) {
            continue;
          }

          if (await this._createWinBack(deal, now)) {
            created++;
          }
        } catch (err) {
          failed++;
          console.error(`Win-back of deal ${deal.id} failed:`, err);
        }
      }

      if (batch.length < WIN_BACK_BATCH) {
        return { created, failed };
      }

      const last = batch[batch.length - 1];
      after = { stageChangedAt: last.stageChangedAt, id: last.id };
    }
  }

  // A churned customer: a WON deal goes to win-back by hand
  async addToWinBack(orgId: string, userId: string, id: string) {
    const deal = await this._salesRepository.getDeal(orgId, id);
    if (!deal) {
      throw new HttpException('Deal not found', 404);
    }

    if (deal.stage !== SalesStage.WON) {
      throw new HttpException('Only a won deal can be added to win-back', 409);
    }

    const created = await this._createWinBack(deal, new Date(), userId);
    if (!created) {
      throw new HttpException('This deal is already in win-back', 409);
    }

    return this.deal(orgId, created);
  }

  async reopen(orgId: string, userId: string, id: string) {
    const winBack = await this._salesRepository.getDeal(orgId, id);
    if (!winBack) {
      throw new HttpException('Deal not found', 404);
    }

    if (winBack.pipeline !== SalesPipeline.WIN_BACK) {
      throw new HttpException('This deal is not in win-back', 400);
    }

    if (!isLive(winBack)) {
      throw new HttpException('This deal is closed', 409);
    }

    const from = winBack.winBackStage!;
    const moved = await this._salesRepository.moveDeal(
      orgId,
      id,
      'winBackStage',
      from,
      SalesWinBackStage.REOPENED,
      {}
    );
    if (!moved) {
      throw new HttpException('This deal was moved by someone else', 409);
    }

    const { id: created } = await this._salesRepository.createDeal(orgId, {
      companyId: winBack.companyId,
      contactId: winBack.contactId,
      ownerId: winBack.ownerId,
      planId: winBack.planId,
      valueCents: winBack.valueCents,
      currency: winBack.currency,
      pipeline: SalesPipeline.NEW_BUSINESS,
      stage: SalesStage.NEW,
      reopenedFromId: id,
    });

    await Promise.all([
      this._salesRepository.addActivity(orgId, {
        dealId: id,
        kind: 'STAGE',
        meta: { from, to: SalesWinBackStage.REOPENED },
        byId: userId,
      }),
      this._salesRepository.addActivity(orgId, {
        dealId: created,
        kind: 'REOPENED',
        meta: { winBackId: id },
        byId: userId,
      }),
    ]);

    return this.deal(orgId, created);
  }

  // false when another run already made the win-back deal of this one
  private async _createWinBack(
    deal: {
      id: string;
      organizationId: string;
      companyId: string;
      contactId: string | null;
      ownerId: string;
      planId: string | null;
      valueCents: number | null;
      currency: string;
    },
    now: Date,
    byId?: string
  ) {
    let created: { id: string };
    try {
      created = await this._salesRepository.createDeal(deal.organizationId, {
        companyId: deal.companyId,
        contactId: deal.contactId,
        ownerId: deal.ownerId,
        planId: deal.planId,
        valueCents: deal.valueCents,
        currency: deal.currency,
        pipeline: SalesPipeline.WIN_BACK,
        winBackStage: SalesWinBackStage.ELIGIBLE,
        winBackOfId: deal.id,
        stageChangedAt: now,
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        return null;
      }
      throw err;
    }

    await Promise.all([
      this._salesRepository.addActivity(deal.organizationId, {
        dealId: deal.id,
        kind: 'WIN_BACK',
        meta: { winBackId: created.id },
        byId,
      }),
      this._salesRepository.addActivity(deal.organizationId, {
        dealId: created.id,
        kind: 'WIN_BACK',
        meta: { winBackOfId: deal.id },
        byId,
      }),
    ]);

    return created.id;
  }

  async addNote(orgId: string, userId: string, id: string, dto: SalesNoteDto) {
    if (!(await this._salesRepository.getDeal(orgId, id))) {
      throw new HttpException('Deal not found', 404);
    }

    await this._salesRepository.addActivity(orgId, {
      dealId: id,
      kind: 'NOTE',
      body: dto.body,
      byId: userId,
    });

    return { id };
  }

  async createManual(orgId: string, userId: string, dto: SalesManualDto) {
    const plan = dto.planId
      ? await this._salesRepository.getPlan(orgId, dto.planId)
      : null;
    if (dto.planId && !plan) {
      throw new HttpException('Plan not found', 404);
    }

    const input = dto.company;
    const cnpj = input.cnpj ? CnpjLookupProvider.normalize(input.cnpj) : null;
    if (input.cnpj && !cnpj) {
      throw new HttpException('This CNPJ is not valid.', 400);
    }

    const phoneKey = this._prospectService.normalizeKey('PHONE', input.phone);
    const domainKey = this._prospectService.normalizeKey(
      'DOMAIN',
      input.website
    );
    const contactEmail = dto.contact?.email;
    const emailKey = this._prospectService.normalizeKey('EMAIL', contactEmail);
    const contactPhoneKey = this._prospectService.normalizeKey(
      'PHONE',
      dto.contact?.phone
    );
    if (
      (contactEmail && !emailKey) ||
      (dto.contact?.phone && !contactPhoneKey) ||
      (input.phone && !phoneKey)
    ) {
      throw new HttpException('This e-mail or phone is not valid.', 400);
    }

    const keys = {
      cnpj: cnpj || undefined,
      phoneKey: phoneKey ?? undefined,
      domainKey: domainKey ?? undefined,
    };
    let company = await this._salesRepository.findCompany(orgId, keys);
    let signals = company
      ? this._signals(company)
      : ({} as unknown as CompanySignals);
    if (!company) {
      const enriched = await this._prospectService.enrichCompanyData({
        sourceRef: '',
        name: input.name,
        address: '',
        city: input.city || '',
        lat: null,
        lng: null,
        phone: input.phone,
        website: input.website,
        categories: [],
        cnpj: cnpj || undefined,
        email: contactEmail,
        extra: {},
      });
      const found = enriched.company;
      // the homepage may name the CNPJ of a company Sales already has
      const enrichedKeys = { ...keys, cnpj: enriched.cnpj || keys.cnpj };
      const cnpjHolder =
        enriched.cnpj && enriched.cnpj !== keys.cnpj
          ? await this._salesRepository.findCompany(orgId, enrichedKeys)
          : null;
      try {
        company =
          cnpjHolder ||
          (await this._salesRepository.createCompany(orgId, {
            name: input.name,
            legalName: found.legalName,
            cnpj: enriched.cnpj,
            address: found.address || null,
            city: input.city,
            phone: input.phone,
            phoneKey,
            website: input.website,
            domainKey,
            categories: [],
            cnae: found.cnae,
            openedAt: found.openedAt ? new Date(found.openedAt) : undefined,
            signals: enriched.signals as unknown as Prisma.InputJsonValue,
            source: dto.source,
            legalBasis: dto.legalBasis,
          }));
      } catch (err: any) {
        // someone added the same company a moment ago
        company = await this._salesRepository.findCompany(orgId, enrichedKeys);
        if (!company && err?.code === 'P2002') {
          throw new HttpException('This company is already in Sales', 409);
        }
        if (!company) {
          throw err;
        }
      }
      signals = this._signals(company);
    }

    const known = (await this._salesRepository.getCompany(orgId, company.id))!;
    const contact = dto.contact;
    const contactId = contact
      ? await this._contactFor(orgId, company.id, known.contacts, {
          ...contact,
          emailKey,
          phoneKey: contactPhoneKey,
          source: dto.source,
          legalBasis: dto.legalBasis,
        })
      : null;

    const fit = await this._fit(
      orgId,
      { ...company, signals: signals as unknown as Prisma.JsonValue },
      plan,
      emailKey
    );
    const deal = await this._salesRepository.createDeal(orgId, {
      companyId: company.id,
      contactId,
      planId: plan?.id ?? null,
      pipeline: 'NEW_BUSINESS',
      stage: 'NEW',
      ownerId: userId,
      valueCents: dto.valueCents,
      fitScore: fit.score,
      fitParts: this._stored(fit) as unknown as Prisma.InputJsonValue,
    });
    await this._salesRepository.addActivity(orgId, {
      dealId: deal.id,
      kind: 'CREATED',
      byId: userId,
    });

    return { id: deal.id };
  }

  // ---- Refreshing ----

  async refreshCompany(orgId: string, userId: string, id: string) {
    const known = await this._salesRepository.getCompany(orgId, id);
    if (!known) {
      throw new HttpException('Company not found', 404);
    }

    const email = known.contacts.find((contact) => contact.email)?.email;
    const enriched = await this._prospectService.enrichCompanyData({
      sourceRef: known.sourceRef || '',
      name: known.name,
      address: known.address || '',
      city: known.city || '',
      lat: known.lat,
      lng: known.lng,
      phone: known.phone ?? undefined,
      website: known.website ?? undefined,
      rating: known.rating ?? undefined,
      reviewsCount: known.reviewsCount ?? undefined,
      categories: known.categories,
      cnpj: known.cnpj ?? undefined,
      openedAt: known.openedAt?.toISOString(),
      email,
      extra: {},
    });

    const data: Prisma.SalesCompanyUncheckedUpdateManyInput = {
      signals: enriched.signals as unknown as Prisma.InputJsonValue,
    };
    const owner = enriched.cnpj
      ? await this._salesRepository.findCompany(orgId, { cnpj: enriched.cnpj })
      : null;
    if (enriched.cnpj && (!owner || owner.id === id)) {
      data.cnpj = enriched.cnpj;
    }
    if (!known.legalName && enriched.company.legalName) {
      data.legalName = enriched.company.legalName;
    }
    if (!known.cnae && enriched.company.cnae) {
      data.cnae = enriched.company.cnae;
    }
    if (!known.openedAt && enriched.company.openedAt) {
      data.openedAt = new Date(enriched.company.openedAt);
    }
    await this._salesRepository.updateCompany(orgId, id, data);

    const company = {
      ...known,
      signals: enriched.signals as unknown as Prisma.JsonValue,
    };
    const customer = known.deals.some((deal) => deal.stage === 'WON');
    for (const deal of known.deals.filter(isLive)) {
      const plan = deal.planId
        ? await this._salesRepository.getPlan(orgId, deal.planId)
        : null;
      const contact = known.contacts.find((item) => item.id === deal.contactId);
      const fit = await this._fit(
        orgId,
        company,
        plan,
        contact?.emailKey ?? null,
        customer
      );
      await this._salesRepository.updateDeal(orgId, deal.id, {
        fitScore: fit.score,
        fitParts: this._stored(fit) as unknown as Prisma.InputJsonValue,
      });
      await this._salesRepository.addActivity(orgId, {
        dealId: deal.id,
        kind: 'REFRESHED',
        byId: userId,
      });
    }

    return { id };
  }

  async setCnpj(orgId: string, id: string, cnpj: string) {
    const normalized = CnpjLookupProvider.normalize(cnpj);
    if (!normalized) {
      throw new HttpException('This CNPJ is not valid.', 400);
    }

    if (!(await this._salesRepository.getCompany(orgId, id))) {
      throw new HttpException('Company not found', 404);
    }

    const owner = await this._salesRepository.findCompany(orgId, {
      cnpj: normalized,
    });
    if (owner && owner.id !== id) {
      throw new HttpException('Another company has this CNPJ', 409);
    }

    await this._salesRepository.updateCompany(orgId, id, {
      cnpj: normalized,
    });

    return { id, cnpj: normalized };
  }

  // ---- Deleting (LGPD): soft-delete, then opt the values out ----

  async deleteCompany(orgId: string, userId: string, id: string) {
    const company = await this._salesRepository.getCompany(orgId, id);
    if (!company) {
      throw new HttpException('Company not found', 404);
    }

    await this._salesRepository.softDeleteCompany(orgId, id);
    for (const deal of company.deals) {
      await this._salesRepository.updateDeal(orgId, deal.id, {
        deletedAt: new Date(),
      });
    }
    for (const contact of company.contacts) {
      await this._salesRepository.softDeleteContact(orgId, contact.id);
      await this.optOutKeys(orgId, userId, {
        EMAIL: contact.emailKey,
        PHONE: contact.phoneKey,
      });
    }

    await this.optOutKeys(orgId, userId, {
      PHONE: company.phoneKey,
      DOMAIN: company.domainKey,
    });
    await this._prospectService.scrubCandidates(orgId, {
      companyId: id,
      placeId: company.placeId,
      PHONE: [
        company.phoneKey,
        ...company.contacts.map((contact) => contact.phoneKey),
      ],
      EMAIL: company.contacts.map((contact) => contact.emailKey),
    });
  }

  async deleteContact(orgId: string, userId: string, id: string) {
    const contact = await this._salesRepository.getContact(orgId, id);
    if (!contact) {
      throw new HttpException('Contact not found', 404);
    }

    await this._salesRepository.softDeleteContact(orgId, id);
    await this._salesRepository.clearDealContact(orgId, id);
    await this.optOutKeys(orgId, userId, {
      EMAIL: contact.emailKey,
      PHONE: contact.phoneKey,
    });
    await this._prospectService.scrubCandidates(orgId, {
      PHONE: [contact.phoneKey],
      EMAIL: [contact.emailKey],
    });
  }

  // ---- Opt-out list ----

  async suppression(orgId: string) {
    const [rows, members] = await Promise.all([
      this._salesRepository.listSuppression(orgId),
      this._salesRepository.members(orgId),
    ]);

    return rows.map((row) => {
      const by = members.find((member) => member.id === row.byId);
      return {
        id: row.id,
        kind: row.kind,
        valueHint: row.valueHint,
        reason: row.reason,
        by: by ? { name: by.name } : null,
        at: row.at.toISOString(),
      };
    });
  }

  // Never deletes: a value already on the list is skipped quietly
  async addSuppression(
    orgId: string,
    userId: string,
    dto: SalesSuppressionDto
  ) {
    const key = this._prospectService.normalizeKey(dto.kind, dto.value);
    if (!key) {
      throw new HttpException('This value is not valid.', 400);
    }

    await this._salesRepository.addSuppression(orgId, {
      kind: dto.kind,
      valueHash: this._prospectService.hashKey(dto.kind, key),
      valueHint: this._prospectService.hintFor(dto.kind, key),
      reason: dto.reason,
      byId: userId,
    });
  }

  // ---- CSV import ----

  async previewImport(orgId: string, dto: SalesImportDto) {
    const rows = await this._classify(orgId, dto.rows);
    const counts = { new: 0, existing: 0, suppressed: 0, invalid: 0 };
    for (const row of rows) {
      counts[row.status]++;
    }

    return {
      rows: rows.map(({ index, status, reason }) => ({
        index,
        status,
        ...(reason ? { reason } : {}),
      })),
      counts,
    };
  }

  // The rows land in a review list; a person still accepts each one
  async import(orgId: string, userId: string, dto: SalesImportDto) {
    if (!dto.legalBasis?.trim()) {
      throw new HttpException('The legal basis is required.', 400);
    }

    const plan = dto.planId
      ? await this._salesRepository.getPlan(orgId, dto.planId)
      : null;
    if (dto.planId && !plan) {
      throw new HttpException('Plan not found', 404);
    }

    const legalBasis = dto.legalBasis.trim();
    const classified = await this._classify(orgId, dto.rows);
    const candidates: Parameters<ProspectService['saveImport']>[2]['rows'] = [];
    let contactsAdded = 0;
    for (const row of classified) {
      const input = dto.rows[row.index];
      if (row.status === 'new') {
        const signals = this._prospectService.signalsFor(
          {
            sourceRef: row.sourceRef,
            name: row.name,
            address: '',
            city: '',
            lat: null,
            lng: null,
            phone: input.phone,
            categories: [],
            extra: {},
            email: input.email,
          },
          input.website,
          null
        );
        const raw: EnrichedCandidate & {
          contactName?: string;
          signals: CompanySignals;
        } = {
          sourceRef: row.sourceRef,
          name: row.name,
          address: '',
          city: input.city || '',
          lat: null,
          lng: null,
          phone: input.phone || undefined,
          website: input.website || undefined,
          email: input.email || undefined,
          cnpj: row.cnpj || undefined,
          contactName: input.contactName || undefined,
          categories: [],
          extra: input.role ? { role: input.role } : {},
          signals,
        };
        candidates.push({
          sourceRef: row.sourceRef,
          raw,
          fit: this._prospectService.fitFor(raw, plan, {
            customer: false,
            suppressed: false,
          }),
        });
      }

      if (row.status === 'existing' && row.company) {
        const known = (await this._salesRepository.getCompany(
          orgId,
          row.company.id
        ))!;
        const contactId = await this._contactFor(
          orgId,
          known.id,
          known.contacts,
          {
            name: input.contactName,
            role: input.role,
            email: input.email,
            phone: input.phone,
            emailKey: row.emailKey,
            phoneKey: row.phoneKey,
            source: dto.source,
            legalBasis,
          }
        );
        if (contactId && !known.contacts.some(({ id }) => id === contactId)) {
          contactsAdded++;
        }
      }
    }

    const searchId = await this._prospectService.saveImport(orgId, userId, {
      planId: plan?.id,
      query: {
        text: dto.origin,
        origin: dto.origin,
        legalBasis,
        limit: dto.rows.length,
      },
      rows: candidates,
    });

    return {
      searchId,
      added: candidates.length,
      contactsAdded,
      suppressed: classified.filter(({ status }) => status === 'suppressed')
        .length,
      invalid: classified.filter(({ status }) => status === 'invalid').length,
    };
  }

  // ---- Private ----

  // The keys of this kind that are on the opt-out list
  private async _listed(
    orgId: string,
    kind: SalesSuppressionKind,
    keys: (string | null)[]
  ) {
    const unique = [...new Set(keys.filter((key): key is string => !!key))];
    const hashes = new Map(
      unique.map((key) => [this._prospectService.hashKey(kind, key), key])
    );
    const found = unique.length
      ? await this._salesRepository.suppressed(orgId, kind, [...hashes.keys()])
      : [];

    return new Set(found.map((hash) => hashes.get(hash)!));
  }

  // What each CSV row is, with no writes and no network call. Invalid wins
  // over suppressed, which wins over a repeat or a match in Sales
  private async _classify(orgId: string, rows: SalesImportDto['rows']) {
    const prospect = this._prospectService;
    const keyed = rows.map((row, index) => {
      const name = (row.company || '').trim();
      const cnpj = row.cnpj ? CnpjLookupProvider.normalize(row.cnpj) : null;
      const emailKey = prospect.normalizeKey('EMAIL', row.email);
      const phoneKey = prospect.normalizeKey('PHONE', row.phone);
      const domainKey = prospect.normalizeKey('DOMAIN', row.website);
      const sourceRef = `csv:${createHash('sha256')
        .update(`${name.toLowerCase()}|${domainKey ?? ''}|${phoneKey ?? ''}`)
        .digest('hex')}`;
      const invalid = !name
        ? 'No company name'
        : row.cnpj && !cnpj
        ? 'This CNPJ is not valid'
        : row.email && !emailKey
        ? 'This e-mail is not valid'
        : null;

      return {
        index,
        name,
        cnpj,
        emailKey,
        phoneKey,
        domainKey,
        sourceRef,
        invalid,
      };
    });

    // one lookup per kind for the whole file, then every row in memory
    const valid = keyed.filter(({ invalid }) => !invalid);
    const listed = {
      EMAIL: await this._listed(
        orgId,
        'EMAIL',
        valid.map((r) => r.emailKey)
      ),
      PHONE: await this._listed(
        orgId,
        'PHONE',
        valid.map((r) => r.phoneKey)
      ),
      DOMAIN: await this._listed(
        orgId,
        'DOMAIN',
        valid.map((r) => r.domainKey)
      ),
    };
    const companies = await this._salesRepository.findCompanies(orgId, {
      cnpjs: valid.map((r) => r.cnpj),
      phoneKeys: valid.map((r) => r.phoneKey),
      domainKeys: valid.map((r) => r.domainKey),
    });
    // the strongest key wins, as in findCompany
    const matchOf = (row: (typeof keyed)[number]) =>
      companies.find((c) => row.cnpj && c.cnpj === row.cnpj) ??
      companies.find((c) => row.phoneKey && c.phoneKey === row.phoneKey) ??
      companies.find((c) => row.domainKey && c.domainKey === row.domainKey);

    const seen = new Set<string>();
    const out: {
      index: number;
      status: 'new' | 'existing' | 'suppressed' | 'invalid';
      reason?: string;
      name: string;
      cnpj: string | null;
      emailKey: string | null;
      phoneKey: string | null;
      sourceRef: string;
      company?: SalesCompany;
    }[] = [];

    for (const row of keyed) {
      const { invalid, domainKey, ...base } = row;
      if (invalid) {
        out.push({ ...base, status: 'invalid', reason: invalid });
      } else if (
        (row.emailKey && listed.EMAIL.has(row.emailKey)) ||
        (row.phoneKey && listed.PHONE.has(row.phoneKey)) ||
        (domainKey && listed.DOMAIN.has(domainKey))
      ) {
        out.push({
          ...base,
          status: 'suppressed',
          reason: 'On the opt-out list',
        });
      } else if (seen.has(row.sourceRef)) {
        out.push({ ...base, status: 'existing', reason: 'duplicate in file' });
      } else {
        seen.add(row.sourceRef);
        const company = matchOf(row);
        out.push(
          company
            ? { ...base, status: 'existing', company }
            : { ...base, status: 'new' }
        );
      }
    }

    return out;
  }

  // The hash and a masked hint go on the list, never the value itself. Also
  // the privacy erasure's opt-out
  async optOutKeys(
    orgId: string,
    userId: string,
    keys: Partial<Record<SalesSuppressionKind, string | null>>
  ) {
    for (const kind of Object.keys(keys) as SalesSuppressionKind[]) {
      const key = keys[kind];
      if (key) {
        await this._salesRepository.addSuppression(orgId, {
          kind,
          valueHash: this._prospectService.hashKey(kind, key),
          valueHint: this._prospectService.hintFor(kind, key),
          reason: DELETED_ON_REQUEST,
          byId: userId,
        });
      }
    }
  }

  // The contact of a manual add: one the company already has, or a new one.
  // An opted-out e-mail or phone is left out of it
  private async _contactFor(
    orgId: string,
    companyId: string,
    contacts: {
      id: string;
      emailKey: string | null;
      phoneKey: string | null;
    }[],
    input: {
      name?: string;
      role?: string;
      email?: string;
      phone?: string;
      emailKey: string | null;
      phoneKey: string | null;
      source: string;
      legalBasis: string;
    }
  ) {
    const emailKey = (await this._prospectService.suppressed(orgId, {
      EMAIL: input.emailKey,
      PHONE: null,
      DOMAIN: null,
    }))
      ? null
      : input.emailKey;
    const phoneKey = (await this._prospectService.suppressed(orgId, {
      EMAIL: null,
      PHONE: input.phoneKey,
      DOMAIN: null,
    }))
      ? null
      : input.phoneKey;

    const existing = contacts.find(
      (contact) =>
        (emailKey && contact.emailKey === emailKey) ||
        (phoneKey && contact.phoneKey === phoneKey)
    );
    if (existing) {
      return existing.id;
    }

    if (!input.name && !input.role && !emailKey && !phoneKey) {
      return null;
    }

    return (
      await this._salesRepository.createContact(orgId, {
        companyId,
        name: input.name,
        role: input.role,
        email: emailKey ? input.email : null,
        emailKey,
        phone: phoneKey ? input.phone : null,
        phoneKey,
        source: input.source,
        legalBasis: input.legalBasis,
      })
    ).id;
  }

  private _planData(dto: SalesPlanDto) {
    return {
      name: dto.name,
      preset: dto.preset ?? null,
      goalCents: dto.goalCents ?? null,
      ticketCents: dto.ticketCents ?? null,
      currency: dto.currency,
      period: dto.period,
      cycleDays: dto.cycleDays ?? null,
      rates: { ...dto.rates },
      icp: { ...dto.icp },
      markdown: dto.markdown,
    };
  }

  // Deals of the plan created since the start (UTC) of the month or quarter
  private async _planView(
    orgId: string,
    row: NonNullable<Awaited<ReturnType<SalesRepository['getPlan']>>>,
    now: Date
  ): Promise<PlanView> {
    const month = now.getUTCMonth();
    const since = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        row.period === 'QUARTER' ? month - (month % 3) : month,
        1
      )
    );
    const groups = await this._salesRepository.planCounts(orgId, row.id, since);
    const reached = (stage: SalesStage) =>
      groups
        .filter(
          (group) =>
            STAGE_ORDER.indexOf(group.furthestStage) >=
            STAGE_ORDER.indexOf(stage)
        )
        .reduce((sum, group) => sum + group._count, 0);

    return {
      id: row.id,
      name: row.name,
      preset: row.preset,
      goalCents: row.goalCents,
      ticketCents: row.ticketCents,
      currency: row.currency,
      period: row.period as PlanView['period'],
      cycleDays: row.cycleDays,
      rates: row.rates as PlanView['rates'],
      icp: row.icp as unknown as PlanView['icp'],
      markdown: row.markdown,
      updatedAt: row.updatedAt.toISOString(),
      actual: {
        contacts: groups.reduce((sum, group) => sum + group._count, 0),
        replies: reached('REPLIED'),
        meetings: reached('MEETING'),
        proposals: reached('PROPOSAL'),
        won: groups
          .filter((group) => group.stage === 'WON')
          .reduce((sum, group) => sum + group._count, 0),
      },
    };
  }

  private _signals(company: { signals: Prisma.JsonValue }): CompanySignals {
    return { ...NO_SIGNALS, ...((company.signals as object) || {}) };
  }

  private _stored(fit: FitResult): FitStored {
    return { parts: fit.parts, disqualified: fit.disqualified };
  }

  // Fit of a saved company against a plan
  private async _fit(
    orgId: string,
    company: Pick<
      SalesCompany,
      | 'id'
      | 'name'
      | 'sourceRef'
      | 'address'
      | 'city'
      | 'lat'
      | 'lng'
      | 'categories'
      | 'signals'
      | 'phoneKey'
      | 'domainKey'
    >,
    plan: Parameters<ProspectService['fitFor']>[1],
    emailKey: string | null,
    customer?: boolean
  ) {
    const isCustomer =
      customer ??
      (
        (await this._salesRepository.getCompany(orgId, company.id))?.deals ?? []
      ).some((deal) => deal.stage === 'WON');

    return this._prospectService.fitFor(
      {
        sourceRef: company.sourceRef || '',
        name: company.name,
        address: company.address || '',
        city: company.city || '',
        lat: company.lat,
        lng: company.lng,
        categories: company.categories,
        extra: {},
        signals: this._signals(company),
      },
      plan,
      {
        customer: isCustomer,
        suppressed: await this._prospectService.suppressed(orgId, {
          PHONE: company.phoneKey,
          EMAIL: emailKey,
          DOMAIN: company.domainKey,
        }),
      }
    );
  }

  private _view(
    row: DealRow,
    members: { id: string; name: string | null; picture: string | null }[],
    settings: Awaited<ReturnType<ProspectService['settings']>>
  ): DealView {
    const days = row.stage
      ? (settings.staleDays as Record<string, number | undefined>)[row.stage]
      : undefined;
    const stored = row.fitParts as Partial<FitStored> | null;
    const owner = members.find((member) => member.id === row.ownerId);
    const engagement = effectiveEngagement(
      row.engagement,
      row.engagementAt,
      new Date()
    );

    return {
      id: row.id,
      pipeline: row.pipeline,
      stage: row.stage,
      winBackStage: row.winBackStage,
      valueCents: row.valueCents,
      currency: row.currency,
      owner: {
        id: row.ownerId,
        name: owner?.name ?? null,
        picture: owner?.picture ?? null,
      },
      company: {
        id: row.company.id,
        name: row.company.name,
        city: row.company.city,
        signals: this._signals(row.company),
      },
      contact:
        row.contact && !row.contact.deletedAt
          ? {
              id: row.contact.id,
              name: row.contact.name,
              email: row.contact.email,
              phone: row.contact.phone,
            }
          : null,
      plan: row.plan && {
        id: row.plan.id,
        name: row.plan.deletedAt ? DELETED_PLAN : row.plan.name,
      },
      fitScore: row.fitScore,
      fitParts: {
        parts: stored?.parts ?? [],
        disqualified: stored?.disqualified ?? null,
      },
      engagement,
      nextAction: row.nextAction,
      nextActionAt: row.nextActionAt?.toISOString() ?? null,
      stageChangedAt: row.stageChangedAt.toISOString(),
      stale:
        days != null && dayjs().diff(row.stageChangedAt, 'day', true) > days,
      ready:
        row.fitScore >= settings.readyFit &&
        engagement >= settings.readyEngagement,
      lostReason: row.lostReason,
      lostNote: row.lostNote,
      winBackOf: row.winBackOfId ? { id: row.winBackOfId } : null,
      reopenedFrom: row.reopenedFromId ? { id: row.reopenedFromId } : null,
    };
  }
}
