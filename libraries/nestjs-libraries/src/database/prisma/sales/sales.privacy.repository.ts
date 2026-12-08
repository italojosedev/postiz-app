import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

// The normalized keys one person is looked up by
export type PersonKeys = {
  emailKey: string | null;
  phoneKey: string | null;
  domainKey: string | null;
  cnpj: string | null;
};

export type ErasedRows = {
  companyIds: string[];
  contactIds: string[];
  dealIds: string[];
};

// What an erasure leaves in the rows it keeps
export type ErasedValues = { name: string; reason: string };

// A row still holding something an erasure removes: the condition turns false
// once it is scrubbed, so a batch never picks the same row twice
const ACTIVITY_LEFT: Prisma.SalesActivityWhereInput = {
  OR: [{ body: { not: null } }, { meta: { not: Prisma.DbNull } }],
};
// A message in SENDING is only scrubbed, so the stale-SENDING rule still ends it
const OUTBOX_LEFT = {
  OR: [{ status: { not: 'SENDING' } }, { toEmail: { not: '' } }],
} satisfies Prisma.SalesOutboxMessageWhereInput;
// An enrollment a SENDING message still points at is stopped, not deleted
const ENROLLMENT_LEFT = {
  OR: [{ status: 'ACTIVE' }, { outbox: { none: {} } }],
} satisfies Prisma.SalesEnrollmentWhereInput;
const DEAL_LEFT: Prisma.SalesDealWhereInput = {
  OR: [
    { nextAction: { not: null } },
    { lostNote: { not: null } },
    { activities: { some: ACTIVITY_LEFT } },
    { enrollments: { some: ENROLLMENT_LEFT } },
    { outbox: { some: OUTBOX_LEFT } },
  ],
};

const SENDING_ERASED = {
  toEmail: '',
  subject: '',
  body: '',
} satisfies Prisma.SalesOutboxMessageUncheckedUpdateManyInput;

const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

@Injectable()
export class SalesPrivacyRepository {
  constructor(
    private _company: PrismaRepository<'salesCompany'>,
    private _contact: PrismaRepository<'salesContact'>,
    private _deal: PrismaRepository<'salesDeal'>,
    private _activity: PrismaRepository<'salesActivity'>,
    private _enrollment: PrismaRepository<'salesEnrollment'>,
    private _outbox: PrismaRepository<'salesOutboxMessage'>,
    private _reply: PrismaRepository<'salesReply'>,
    private _search: PrismaRepository<'prospectSearch'>,
    private _candidate: PrismaRepository<'prospectCandidate'>,
    private _erasure: PrismaRepository<'salesErasure'>,
    private _transaction: PrismaTransaction
  ) {}

  // ---- One person ----

  // Soft-deleted rows match too; erased ones hold no key anymore. A company
  // brings its contacts, and both bring their deals
  async match(orgId: string, keys: PersonKeys) {
    const companyOr: Prisma.SalesCompanyWhereInput[] = [];
    if (keys.cnpj) companyOr.push({ cnpj: keys.cnpj });
    if (keys.phoneKey) companyOr.push({ phoneKey: keys.phoneKey });
    if (keys.domainKey) companyOr.push({ domainKey: keys.domainKey });
    const companies = companyOr.length
      ? await this._company.model.salesCompany.findMany({
          where: { organizationId: orgId, erasedAt: null, OR: companyOr },
          select: { id: true, placeId: true, phoneKey: true, domainKey: true },
        })
      : [];

    const contactOr: Prisma.SalesContactWhereInput[] = [];
    if (keys.emailKey) contactOr.push({ emailKey: keys.emailKey });
    if (keys.phoneKey) contactOr.push({ phoneKey: keys.phoneKey });
    if (keys.domainKey) {
      contactOr.push({ emailKey: { endsWith: `@${keys.domainKey}` } });
    }
    if (companies.length) {
      contactOr.push({ companyId: { in: ids(companies) } });
    }
    const contacts = contactOr.length
      ? await this._contact.model.salesContact.findMany({
          where: { organizationId: orgId, erasedAt: null, OR: contactOr },
          select: { id: true, emailKey: true, phoneKey: true },
        })
      : [];

    const deals = await this._deal.model.salesDeal.findMany({
      where: {
        organizationId: orgId,
        OR: [
          { companyId: { in: ids(companies) } },
          { contactId: { in: ids(contacts) } },
        ],
      },
      select: { id: true },
    });

    return { companies, contacts, dealIds: ids(deals) };
  }

