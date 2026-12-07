import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ModuleRef } from '@nestjs/core';
import { randomUUID } from 'crypto';
import { TemporalService } from 'nestjs-temporal-core';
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
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

const manager = new SalesChannelManager({
  get: () => new SmtpImapChannel(),
} as unknown as ModuleRef);

const signal = vi.fn();
const temporal = {
  client: {
    getRawClient: () => ({ workflow: { getHandle: () => ({ signal }) } }),
  },
} as unknown as TemporalService;

const LINKS = ['https://acme.test/offer', 'https://acme.test/case'];

const status = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 200;
  } catch (err: any) {
    return err.getStatus?.() ?? 500;
  }
};

describe('SalesOutboxService public links', () => {
  let ctx: SalesOrgs;
  let service: SalesOutboxService;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'sales-public-spec';
    ctx = await createSalesOrgs();
    const prospect = new ProspectService(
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
    const mailboxes = new SalesMailboxService(
      ctx.outreach,
      ctx.sales,
      manager,
      temporal,
      {} as SalesOutboxService,
      {} as SalesReplyService
    );
    const replies = new SalesReplyService(
      ctx.outreach,
      ctx.sales,
      prospect,
      sequences,
      mailboxes
    );
    service = new SalesOutboxService(
      ctx.outreach,
      ctx.sales,
      prospect,
      sequences,
      mailboxes,
      replies
    );
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  // A deal IN_SEQUENCE with one message of the given kind and a next one
  // approved behind it
  const sent = async (
    overrides: Record<string, unknown> = { status: 'SENT', sentAt: new Date() }
  ) => {
    const email = `ana@acme-${makeId(6).toLowerCase()}.test`;
    const mailboxId = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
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
    const id = await ctx.seedOutbox(ctx.a.id, {
      enrollmentId,
      dealId,
      mailboxId,
      toEmail: email,
      links: LINKS,
      approvedById: ctx.a.admin,
      ...overrides,
    });
    const next = await ctx.seedOutbox(ctx.a.id, {
      enrollmentId,
      dealId,
      mailboxId,
      toEmail: email,
      position: 1,
      status: 'APPROVED',
      approvedById: ctx.a.admin,
    });
    return { id, next, dealId, enrollmentId, email, contactId };
  };

  const message = (id: string) =>
    ctx.prisma.salesOutboxMessage.findUniqueOrThrow({ where: { id } });
  const deal = (id: string) =>
    ctx.prisma.salesDeal.findUniqueOrThrow({ where: { id } });

  it('a click redirects to the stored link and counts once for engagement', async () => {
    const m = await sent();

    expect(await service.click(m.id, '1')).toBe(LINKS[1]);
    expect((await deal(m.dealId)).engagement).toBe(10);
    expect((await message(m.id)).clicks).toBe(1);

    expect(await service.click(m.id, '0')).toBe(LINKS[0]);
    expect((await message(m.id)).clicks).toBe(2);
    expect((await deal(m.dealId)).engagement).toBe(10);
  });

  it('an index outside links is 404, never a redirect', async () => {
    const m = await sent();
    await ctx.prisma.salesOutboxMessage.update({
      where: { id: m.id },
      data: { links: ['javascript:alert(1)', 'https://acme.test/ok'] },
    });

    expect(await service.click(m.id, '2')).toBeNull();
    expect(await service.click(m.id, '-1')).toBeNull();
    expect(await service.click(m.id, '1.5')).toBeNull();
    expect(await service.click(m.id, '0')).toBeNull();
    expect(await service.click('not-a-uuid', '1')).toBeNull();
    expect(await service.click(randomUUID(), '1')).toBeNull();
    expect((await message(m.id)).clicks).toBe(0);
  });

  it('a click on a message that was not sent is 404', async () => {
    const m = await sent({ status: 'APPROVED' });

    expect(await service.click(m.id, '0')).toBeNull();
    expect((await message(m.id)).clicks).toBe(0);
  });

  it("unsubscribe suppresses the e-mail and blocks the contact's next message", async () => {
    const m = await sent();

    expect(await service.unsubscribe(m.id)).toEqual({ ok: true });

    expect(
      await ctx.prisma.salesSuppression.count({
        where: { organizationId: ctx.a.id, reason: 'UNSUBSCRIBE_LINK' },
      })
    ).toBeGreaterThan(0);
    expect(
      (
        await ctx.prisma.salesEnrollment.findUniqueOrThrow({
          where: { id: m.enrollmentId },
        })
      ).status
    ).toBe('STOPPED');
    expect((await message(m.next)).status).toBe('BLOCKED');
    expect((await deal(m.dealId)).lostReason).toBe('OPTED_OUT');
    expect(
      await ctx.prisma.salesActivity.count({
        where: { dealId: m.dealId, kind: 'OPT_OUT' },
      })
    ).toBe(1);
    expect(await status(service.unsubscribe(randomUUID()))).toBe(404);
    expect(await status(service.unsubscribe('nope'))).toBe(404);
    const waiting = await sent({ status: 'WAITING_APPROVAL' });
    expect(await status(service.unsubscribe(waiting.id))).toBe(404);
  });

  it('unsubscribing twice answers ok', async () => {
    const m = await sent();

    expect(await service.unsubscribe(m.id)).toEqual({ ok: true });
    expect(await service.unsubscribe(m.id)).toEqual({ ok: true });
    expect(
      await ctx.prisma.salesActivity.count({
        where: { dealId: m.dealId, kind: 'OPT_OUT' },
      })
    ).toBe(1);
  });

  it('GET returns only the sender name', async () => {
    const m = await sent();
    const { name } = await ctx.prisma.organization.findUniqueOrThrow({
      where: { id: ctx.a.id },
      select: { name: true },
    });

    expect(await service.unsubscribeInfo(m.id)).toEqual({ sender: name });
    expect(await status(service.unsubscribeInfo(randomUUID()))).toBe(404);
  });
});
