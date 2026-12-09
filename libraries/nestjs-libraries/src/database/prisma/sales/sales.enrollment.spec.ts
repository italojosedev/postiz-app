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
import { Logger } from '@nestjs/common';
import { TemporalService } from 'nestjs-temporal-core';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import { SalesSequenceService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.sequence.service';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

const start = vi.fn();
const signal = vi.fn();
const getHandle = vi.fn(() => ({ signal }));
const temporal = {
  client: { getRawClient: () => ({ workflow: { start, getHandle } }) },
} as unknown as TemporalService;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = new Date('2026-12-07T12:00:00.000Z');
const at = (days: number, hours = 0) =>
  dayjs(T0).add(days, 'day').add(hours, 'hour').toDate();

type Step = {
  kind: 'EMAIL' | 'TASK';
  dayOffset: number;
  subject?: string | null;
  body: string;
  asReply?: boolean;
};

const D1: Step = {
  kind: 'EMAIL',
  dayOffset: 0,
  subject: 'An idea for {{company}}',
  body: 'Hi {{first_name}}, see https://postiz.test/offer.',
};
const D5_REPLY: Step = {
  kind: 'EMAIL',
  dayOffset: 4,
  subject: null,
  body: 'Hi {{first_name}}, following up.',
  asReply: true,
};
const D3_TASK: Step = {
  kind: 'TASK',
  dayOffset: 2,
  body: 'Call {{name}} at {{company}}',
};

describe('Sales enrollment', () => {
  let ctx: SalesOrgs;
  let prospect: ProspectService;
  let service: SalesSequenceService;
  let mailboxId: string;

  beforeAll(async () => {
    ctx = await createSalesOrgs();
    prospect = new ProspectService(
      ctx.prospect,
      ctx.sales,
      {} as ProspectSourceManager,
      {} as TemporalService,
      {} as IbgeDirectory
    );
    service = new SalesSequenceService(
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
    mailboxId = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    start.mockReset();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const sequence = async (steps: Step[]) => {
    const { id } = await ctx.prisma.salesSequence.create({
      data: {
        organizationId: ctx.a.id,
        name: `Sequence ${makeId(6)}`,
        locale: 'en',
        createdById: ctx.a.admin,
        steps: {
          create: steps.map((step, position) => ({
            position,
            kind: step.kind,
            dayOffset: step.dayOffset,
            subject: step.subject ?? null,
            body: step.body,
            asReply: !!step.asReply,
          })),
        },
      },
      select: { id: true },
    });
    return id;
  };

  // A NEW deal whose contact is Ana Souza, with this e-mail
  const deal = async (email: string | null = `ana-${makeId(6)}@acme.test`) => {
    const companyId = await ctx.seedCompany(ctx.a.id, { name: 'Acme' });
    const dealId = await ctx.seedDeal(ctx.a.id, { companyId });
    const { id: contactId } = await ctx.prisma.salesContact.create({
      data: {
        organizationId: ctx.a.id,
        companyId,
        name: 'Ana Souza',
        email,
        emailKey: email,
        source: 'manual',
        legalBasis: 'LEGITIMATE_INTEREST',
      },
      select: { id: true },
    });
    await ctx.prisma.salesDeal.update({
      where: { id: dealId },
      data: { contactId },
    });
    return { dealId, contactId };
  };

  // An enrollment that started at T0, without going through enroll
  const enrollment = async (steps: Step[]) => {
    const sequenceId = await sequence(steps);
    const { dealId, contactId } = await deal();
    const { id } = await ctx.prisma.salesEnrollment.create({
      data: {
        organizationId: ctx.a.id,
        dealId,
        sequenceId,
        contactId,
        mailboxId,
        startedAt: T0,
        createdById: ctx.a.admin,
      },
      select: { id: true },
    });
    return { id, dealId, sequenceId };
  };

  const messages = (enrollmentId: string) =>
    ctx.prisma.salesOutboxMessage.findMany({
      where: { enrollmentId },
      orderBy: { position: 'asc' },
    });

  const sent = (id: string, sentAt: Date, messageId = `<${makeId(8)}@x>`) =>
    ctx.prisma.salesOutboxMessage.update({
      where: { id },
      data: { status: 'SENT', sentAt, messageId },
    });

  it('enrolling a deal without e-mail skips it with NO_EMAIL', async () => {
    const sequenceId = await sequence([D1]);
    const { dealId } = await deal(null);

    const result = await service.enroll(ctx.a.id, ctx.a.admin, {
      sequenceId,
      dealIds: [dealId],
    });

    expect(result).toEqual({
      enrolled: [],
      skipped: [{ dealId, reason: 'NO_EMAIL' }],
    });
    expect(start).not.toHaveBeenCalled();
  });

  it('a suppressed domain skips with SUPPRESSED', async () => {
    const domain = `blocked-${makeId(6).toLowerCase()}.test`;
    await ctx.sales.addSuppression(ctx.a.id, {
      kind: 'DOMAIN',
      valueHash: prospect.hashKey('DOMAIN', domain),
      valueHint: domain,
      reason: 'MANUAL',
    });
    const sequenceId = await sequence([D1]);
    const { dealId } = await deal(`ana@${domain}`);

    const result = await service.enroll(ctx.a.id, ctx.a.admin, {
      sequenceId,
      dealIds: [dealId],
    });

    expect(result.skipped).toEqual([{ dealId, reason: 'SUPPRESSED' }]);
    expect(await ctx.prisma.salesEnrollment.count({ where: { dealId } })).toBe(
      0
    );
  });

  it('a deal already in a sequence skips with ALREADY_ACTIVE', async () => {
    const { dealId } = await enrollment([D1]);
    const other = await sequence([D1]);

    const result = await service.enroll(ctx.a.id, ctx.a.admin, {
      sequenceId: other,
      dealIds: [dealId],
    });

    expect(result.skipped).toEqual([{ dealId, reason: 'ALREADY_ACTIVE' }]);
  });

  it('enroll moves NEW to IN_SEQUENCE and writes STAGE and ENROLLED activities', async () => {
    const sequenceId = await sequence([D1]);
    const { dealId } = await deal();

    const result = await service.enroll(ctx.a.id, ctx.a.admin, {
      sequenceId,
      dealIds: [dealId],
    });

    expect(result.skipped).toEqual([]);
    expect(result.enrolled).toEqual([dealId]);
    const row = await ctx.prisma.salesEnrollment.findFirstOrThrow({
      where: { dealId, sequenceId },
    });
    expect(row).toMatchObject({ status: 'ACTIVE', mailboxId, position: 0 });
    expect(start).toHaveBeenCalledWith(
      'salesSequenceWorkflow',
      expect.objectContaining({
        workflowId: `sales_enrollment_${row.id}`,
        args: [{ enrollmentId: row.id }],
      })
    );

    const moved = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id: dealId },
    });
    expect(moved.stage).toBe('IN_SEQUENCE');
    expect(moved.furthestStage).toBe('IN_SEQUENCE');
    const kinds = (
      await ctx.prisma.salesActivity.findMany({ where: { dealId } })
    ).map(({ kind }) => kind);
    expect(kinds.sort()).toEqual(['ENROLLED', 'STAGE']);
  });

  it('a workflow that cannot start stops the enrollment and skips the deal', async () => {
    start.mockRejectedValueOnce(new Error('Temporal down'));
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const sequenceId = await sequence([D1]);
    const { dealId } = await deal();

    const result = await service.enroll(ctx.a.id, ctx.a.admin, {
      sequenceId,
      dealIds: [dealId],
    });

    expect(result).toEqual({
      enrolled: [],
      skipped: [{ dealId, reason: 'COULD_NOT_START' }],
    });
    expect(logged).toHaveBeenCalled();
    expect(
      await ctx.prisma.salesEnrollment.findFirstOrThrow({ where: { dealId } })
    ).toMatchObject({ status: 'STOPPED', stoppedReason: 'Could not start' });
    expect(
      (await ctx.prisma.salesDeal.findUniqueOrThrow({ where: { id: dealId } }))
        .stage
    ).toBe('NEW');
  });

  it('advance creates the D1 message once even when called twice', async () => {
    const { id } = await enrollment([D1, D5_REPLY]);

    expect(await service.advance({ enrollmentId: id }, T0)).toEqual({
      next: 'wait',
      ms: 6 * HOUR,
    });
    await service.advance({ enrollmentId: id }, T0);

    const rows = await messages(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: 'WAITING_APPROVAL',
      position: 0,
      subject: 'An idea for Acme',
      body: 'Hi Ana, see https://postiz.test/offer.',
      links: ['https://postiz.test/offer'],
      problem: null,
      dueAt: T0,
    });
    expect(rows[0].toEmail).toMatch(/@acme\.test$/);
  });

  it('the D5 reply waits 6 hours while D1 is not sent', async () => {
    const { id } = await enrollment([D1, D5_REPLY]);
    await service.advance({ enrollmentId: id }, T0);

    const [d1] = await messages(id);
    await ctx.prisma.salesOutboxMessage.update({
      where: { id: d1.id },
      data: { status: 'APPROVED' },
    });

    expect(await service.advance({ enrollmentId: id }, at(10))).toEqual({
      next: 'wait',
      ms: 6 * HOUR,
    });
    expect(await messages(id)).toHaveLength(1);
  });

  it('D5 is due 4 days after D1 was sent', async () => {
    const { id } = await enrollment([D1, D5_REPLY]);
    await service.advance({ enrollmentId: id }, T0);
    const [d1] = await messages(id);
    await sent(d1.id, at(1), '<d1@acme.test>');

    expect(await service.advance({ enrollmentId: id }, at(2))).toEqual({
      next: 'wait',
      ms: 3 * DAY,
    });
    expect(await messages(id)).toHaveLength(1);

    await service.advance({ enrollmentId: id }, at(5));
    const [, d5] = await messages(id);
    expect(d5).toMatchObject({
      position: 1,
      status: 'WAITING_APPROVAL',
      dueAt: at(5),
      subject: 'Re: An idea for Acme',
      body: 'Hi Ana, following up.',
      inReplyTo: '<d1@acme.test>',
    });
  });

  it("a TASK step sets the deal's next action", async () => {
    const { id, dealId } = await enrollment([D1, D3_TASK]);
    await service.advance({ enrollmentId: id }, T0);
    const [d1] = await messages(id);
    await sent(d1.id, T0);

    expect(await service.advance({ enrollmentId: id }, at(2))).toEqual({
      next: 'wait',
      ms: 6 * HOUR,
    });

    const row = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id: dealId },
    });
    expect(row.nextAction).toBe('Call Ana Souza at Acme');
    expect(row.nextActionAt).toEqual(at(2));
    const task = await ctx.prisma.salesActivity.findFirstOrThrow({
      where: { dealId, kind: 'TASK' },
    });
    expect(task.body).toBe('Call Ana Souza at Acme');
    expect(await messages(id)).toHaveLength(1);
  });

  it('a stopped enrollment returns done', async () => {
    const { id } = await enrollment([D1, D5_REPLY]);
    await service.advance({ enrollmentId: id }, T0);

    await service.stopEnrollment(ctx.a.id, ctx.a.admin, id, 'Stopped by hand');

    expect(
      await ctx.prisma.salesEnrollment.findUniqueOrThrow({ where: { id } })
    ).toMatchObject({ status: 'STOPPED', stoppedReason: 'Stopped by hand' });
    expect((await messages(id))[0]).toMatchObject({
      status: 'SKIPPED',
      reason: 'Stopped by hand',
    });
    expect(getHandle).toHaveBeenCalledWith(`sales_enrollment_${id}`);
    expect(signal).toHaveBeenCalledWith('salesEnrollmentPoke');
    expect(await service.advance({ enrollmentId: id }, at(1))).toEqual({
      next: 'done',
    });

    // erased under a running workflow (R6)
    expect(
      await service.advance({ enrollmentId: 'no-such-enrollment' }, at(1))
    ).toEqual({ next: 'done' });

    // another organization cannot stop it
    const other = await enrollment([D1]);
    await expect(
      service.stopEnrollment(ctx.b.id, ctx.b.admin, other.id, 'Nope')
    ).rejects.toMatchObject({ status: 404 });
  });

  it('the last step completing marks the enrollment DONE', async () => {
    const { id } = await enrollment([D1]);
    await service.advance({ enrollmentId: id }, T0);
    const [d1] = await messages(id);
    await sent(d1.id, at(1));

    expect(await service.advance({ enrollmentId: id }, at(1))).toEqual({
      next: 'done',
    });
    expect(
      (await ctx.prisma.salesEnrollment.findUniqueOrThrow({ where: { id } }))
        .status
    ).toBe('DONE');
  });

  it('a won deal stops its enrollment and gets no more e-mails', async () => {
    const { id, dealId } = await enrollment([D1, D5_REPLY]);
    await service.advance({ enrollmentId: id }, T0);
    const [d1] = await messages(id);
    await sent(d1.id, T0);
    await ctx.prisma.salesDeal.update({
      where: { id: dealId },
      data: { stage: 'WON' },
    });

    expect(await service.advance({ enrollmentId: id }, at(5))).toEqual({
      next: 'done',
    });
    expect(
      await ctx.prisma.salesEnrollment.findUniqueOrThrow({ where: { id } })
    ).toMatchObject({ status: 'STOPPED', stoppedReason: 'Deal closed' });
    expect(await messages(id)).toHaveLength(1);
  });

  it('losing a deal after a TASK step does not make the next e-mail due', async () => {
    const { id, dealId } = await enrollment([D1, D3_TASK, D5_REPLY]);
    await service.advance({ enrollmentId: id }, T0);
    const [d1] = await messages(id);
    await sent(d1.id, T0);
    await service.advance({ enrollmentId: id }, at(2));
    await ctx.prisma.salesDeal.update({
      where: { id: dealId },
      data: { stage: 'LOST', lostReason: 'NOT_ICP' },
    });
    await ctx.prisma.salesActivity.create({
      data: { organizationId: ctx.a.id, dealId, kind: 'LOST', at: at(2, 1) },
    });

    expect(await service.advance({ enrollmentId: id }, at(4, 2))).toEqual({
      next: 'done',
    });
    expect(
      await ctx.prisma.salesEnrollment.findUniqueOrThrow({ where: { id } })
    ).toMatchObject({ status: 'STOPPED', stoppedReason: 'Deal closed' });
    expect(await messages(id)).toHaveLength(1);
  });

  it('a FAILED previous e-mail stops the enrollment', async () => {
    const { id, dealId } = await enrollment([D1, D5_REPLY]);
    await service.advance({ enrollmentId: id }, T0);
    const [d1] = await messages(id);
    await ctx.prisma.salesOutboxMessage.update({
      where: { id: d1.id },
      data: { status: 'FAILED' },
    });
    const waiting = await ctx.seedOutbox(ctx.a.id, {
      enrollmentId: id,
      dealId,
      mailboxId,
    });

    expect(await service.advance({ enrollmentId: id }, at(10))).toEqual({
      next: 'done',
    });
    expect(
      await ctx.prisma.salesEnrollment.findUniqueOrThrow({ where: { id } })
    ).toMatchObject({ status: 'STOPPED', stoppedReason: 'E-mail failed' });
    expect(
      await ctx.prisma.salesOutboxMessage.findUniqueOrThrow({
        where: { id: waiting },
      })
    ).toMatchObject({ status: 'SKIPPED', reason: 'E-mail failed' });
    expect(await messages(id)).toHaveLength(2);
  });
});
