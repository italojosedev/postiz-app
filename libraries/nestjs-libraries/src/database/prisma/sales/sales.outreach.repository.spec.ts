import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';

describe('SalesOutreachRepository', () => {
  let ctx: SalesOrgs;

  beforeAll(async () => {
    ctx = await createSalesOrgs();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const seedOutbox = async (status: 'APPROVED' | 'SENDING' = 'APPROVED') => {
    const dealId = await ctx.seedDeal(ctx.a.id);
    const mailboxId = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
    const sequenceId = await ctx.seedSequence(ctx.a.id, ctx.a.admin, 2);
    const enrollmentId = await ctx.seedEnrollment(ctx.a.id, ctx.a.admin, {
      dealId,
      sequenceId,
      mailboxId,
    });
    const id = await ctx.seedOutbox(ctx.a.id, {
      enrollmentId,
      dealId,
      mailboxId,
      status,
      approvedById: ctx.a.admin,
    });

    return { id, sequenceId, enrollmentId };
  };

  it('a second claimForSending of the same message changes nothing', async () => {
    const { id } = await seedOutbox();

    expect(await ctx.outreach.claimForSending(id)).toBe(1);
    expect(await ctx.outreach.claimForSending(id)).toBe(0);

    const row = await ctx.prisma.salesOutboxMessage.findUnique({
      where: { id },
    });
    expect(row?.status).toBe('SENDING');
    expect(row?.sendingAt).not.toBeNull();
  });

  it('markSent only moves a SENDING message', async () => {
    const approved = await seedOutbox('APPROVED');
    expect(
      await ctx.outreach.markSent(approved.id, { messageId: '<a@x.test>' })
    ).toBe(0);

    const sending = await seedOutbox('SENDING');
    expect(
      await ctx.outreach.markSent(sending.id, { messageId: '<b@x.test>' })
    ).toBe(1);

    const row = await ctx.prisma.salesOutboxMessage.findUnique({
      where: { id: sending.id },
    });
    expect(row?.status).toBe('SENT');
    expect(row?.messageId).toBe('<b@x.test>');
    expect(row?.sentAt).not.toBeNull();
  });

  it('setStatus moves only from the listed statuses', async () => {
    const { id } = await seedOutbox('APPROVED');

    expect(
      await ctx.outreach.setStatus(id, ['SENDING'], 'FAILED', { reason: 'x' })
    ).toBe(0);
    expect(
      await ctx.outreach.setStatus(id, ['APPROVED'], 'BLOCKED', {
        reason: 'Suppressed',
      })
    ).toBe(1);
  });

  it('the mailbox view never contains credentials', async () => {
    const id = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);

    const list = await ctx.outreach.listMailboxes(ctx.a.id);
    const view = list.find((row) => row.id === id);
    expect(view).toBeDefined();
    expect(view).not.toHaveProperty('credentials');
    expect(await ctx.outreach.getMailbox(ctx.a.id, id)).not.toHaveProperty(
      'credentials'
    );
    expect(await ctx.outreach.getMailbox(ctx.b.id, id)).toBeNull();

    const written = await ctx.outreach.updateMailbox(ctx.a.id, id, {
      fromName: 'Renamed',
    });
    expect(Object.keys(written ?? {})).toEqual(['id']);

    expect(await ctx.outreach.getMailboxSecret(id)).toBe('encrypted');
  });

  it('a step position is unique per sequence', async () => {
    const sequenceId = await ctx.seedSequence(ctx.a.id, ctx.a.admin, 1);

    await expect(
      ctx.prisma.salesSequenceStep.create({
        data: {
          sequenceId,
          position: 0,
          kind: 'EMAIL',
          dayOffset: 0,
          body: 'dup',
        },
      })
    ).rejects.toThrow();
  });

  it('an enrollment is unique per deal and sequence', async () => {
    const dealId = await ctx.seedDeal(ctx.a.id);
    const mailboxId = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
    const sequenceId = await ctx.seedSequence(ctx.a.id, ctx.a.admin, 1);
    const input = { dealId, sequenceId, mailboxId };

    await ctx.seedEnrollment(ctx.a.id, ctx.a.admin, input);
    await expect(
      ctx.seedEnrollment(ctx.a.id, ctx.a.admin, input)
    ).rejects.toThrow();
  });

  it('deleting a sequence keeps its sent messages', async () => {
    const { id, sequenceId } = await seedOutbox('SENDING');
    await ctx.outreach.markSent(id, { messageId: '<c@x.test>' });

    expect(await ctx.outreach.deleteSequence(ctx.a.id, sequenceId)).toBe(1);

    expect(await ctx.outreach.getSequence(ctx.a.id, sequenceId)).toBeNull();
    const row = await ctx.prisma.salesOutboxMessage.findUnique({
      where: { id },
    });
    expect(row?.status).toBe('SENT');
  });
});
