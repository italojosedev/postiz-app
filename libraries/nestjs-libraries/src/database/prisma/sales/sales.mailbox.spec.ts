import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { ModuleRef } from '@nestjs/core';
import { HttpException } from '@nestjs/common';
import { WorkflowNotFoundError } from '@temporalio/common';
import { TemporalService } from 'nestjs-temporal-core';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import {
  MailboxConnectInput,
  SalesMailboxService,
} from '@gitroom/nestjs-libraries/database/prisma/sales/sales.mailbox.service';
import { SalesReplyService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.reply.service';
import { SalesOutboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outbox.service';
import { SalesSequenceService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.sequence.service';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { SalesChannelManager } from '@gitroom/nestjs-libraries/sales-channels/sales.channel.manager';
import { SmtpImapChannel } from '@gitroom/nestjs-libraries/sales-channels/smtp/smtp.imap.channel';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

const channel = new SmtpImapChannel();
const manager = new SalesChannelManager({
  get: () => channel,
} as unknown as ModuleRef);

const start = vi.fn();
const terminate = vi.fn();
const getWorkflowHandle = vi.fn(async () => ({ terminate }));
const temporal = {
  client: {
    getRawClient: () => ({ workflow: { start } }),
    getWorkflowHandle,
  },
} as unknown as TemporalService;

const DNS = {
  spf: 'pass' as const,
  dkim: 'missing' as const,
  dmarc: 'pass' as const,
  checkedAt: '2026-12-08T13:00:00.000Z',
};

const SAO_PAULO = 'America/Sao_Paulo';

const slot = (overrides: { sentToday?: number; dailyCap?: number } = {}) => ({
  status: 'ACTIVE' as const,
  timezone: SAO_PAULO,
  dailyCap: 30,
  sentToday: 0,
  ...overrides,
});

describe('SalesMailboxService', () => {
  let ctx: SalesOrgs;
  let service: SalesMailboxService;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'sales-mailbox-spec';
    ctx = await createSalesOrgs();
    service = new SalesMailboxService(
      ctx.outreach,
      ctx.sales,
      manager,
      temporal,
      {} as SalesOutboxService,
      {} as SalesReplyService
    );
    // due() asks the outbox, which asks this service back
    Object.assign(service, {
      _outboxService: new SalesOutboxService(
        ctx.outreach,
        ctx.sales,
        {} as ProspectService,
        {} as SalesSequenceService,
        service,
        {} as SalesReplyService
      ),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    start.mockReset();
    terminate.mockReset();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const input = (
    overrides: Partial<MailboxConnectInput> = {}
  ): MailboxConnectInput => ({
    address: `lena-${makeId(6)}@fixture.test`,
    fromName: 'Lena',
    smtpHost: 'smtp.fixture.test',
    smtpPort: 587,
    imapHost: 'imap.fixture.test',
    imapPort: 993,
    password: 'app-pass-secret',
    ...overrides,
  });

  const connect = (
    orgId: string,
    userId: string,
    overrides: Partial<MailboxConnectInput> = {}
  ) => {
    vi.spyOn(channel, 'checkConnection').mockResolvedValue({ ok: true });
    vi.spyOn(channel, 'checkDns').mockResolvedValue(DNS);
    return service.connect(orgId, userId, input(overrides));
  };

  // SENT/BOUNCED messages of one mailbox, sent at the given times
  const seedSent = async (
    mailboxId: string,
    rows: { status: 'SENT' | 'BOUNCED'; sentAt: Date }[]
  ) => {
    const dealId = await ctx.seedDeal(ctx.a.id);
    const sequenceId = await ctx.seedSequence(ctx.a.id, ctx.a.admin, 1);
    const enrollmentId = await ctx.seedEnrollment(ctx.a.id, ctx.a.admin, {
      dealId,
      sequenceId,
      mailboxId,
    });
    const { contactId } = await ctx.prisma.salesEnrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
    });
    await ctx.prisma.salesOutboxMessage.createMany({
      data: rows.map((row) => ({
        organizationId: ctx.a.id,
        enrollmentId,
        dealId,
        contactId,
        mailboxId,
        stepId: makeId(10),
        position: 0,
        toEmail: 'to@fixture.test',
        subject: 'Hello',
        body: 'Body',
        dueAt: row.sentAt,
        approvedById: ctx.a.admin,
        ...row,
      })),
    });
  };

  it("connect with a wrong password shows the server's reason and saves nothing", async () => {
    vi.spyOn(channel, 'checkConnection').mockResolvedValue({
      ok: false,
      reason: 'The SMTP server refused the e-mail or the app password.',
    });
    const dns = vi.spyOn(channel, 'checkDns');
    const body = input();

    const error = await service
      .connect(ctx.b.id, ctx.b.admin, body)
      .catch((err) => err);

    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(400);
    expect(error.message).toBe(
      'The SMTP server refused the e-mail or the app password.'
    );
    expect(dns).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
    expect(
      await ctx.prisma.salesMailbox.count({
        where: { organizationId: ctx.b.id, address: body.address },
      })
    ).toBe(0);
  });

  it('connect stores the password encrypted and the view never has it', async () => {
    await ctx.prisma.user.update({
      where: { id: ctx.a.user },
      data: { timezoneName: 'America/Manaus' },
    });

    const view = await connect(ctx.a.id, ctx.a.user);

    const row = await ctx.prisma.salesMailbox.findUniqueOrThrow({
      where: { id: view.id },
    });
    expect(row.credentials).not.toContain('app-pass-secret');
    expect(JSON.parse(AuthService.fixedDecryption(row.credentials))).toEqual(
      expect.objectContaining({
        password: 'app-pass-secret',
        smtpHost: 'smtp.fixture.test',
        smtpSecure: false,
      })
    );
    expect(row.timezone).toBe('America/Manaus');
    expect(row.dailyCap).toBe(30);
    expect(row.dns).toEqual(DNS);

    const listed = (await service.mailboxes(ctx.a.id)).find(
      (mailbox) => mailbox.id === view.id
    );
    for (const shown of [view, listed]) {
      const text = JSON.stringify(shown);
      expect(text).not.toContain('app-pass-secret');
      expect(text).not.toContain('password');
      expect(text).not.toContain('credentials');
    }
    expect(listed?.hosts).toEqual({
      smtpHost: 'smtp.fixture.test',
      smtpPort: 587,
      imapHost: 'imap.fixture.test',
      imapPort: 993,
    });
    expect(listed?.sentToday).toBe(0);

    expect(start).toHaveBeenCalledWith(
      'salesMailboxWorkflow',
      expect.objectContaining({
        workflowId: `sales_mailbox_${view.id}`,
        args: [{ mailboxId: view.id }],
      })
    );
  });

  it('a connecting user without a timezone gets America/Sao_Paulo', async () => {
    const view = await connect(ctx.a.id, ctx.a.admin);

    expect(view.timezone).toBe(SAO_PAULO);
  });

  it('a second mailbox with the same address is refused', async () => {
    const address = `dup-${makeId(6)}@fixture.test`.toLowerCase();
    await connect(ctx.a.id, ctx.a.admin, { address });

    const error = await connect(ctx.a.id, ctx.a.admin, {
      address: address.toUpperCase(),
    }).catch((err) => err);

    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(409);
    expect(
      await ctx.prisma.salesMailbox.count({
        where: { organizationId: ctx.a.id, address },
      })
    ).toBe(1);
  });

  it('dailyCap above 50 is refused', async () => {
    const { id } = await connect(ctx.a.id, ctx.a.admin);

    const error = await service
      .update(ctx.a.id, id, { dailyCap: 51 })
      .catch((err) => err);
    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(400);

    const view = await service.update(ctx.a.id, id, { dailyCap: 50 });
    expect(view.dailyCap).toBe(50);
  });

  it('sendSlot is closed at 07:59 and open at 08:00 in America/Sao_Paulo', () => {
    // Tuesday 2026-12-08, São Paulo is UTC-3
    expect(service.sendSlot(slot(), new Date('2026-12-08T10:59:00Z'))).toEqual({
      ok: false,
      reason: 'WINDOW',
      nextAt: new Date('2026-12-08T11:00:00Z'),
    });
    expect(service.sendSlot(slot(), new Date('2026-12-08T11:00:00Z'))).toEqual({
      ok: true,
    });
    // 18:00 local closes the day
    expect(service.sendSlot(slot(), new Date('2026-12-08T21:00:00Z'))).toEqual({
      ok: false,
      reason: 'WINDOW',
      nextAt: new Date('2026-12-09T11:00:00Z'),
    });
  });

  it('sendSlot is closed on Saturday and nextAt is Monday 08:00 local', () => {
    expect(service.sendSlot(slot(), new Date('2026-12-12T15:00:00Z'))).toEqual({
      ok: false,
      reason: 'WINDOW',
      nextAt: new Date('2026-12-14T11:00:00Z'),
    });
  });

  it('a paused mailbox has no slot', () => {
    expect(
      service.sendSlot(
        { ...slot(), status: 'PAUSED' },
        new Date('2026-12-08T13:00:00Z')
      )
    ).toEqual(expect.objectContaining({ ok: false, reason: 'PAUSED' }));
  });

  it('the cap resets at local midnight, not UTC', async () => {
    const mailboxId = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
    const mailbox = { id: mailboxId, timezone: SAO_PAULO };
    // Tuesday 10:00 in São Paulo
    const now = new Date('2026-12-08T13:00:00Z');

    // Monday 23:00 local, already Tuesday in UTC
    await seedSent(mailboxId, [
      { status: 'SENT', sentAt: new Date('2026-12-08T02:00:00Z') },
      { status: 'SENT', sentAt: new Date('2026-12-08T02:30:00Z') },
    ]);
    let sentToday = await service.sentToday(mailbox, now);
    expect(sentToday).toBe(0);
    expect(service.sendSlot(slot({ dailyCap: 2, sentToday }), now)).toEqual({
      ok: true,
    });

    // Tuesday 08:30 local; a bounced message was sent too
    await seedSent(mailboxId, [
      { status: 'SENT', sentAt: new Date('2026-12-08T11:30:00Z') },
      { status: 'BOUNCED', sentAt: new Date('2026-12-08T11:40:00Z') },
    ]);
    sentToday = await service.sentToday(mailbox, now);
    expect(sentToday).toBe(2);
    expect(service.sendSlot(slot({ dailyCap: 2, sentToday }), now)).toEqual({
      ok: false,
      reason: 'CAP',
      nextAt: new Date('2026-12-09T11:00:00Z'),
    });
  });

  it('2 bounces out of 30 sent today pause the mailbox; 1 of 30 does not', async () => {
    const now = new Date();
    const paused = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
    await seedSent(paused, [
      ...Array.from({ length: 28 }, () => ({
        status: 'SENT' as const,
        sentAt: now,
      })),
      { status: 'BOUNCED', sentAt: now },
      { status: 'BOUNCED', sentAt: now },
    ]);
    const kept = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
    await seedSent(kept, [
      ...Array.from({ length: 29 }, () => ({
        status: 'SENT' as const,
        sentAt: now,
      })),
      { status: 'BOUNCED', sentAt: now },
    ]);

    await service.checkBounces(paused);
    await service.checkBounces(kept);

    const pausedRow = await ctx.outreach.getMailbox(ctx.a.id, paused);
    expect(pausedRow?.status).toBe('PAUSED');
    expect(pausedRow?.statusReason).toBe('2 of 30 e-mails bounced today');
    expect((await ctx.outreach.getMailbox(ctx.a.id, kept))?.status).toBe(
      'ACTIVE'
    );
  });

  it('removing a mailbox stops its enrollments and skips their unsent messages', async () => {
    const mailboxId = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
    const otherMailbox = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
    const sequenceId = await ctx.seedSequence(ctx.a.id, ctx.a.admin, 3);
    const enroll = async (onMailbox: string) => {
      const dealId = await ctx.seedDeal(ctx.a.id);
      const enrollmentId = await ctx.seedEnrollment(ctx.a.id, ctx.a.admin, {
        dealId,
        sequenceId,
        mailboxId: onMailbox,
      });
      return { dealId, enrollmentId };
    };
    const first = await enroll(mailboxId);
    const second = await enroll(mailboxId);
    const elsewhere = await enroll(otherMailbox);

    const waiting = await ctx.seedOutbox(ctx.a.id, {
      ...first,
      mailboxId,
      status: 'WAITING_APPROVAL',
    });
    const approved = await ctx.seedOutbox(ctx.a.id, {
      ...second,
      mailboxId,
      status: 'APPROVED',
      approvedById: ctx.a.admin,
    });
    const sent = await ctx.seedOutbox(ctx.a.id, {
      ...first,
      mailboxId,
      status: 'SENT',
      sentAt: new Date(),
    });
    const untouched = await ctx.seedOutbox(ctx.a.id, {
      ...elsewhere,
      mailboxId: otherMailbox,
      status: 'APPROVED',
      approvedById: ctx.a.admin,
    });
    // the run already ended: removing still works
    terminate.mockRejectedValue(new WorkflowNotFoundError('gone', 'x', 'y'));

    // another organization cannot remove it
    await expect(
      service.remove(ctx.b.id, ctx.b.admin, mailboxId)
    ).rejects.toBeInstanceOf(HttpException);

    await service.remove(ctx.a.id, ctx.a.admin, mailboxId);

    expect(getWorkflowHandle).toHaveBeenCalledWith(
      `sales_mailbox_${mailboxId}`
    );
    expect(await ctx.outreach.getMailbox(ctx.a.id, mailboxId)).toBeNull();

    const enrollments = await ctx.prisma.salesEnrollment.findMany({
      where: {
        id: {
          in: [first.enrollmentId, second.enrollmentId, elsewhere.enrollmentId],
        },
      },
    });
    const byId = new Map(enrollments.map((row) => [row.id, row]));
    for (const id of [first.enrollmentId, second.enrollmentId]) {
      expect(byId.get(id)?.status).toBe('STOPPED');
      expect(byId.get(id)?.stoppedReason).toBe('Mailbox removed');
    }
    expect(byId.get(elsewhere.enrollmentId)?.status).toBe('ACTIVE');

    const messages = await ctx.prisma.salesOutboxMessage.findMany({
      where: { id: { in: [waiting, approved, sent, untouched] } },
    });
    const status = new Map(messages.map((row) => [row.id, row.status]));
    expect(status.get(waiting)).toBe('SKIPPED');
    expect(status.get(approved)).toBe('SKIPPED');
    expect(status.get(sent)).toBe('SENT');
    expect(status.get(untouched)).toBe('APPROVED');

    // the mailbox workflow ends on its next tick
    expect((await service.due(mailboxId)).stop).toBe(true);
    expect((await service.due(otherMailbox)).stop).toBe(false);
  });
});
