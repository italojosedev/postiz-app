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
import { TemporalService } from 'nestjs-temporal-core';
import { Prisma } from '@prisma/client';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import {
  SalesReplyService,
  effectiveEngagement,
} from '@gitroom/nestjs-libraries/database/prisma/sales/sales.reply.service';
import { SalesMailboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.mailbox.service';
import { SalesOutboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outbox.service';
import { SalesSequenceService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.sequence.service';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { SalesChannelManager } from '@gitroom/nestjs-libraries/sales-channels/sales.channel.manager';
import { SmtpImapChannel } from '@gitroom/nestjs-libraries/sales-channels/smtp/smtp.imap.channel';
import {
  IncomingMail,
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

const NOW = new Date('2026-12-08T13:00:00.000Z');

const SECRET = {
  smtpHost: 'smtp.fixture.test',
  smtpPort: 587,
  smtpSecure: false,
  imapHost: 'imap.fixture.test',
  imapPort: 993,
  user: 'lena@fixture.test',
  password: 'app-pass-secret',
};

const status = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 200;
  } catch (err: any) {
    return err.getStatus?.() ?? 500;
  }
};

describe('SalesReplyService', () => {
  let ctx: SalesOrgs;
  let prospect: ProspectService;
  let mailboxes: SalesMailboxService;
  let sales: SalesService;
  let service: SalesReplyService;
  let uid = 100;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'sales-reply-spec';
    ctx = await createSalesOrgs();
    prospect = new ProspectService(
      ctx.prospect,
      ctx.sales,
      { list: () => [] } as unknown as ProspectSourceManager,
      {} as TemporalService,
      {} as IbgeDirectory
    );
    const sequences = new SalesSequenceService(
      ctx.outreach,
      ctx.sales,
      ctx.prospect,
      {} as OrganizationRepository,
      prospect,
      temporal
    );
    mailboxes = new SalesMailboxService(
      ctx.outreach,
      ctx.sales,
      manager,
      temporal,
      {} as SalesOutboxService,
      {} as SalesReplyService
    );
    service = new SalesReplyService(
      ctx.outreach,
      ctx.sales,
      prospect,
      sequences,
      mailboxes
    );
    // poll() goes through the mailbox service, which asks this one back
    Object.assign(mailboxes, { _replyService: service });
    sales = new SalesService(prospect, ctx.sales, ctx.outreach);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  // A connected mailbox whose inbox was read before
  const mailbox = async () => {
    const id = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
    const { address } = await ctx.prisma.salesMailbox.update({
      where: { id },
      data: {
        address: `lena-${makeId(6).toLowerCase()}@clinic.test`,
        credentials: AuthService.fixedEncryption(JSON.stringify(SECRET)),
        lastUid: 10,
      },
      select: { address: true },
    });
    return { id, address };
  };

  // A deal IN_SEQUENCE whose contact Ana got the D1 (sent) and has the D5
  // waiting for approval
  const enrolled = async (mailboxId: string) => {
    const email = `ana@acme-${makeId(6).toLowerCase()}.test`;
    const companyId = await ctx.seedCompany(ctx.a.id, {
      name: 'Acme',
      domainKey: email.split('@')[1],
    });
    const dealId = await ctx.seedDeal(ctx.a.id, {
      companyId,
      stage: 'IN_SEQUENCE',
      furthestStage: 'IN_SEQUENCE',
    });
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
    const sequenceId = await ctx.seedSequence(ctx.a.id, ctx.a.admin, 2);
    const { id: enrollmentId } = await ctx.prisma.salesEnrollment.create({
      data: {
        organizationId: ctx.a.id,
        dealId,
        sequenceId,
        contactId,
        mailboxId,
        position: 1,
        createdById: ctx.a.admin,
      },
      select: { id: true },
    });
    const sentId = await ctx.seedOutbox(ctx.a.id, {
      enrollmentId,
      dealId,
      mailboxId,
      toEmail: email,
      status: 'SENT',
      sentAt: dayjs(NOW).subtract(2, 'day').toDate(),
      approvedById: ctx.a.admin,
      messageId: `<sales.${makeId(10)}@clinic.test>`,
    });
    const d5 = await ctx.seedOutbox(ctx.a.id, {
      enrollmentId,
      dealId,
      mailboxId,
      toEmail: email,
      position: 1,
    });
    const sent = await ctx.prisma.salesOutboxMessage.findUniqueOrThrow({
      where: { id: sentId },
    });

    return { dealId, contactId, enrollmentId, email, sent, d5 };
  };

  const incoming = (data: Partial<IncomingMail>): IncomingMail => ({
    uid: ++uid,
    messageId: `<reply-${makeId(10)}@acme.test>`,
    references: [],
    from: 'someone@else.test',
    subject: 'Re: An idea for Acme',
    text: 'Thanks',
    receivedAt: NOW,
    autoSubmitted: false,
    isBounce: false,
    ...data,
  });

  const poll = async (mailboxId: string, replies: IncomingMail[]) => {
    const fetch = vi.spyOn(channel, 'fetchReplies').mockResolvedValue({
      replies,
      lastUid: Math.max(10, ...replies.map((reply) => reply.uid)),
    });
    await mailboxes.poll({ mailboxId });
    return fetch;
  };

  const replyOf = (mailboxId: string, messageId: string) =>
    ctx.prisma.salesReply.findUniqueOrThrow({
      where: { mailboxId_messageId: { mailboxId, messageId } },
    });

  const deal = (id: string) =>
    ctx.prisma.salesDeal.findUniqueOrThrow({ where: { id } });
  const enrollment = (id: string) =>
    ctx.prisma.salesEnrollment.findUniqueOrThrow({ where: { id } });
  const message = (id: string) =>
    ctx.prisma.salesOutboxMessage.findUniqueOrThrow({ where: { id } });
  const activities = (dealId: string, kind?: string) =>
    ctx.prisma.salesActivity.findMany({
      where: { dealId, kind },
      orderBy: { at: 'asc' },
    });

  it('a reply with In-Reply-To of a sent message matches its deal', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({
      from: 'reception@acme.test',
      inReplyTo: e.sent.messageId!,
    });

    await poll(box.id, [mail]);

    expect(await replyOf(box.id, mail.messageId)).toMatchObject({
      organizationId: ctx.a.id,
      dealId: e.dealId,
      contactId: e.contactId,
      enrollmentId: e.enrollmentId,
      outboxMessageId: e.sent.id,
      fromEmail: 'reception@acme.test',
      kind: 'NEW',
    });
  });

  it("a reply from the contact's address matches when headers are missing", async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({ from: e.email.toUpperCase() });

    await poll(box.id, [mail]);

    expect(await replyOf(box.id, mail.messageId)).toMatchObject({
      dealId: e.dealId,
      contactId: e.contactId,
      enrollmentId: e.enrollmentId,
      outboxMessageId: null,
    });
  });

  it('a reply from an unknown address is unmatched', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({ from: `stranger-${makeId(6)}@nowhere.test` });

    await poll(box.id, [mail]);

    expect(await replyOf(box.id, mail.messageId)).toMatchObject({
      dealId: null,
      contactId: null,
      enrollmentId: null,
      kind: 'NEW',
    });
    expect((await deal(e.dealId)).stage).toBe('IN_SEQUENCE');
    expect((await enrollment(e.enrollmentId)).status).toBe('ACTIVE');
  });

  it('"Por favor, me remova da lista" suppresses the e-mail, blocks the D5 and moves the deal to Lost OPTED_OUT', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({
      from: e.email,
      inReplyTo: e.sent.messageId!,
      text: 'Por favor, me remova da lista.',
    });

    await poll(box.id, [mail]);

    const reply = await replyOf(box.id, mail.messageId);
    expect(reply).toMatchObject({ kind: 'OPT_OUT', detected: 'me remova' });
    const suppression = await ctx.prisma.salesSuppression.findFirstOrThrow({
      where: {
        organizationId: ctx.a.id,
        kind: 'EMAIL',
        valueHash: prospect.hashKey('EMAIL', e.email),
      },
    });
    expect(suppression).toMatchObject({
      reason: 'REPLY_OPT_OUT',
      replyId: reply.id,
    });
    expect(suppression.valueHint).not.toContain(e.email);
    expect(await message(e.d5)).toMatchObject({ status: 'BLOCKED' });
    expect(await enrollment(e.enrollmentId)).toMatchObject({
      status: 'STOPPED',
    });
    expect(await deal(e.dealId)).toMatchObject({
      stage: 'LOST',
      lostReason: 'OPTED_OUT',
    });
    const [optOut] = await activities(e.dealId, 'OPT_OUT');
    expect(optOut.meta).toMatchObject({ replyId: reply.id });
    expect(getHandle).toHaveBeenCalledWith(
      `sales_enrollment_${e.enrollmentId}`
    );
  });

  it('an opt-out of an e-mail already on the list leaves its row untouched', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    await ctx.sales.addSuppression(ctx.a.id, {
      kind: 'EMAIL',
      valueHash: prospect.hashKey('EMAIL', e.email),
      valueHint: 'a***@acme.test',
      reason: 'MANUAL',
    });
    const mail = incoming({ from: e.email, text: 'STOP' });

    await poll(box.id, [mail]);

    expect((await replyOf(box.id, mail.messageId)).kind).toBe('OPT_OUT');
    const rows = await ctx.prisma.salesSuppression.findMany({
      where: {
        organizationId: ctx.a.id,
        valueHash: prospect.hashKey('EMAIL', e.email),
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reason: 'MANUAL', replyId: null });
    expect((await message(e.d5)).status).toBe('BLOCKED');
  });

  it('"sair" inside the quoted original does not count', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({
      from: e.email,
      text: [
        'Obrigada, vou saira desta reunião e te ligo.',
        '',
        'Em ter., 8 de dez. de 2026 às 10:00, Lena <lena@clinic.test> escreveu:',
        '> Olá Ana, tive uma ideia.',
        '> Não quer mais receber? Responda SAIR ou acesse o link.',
      ].join('\n'),
    });

    await poll(box.id, [mail]);

    expect(await replyOf(box.id, mail.messageId)).toMatchObject({
      kind: 'NEW',
      detected: null,
    });
    expect((await deal(e.dealId)).stage).toBe('REPLIED');
    expect(
      await ctx.prisma.salesSuppression.count({
        where: {
          organizationId: ctx.a.id,
          valueHash: prospect.hashKey('EMAIL', e.email),
        },
      })
    ).toBe(0);
  });

  it('an auto-reply does not stop the sequence', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({
      from: e.email,
      subject: 'Resposta automática: An idea for Acme',
      text: 'Estou de férias até segunda. Para sair do escritório...',
      autoSubmitted: true,
    });

    await poll(box.id, [mail]);

    expect(await replyOf(box.id, mail.messageId)).toMatchObject({
      kind: 'OUT_OF_OFFICE',
      dealId: e.dealId,
    });
    expect((await enrollment(e.enrollmentId)).status).toBe('ACTIVE');
    expect((await message(e.d5)).status).toBe('WAITING_APPROVAL');
    expect(await deal(e.dealId)).toMatchObject({
      stage: 'IN_SEQUENCE',
      engagement: 0,
    });
  });

  it('a DSN bounce marks the message BOUNCED and the contact invalid and stops the enrollment', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const checkBounces = vi.spyOn(mailboxes, 'checkBounces');
    const mail = incoming({
      from: 'mailer-daemon@clinic.test',
      subject: 'Undelivered Mail Returned to Sender',
      text: 'The e-mail account that you tried to reach does not exist.',
      isBounce: true,
      bouncedRecipient: e.email,
    });

    await poll(box.id, [mail]);

    expect(await replyOf(box.id, mail.messageId)).toMatchObject({
      kind: 'BOUNCE',
      dealId: e.dealId,
      outboxMessageId: e.sent.id,
    });
    expect(await message(e.sent.id)).toMatchObject({
      status: 'BOUNCED',
      sentAt: e.sent.sentAt,
    });
    expect(
      (
        await ctx.prisma.salesContact.findUniqueOrThrow({
          where: { id: e.contactId },
        })
      ).emailStatus
    ).toBe('invalid');
    expect(await enrollment(e.enrollmentId)).toMatchObject({
      status: 'STOPPED',
      stoppedReason: 'E-mail bounced',
    });
    expect((await message(e.d5)).status).toBe('SKIPPED');
    expect(checkBounces).toHaveBeenCalledWith(box.id);
    // a bounce is not a reply of the person
    expect(await deal(e.dealId)).toMatchObject({
      stage: 'IN_SEQUENCE',
      engagement: 0,
    });
  });

  it('a plain reply moves IN_SEQUENCE to REPLIED and skips the rest', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({
      from: e.email,
      inReplyTo: e.sent.messageId!,
      text: 'Sounds interesting, can you call me tomorrow?',
    });

    await poll(box.id, [mail]);

    const reply = await replyOf(box.id, mail.messageId);
    expect(reply.kind).toBe('NEW');
    expect(reply.snippet).toBe(mail.text);
    expect(await enrollment(e.enrollmentId)).toMatchObject({
      status: 'STOPPED',
      stoppedReason: 'Replied',
    });
    expect((await message(e.d5)).status).toBe('SKIPPED');
    const row = await deal(e.dealId);
    expect(row).toMatchObject({
      stage: 'REPLIED',
      furthestStage: 'REPLIED',
      engagement: 30,
    });
    expect(row.engagementAt).not.toBeNull();
    const [stage] = await activities(e.dealId, 'STAGE');
    expect(stage.meta).toMatchObject({
      from: 'IN_SEQUENCE',
      to: 'REPLIED',
      replyId: reply.id,
    });
    const [replied] = await activities(e.dealId, 'REPLIED');
    expect(replied.meta).toMatchObject({ replyId: reply.id });

    // the detail says what Postiz did, from the activities of the reply
    const detail = await service.reply(ctx.a.id, reply.id);
    expect(detail.activities.map((a) => a.kind).sort()).toEqual([
      'REPLIED',
      'STAGE',
    ]);
    expect(detail.deal?.id).toBe(e.dealId);
    expect(await status(service.reply(ctx.b.id, reply.id))).toBe(404);
  });

  it('polling the same uid twice saves one reply', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({ from: e.email });

    await poll(box.id, [mail]);
    const fetch = await poll(box.id, [mail]);

    expect(fetch).toHaveBeenCalledWith(SECRET, mail.uid);
    expect(
      await ctx.prisma.salesReply.count({ where: { mailboxId: box.id } })
    ).toBe(1);
    expect(await deal(e.dealId)).toMatchObject({ engagement: 30 });
    const row = await ctx.prisma.salesMailbox.findUniqueOrThrow({
      where: { id: box.id },
    });
    expect(row.lastUid).toBe(mail.uid);
    expect(row.lastPolledAt).not.toBeNull();
  });

  it('a refused IMAP login marks the mailbox INVALID, which is not read again', async () => {
    const box = await mailbox();
    const fetch = vi.spyOn(channel, 'fetchReplies').mockRejectedValue(
      new SalesChannelError('The IMAP server refused the login.', true, false, {
        auth: true,
      })
    );

    await mailboxes.poll({ mailboxId: box.id });
    await mailboxes.poll({ mailboxId: box.id });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(
      await ctx.prisma.salesMailbox.findUniqueOrThrow({
        where: { id: box.id },
      })
    ).toMatchObject({
      status: 'INVALID',
      statusReason: 'The IMAP server refused the login.',
      lastUid: 10,
    });
  });

  it('classify INTERESTED adds the points once; linkToDeal applies the reply to that deal', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({ from: `boss-${makeId(6)}@nowhere.test` });
    await poll(box.id, [mail]);
    const reply = await replyOf(box.id, mail.messageId);

    expect(
      await status(
        service.linkToDeal(ctx.b.id, ctx.b.admin, reply.id, e.dealId)
      )
    ).toBe(404);
    await service.linkToDeal(ctx.a.id, ctx.a.user, reply.id, e.dealId);
    expect(await replyOf(box.id, mail.messageId)).toMatchObject({
      dealId: e.dealId,
      contactId: e.contactId,
    });
    expect(await deal(e.dealId)).toMatchObject({
      stage: 'REPLIED',
      engagement: 30,
    });
    expect((await enrollment(e.enrollmentId)).status).toBe('STOPPED');
    expect(
      await status(service.linkToDeal(ctx.a.id, ctx.a.user, reply.id, e.dealId))
    ).toBe(409);

    await service.classify(ctx.a.id, ctx.a.user, reply.id, 'INTERESTED');
    await service.classify(ctx.a.id, ctx.a.user, reply.id, 'NOT_NOW');
    await service.classify(ctx.a.id, ctx.a.user, reply.id, 'INTERESTED');

    expect(await replyOf(box.id, mail.messageId)).toMatchObject({
      kind: 'INTERESTED',
      classifiedById: ctx.a.user,
    });
    expect((await deal(e.dealId)).engagement).toBe(60);
    expect(
      await status(service.classify(ctx.b.id, ctx.b.admin, reply.id, 'NOT_NOW'))
    ).toBe(404);

    const list = await service.replies(ctx.a.id, {
      kind: 'INTERESTED',
      days: 30,
    });
    expect(list.map((r) => r.id)).toContain(reply.id);
    expect(
      (await service.replies(ctx.b.id, { days: 30 })).map((r) => r.id)
    ).not.toContain(reply.id);
  });

  it('an opt-out blocks an APPROVED next message and leaves a SENDING one as it is', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    await ctx.prisma.salesOutboxMessage.update({
      where: { id: e.d5 },
      data: { status: 'APPROVED', approvedById: ctx.a.admin },
    });
    const sending = await ctx.seedOutbox(ctx.a.id, {
      enrollmentId: e.enrollmentId,
      dealId: e.dealId,
      mailboxId: box.id,
      toEmail: e.email,
      position: 2,
      status: 'SENDING',
      approvedById: ctx.a.admin,
      sendingAt: NOW,
    });
    const mail = incoming({ from: e.email, text: 'sair' });

    await poll(box.id, [mail]);

    expect((await replyOf(box.id, mail.messageId)).kind).toBe('OPT_OUT');
    expect(await message(e.d5)).toMatchObject({
      status: 'BLOCKED',
      reason: 'On the opt-out list',
    });
    expect((await message(sending)).status).toBe('SENDING');
  });

  it('"SAIR" in answer to a subject about férias is an opt-out', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({
      from: e.email,
      subject: 'Re: Promoção de férias para a Acme',
      text: 'SAIR',
    });

    await poll(box.id, [mail]);

    expect(await replyOf(box.id, mail.messageId)).toMatchObject({
      kind: 'OPT_OUT',
      detected: 'sair',
    });
    expect((await deal(e.dealId)).stage).toBe('LOST');
  });

  it('out-of-office words in the text without the header are an auto-reply', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({
      from: e.email,
      subject: 'Re: An idea for Acme',
      text: 'Estive de férias, podemos falar?',
    });

    await poll(box.id, [mail]);

    expect((await replyOf(box.id, mail.messageId)).kind).toBe('OUT_OF_OFFICE');
    expect((await enrollment(e.enrollmentId)).status).toBe('ACTIVE');
  });

  it('a plain reply to a subject about férias is a reply', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({
      from: e.email,
      subject: 'RES: Promoção de férias para a Acme',
      text: 'Tenho interesse, me liga amanhã.',
    });

    await poll(box.id, [mail]);

    expect((await replyOf(box.id, mail.messageId)).kind).toBe('NEW');
    expect((await deal(e.dealId)).stage).toBe('REPLIED');
  });

  it('a snippet never cuts an emoji in two', async () => {
    const box = await mailbox();
    const mail = incoming({
      from: `emoji-${makeId(6)}@nowhere.test`,
      text: `${'a'.repeat(499)}😀 and more`,
    });

    await poll(box.id, [mail]);

    expect((await replyOf(box.id, mail.messageId)).snippet).toBe(
      `${'a'.repeat(499)}😀`
    );
    expect(
      (
        await ctx.prisma.salesMailbox.findUniqueOrThrow({
          where: { id: box.id },
        })
      ).lastUid
    ).toBe(mail.uid);
  });

  it('a reply that cannot be saved does not hold back the next one', async () => {
    const box = await mailbox();
    const bad = incoming({ from: `bad-${makeId(6)}@nowhere.test` });
    const good = incoming({ from: `good-${makeId(6)}@nowhere.test` });
    vi.spyOn(ctx.outreach, 'createReply').mockRejectedValueOnce(
      new Error('This row cannot be written')
    );

    await poll(box.id, [bad, good]);

    expect(
      await ctx.prisma.salesReply.findMany({
        where: { mailboxId: box.id },
        select: { messageId: true },
      })
    ).toEqual([{ messageId: good.messageId }]);
    expect(
      (
        await ctx.prisma.salesMailbox.findUniqueOrThrow({
          where: { id: box.id },
        })
      ).lastUid
    ).toBe(good.uid);
  });

  it('a lost database connection reads the reply again on the next poll', async () => {
    const box = await mailbox();
    const first = incoming({ from: `first-${makeId(6)}@nowhere.test` });
    const second = incoming({ from: `second-${makeId(6)}@nowhere.test` });
    vi.spyOn(ctx.outreach, 'createReply').mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError(
        'Server has closed the connection.',
        {
          code: 'P1017',
          clientVersion: 'test',
        }
      )
    );

    await poll(box.id, [first, second]);

    expect(
      await ctx.prisma.salesReply.count({ where: { mailboxId: box.id } })
    ).toBe(0);
    expect(
      (
        await ctx.prisma.salesMailbox.findUniqueOrThrow({
          where: { id: box.id },
        })
      ).lastUid
    ).toBe(first.uid - 1);

    await poll(box.id, [first, second]);
    expect(
      await ctx.prisma.salesReply.count({ where: { mailboxId: box.id } })
    ).toBe(2);
  });

  it('a database that cannot be reached reads the reply again on the next poll', async () => {
    const box = await mailbox();
    const first = incoming({ from: `first-${makeId(6)}@nowhere.test` });
    vi.spyOn(ctx.outreach, 'createReply').mockRejectedValueOnce(
      new Prisma.PrismaClientInitializationError(
        "Can't reach database server",
        'test'
      )
    );

    await poll(box.id, [first]);

    expect(
      (
        await ctx.prisma.salesMailbox.findUniqueOrThrow({
          where: { id: box.id },
        })
      ).lastUid
    ).toBe(first.uid - 1);
  });

  it('undo is refused for a USER', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({ from: e.email, text: 'STOP' });
    await poll(box.id, [mail]);
    const reply = await replyOf(box.id, mail.messageId);

    expect(
      await status(service.undoOptOut(ctx.a.id, ctx.a.user, reply.id, NOW))
    ).toBe(403);

    expect((await replyOf(box.id, mail.messageId)).kind).toBe('OPT_OUT');
    expect(
      await ctx.prisma.salesSuppression.count({
        where: { organizationId: ctx.a.id, replyId: reply.id },
      })
    ).toBe(1);
  });

  it('undo is refused for an unsubscribe-link opt-out', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const reply = await ctx.prisma.salesReply.create({
      data: {
        organizationId: ctx.a.id,
        mailboxId: box.id,
        dealId: e.dealId,
        messageId: `<reply-${makeId(10)}@acme.test>`,
        fromEmail: e.email,
        subject: 'Re: An idea',
        snippet: 'Thanks',
        kind: 'OPT_OUT',
        detected: null,
        receivedAt: NOW,
      },
    });
    await ctx.prisma.salesSuppression.create({
      data: {
        organizationId: ctx.a.id,
        kind: 'EMAIL',
        valueHash: prospect.hashKey('EMAIL', e.email),
        valueHint: 'a***@acme.test',
        reason: 'UNSUBSCRIBE_LINK',
        replyId: reply.id,
      },
    });

    expect(
      await status(service.undoOptOut(ctx.a.id, ctx.a.admin, reply.id, NOW))
    ).toBe(400);

    expect(
      await ctx.prisma.salesSuppression.count({
        where: { organizationId: ctx.a.id, replyId: reply.id },
      })
    ).toBe(1);
    expect(
      (
        await ctx.prisma.salesReply.findUniqueOrThrow({
          where: { id: reply.id },
        })
      ).kind
    ).toBe('OPT_OUT');
  });

  it('undo is refused after 7 days and for a reply that is not an opt-out', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({ from: e.email, text: 'STOP' });
    await poll(box.id, [mail]);
    const reply = await replyOf(box.id, mail.messageId);
    const plain = incoming({ from: 'x@else.test', text: 'Thanks' });
    await poll(box.id, [plain]);

    expect(
      await status(
        service.undoOptOut(
          ctx.a.id,
          ctx.a.admin,
          reply.id,
          dayjs(NOW).add(8, 'day').toDate()
        )
      )
    ).toBe(400);
    expect(
      await status(
        service.undoOptOut(
          ctx.a.id,
          ctx.a.admin,
          (
            await replyOf(box.id, plain.messageId)
          ).id,
          NOW
        )
      )
    ).toBe(400);
    expect((await replyOf(box.id, mail.messageId)).kind).toBe('OPT_OUT');
  });

  it('undo removes only the row the reply created and keeps the history', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    const mail = incoming({ from: e.email, text: 'STOP' });
    await poll(box.id, [mail]);
    const reply = await replyOf(box.id, mail.messageId);
    const otherHash = prospect.hashKey('EMAIL', `other-${makeId(6)}@else.test`);
    await ctx.sales.addSuppression(ctx.a.id, {
      kind: 'EMAIL',
      valueHash: otherHash,
      valueHint: 'o***@else.test',
      reason: 'MANUAL',
    });

    const view = await service.undoOptOut(ctx.a.id, ctx.a.admin, reply.id, NOW);

    expect(view.kind).toBe('NEW');
    expect(
      await ctx.prisma.salesSuppression.count({
        where: { organizationId: ctx.a.id, replyId: reply.id },
      })
    ).toBe(0);
    expect(
      await ctx.prisma.salesSuppression.count({
        where: { organizationId: ctx.a.id, valueHash: otherHash },
      })
    ).toBe(1);
    const [undone] = await activities(e.dealId, 'OPT_OUT_UNDONE');
    expect(undone).toMatchObject({ byId: ctx.a.admin });
    expect(undone.meta).toMatchObject({ replyId: reply.id, removed: 1 });
    expect(await activities(e.dealId, 'OPT_OUT')).toHaveLength(1);
    expect(await deal(e.dealId)).toMatchObject({ stage: 'LOST' });
    expect(await enrollment(e.enrollmentId)).toMatchObject({
      status: 'STOPPED',
    });
    expect((await message(e.d5)).status).toBe('BLOCKED');
    // a second undo finds a reply that is no longer an opt-out
    expect(
      await status(service.undoOptOut(ctx.a.id, ctx.a.admin, reply.id, NOW))
    ).toBe(400);
  });

  it('undo of an opt-out of an e-mail already on the list keeps that row', async () => {
    const box = await mailbox();
    const e = await enrolled(box.id);
    await ctx.sales.addSuppression(ctx.a.id, {
      kind: 'EMAIL',
      valueHash: prospect.hashKey('EMAIL', e.email),
      valueHint: 'a***@acme.test',
      reason: 'MANUAL',
    });
    const mail = incoming({ from: e.email, text: 'STOP' });
    await poll(box.id, [mail]);
    const reply = await replyOf(box.id, mail.messageId);

    const view = await service.undoOptOut(ctx.a.id, ctx.a.admin, reply.id, NOW);

    expect(view.kind).toBe('NEW');
    expect(
      await ctx.prisma.salesSuppression.count({
        where: {
          organizationId: ctx.a.id,
          valueHash: prospect.hashKey('EMAIL', e.email),
        },
      })
    ).toBe(1);
    const [undone] = await activities(e.dealId, 'OPT_OUT_UNDONE');
    expect(undone.meta).toMatchObject({ removed: 0 });
  });

  it('engagement 60 decays to 36 after 30 days', () => {
    const at = new Date('2026-11-08T13:00:00.000Z');

    expect(effectiveEngagement(60, at, at)).toBe(60);
    expect(effectiveEngagement(60, at, dayjs(at).add(30, 'day').toDate())).toBe(
      36
    );
    expect(effectiveEngagement(60, null, NOW)).toBe(60);
  });

  it('a deal with Fit 72 and Engagement 65 is Ready for a call', async () => {
    const fresh = await ctx.seedDeal(ctx.a.id);
    const old = await ctx.seedDeal(ctx.a.id);
    await ctx.prisma.salesDeal.update({
      where: { id: fresh },
      data: { fitScore: 72, engagement: 65, engagementAt: new Date() },
    });
    await ctx.prisma.salesDeal.update({
      where: { id: old },
      data: {
        fitScore: 72,
        engagement: 65,
        engagementAt: dayjs().subtract(30, 'day').toDate(),
      },
    });

    expect(await sales.deal(ctx.a.id, fresh)).toMatchObject({
      engagement: 65,
      ready: true,
    });
    // the stored 65 is worth 39 a month later
    expect(await sales.deal(ctx.a.id, old)).toMatchObject({
      engagement: 39,
      ready: false,
    });
  });

  it('moving to MEETING adds 40 once', async () => {
    const id = await ctx.seedDeal(ctx.a.id, { stage: 'REPLIED' });
    const move = (from: string, to: string) =>
      sales.moveStage(ctx.a.id, ctx.a.admin, id, { from, to } as any);

    await move('REPLIED', 'MEETING');
    expect((await deal(id)).engagement).toBe(40);

    await move('MEETING', 'QUALIFIED');
    await move('QUALIFIED', 'MEETING');
    expect((await deal(id)).engagement).toBe(40);
  });
});