  // The candidates, messages and replies an erasure of these rows reaches
  async relatedCounts(orgId: string, rows: ErasedRows, emails: string[]) {
    const [candidates, messages, replies] = await Promise.all([
      this._candidate.model.prospectCandidate.count({
        where: { organizationId: orgId, companyId: { in: rows.companyIds } },
      }),
      this._outbox.model.salesOutboxMessage.count({
        where: this._ofRows(orgId, rows),
      }),
      this._reply.model.salesReply.count({
        where: this._replies(orgId, rows, emails),
      }),
    ]);

    return { candidates, messages, replies };
  }

  // The scrub, in one transaction: replies and messages go (a SENDING one is
  // only scrubbed), the companies' candidates go, enrollments stop and go,
  // activities lose their body and meta, deals are soft-deleted, contacts and
  // companies lose their personal fields. Says how many messages, replies
  // and candidates it reached
  async eraseRows(
    orgId: string,
    rows: ErasedRows,
    emails: string[],
    erased: ErasedValues
  ) {
    const now = new Date();
    const of = this._ofRows(orgId, rows);
    const deals = { organizationId: orgId, id: { in: rows.dealIds } };
    const contacts = { organizationId: orgId, id: { in: rows.contactIds } };
    const companies = { organizationId: orgId, id: { in: rows.companyIds } };

    const [replies, deleted, scrubbed, candidates] =
      await this._transaction.model.$transaction([
        this._reply.model.salesReply.deleteMany({
          where: this._replies(orgId, rows, emails),
        }),
        this._outbox.model.salesOutboxMessage.deleteMany({
          where: { ...of, status: { not: 'SENDING' } },
        }),
        this._outbox.model.salesOutboxMessage.updateMany({
          where: { ...of, status: 'SENDING', toEmail: { not: '' } },
          data: SENDING_ERASED,
        }),
        // a candidate is search output: once its company is erased it has
        // nothing left worth keeping
        this._candidate.model.prospectCandidate.deleteMany({
          where: { organizationId: orgId, companyId: { in: rows.companyIds } },
        }),
        this._enrollment.model.salesEnrollment.updateMany({
          where: { ...of, status: 'ACTIVE' },
          data: { status: 'STOPPED', stoppedReason: erased.reason },
        }),
        this._enrollment.model.salesEnrollment.deleteMany({
          where: { ...of, outbox: { none: {} } },
        }),
        this._activity.model.salesActivity.updateMany({
          where: { ...of, AND: [ACTIVITY_LEFT] },
          data: { body: null, meta: Prisma.DbNull },
        }),
        this._deal.model.salesDeal.updateMany({
          where: deals,
          data: { nextAction: null, lostNote: null },
        }),
        this._deal.model.salesDeal.updateMany({
          where: { ...deals, deletedAt: null },
          data: { deletedAt: now },
        }),
        this._contact.model.salesContact.updateMany({
          where: contacts,
          data: {
            name: null,
            role: null,
            email: null,
            emailKey: null,
            phone: null,
            phoneKey: null,
            whatsappOptInSource: null,
            erasedAt: now,
          },
        }),
        this._contact.model.salesContact.updateMany({
          where: { ...contacts, deletedAt: null },
          data: { deletedAt: now },
        }),
        this._company.model.salesCompany.updateMany({
          where: companies,
          data: {
            name: erased.name,
            legalName: null,
            cnpj: null,
            placeId: null,
            address: null,
            lat: null,
            lng: null,
            phone: null,
            phoneKey: null,
            website: null,
            domainKey: null,
            sourceRef: null,
            signals: {},
            erasedAt: now,
          },
        }),
        this._company.model.salesCompany.updateMany({
          where: { ...companies, deletedAt: null },
          data: { deletedAt: now },
        }),
      ]);

    return {
      messages: deleted.count + scrubbed.count,
      replies: replies.count,
      candidates: candidates.count,
    };
  }

  // ---- The soft-deleted rows not erased yet ----

  async contactsLeft(orgId: string, take: number) {
    return ids(
      await this._contact.model.salesContact.findMany({
        where: {
          organizationId: orgId,
          deletedAt: { not: null },
          erasedAt: null,
        },
        select: { id: true },
        take,
      })
    );
  }

