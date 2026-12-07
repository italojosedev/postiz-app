import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import {
  Prisma,
  SalesEnrollmentStatus,
  SalesOutboxStatus,
} from '@prisma/client';

// Everything but the credentials: only getMailboxSecret reads those
const MAILBOX_VIEW = {
  id: true,
  organizationId: true,
  channel: true,
  address: true,
  fromName: true,
  dailyCap: true,
  timezone: true,
  status: true,
  statusReason: true,
  dns: true,
  dkimSelector: true,
  lastUid: true,
  lastPolledAt: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.SalesMailboxSelect;

export type MailboxCreate = Omit<
  Prisma.SalesMailboxUncheckedCreateInput,
  'id' | 'organizationId' | 'createdById'
>;
export type MailboxUpdate = Prisma.SalesMailboxUncheckedUpdateInput;

export type SequenceStepInput = Omit<
  Prisma.SalesSequenceStepUncheckedCreateInput,
  'id' | 'sequenceId'
>;

export type OutboxCreate = Omit<
  Prisma.SalesOutboxMessageUncheckedCreateInput,
  'id' | 'organizationId'
>;
export type OutboxData = Prisma.SalesOutboxMessageUncheckedUpdateManyInput;

@Injectable()
export class SalesOutreachRepository {
  constructor(
    private _mailbox: PrismaRepository<'salesMailbox'>,
    private _sequence: PrismaRepository<'salesSequence'>,
    private _step: PrismaRepository<'salesSequenceStep'>,
    private _enrollment: PrismaRepository<'salesEnrollment'>,
    private _outbox: PrismaRepository<'salesOutboxMessage'>,
    private _reply: PrismaRepository<'salesReply'>,
    private _transaction: PrismaTransaction
  ) {}

  // Mailboxes. Every write selects only the id.
  listMailboxes(orgId: string) {
    return this._mailbox.model.salesMailbox.findMany({
      where: { organizationId: orgId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: MAILBOX_VIEW,
    });
  }

  getMailbox(orgId: string, id: string) {
    return this._mailbox.model.salesMailbox.findFirst({
      where: { id, organizationId: orgId, deletedAt: null },
      select: MAILBOX_VIEW,
    });
  }

  // By id only, for the mailbox workflow: the caller has no organization
  findMailbox(id: string) {
    return this._mailbox.model.salesMailbox.findFirst({
      where: { id, deletedAt: null },
      select: MAILBOX_VIEW,
    });
  }

  // The only read that returns the encrypted credentials; services only
  async getMailboxSecret(id: string) {
    const row = await this._mailbox.model.salesMailbox.findFirst({
      where: { id, deletedAt: null },
      select: { credentials: true },
    });

    return row?.credentials ?? null;
  }

  createMailbox(orgId: string, createdById: string, data: MailboxCreate) {
    return this._mailbox.model.salesMailbox.create({
      data: { ...data, organizationId: orgId, createdById },
      select: { id: true },
    });
  }

  async updateMailbox(orgId: string, id: string, data: MailboxUpdate) {
    const { count } = await this._mailbox.model.salesMailbox.updateMany({
      where: { id, organizationId: orgId, deletedAt: null },
      data,
    });

    return count ? { id } : null;
  }

  async deleteMailbox(orgId: string, id: string) {
    const { count } = await this._mailbox.model.salesMailbox.updateMany({
      where: { id, organizationId: orgId, deletedAt: null },
      data: { deletedAt: new Date() },
    });

    return count;
  }

  // Sequences
  listSequences(orgId: string) {
    return this._sequence.model.salesSequence.findMany({
      where: { organizationId: orgId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      include: { steps: { orderBy: { position: 'asc' } } },
    });
  }

  getSequence(orgId: string, id: string) {
    return this._sequence.model.salesSequence.findFirst({
      where: { id, organizationId: orgId, deletedAt: null },
      include: { steps: { orderBy: { position: 'asc' } } },
    });
  }

  createSequence(
    orgId: string,
    createdById: string,
    data: { name: string; locale?: string; planId?: string | null },
    steps: SequenceStepInput[]
  ) {
    return this._sequence.model.salesSequence.create({
      data: {
        ...data,
        organizationId: orgId,
        createdById,
        steps: { create: steps },
      },
      select: { id: true },
    });
  }

  async updateSequence(
    orgId: string,
    id: string,
    data: { name?: string; locale?: string; planId?: string | null }
  ) {
    const { count } = await this._sequence.model.salesSequence.updateMany({
      where: { id, organizationId: orgId, deletedAt: null },
      data,
    });

    return count;
  }

  // Soft delete: the messages already sent keep their history
  async deleteSequence(orgId: string, id: string) {
    const { count } = await this._sequence.model.salesSequence.updateMany({
      where: { id, organizationId: orgId, deletedAt: null },
      data: { deletedAt: new Date() },
    });

    return count;
  }

  // The sequence and its steps change together: update the positions that
  // stay (their ids are kept), create the new ones, drop the surplus
  replaceSteps(
    orgId: string,
    id: string,
    data: { name: string; locale: string; planId: string | null },
    steps: SequenceStepInput[]
  ) {
    return this._transaction.model.$transaction([
      this._sequence.model.salesSequence.updateMany({
        where: { id, organizationId: orgId, deletedAt: null },
        data,
      }),
      ...steps.map((step) => this.upsertStep(id, step)),
      this._step.model.salesSequenceStep.deleteMany({
        where: { sequenceId: id, position: { gte: steps.length } },
      }),
    ]);
  }

  // Soft delete, and what was waiting on the sequence never goes out
  deleteSequenceStopping(orgId: string, id: string, reason: string) {
    const enrollment = { organizationId: orgId, sequenceId: id };

    return this._transaction.model.$transaction([
      this._sequence.model.salesSequence.updateMany({
        where: { id, organizationId: orgId, deletedAt: null },
        data: { deletedAt: new Date() },
      }),
      this._outbox.model.salesOutboxMessage.updateMany({
        where: {
          organizationId: orgId,
          enrollment,
          status: { in: ['WAITING_APPROVAL', 'APPROVED'] },
        },
        data: { status: 'SKIPPED', reason },
      }),
      this._enrollment.model.salesEnrollment.updateMany({
        where: { ...enrollment, status: 'ACTIVE' },
        data: { status: 'STOPPED', stoppedReason: reason },
      }),
    ]);
  }

  // Active enrollments and replies of every sequence of the organization
  async sequenceCounts(orgId: string) {
    const active = await this._enrollment.model.salesEnrollment.groupBy({
      by: ['sequenceId'],
      where: { organizationId: orgId, status: 'ACTIVE' },
      _count: { _all: true },
    });
    const enrollments = await this._enrollment.model.salesEnrollment.findMany({
      where: { organizationId: orgId },
      select: { id: true, sequenceId: true },
    });
    const replies = await this._reply.model.salesReply.groupBy({
      by: ['enrollmentId'],
      where: {
        organizationId: orgId,
        enrollmentId: { in: enrollments.map(({ id }) => id) },
      },
      _count: { _all: true },
    });
    const sequenceOf = new Map(enrollments.map((e) => [e.id, e.sequenceId]));

    return {
      active: new Map(active.map((row) => [row.sequenceId, row._count._all])),
      replies: replies.reduce((map, row) => {
        const sequenceId = sequenceOf.get(row.enrollmentId!)!;
        return map.set(
          sequenceId,
          (map.get(sequenceId) ?? 0) + row._count._all
        );
      }, new Map<string, number>()),
    };
  }

  // A step is kept by position so its id stays the same after an edit
  upsertStep(sequenceId: string, step: SequenceStepInput) {
    return this._step.model.salesSequenceStep.upsert({
      where: {
        sequenceId_position: { sequenceId, position: step.position },
      },
      create: { ...step, sequenceId },
      update: step,
      select: { id: true },
    });
  }

  async deleteStepsFrom(sequenceId: string, fromPosition: number) {
    const { count } = await this._step.model.salesSequenceStep.deleteMany({
      where: { sequenceId, position: { gte: fromPosition } },
    });

    return count;
  }

  // Enrollments
  getEnrollment(orgId: string, id: string) {
    return this._enrollment.model.salesEnrollment.findFirst({
      where: { id, organizationId: orgId },
    });
  }

  // By id only, for the enrollment workflow: the caller has no organization
  findEnrollmentById(id: string) {
    return this._enrollment.model.salesEnrollment.findFirst({
      where: { id },
    });
  }

  findEnrollment(dealId: string, sequenceId: string) {
    return this._enrollment.model.salesEnrollment.findUnique({
      where: { dealId_sequenceId: { dealId, sequenceId } },
    });
  }

  listEnrollments(
    orgId: string,
    where: {
      status?: SalesEnrollmentStatus;
      dealId?: string;
      contactId?: string;
      mailboxId?: string;
    } = {}
  ) {
    return this._enrollment.model.salesEnrollment.findMany({
      where: { ...where, organizationId: orgId },
      orderBy: { startedAt: 'asc' },
    });
  }

  createEnrollment(
    orgId: string,
    createdById: string,
    data: Omit<
      Prisma.SalesEnrollmentUncheckedCreateInput,
      'id' | 'organizationId' | 'createdById'
    >
  ) {
    return this._enrollment.model.salesEnrollment.create({
      data: { ...data, organizationId: orgId, createdById },
      select: { id: true },
    });
  }

  async updateEnrollment(
    id: string,
    from: SalesEnrollmentStatus[],
    data: Prisma.SalesEnrollmentUncheckedUpdateManyInput
  ) {
    const { count } = await this._enrollment.model.salesEnrollment.updateMany({
      where: { id, status: { in: from } },
      data,
    });

    return count;
  }

  // Only the call that still sees the enrollment ACTIVE at this position
  // moves it on, so a retried tick never starts the same step twice
  async advanceEnrollment(
    id: string,
    position: number,
    data: Prisma.SalesEnrollmentUncheckedUpdateManyInput
  ) {
    const { count } = await this._enrollment.model.salesEnrollment.updateMany({
      where: { id, status: 'ACTIVE', position },
      data,
    });

    return count;
  }

  // Active enrollments of each mailbox, to spread new ones evenly
  async activeByMailbox(orgId: string) {
    const rows = await this._enrollment.model.salesEnrollment.groupBy({
      by: ['mailboxId'],
      where: { organizationId: orgId, status: 'ACTIVE' },
      _count: { _all: true },
    });

    return new Map(rows.map((row) => [row.mailboxId, row._count._all]));
  }

  // The enrollment stops, and what was waiting on it never goes out
  stopEnrollment(orgId: string, id: string, reason: string) {
    return this._transaction.model.$transaction([
      this._enrollment.model.salesEnrollment.updateMany({
        where: { id, organizationId: orgId, status: 'ACTIVE' },
        data: { status: 'STOPPED', stoppedReason: reason },
      }),
      this._outbox.model.salesOutboxMessage.updateMany({
        where: {
          organizationId: orgId,
          enrollmentId: id,
          status: { in: ['WAITING_APPROVAL', 'APPROVED'] },
        },
        data: { status: 'SKIPPED', reason },
      }),
    ]);
  }

  // Outbox
  getOutboxMessage(orgId: string, id: string) {
    return this._outbox.model.salesOutboxMessage.findFirst({
      where: { id, organizationId: orgId },
    });
  }

  listOutbox(
    orgId: string,
    where: { status?: SalesOutboxStatus[]; enrollmentId?: string } = {}
  ) {
    return this._outbox.model.salesOutboxMessage.findMany({
      where: {
        organizationId: orgId,
        enrollmentId: where.enrollmentId,
        status: where.status ? { in: where.status } : undefined,
      },
      orderBy: { dueAt: 'asc' },
    });
  }

  // By id only, for the mailbox workflow: the caller has no organization
  findOutboxMessage(id: string) {
    return this._outbox.model.salesOutboxMessage.findFirst({
      where: { id },
    });
  }

  // The messages of the organization among these ids, with what approval
  // re-checks: the e-mail and the company's domain
  getOutboxMessages(orgId: string, ids: string[]) {
    return this._outbox.model.salesOutboxMessage.findMany({
      where: { id: { in: ids }, organizationId: orgId },
      include: {
        deal: { select: { company: { select: { domainKey: true } } } },
      },
    });
  }

  // What the outbox shows: waiting for approval, approved and not sent, or
  // blocked and not skipped yet
  listOutboxView(
    orgId: string,
    where: { sequenceId?: string; mailboxId?: string } = {}
  ) {
    return this._outbox.model.salesOutboxMessage.findMany({
      where: {
        organizationId: orgId,
        mailboxId: where.mailboxId,
        enrollment: where.sequenceId
          ? { sequenceId: where.sequenceId }
          : undefined,
        status: { in: ['WAITING_APPROVAL', 'APPROVED', 'BLOCKED'] },
      },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
      include: {
        enrollment: {
          select: { sequence: { select: { id: true, name: true } } },
        },
        contact: { select: { name: true, legalBasis: true } },
        deal: {
          select: {
            company: {
              select: { name: true, source: true, domainKey: true },
            },
          },
        },
      },
    });
  }

  // The approved messages of a mailbox in the order they were approved
  listApproved(mailboxId: string, take: number) {
    return this._outbox.model.salesOutboxMessage.findMany({
      where: { mailboxId, status: 'APPROVED' },
      orderBy: [{ approvedAt: 'asc' }, { id: 'asc' }],
      take,
      select: { id: true },
    });
  }

  // SENDING since before a time: the SMTP call may or may not have happened
  listStaleSending(mailboxId: string, before: Date) {
    return this._outbox.model.salesOutboxMessage.findMany({
      where: { mailboxId, status: 'SENDING', sendingAt: { lt: before } },
      select: { id: true, enrollmentId: true },
    });
  }

  createOutboxMessage(orgId: string, data: OutboxCreate) {
    return this._outbox.model.salesOutboxMessage.create({
      data: { ...data, organizationId: orgId },
      select: { id: true },
    });
  }

  // Messages not sent yet of these enrollments: they will never go out
  async skipUnsent(orgId: string, enrollmentIds: string[], reason: string) {
    const { count } = await this._outbox.model.salesOutboxMessage.updateMany({
      where: {
        organizationId: orgId,
        enrollmentId: { in: enrollmentIds },
        status: { in: ['WAITING_APPROVAL', 'APPROVED'] },
      },
      data: { status: 'SKIPPED', reason },
    });

    return count;
  }

  // What left the mailbox since a time: a bounced message was sent too
  async countSent(mailboxId: string, since: Date) {
    const rows = await this._outbox.model.salesOutboxMessage.groupBy({
      by: ['status'],
      where: {
        mailboxId,
        status: { in: ['SENT', 'BOUNCED'] },
        sentAt: { gte: since },
      },
      _count: { _all: true },
    });
    const bounced =
      rows.find((row) => row.status === 'BOUNCED')?._count._all ?? 0;

    return {
      sent: rows.reduce((sum, row) => sum + row._count._all, 0),
      bounced,
    };
  }

  // The claim before the SMTP call: only one caller gets a 1
  async claimForSending(id: string) {
    const { count } = await this._outbox.model.salesOutboxMessage.updateMany({
      where: { id, status: 'APPROVED' },
      data: { status: 'SENDING', sendingAt: new Date() },
    });

    return count;
  }

  async markSent(
    id: string,
    data: { messageId: string; inReplyTo?: string | null }
  ) {
    const { count } = await this._outbox.model.salesOutboxMessage.updateMany({
      where: { id, status: 'SENDING' },
      data: { ...data, status: 'SENT', sentAt: new Date() },
    });

    return count;
  }

  async setStatus(
    id: string,
    from: SalesOutboxStatus[],
    to: SalesOutboxStatus,
    data: OutboxData = {}
  ) {
    const { count } = await this._outbox.model.salesOutboxMessage.updateMany({
      where: { id, status: { in: from } },
      data: { ...data, status: to },
    });

    return count;
  }

  // Replies
  findReply(mailboxId: string, messageId: string) {
    return this._reply.model.salesReply.findUnique({
      where: { mailboxId_messageId: { mailboxId, messageId } },
      select: { id: true },
    });
  }

  listReplies(orgId: string, take = 100) {
    return this._reply.model.salesReply.findMany({
      where: { organizationId: orgId },
      orderBy: { receivedAt: 'desc' },
      take,
    });
  }

  countReplies(mailboxId: string, since: Date) {
    return this._reply.model.salesReply.count({
      where: { mailboxId, receivedAt: { gte: since } },
    });
  }

  createReply(
    orgId: string,
    data: Omit<Prisma.SalesReplyUncheckedCreateInput, 'id' | 'organizationId'>
  ) {
    return this._reply.model.salesReply.create({
      data: { ...data, organizationId: orgId },
      select: { id: true },
    });
  }
}
