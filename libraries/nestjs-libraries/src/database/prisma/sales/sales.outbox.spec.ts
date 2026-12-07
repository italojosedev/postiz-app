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
import dayjs from 'dayjs';
import { ModuleRef } from '@nestjs/core';
import { HttpException } from '@nestjs/common';
import { TemporalService } from 'nestjs-temporal-core';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import { SalesOutboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outbox.service';
import { SalesReplyService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.reply.service';
import { SalesMailboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.mailbox.service';
import { SalesSequenceService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.sequence.service';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { SalesChannelManager } from '@gitroom/nestjs-libraries/sales-channels/sales.channel.manager';
import { SmtpImapChannel } from '@gitroom/nestjs-libraries/sales-channels/smtp/smtp.imap.channel';
import {
  OutgoingMail,
  SalesChannelError,
} from '@gitroom/nestjs-libraries/sales-channels/sales.channel.interface';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

const channel = new SmtpImapChannel();
const manager = new SalesChannelManager({
  get: () => channel,
} as unknown as ModuleRef);

const signal = vi.fn();
const getHandle = vi.fn(() => ({ signal }));
const temporal = {
  client: { getRawClient: () => ({ workflow: { getHandle } }) },
} as unknown as TemporalService;

const BACKEND = 'https://api.postiz.test';
const FRONTEND = 'https://app.postiz.test';
// A Tuesday, 10:00 in São Paulo: inside the sending window
const NOW = new Date('2026-12-08T13:00:00.000Z');
const STALE = "Not sure it was sent; check the mailbox's Sent folder.";

const SECRET = {
  smtpHost: 'smtp.fixture.test',
  smtpPort: 587,
  smtpSecure: false,
  imapHost: 'imap.fixture.test',
  imapPort: 993,
  user: 'lena@fixture.test',
  password: 'app-pass-secret',
};

describe('SalesOutboxService', () => {
  let ctx: SalesOrgs;
  let prospect: ProspectService;
  let service: SalesOutboxService;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'sales-outbox-spec';
    process.env.NEXT_PUBLIC_BACKEND_URL = BACKEND;
    process.env.FRONTEND_URL = FRONTEND;
    ctx = await createSalesOrgs();
    prospect = new ProspectService(
      ctx.prospect,
      ctx.sales,
      {} as ProspectSourceManager,
      {} as TemporalService,
      {} as IbgeDirectory
    );
    const sequences = new SalesSequenceService(
      ctx.outreach,
      ctx.sales,
      ctx.prospect,
      {
        getOrgById: (id: string) =>
          ctx.prisma.organization.findUnique({ where: { id } }),
      } as unknown as OrganizationRepository,
      prospect,
      temporal
    );
    const mailboxes = new SalesMailboxService(
      ctx.outreach,
      ctx.sales,
      manager,
      temporal,
      {} as SalesOutboxService,
      {} as SalesReplyService
    );
    service = new SalesOutboxService(
      ctx.outreach,
      ctx.sales,
      prospect,
      sequences,
      mailboxes,
      {} as SalesReplyService
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  // A connected mailbox in São Paulo, with credentials the sender can read
  const mailbox = async (data: { dailyCap?: number } = {}) => {
    const id = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
    const { address } = await ctx.prisma.salesMailbox.update({
      where: { id },
      data: {
        ...data,
        address: `lena-${makeId(6).toLowerCase()}@clinic.test`,
        fromName: 'Lena',
        credentials: AuthService.fixedEncryption(JSON.stringify(SECRET)),
      },
      select: { address: true },
    });
    return { id, address };
  };

  // A deal of a Google Maps company whose contact is Ana Souza, enrolled in
  // an English sequence of two e-mails (D1, D5 as a reply)
  const enrolled = async (
    mailboxId: string,
    email = `ana@acme-${makeId(6).toLowerCase()}.test`
  ) => {
    const companyId = await ctx.seedCompany(ctx.a.id, {
      name: 'Acme',
      source: 'google',
      domainKey: email.split('@')[1],
    });
    const dealId = await ctx.seedDeal(ctx.a.id, { companyId });
    const { id: contactId } = await ctx.prisma.salesContact.create({
      data: {
        organizationId: ctx.a.id,
        companyId,
        name: 'Ana Souza',
        email,
        emailKey: email,
        source: 'google',
        legalBasis: 'LEGITIMATE_INTEREST',
      },
      select: { id: true },
    });
    await ctx.prisma.salesDeal.update({
      where: { id: dealId },
      data: { contactId },
    });
    const sequence = await ctx.prisma.salesSequence.create({
      data: {
        organizationId: ctx.a.id,
        name: `Clinics ${makeId(6)}`,
        locale: 'en',
        createdById: ctx.a.admin,
        steps: {
          create: [
            {
              position: 0,
              kind: 'EMAIL',
              dayOffset: 0,
              subject: 'An idea for {{company}}',
              body: 'Hi {{first_name}}',
            },
            {
              position: 1,
              kind: 'EMAIL',
              dayOffset: 4,
              body: 'Following up',
              asReply: true,
            },
          ],
        },
      },
      include: { steps: { orderBy: { position: 'asc' } } },
    });
    const { id: enrollmentId } = await ctx.prisma.salesEnrollment.create({
      data: {
        organizationId: ctx.a.id,
        dealId,
        sequenceId: sequence.id,
        contactId,
        mailboxId,
        createdById: ctx.a.admin,
      },
      select: { id: true },
    });
    return { dealId, contactId, enrollmentId, email, sequence };
  };

  type Enrolled = Awaited<ReturnType<typeof enrolled>>;

  const message = (
    mailboxId: string,
    e: Enrolled,
    data: Parameters<SalesOrgs['seedOutbox']>[1] extends infer T
      ? Partial<T>
      : never = {}
  ) =>
    ctx.seedOutbox(ctx.a.id, {
      enrollmentId: e.enrollmentId,
      dealId: e.dealId,
      mailboxId,
      stepId: e.sequence.steps[0].id,
      toEmail: e.email,
      subject: 'An idea for Acme',
      body: 'Hi Ana',
      ...data,
    });

  const approved = (mailboxId: string, e: Enrolled, data = {}) =>
    message(mailboxId, e, {
      status: 'APPROVED',
      approvedById: ctx.a.admin,
      approvedAt: dayjs(NOW).subtract(1, 'hour').toDate(),
      ...data,
    });

  const row = (id: string) =>
    ctx.prisma.salesOutboxMessage.findUniqueOrThrow({ where: { id } });

  const delivered = () =>
    vi
      .spyOn(channel, 'send')
      .mockImplementation(async (_secret, mail: OutgoingMail) => ({
        messageId: mail.messageId,
      }));

  const suppress = (kind: 'EMAIL' | 'DOMAIN', value: string) =>
    ctx.sales.addSuppression(ctx.a.id, {
      kind,
      valueHash: prospect.hashKey(kind, value),
      valueHint: value,
      reason: 'MANUAL',
    });

  it('approve skips messages with a missing variable', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await message(box.id, e, {
      problem: 'MISSING_VARIABLE:first_name',
    });

    const result = await service.approve(ctx.a.id, ctx.a.admin, [id], NOW);

    expect(result).toEqual({ approved: [], blocked: [], skipped: [id] });
    expect((await row(id)).status).toBe('WAITING_APPROVAL');
  });

  it('approving a message whose contact opted out blocks it', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await message(box.id, e);
    await suppress('EMAIL', e.email);

    const result = await service.approve(ctx.a.id, ctx.a.admin, [id], NOW);

    expect(result).toEqual({ approved: [], blocked: [id], skipped: [] });
    expect(await row(id)).toMatchObject({
      status: 'BLOCKED',
      approvedById: null,
    });
  });

  it('two approvals at once approve once', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await message(box.id, e);

    const results = await Promise.all([
      service.approve(ctx.a.id, ctx.a.admin, [id], NOW),
      service.approve(ctx.a.id, ctx.a.user, [id], NOW),
    ]);

    expect(results.flatMap((r) => r.approved)).toEqual([id]);
    expect(results.flatMap((r) => r.skipped)).toEqual([id]);
    expect(await row(id)).toMatchObject({
      status: 'APPROVED',
      approvedAt: NOW,
    });
    expect([ctx.a.admin, ctx.a.user]).toContain((await row(id)).approvedById);
    // the enrollment's workflow is woken up
    expect(getHandle).toHaveBeenCalledWith(
      `sales_enrollment_${e.enrollmentId}`
    );
  });

  it('ids of another organization are never approved nor skipped', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await message(box.id, e);

    expect(await service.approve(ctx.b.id, ctx.b.admin, [id], NOW)).toEqual({
      approved: [],
      blocked: [],
      skipped: [id],
    });
    expect(await service.skip(ctx.b.id, ctx.b.admin, [id])).toEqual({
      skipped: [],
    });
    expect((await row(id)).status).toBe('WAITING_APPROVAL');
  });

  it('skip sets SKIPPED and pokes the enrollment', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await message(box.id, e);

    expect(await service.skip(ctx.a.id, ctx.a.admin, [id])).toEqual({
      skipped: [id],
    });
    expect((await row(id)).status).toBe('SKIPPED');
    expect(getHandle).toHaveBeenCalledWith(
      `sales_enrollment_${e.enrollmentId}`
    );
  });

  it('send twice sends once', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e);
    const send = delivered();

    await Promise.all([
      service.send({ messageId: id }, NOW),
      service.send({ messageId: id }, NOW),
    ]);
    await service.send({ messageId: id }, NOW);

    expect(send).toHaveBeenCalledTimes(1);
    expect((await row(id)).status).toBe('SENT');
  });

  it('a message waiting for approval is never sent', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await message(box.id, e);
    const send = delivered();

    await service.send({ messageId: id }, NOW);

    expect(send).not.toHaveBeenCalled();
    expect((await row(id)).status).toBe('WAITING_APPROVAL');
  });

  it('an approved message without an approver is never sent', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e, { approvedById: null });
    const send = delivered();

    await service.send({ messageId: id }, NOW);

    expect(send).not.toHaveBeenCalled();
    expect(await row(id)).toMatchObject({
      status: 'SKIPPED',
      reason: 'Not approved by a person',
    });
  });

  it('send re-checks suppression added after approval', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e);
    await suppress('DOMAIN', e.email.split('@')[1]);
    const send = delivered();

    await service.send({ messageId: id }, NOW);

    expect(send).not.toHaveBeenCalled();
    expect(await row(id)).toMatchObject({
      status: 'BLOCKED',
      reason: 'On the opt-out list',
    });
  });

  it('a message of a stopped enrollment is skipped at send', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e);
    await ctx.prisma.salesEnrollment.update({
      where: { id: e.enrollmentId },
      data: { status: 'STOPPED', stoppedReason: 'Stopped by Lena' },
    });
    const send = delivered();

    await service.send({ messageId: id }, NOW);

    expect(send).not.toHaveBeenCalled();
    expect(await row(id)).toMatchObject({
      status: 'SKIPPED',
      reason: 'Stopped by Lena',
    });
  });

  it('an approved message of a won deal is skipped at send', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e);
    await ctx.prisma.salesDeal.update({
      where: { id: e.dealId },
      data: { stage: 'WON' },
    });
    const send = delivered();

    await service.send({ messageId: id }, NOW);

    expect(send).not.toHaveBeenCalled();
    expect(await row(id)).toMatchObject({
      status: 'SKIPPED',
      reason: 'Deal closed',
    });
  });

  it('the cap reached keeps the message approved with goes out tomorrow at 08:00', async () => {
    const box = await mailbox({ dailyCap: 1 });
    const e = await enrolled(box.id);
    await approved(box.id, e, {
      stepId: e.sequence.steps[1].id,
      status: 'SENT',
      sentAt: dayjs(NOW).subtract(30, 'minute').toDate(),
    });
    const id = await approved(box.id, e);
    const send = delivered();

    expect(await service.due(box.id, NOW)).toEqual({
      messageIds: [],
      stop: false,
    });
    await service.send({ messageId: id }, NOW);

    expect(send).not.toHaveBeenCalled();
    expect(await row(id)).toMatchObject({
      status: 'APPROVED',
      sendingAt: null,
    });
    const view = await service.outbox(ctx.a.id, { mailboxId: box.id }, NOW);
    const item = view.groups.flatMap((g) => g.items).find((i) => i.id === id);
    expect(item).toMatchObject({ state: 'held', status: 'APPROVED' });
    expect(item!.reason).toContain('goes out tomorrow at 08:00');
  });

  it('a paused mailbox holds its approved messages with Mailbox paused', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e);
    await ctx.prisma.salesMailbox.update({
      where: { id: box.id },
      data: { status: 'PAUSED', statusReason: 'Paused by Lena' },
    });
    const send = delivered();

    expect((await service.due(box.id, NOW)).messageIds).toEqual([]);
    await service.send({ messageId: id }, NOW);

    expect(send).not.toHaveBeenCalled();
    expect((await row(id)).status).toBe('APPROVED');
    const view = await service.outbox(ctx.a.id, { mailboxId: box.id }, NOW);
    expect(view.groups[0].items[0]).toMatchObject({
      id,
      state: 'held',
      reason: 'Mailbox paused',
    });
  });

  it('due lists the approved messages by approval time, up to the remaining cap', async () => {
    const box = await mailbox({ dailyCap: 2 });
    const e1 = await enrolled(box.id);
    const e2 = await enrolled(box.id);
    const e3 = await enrolled(box.id);
    const at = (minutes: number) => ({
      approvedAt: dayjs(NOW).subtract(minutes, 'minute').toDate(),
    });
    const third = await approved(box.id, e1, at(10));
    const first = await approved(box.id, e2, at(30));
    const second = await approved(box.id, e3, at(20));

    expect(await service.due(box.id, NOW)).toEqual({
      messageIds: [first, second],
      stop: false,
    });
    expect(third).toBeTruthy();
    // 07:00 in São Paulo: the window is closed
    expect(
      (await service.due(box.id, dayjs(NOW).subtract(3, 'hour').toDate()))
        .messageIds
    ).toEqual([]);
  });

  it('links are rewritten and the footer and List-Unsubscribe are added', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e, {
      body: 'Hi Ana, see https://postiz.test/offer. Or https://postiz.test/offer/b',
      links: ['https://postiz.test/offer', 'https://postiz.test/offer/b'],
    });
    const send = delivered();

    await service.send({ messageId: id }, NOW);

    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0][1];
    expect(mail).toMatchObject({
      from: { name: 'Lena', address: box.address },
      to: e.email,
      subject: 'An idea for Acme',
      messageId: `<sales.${id}@clinic.test>`,
      headers: {
        'List-Unsubscribe': `<${BACKEND}/public/sales/u/${id}>, <mailto:${box.address}?subject=unsubscribe>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    });
    expect(mail.text).toBe(
      `Hi Ana, see ${BACKEND}/public/sales/c/${id}/0. Or ${BACKEND}/public/sales/c/${id}/1\n\n` +
        `We found your business on Google Maps. Don't want these e-mails? Reply STOP or visit ${FRONTEND}/p/unsubscribe/${id}`
    );
    expect(mail.inReplyTo).toBeUndefined();

    expect(await row(id)).toMatchObject({
      status: 'SENT',
      messageId: `<sales.${id}@clinic.test>`,
    });
    const activity = await ctx.prisma.salesActivity.findFirst({
      where: { dealId: e.dealId, kind: 'EMAIL_SENT' },
    });
    expect(activity).toMatchObject({ body: 'An idea for Acme' });
    expect(getHandle).toHaveBeenCalledWith(
      `sales_enrollment_${e.enrollmentId}`
    );
  });

  it('an e-mail erased while it was being sent writes no activity with its subject', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e);
    vi.spyOn(channel, 'send').mockImplementation(
      async (_secret, mail: OutgoingMail) => {
        // the person's erasure scrubs the SENDING row meanwhile
        await ctx.prisma.salesOutboxMessage.update({
          where: { id },
          data: { toEmail: '', subject: '', body: '' },
        });
        return { messageId: mail.messageId };
      }
    );

    await service.send({ messageId: id }, NOW);

    expect((await row(id)).status).toBe('SENT');
    expect(
      await ctx.prisma.salesActivity.count({
        where: { dealId: e.dealId, kind: 'EMAIL_SENT' },
      })
    ).toBe(0);
  });

  it('a D5 reply carries In-Reply-To of the D1 Message-ID', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const d1 = await approved(box.id, e);
    const send = delivered();
    await service.send({ messageId: d1 }, NOW);
    const { messageId } = await row(d1);

    // as the enrollment writes it: in the thread of the first e-mail sent
    const d5 = await approved(box.id, e, {
      stepId: e.sequence.steps[1].id,
      position: 1,
      subject: 'Re: An idea for Acme',
      body: 'Following up',
      inReplyTo: messageId,
    });
    await service.send({ messageId: d5 }, NOW);

    expect(send.mock.calls[1][1]).toMatchObject({
      subject: 'Re: An idea for Acme',
      inReplyTo: `<sales.${d1}@clinic.test>`,
      references: `<sales.${d1}@clinic.test>`,
    });
    expect(await row(d5)).toMatchObject({
      status: 'SENT',
      inReplyTo: `<sales.${d1}@clinic.test>`,
    });
  });

  it('a 535 auth error marks the mailbox INVALID and holds the message', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e);
    const send = vi.spyOn(channel, 'send').mockRejectedValue(
      new SalesChannelError('535 Authentication failed', true, false, {
        auth: true,
      })
    );

    await service.send({ messageId: id }, NOW);
    // the next tick finds the mailbox INVALID: nothing is retried in a loop
    expect((await service.due(box.id, NOW)).messageIds).toEqual([]);
    await service.send({ messageId: id }, NOW);

    expect(send).toHaveBeenCalledTimes(1);
    expect(await row(id)).toMatchObject({
      status: 'APPROVED',
      sendingAt: null,
      reason: 'Mailbox paused',
    });
    expect(
      await ctx.prisma.salesMailbox.findUniqueOrThrow({
        where: { id: box.id },
        select: { status: true, statusReason: true },
      })
    ).toEqual({ status: 'INVALID', statusReason: '535 Authentication failed' });
    expect(
      (
        await ctx.prisma.salesEnrollment.findUniqueOrThrow({
          where: { id: e.enrollmentId },
        })
      ).status
    ).toBe('ACTIVE');
    const view = await service.outbox(ctx.a.id, { mailboxId: box.id }, NOW);
    expect(view.groups[0].items[0]).toMatchObject({
      id,
      state: 'held',
      reason: 'Mailbox paused',
    });
  });

  it('another permanent mailbox error fails the message and marks the mailbox INVALID', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e);
    vi.spyOn(channel, 'send').mockRejectedValue(
      new SalesChannelError('554 Transaction failed', true)
    );

    await service.send({ messageId: id }, NOW);

    expect(await row(id)).toMatchObject({
      status: 'FAILED',
      reason: '554 Transaction failed',
    });
    expect(
      (
        await ctx.prisma.salesMailbox.findUniqueOrThrow({
          where: { id: box.id },
        })
      ).status
    ).toBe('INVALID');
  });

  it('a timeout after DATA fails the message as not sure it was sent, never resent', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e);
    const send = vi
      .spyOn(channel, 'send')
      .mockRejectedValue(
        new SalesChannelError('Timeout', true, false, { uncertain: true })
      );

    await service.send({ messageId: id }, NOW);
    expect((await service.due(box.id, NOW)).messageIds).toEqual([]);
    await service.send({ messageId: id }, NOW);

    expect(send).toHaveBeenCalledTimes(1);
    expect(await row(id)).toMatchObject({ status: 'FAILED', reason: STALE });
    // not the mailbox's fault
    expect(
      (
        await ctx.prisma.salesMailbox.findUniqueOrThrow({
          where: { id: box.id },
        })
      ).status
    ).toBe('ACTIVE');
  });

  it('a refused recipient fails only the message, the mailbox stays active', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e);
    vi.spyOn(channel, 'send').mockRejectedValue(
      new SalesChannelError('550 5.1.1 No such user', true, true)
    );

    await service.send({ messageId: id }, NOW);

    expect(await row(id)).toMatchObject({
      status: 'FAILED',
      reason: '550 5.1.1 No such user',
    });
    expect(
      (
        await ctx.prisma.salesMailbox.findUniqueOrThrow({
          where: { id: box.id },
        })
      ).status
    ).toBe('ACTIVE');
  });

  it('a temporary error keeps the message approved for the next tick', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await approved(box.id, e);
    vi.spyOn(channel, 'send').mockRejectedValue(
      new SalesChannelError('421 Try again later', false)
    );

    await service.send({ messageId: id }, NOW);

    expect(await row(id)).toMatchObject({
      status: 'APPROVED',
      sendingAt: null,
    });
  });

  it('a BLOCKED message is listed as blocked and can be skipped, not approved', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await message(box.id, e, {
      status: 'BLOCKED',
      reason: 'On the opt-out list',
    });

    const view = await service.outbox(ctx.a.id, { mailboxId: box.id }, NOW);
    expect(view.counts).toEqual({ ready: 0, held: 0, blocked: 1 });
    expect(view.groups[0].items[0]).toMatchObject({
      id,
      status: 'BLOCKED',
      state: 'blocked',
      reason: 'On the opt-out list',
    });
    expect(
      (
        await service.outbox(ctx.a.id, { mailboxId: box.id, show: 'held' }, NOW)
      ).groups[0].items.map((i) => i.id)
    ).toEqual([id]);

    expect(await service.approve(ctx.a.id, ctx.a.admin, [id], NOW)).toEqual({
      approved: [],
      blocked: [],
      skipped: [id],
    });
    expect((await row(id)).status).toBe('BLOCKED');

    expect(await service.skip(ctx.a.id, ctx.a.admin, [id])).toEqual({
      skipped: [id],
    });
    expect((await row(id)).status).toBe('SKIPPED');
    // the sequence never goes on after a blocked e-mail
    expect(
      await ctx.prisma.salesEnrollment.findUniqueOrThrow({
        where: { id: e.enrollmentId },
        select: { status: true, stoppedReason: true },
      })
    ).toEqual({ status: 'STOPPED', stoppedReason: 'On the opt-out list' });
    expect(
      (await service.outbox(ctx.a.id, { mailboxId: box.id }, NOW)).groups
    ).toEqual([]);
  });

  it('a SENDING message older than 10 minutes becomes FAILED, never resent', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const stale = await approved(box.id, e, {
      status: 'SENDING',
      sendingAt: dayjs(NOW).subtract(11, 'minute').toDate(),
    });
    const recent = await approved(box.id, e, {
      stepId: e.sequence.steps[1].id,
      status: 'SENDING',
      sendingAt: dayjs(NOW).subtract(5, 'minute').toDate(),
    });
    const send = delivered();

    const due = await service.due(box.id, NOW);
    await service.send({ messageId: stale }, NOW);

    expect(due.messageIds).toEqual([]);
    expect(send).not.toHaveBeenCalled();
    expect(await row(stale)).toMatchObject({ status: 'FAILED', reason: STALE });
    expect((await row(recent)).status).toBe('SENDING');
  });

  it('editing re-checks variables', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const id = await message(box.id, e, {
      problem: 'MISSING_VARIABLE:first_name',
    });

    const missing = await service.edit(ctx.a.id, ctx.a.admin, id, {
      subject: 'For {{company}}',
      body: 'Hi {{first_name}}, is {{website}} yours? https://postiz.test/x',
    });
    expect(missing).toMatchObject({
      subject: 'For Acme',
      body: 'Hi Ana, is  yours? https://postiz.test/x',
      problem: 'MISSING_VARIABLE:website',
      links: ['https://postiz.test/x'],
      edited: true,
    });
    expect(
      (await service.approve(ctx.a.id, ctx.a.admin, [id], NOW)).skipped
    ).toEqual([id]);

    const fixed = await service.edit(ctx.a.id, ctx.a.admin, id, {
      subject: 'For {{company}}',
      body: 'Hi {{first_name}}',
    });
    expect(fixed).toMatchObject({ body: 'Hi Ana', problem: null });
    expect(
      (await service.approve(ctx.a.id, ctx.a.admin, [id], NOW)).approved
    ).toEqual([id]);

    // an approved message is no longer editable
    await expect(
      service.edit(ctx.a.id, ctx.a.admin, id, { subject: 'x', body: 'y' })
    ).rejects.toBeInstanceOf(HttpException);
    await expect(
      service.edit(ctx.b.id, ctx.b.admin, id, { subject: 'x', body: 'y' })
    ).rejects.toMatchObject({ status: 404 });
  });

  it('the outbox groups by sequence with ready, held and blocked counts', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const blockedE = await enrolled(box.id);
    const ready = await message(box.id, e);
    const held = await message(box.id, e, {
      stepId: e.sequence.steps[1].id,
      problem: 'MISSING_VARIABLE:first_name,website',
    });
    const blocked = await message(box.id, blockedE);
    await suppress('EMAIL', blockedE.email);

    const view = await service.outbox(ctx.a.id, { mailboxId: box.id }, NOW);

    expect(view.counts).toEqual({ ready: 1, held: 1, blocked: 1 });
    expect(view.kpis).toMatchObject({ waiting: 3 });
    const items = view.groups.flatMap((g) => g.items);
    expect(items.find((i) => i.id === ready)).toMatchObject({
      state: 'ready',
      reason: null,
      source: 'google',
      legalBasis: 'LEGITIMATE_INTEREST',
      contact: { name: 'Ana Souza' },
      company: { name: 'Acme' },
      mailbox: { id: box.id, address: box.address },
    });
    expect(items.find((i) => i.id === held)).toMatchObject({
      state: 'held',
      reason: 'Missing variable: first_name, website',
    });
    const blockedItem = items.find((i) => i.id === blocked)!;
    expect(blockedItem.state).toBe('blocked');
    expect(blockedItem.reason).toMatch(/^On the opt-out list since /);
    expect(view.groups.map((g) => g.sequence.id).sort()).toEqual(
      [e.sequence.id, blockedE.sequence.id].sort()
    );

    const onlyHeld = await service.outbox(
      ctx.a.id,
      { mailboxId: box.id, show: 'held' },
      NOW
    );
    expect(
      onlyHeld.groups
        .flatMap((g) => g.items)
        .map((i) => i.id)
        .sort()
    ).toEqual([held, blocked].sort());
    expect(
      (await service.outbox(ctx.b.id, { mailboxId: box.id }, NOW)).groups
    ).toEqual([]);
  });
});