  async dealsLeft(orgId: string, take: number) {
    return ids(
      await this._deal.model.salesDeal.findMany({
        where: {
          organizationId: orgId,
          deletedAt: { not: null },
          ...DEAL_LEFT,
        },
        select: { id: true },
        take,
      })
    );
  }

  async companiesLeft(orgId: string, take: number) {
    return ids(
      await this._company.model.salesCompany.findMany({
        where: {
          organizationId: orgId,
          deletedAt: { not: null },
          erasedAt: null,
        },
        select: { id: true },
        take,
      })
    );
  }

  // ---- Everything: one model at a time, each step says how many rows ----

  async deleteReplies(orgId: string, take: number) {
    const found = ids(
      await this._reply.model.salesReply.findMany({
        where: { organizationId: orgId },
        select: { id: true },
        take,
      })
    );
    await this._reply.model.salesReply.deleteMany({
      where: { organizationId: orgId, id: { in: found } },
    });

    return found.length;
  }

  async clearOutbox(orgId: string, take: number) {
    const found = ids(
      await this._outbox.model.salesOutboxMessage.findMany({
        where: { organizationId: orgId, ...OUTBOX_LEFT },
        select: { id: true },
        take,
      })
    );
    const where = { organizationId: orgId, id: { in: found } };
    await this._transaction.model.$transaction([
      this._outbox.model.salesOutboxMessage.deleteMany({
        where: { ...where, status: { not: 'SENDING' } },
      }),
      this._outbox.model.salesOutboxMessage.updateMany({
        where: { ...where, status: 'SENDING' },
        data: SENDING_ERASED,
      }),
    ]);

    return found.length;
  }

  async clearEnrollments(orgId: string, take: number, reason: string) {
    const found = ids(
      await this._enrollment.model.salesEnrollment.findMany({
        where: { organizationId: orgId, ...ENROLLMENT_LEFT },
        select: { id: true },
        take,
      })
    );
    const where = { organizationId: orgId, id: { in: found } };
    await this._transaction.model.$transaction([
      this._enrollment.model.salesEnrollment.updateMany({
        where: { ...where, status: 'ACTIVE' },
        data: { status: 'STOPPED', stoppedReason: reason },
      }),
      this._enrollment.model.salesEnrollment.deleteMany({
        where: { ...where, outbox: { none: {} } },
      }),
    ]);

    return found.length;
  }

  async deleteActivities(orgId: string, take: number) {
    const found = ids(
      await this._activity.model.salesActivity.findMany({
        where: { organizationId: orgId },
        select: { id: true },
        take,
      })
    );
    await this._activity.model.salesActivity.deleteMany({
      where: { organizationId: orgId, id: { in: found } },
    });

    return found.length;
  }

  async deleteCandidates(orgId: string, take: number) {
    const found = ids(
      await this._candidate.model.prospectCandidate.findMany({
        where: { organizationId: orgId },
        select: { id: true },
        take,
      })
    );
    await this._candidate.model.prospectCandidate.deleteMany({
      where: { organizationId: orgId, id: { in: found } },
    });

    return found.length;
  }

  async deleteSearches(orgId: string, take: number) {
    const found = ids(
      await this._search.model.prospectSearch.findMany({
        where: { organizationId: orgId },
        select: { id: true },
        take,
      })
    );
    await this._search.model.prospectSearch.deleteMany({
      where: { organizationId: orgId, id: { in: found } },
    });

    return found.length;
  }

  // A win-back deal points at the lost deal it came from
  async clearWinBackLinks(orgId: string, take: number) {
    const found = ids(
      await this._deal.model.salesDeal.findMany({
        where: { organizationId: orgId, winBackOfId: { not: null } },
        select: { id: true },
        take,
      })
    );
    await this._deal.model.salesDeal.updateMany({
      where: { organizationId: orgId, id: { in: found } },
      data: { winBackOfId: null },
    });

    return found.length;
  }

  // A deal, contact or company that a SENDING message still points at is
  // scrubbed instead of deleted
  async clearDeals(orgId: string, take: number, erased: ErasedValues) {
    const free = {
      enrollments: { none: {} },
      outbox: { none: {} },
      activities: { none: {} },
    } satisfies Prisma.SalesDealWhereInput;
    const deletable = ids(
      await this._deal.model.salesDeal.findMany({
        where: { organizationId: orgId, ...free },
        select: { id: true },
        take,
      })
    );
    if (deletable.length) {
      await this._deal.model.salesDeal.deleteMany({
        where: { organizationId: orgId, id: { in: deletable }, ...free },
      });
      return deletable.length;
    }

    return this._scrubKept(
      orgId,
      ids(
        await this._deal.model.salesDeal.findMany({
          where: {
            organizationId: orgId,
            NOT: free,
            OR: [
              { deletedAt: null },
              { nextAction: { not: null } },
              { lostNote: { not: null } },
            ],
          },
          select: { id: true },
          take,
        })
      ),
      'dealIds',
      erased
    );
  }

  async clearContacts(orgId: string, take: number, erased: ErasedValues) {
    const free = {
      deals: { none: {} },
      enrollments: { none: {} },
      outbox: { none: {} },
      activities: { none: {} },
    } satisfies Prisma.SalesContactWhereInput;
    const deletable = ids(
      await this._contact.model.salesContact.findMany({
        where: { organizationId: orgId, ...free },
        select: { id: true },
        take,
      })
    );
    if (deletable.length) {
      await this._contact.model.salesContact.deleteMany({
        where: { organizationId: orgId, id: { in: deletable }, ...free },
      });
      return deletable.length;
    }

    return this._scrubKept(
      orgId,
      ids(
        await this._contact.model.salesContact.findMany({
          where: { organizationId: orgId, erasedAt: null },
          select: { id: true },
          take,
        })
      ),
      'contactIds',
      erased
    );
  }

  async clearCompanies(orgId: string, take: number, erased: ErasedValues) {
    const free = {
      contacts: { none: {} },
      deals: { none: {} },
    } satisfies Prisma.SalesCompanyWhereInput;
    const deletable = ids(
      await this._company.model.salesCompany.findMany({
        where: { organizationId: orgId, ...free },
        select: { id: true },
        take,
      })
    );
    if (deletable.length) {
      await this._company.model.salesCompany.deleteMany({
        where: { organizationId: orgId, id: { in: deletable }, ...free },
      });
      return deletable.length;
    }

    return this._scrubKept(
      orgId,
      ids(
        await this._company.model.salesCompany.findMany({
          where: { organizationId: orgId, erasedAt: null },
          select: { id: true },
          take,
        })
      ),
      'companyIds',
      erased
    );
  }

  private async _scrubKept(
    orgId: string,
    found: string[],
    key: keyof ErasedRows,
    erased: ErasedValues
  ) {
    if (found.length) {
      await this.eraseRows(
        orgId,
        { companyIds: [], contactIds: [], dealIds: [], [key]: found },
        [],
        erased
      );
    }

    return found.length;
  }

  // ---- The erasures ----

  runningErasure(orgId: string) {
    return this._erasure.model.salesErasure.findFirst({
      where: { organizationId: orgId, status: 'RUNNING' },
      select: { id: true },
    });
  }

  createErasure(
    orgId: string,
    data: Omit<Prisma.SalesErasureUncheckedCreateInput, 'organizationId'>
  ) {
    return this._erasure.model.salesErasure.create({
      data: { ...data, organizationId: orgId },
      select: { id: true },
    });
  }

  getErasure(id: string) {
    return this._erasure.model.salesErasure.findUnique({ where: { id } });
  }

  // Only a RUNNING erasure: a finished one keeps its result
  async updateRunning(
    id: string,
    data: Prisma.SalesErasureUncheckedUpdateManyInput
  ) {
    const { count } = await this._erasure.model.salesErasure.updateMany({
      where: { id, status: 'RUNNING' },
      data,
    });

    return count === 1;
  }

  listErasures(orgId: string, take: number) {
    return this._erasure.model.salesErasure.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  // Messages, enrollments and activities of these contacts and deals
  private _ofRows(orgId: string, rows: ErasedRows) {
    return {
      organizationId: orgId,
      OR: [
        { contactId: { in: rows.contactIds } },
        { dealId: { in: rows.dealIds } },
      ],
    };
  }

  // Replies of these contacts and deals, and the ones from these e-mails
  // that matched no deal
  private _replies(
    orgId: string,
    rows: ErasedRows,
    emails: string[]
  ): Prisma.SalesReplyWhereInput {
    return {
      organizationId: orgId,
      OR: [
        { contactId: { in: rows.contactIds } },
        { dealId: { in: rows.dealIds } },
        ...emails.map((email) => ({
          fromEmail: { equals: email, mode: 'insensitive' as const },
        })),
      ],
    };
  }
}
