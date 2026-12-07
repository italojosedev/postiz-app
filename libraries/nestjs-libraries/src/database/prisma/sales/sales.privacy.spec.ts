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
import { TemporalService } from 'nestjs-temporal-core';
import { WorkflowNotFoundError } from '@temporalio/common';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { SalesSequenceService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.sequence.service';
import { SalesPrivacyRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.privacy.repository';
import { SalesPrivacyService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.privacy.service';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { SalesOutboxStatus } from '@prisma/client';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';

const start = vi.fn();
// The erasure workflow a RUNNING row points at, running unless a spec says
const workflowStatus = vi.fn();
const getHandle = vi.fn(() => ({ describe: workflowStatus }));
const temporal = {
  client: { getRawClient: () => ({ workflow: { start, getHandle } }) },
} as unknown as TemporalService;

// The 12 first characters with the check digits that make them valid
const validCnpj = (base: string) =>
  Array.from({ length: 100 }, (_, i) => `${base}${String(i).padStart(2, '0')}`)
    .map((cnpj) => CnpjLookupProvider.normalize(cnpj))
    .find(Boolean)!;

type Person = {
  tag: string;
  email: string;
  phone: string;
  domain: string;
  cnpj: string;
  companyId: string;
  contactId: string;
  dealId: string;
  enrollmentId: string;
  activityIds: string[];
  messageIds: Record<string, string>;
  replyId: string;
};

describe('Sales privacy (LGPD)', () => {
  let ctx: SalesOrgs;
  let prospect: ProspectService;
  let sales: SalesService;
  let sequence: SalesSequenceService;
  let service: SalesPrivacyService;

  beforeAll(async () => {
    ctx = await createSalesOrgs();
    prospect = new ProspectService(
      ctx.prospect,
      ctx.sales,
      {} as ProspectSourceManager,
      {} as TemporalService,
      {} as IbgeDirectory
    );
    sales = new SalesService(prospect, ctx.sales, ctx.outreach);
    const organizations = {
      getOrgById: (id: string) =>
        ctx.prisma.organization.findUnique({ where: { id } }),
    } as unknown as OrganizationRepository;
    sequence = new SalesSequenceService(
      ctx.outreach,
      ctx.sales,
      ctx.prospect,
      organizations,
      prospect,
      temporal
    );
    service = new SalesPrivacyService(
      new SalesPrivacyRepository(
        new PrismaRepository<'salesCompany'>(ctx.prisma),
        new PrismaRepository<'salesContact'>(ctx.prisma),
        new PrismaRepository<'salesDeal'>(ctx.prisma),
        new PrismaRepository<'salesActivity'>(ctx.prisma),
        new PrismaRepository<'salesEnrollment'>(ctx.prisma),
        new PrismaRepository<'salesOutboxMessage'>(ctx.prisma),
        new PrismaRepository<'salesReply'>(ctx.prisma),
        new PrismaRepository<'prospectSearch'>(ctx.prisma),
        new PrismaRepository<'prospectCandidate'>(ctx.prisma),
        new PrismaRepository<'salesErasure'>(ctx.prisma),
        new PrismaTransaction(ctx.prisma)
      ),
      ctx.sales,
      sales,
      prospect,
      organizations,
      temporal
    );
  });

  afterEach(() => {
    start.mockReset();
    workflowStatus.mockReset();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  // A company, its contact and deal, an enrollment with one message per
  // status asked for, a reply, activities and a linked candidate
  const seedPerson = async (
    orgId: string,
    statuses: SalesOutboxStatus[] = ['WAITING_APPROVAL', 'SENT']
  ): Promise<Person> => {
    const tag = makeId(8).toLowerCase();
    const digits = String(Math.floor(10_000_000 + Math.random() * 89_999_999));
    const domain = `acme-${tag}.com.br`;
    const email = `joao.${tag}@${domain}`;
    const phone = `(11) 9${digits}`;
    const cnpj = validCnpj(`${digits}0001`);
    const userId = orgId === ctx.a.id ? ctx.a.admin : ctx.b.admin;

    const companyId = await ctx.seedCompany(orgId, {
      name: `Padaria ${tag}`,
      legalName: `Padaria ${tag} LTDA`,
      cnpj,
      placeId: `place-${tag}`,
      address: 'Rua A, 1',
      lat: -23.5,
      lng: -46.6,
      phone,
      phoneKey: prospect.normalizeKey('PHONE', phone),
      website: `https://${domain}`,
      domainKey: domain,
      sourceRef: `place-${tag}`,
      signals: { noWebsite: false },
    });
    const { id: contactId } = await ctx.prisma.salesContact.create({
      data: {
        organizationId: orgId,
        companyId,
        name: `João ${tag}`,
        role: 'Dono',
        email,
        emailKey: email,
        phone,
        phoneKey: prospect.normalizeKey('PHONE', phone),
        whatsappOptInSource: 'form',
        source: 'manual',
        legalBasis: 'LEGITIMATE_INTEREST',
      },
    });
    const dealId = await ctx.seedDeal(orgId, { companyId });
    await ctx.prisma.salesDeal.update({
      where: { id: dealId },
      data: { contactId, nextAction: 'Call João', lostNote: 'He said no' },
    });
    const activityIds = await Promise.all([
      ctx.prisma.salesActivity
        .create({
          data: {
            organizationId: orgId,
            dealId,
            kind: 'NOTE',
            body: 'João likes bread',
            meta: { email },
          },
        })
        .then((row) => row.id),
      ctx.prisma.salesActivity
        .create({
          data: {
            organizationId: orgId,
            contactId,
            kind: 'NOTE',
            body: 'Contact note',
            meta: { phone },
          },
        })
        .then((row) => row.id),
    ]);

    const mailboxId = await ctx.seedMailbox(orgId, userId);
    const sequenceId = await ctx.seedSequence(orgId, userId, 3);
    const { id: enrollmentId } = await ctx.prisma.salesEnrollment.create({
      data: {
        organizationId: orgId,
        dealId,
        sequenceId,
        contactId,
        mailboxId,
        createdById: userId,
      },
    });
    const messageIds: Record<string, string> = {};
    for (const [position, status] of statuses.entries()) {
      messageIds[status] = await ctx.seedOutbox(orgId, {
        enrollmentId,
        dealId,
        mailboxId,
        position,
        toEmail: email,
        subject: `Hello João ${tag}`,
        body: `Hi João ${tag}`,
        status,
        sendingAt: status === 'SENDING' ? new Date() : undefined,
      });
    }
    const { id: replyId } = await ctx.prisma.salesReply.create({
      data: {
        organizationId: orgId,
        mailboxId,
        dealId,
        contactId,
        enrollmentId,
        messageId: `<reply-${tag}@acme.test>`,
        fromEmail: email,
        subject: 'Re: Hello',
        snippet: 'Call me',
        kind: 'NEW',
        receivedAt: new Date(),
      },
    });

    const search = await ctx.prospect.createSearch(orgId, userId, {
      provider: 'google-places',
      query: { text: 'padaria', city: 'Sao Paulo', limit: 20 },
    });
    await ctx.prisma.prospectCandidate.create({
      data: {
        organizationId: orgId,
        searchId: search.id,
        sourceRef: `place-${tag}`,
        companyId,
        raw: { name: `Padaria ${tag}`, phone, email, contactName: 'João' },
      },
    });

    return {
      tag,
      email,
      phone,
      domain,
      cnpj,
      companyId,
      contactId,
      dealId,
      enrollmentId,
      activityIds,
      messageIds,
      replyId,
    };
  };

  // Runs a background erasure to its end, as the workflow would
  const runErase = async (erasureId: string) => {
    let batches = 0;
    while (!(await service.eraseBatch({ erasureId })).done) {
      batches++;
      expect(batches).toBeLessThan(100);
    }
    await service.finishErase({ erasureId });
    return batches;
  };

  const startedId = () => start.mock.calls[0][1].args[0].erasureId as string;

  it('find returns counts and masked hints only', async () => {
    const person = await seedPerson(ctx.a.id);

    const byEmail = await service.find(ctx.a.id, ctx.a.admin, {
      email: person.email.toUpperCase(),
    });
    expect(byEmail.counts).toEqual({
      companies: 0,
      contacts: 1,
      deals: 1,
      candidates: 0,
      messages: 2,
      replies: 1,
    });
    expect(byEmail.hints).toContain(`j***@${person.domain}`);

    const byDomain = await service.find(ctx.a.id, ctx.a.admin, {
      domain: `www.${person.domain}`,
    });
    expect(byDomain.counts).toEqual({
      companies: 1,
      contacts: 1,
      deals: 1,
      candidates: 1,
      messages: 2,
      replies: 1,
    });

    const byCnpj = await service.find(ctx.a.id, ctx.a.admin, {
      cnpj: person.cnpj.replace(/^(\d{2})(\d{3})(\d{3})/, '$1.$2.$3/'),
    });
    expect(byCnpj.counts).toEqual(byDomain.counts);

    // never a name, a full e-mail or a full phone
    const text = JSON.stringify(byDomain);
    expect(text).not.toContain(person.email);
    expect(text).not.toContain(prospect.normalizeKey('PHONE', person.phone)!);
    expect(text).not.toContain(person.tag + ' LTDA');
    expect(text).not.toContain('João');

    // soft-deleted rows count too
    await sales.deleteCompany(ctx.a.id, ctx.a.admin, person.companyId);
    expect(
      (await service.find(ctx.a.id, ctx.a.admin, { phone: person.phone }))
        .counts
    ).toMatchObject({ companies: 1, contacts: 1, deals: 1 });

    await expect(service.find(ctx.a.id, ctx.a.admin, {})).rejects.toMatchObject(
      { status: 400 }
    );
    await expect(
      service.find(ctx.a.id, ctx.a.admin, { email: 'not an e-mail' })
    ).rejects.toMatchObject({ status: 400 });
  });

  it('a USER cannot find or erase', async () => {
    const person = await seedPerson(ctx.a.id);
    const refused = {
      status: 403,
      message: 'Only an admin of this organization can do this.',
    };

    await expect(
      service.find(ctx.a.id, ctx.a.user, { email: person.email })
    ).rejects.toMatchObject(refused);
    await expect(
      service.erasePerson(ctx.a.id, ctx.a.user, { email: person.email })
    ).rejects.toMatchObject(refused);
    await expect(
      service.startErase(ctx.a.id, ctx.a.user, { kind: 'DELETED_ROWS' })
    ).rejects.toMatchObject(refused);
    await expect(service.erasures(ctx.a.id, ctx.a.user)).rejects.toMatchObject(
      refused
    );
    // an admin of another organization is not an admin here
    await expect(
      service.find(ctx.a.id, ctx.b.admin, { email: person.email })
    ).rejects.toMatchObject(refused);

    expect(
      await ctx.prisma.salesContact.findUniqueOrThrow({
        where: { id: person.contactId },
      })
    ).toMatchObject({ email: person.email, erasedAt: null });
    expect(start).not.toHaveBeenCalled();
  });

  it('erasing a person scrubs contact and company fields, soft-deleted rows included', async () => {
    const person = await seedPerson(ctx.a.id);
    const other = await seedPerson(ctx.a.id);
    await sales.deleteCompany(ctx.a.id, ctx.a.admin, person.companyId);
    const deletedAt = (
      await ctx.prisma.salesCompany.findUniqueOrThrow({
        where: { id: person.companyId },
      })
    ).deletedAt;
    // a candidate of another search that holds the contact's e-mail but is
    // linked to no company
    const linked = await ctx.prisma.prospectCandidate.findFirstOrThrow({
      where: { companyId: person.companyId },
    });
    const unlinked = await ctx.prisma.prospectCandidate.create({
      data: {
        organizationId: ctx.a.id,
        searchId: linked.searchId,
        sourceRef: `other-${person.tag}`,
        raw: {
          name: 'Other listing',
          email: person.email.toUpperCase(),
          contactName: 'João',
        },
      },
    });

    const result = await service.erasePerson(ctx.a.id, ctx.a.admin, {
      domain: person.domain,
    });
    expect(result.counts).toMatchObject({ companies: 1, contacts: 1 });

    const company = await ctx.prisma.salesCompany.findUniqueOrThrow({
      where: { id: person.companyId },
    });
    expect(company).toMatchObject({
      name: 'Erased',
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
      deletedAt,
    });
    expect(company.erasedAt).toBeInstanceOf(Date);

    const contact = await ctx.prisma.salesContact.findUniqueOrThrow({
      where: { id: person.contactId },
    });
    expect(contact).toMatchObject({
      name: null,
      role: null,
      email: null,
      emailKey: null,
      phone: null,
      phoneKey: null,
      whatsappOptInSource: null,
    });
    expect(contact.deletedAt).toBeInstanceOf(Date);
    expect(contact.erasedAt).toBeInstanceOf(Date);

    const deal = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id: person.dealId },
    });
    expect(deal).toMatchObject({ nextAction: null, lostNote: null });
    expect(deal.deletedAt).toBeInstanceOf(Date);

    // the company's candidate is deleted; one linked to no company keeps
    // no phone, e-mail or contact name
    expect(
      await ctx.prisma.prospectCandidate.count({ where: { id: linked.id } })
    ).toBe(0);
    expect(
      (
        await ctx.prisma.prospectCandidate.findUniqueOrThrow({
          where: { id: unlinked.id },
        })
      ).raw
    ).toEqual({ name: 'Other listing' });

    // the domain goes on the opt-out list as a hash and its hint
    const domainRow = await ctx.prisma.salesSuppression.findFirstOrThrow({
      where: {
        organizationId: ctx.a.id,
        kind: 'DOMAIN',
        valueHash: prospect.hashKey('DOMAIN', person.domain),
      },
    });
    expect(domainRow.reason).toBe('Deleted on request');

    // a PERSON erasure is written, with a masked hint
    const [erasure] = await ctx.prisma.salesErasure.findMany({
      where: { organizationId: ctx.a.id, kind: 'PERSON' },
      orderBy: { createdAt: 'desc' },
      take: 1,
    });
    expect(erasure).toMatchObject({
      status: 'DONE',
      hint: person.domain,
      byId: ctx.a.admin,
    });
    expect(erasure.counts).toMatchObject({ companies: 1, contacts: 1 });
    expect(erasure.finishedAt).toBeInstanceOf(Date);

    // another person is untouched
    expect(
      await ctx.prisma.salesContact.findUniqueOrThrow({
        where: { id: other.contactId },
      })
    ).toMatchObject({ email: other.email, erasedAt: null, deletedAt: null });
  });

  it('erasing a person deletes their replies and unsent messages and keeps the opt-out row', async () => {
    const person = await seedPerson(ctx.a.id, [
      'WAITING_APPROVAL',
      'APPROVED',
      'SENT',
      'SENDING',
    ]);
    await sales.addSuppression(ctx.a.id, ctx.a.admin, {
      kind: 'EMAIL',
      value: person.email,
      reason: 'Asked by phone',
    });
    const before = await ctx.prisma.salesSuppression.findFirstOrThrow({
      where: {
        organizationId: ctx.a.id,
        kind: 'EMAIL',
        valueHash: prospect.hashKey('EMAIL', person.email),
      },
    });

    await service.erasePerson(ctx.a.id, ctx.a.admin, { email: person.email });

    expect(
      await ctx.prisma.salesReply.count({ where: { id: person.replyId } })
    ).toBe(0);
    // only the SENDING message stays, scrubbed, for the stale-SENDING rule
    const left = await ctx.prisma.salesOutboxMessage.findMany({
      where: { enrollmentId: person.enrollmentId },
    });
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({
      id: person.messageIds.SENDING,
      status: 'SENDING',
      toEmail: '',
      subject: '',
      body: '',
    });
    // the enrollment it points at is stopped, not deleted
    expect(
      await ctx.prisma.salesEnrollment.findUniqueOrThrow({
        where: { id: person.enrollmentId },
      })
    ).toMatchObject({ status: 'STOPPED' });

    // the opt-out row already there is kept as it was; the phone is added
    expect(
      await ctx.prisma.salesSuppression.findUniqueOrThrow({
        where: { id: before.id },
      })
    ).toEqual(before);
    const phone = await ctx.prisma.salesSuppression.findFirstOrThrow({
      where: {
        organizationId: ctx.a.id,
        kind: 'PHONE',
        valueHash: prospect.hashKey(
          'PHONE',
          prospect.normalizeKey('PHONE', person.phone)!
        ),
      },
    });
    expect(phone.valueHint).toMatch(/^\+55 11 \*\*\*\*-\d{4}$/);
  });

  it('erasing a person clears the activity bodies of their deals', async () => {
    const person = await seedPerson(ctx.a.id);
    const other = await seedPerson(ctx.a.id);

    await service.erasePerson(ctx.a.id, ctx.a.admin, { phone: person.phone });

    const activities = await ctx.prisma.salesActivity.findMany({
      where: { id: { in: person.activityIds } },
    });
    expect(activities).toHaveLength(2);
    for (const activity of activities) {
      expect(activity).toMatchObject({ body: null, meta: null });
    }
    const kept = await ctx.prisma.salesActivity.findMany({
      where: { id: { in: other.activityIds } },
    });
    expect(kept.map((activity) => activity.body).sort()).toEqual([
      'Contact note',
      'João likes bread',
    ]);
  });

  it('a shared e-mail provider domain is refused', async () => {
    const email = `maria.${makeId(6).toLowerCase()}@gmail.com`;
    const { id: contactId } = await ctx.prisma.salesContact.create({
      data: {
        organizationId: ctx.a.id,
        name: 'Maria',
        email,
        emailKey: email,
        source: 'manual',
        legalBasis: 'LEGITIMATE_INTEREST',
      },
    });
    const count = () =>
      Promise.all([
        ctx.prisma.salesSuppression.count({
          where: { organizationId: ctx.a.id },
        }),
        ctx.prisma.salesErasure.count({ where: { organizationId: ctx.a.id } }),
      ]);
    const before = await count();
    const refused = {
      status: 400,
      message:
        'This is a shared e-mail provider — look the person up by e-mail instead',
    };

    await expect(
      service.find(ctx.a.id, ctx.a.admin, { domain: 'gmail.com' })
    ).rejects.toMatchObject(refused);
    await expect(
      service.erasePerson(ctx.a.id, ctx.a.admin, { domain: 'www.Gmail.com' })
    ).rejects.toMatchObject(refused);
    await expect(
      service.erasePerson(ctx.a.id, ctx.a.admin, {
        domain: 'https://hotmail.com/',
      })
    ).rejects.toMatchObject(refused);

    // nothing scrubbed, nothing opted out, no erasure written
    expect(
      await ctx.prisma.salesContact.findUniqueOrThrow({
        where: { id: contactId },
      })
    ).toMatchObject({ name: 'Maria', erasedAt: null, deletedAt: null });
    expect(await count()).toEqual(before);
    expect(
      await ctx.prisma.salesSuppression.count({
        where: {
          organizationId: ctx.a.id,
          kind: 'DOMAIN',
          valueHash: prospect.hashKey('DOMAIN', 'gmail.com'),
        },
      })
    ).toBe(0);
  });

  it('erase everything refuses a wrong organization name', async () => {
    const org = await ctx.prisma.organization.findUniqueOrThrow({
      where: { id: ctx.a.id },
    });

    await expect(
      service.startErase(ctx.a.id, ctx.a.admin, {
        kind: 'EVERYTHING',
        confirm: 'Another name',
      })
    ).rejects.toMatchObject({
      status: 400,
      message: 'Type the organization name to confirm',
    });
    await expect(
      service.startErase(ctx.a.id, ctx.a.admin, { kind: 'EVERYTHING' })
    ).rejects.toMatchObject({ status: 400 });
    expect(start).not.toHaveBeenCalled();
    expect(
      await ctx.prisma.salesErasure.count({
        where: { organizationId: ctx.a.id, kind: 'EVERYTHING' },
      })
    ).toBe(0);

    // the right name, with spaces around it, starts the workflow
    const { id } = await service.startErase(ctx.a.id, ctx.a.admin, {
      kind: 'EVERYTHING',
      confirm: `  ${org.name} `,
    });
    expect(start).toHaveBeenCalledWith(
      'salesPrivacyEraseWorkflow',
      expect.objectContaining({
        workflowId: `sales_erase_${id}`,
        taskQueue: 'main',
        args: [{ erasureId: id }],
      })
    );
    // closed without running, so organization A keeps its rows
    await service.failErase({ erasureId: id, reason: 'spec' });
    expect(
      await ctx.prisma.salesErasure.findUniqueOrThrow({ where: { id } })
    ).toMatchObject({ status: 'FAILED', failure: 'The erasure failed' });
  });

  it('erase everything deletes sales rows and keeps opt-outs, plans, sequences, mailboxes and keys', async () => {
    const orgId = ctx.b.id;
    const org = await ctx.prisma.organization.findUniqueOrThrow({
      where: { id: orgId },
    });
    const gone = await seedPerson(orgId);
    const sending = await seedPerson(orgId, ['SENT', 'SENDING']);
    // a win-back deal points at the lost deal it came from
    await ctx.prisma.salesDeal.create({
      data: {
        organizationId: orgId,
        companyId: gone.companyId,
        pipeline: 'WIN_BACK',
        winBackStage: 'ELIGIBLE',
        winBackOfId: gone.dealId,
        ownerId: ctx.b.admin,
      },
    });
    const planId = await ctx.seedPlan(orgId, ctx.b.admin);
    await ctx.prisma.prospectSourceAccount.create({
      data: {
        organizationId: orgId,
        provider: 'google-places',
        credentials: 'encrypted',
        status: 'CONNECTED',
      },
    });
    await ctx.prisma.prospectUsage.create({
      data: {
        organizationId: orgId,
        provider: 'google-places',
        sku: 'TEXT_SEARCH',
        month: '2026-12',
        count: 3,
      },
    });
    await sales.addSuppression(orgId, ctx.b.admin, {
      kind: 'EMAIL',
      value: 'someone@else.test',
      reason: 'Asked',
    });
    const kept = async () => ({
      suppression: await ctx.prisma.salesSuppression.count({
        where: { organizationId: orgId },
      }),
      plans: await ctx.prisma.salesPlan.count({
        where: { organizationId: orgId },
      }),
      sequences: await ctx.prisma.salesSequence.count({
        where: { organizationId: orgId },
      }),
      mailboxes: await ctx.prisma.salesMailbox.count({
        where: { organizationId: orgId },
      }),
      keys: await ctx.prisma.prospectSourceAccount.count({
        where: { organizationId: orgId },
      }),
      usage: await ctx.prisma.prospectUsage.count({
        where: { organizationId: orgId },
      }),
    });
    const before = await kept();
    const orgA = await ctx.prisma.salesContact.count({
      where: { organizationId: ctx.a.id },
    });

    const { id } = await service.startErase(orgId, ctx.b.admin, {
      kind: 'EVERYTHING',
      confirm: org.name,
    });
    await runErase(id);

    const where = { organizationId: orgId };
    expect(await ctx.prisma.salesReply.count({ where })).toBe(0);
    expect(await ctx.prisma.salesActivity.count({ where })).toBe(0);
    expect(await ctx.prisma.prospectCandidate.count({ where })).toBe(0);
    expect(await ctx.prisma.prospectSearch.count({ where })).toBe(0);
    // the person without a message in flight is gone entirely
    expect(
      await ctx.prisma.salesCompany.count({ where: { id: gone.companyId } })
    ).toBe(0);
    expect(
      await ctx.prisma.salesContact.count({ where: { id: gone.contactId } })
    ).toBe(0);
    expect(
      await ctx.prisma.salesDeal.count({ where: { id: gone.dealId } })
    ).toBe(0);
    // a message being sent right now is scrubbed and left, with the rows it
    // points at scrubbed instead of deleted
    expect(
      await ctx.prisma.salesOutboxMessage.findMany({ where })
    ).toMatchObject([
      { id: sending.messageIds.SENDING, toEmail: '', subject: '', body: '' },
    ]);
    expect(await ctx.prisma.salesEnrollment.findMany({ where })).toMatchObject([
      { id: sending.enrollmentId, status: 'STOPPED' },
    ]);
    expect(await ctx.prisma.salesContact.findMany({ where })).toMatchObject([
      { id: sending.contactId, email: null, name: null },
    ]);
    expect(await ctx.prisma.salesCompany.findMany({ where })).toMatchObject([
      { id: sending.companyId, name: 'Erased', cnpj: null },
    ]);
    expect(await ctx.prisma.salesDeal.findMany({ where })).toMatchObject([
      { id: sending.dealId, nextAction: null, lostNote: null },
    ]);

    // kept: the opt-out list (nothing added), plans, sequences, mailboxes,
    // source keys, usage and the erasure itself
    expect(await kept()).toEqual(before);
    expect(
      await ctx.prisma.salesPlan.findUniqueOrThrow({ where: { id: planId } })
    ).toMatchObject({ deletedAt: null });
    const erasure = await ctx.prisma.salesErasure.findUniqueOrThrow({
      where: { id },
    });
    expect(erasure).toMatchObject({ status: 'DONE', kind: 'EVERYTHING' });
    // deleted or scrubbed, each row counts once
    expect(erasure.counts).toEqual({
      companies: 2,
      contacts: 2,
      deals: 3,
      candidates: 2,
      messages: 4,
      replies: 2,
    });
    // organization A is untouched
    expect(
      await ctx.prisma.salesContact.count({
        where: { organizationId: ctx.a.id },
      })
    ).toBe(orgA);

    // a second run touches nothing
    start.mockReset();
    const again = await service.startErase(orgId, ctx.b.admin, {
      kind: 'EVERYTHING',
      confirm: org.name,
    });
    expect(await service.eraseBatch({ erasureId: again.id })).toEqual({
      done: true,
    });
  });

  it('only one erasure runs at a time', async () => {
    workflowStatus.mockResolvedValue({ status: { name: 'RUNNING' } });
    const { id } = await service.startErase(ctx.a.id, ctx.a.admin, {
      kind: 'DELETED_ROWS',
    });
    expect(start).toHaveBeenCalledTimes(1);

    await expect(
      service.startErase(ctx.a.id, ctx.a.admin, { kind: 'DELETED_ROWS' })
    ).rejects.toMatchObject({ status: 409 });
    expect(start).toHaveBeenCalledTimes(1);

    // the list shows it, with who ran it
    const [last] = await service.erasures(ctx.a.id, ctx.a.admin);
    expect(last).toMatchObject({
      id,
      kind: 'DELETED_ROWS',
      status: 'RUNNING',
      by: { name: 'Admin' },
    });

    await service.finishErase({ erasureId: id });
    const next = await service.startErase(ctx.a.id, ctx.a.admin, {
      kind: 'DELETED_ROWS',
    });
    await runErase(next.id);
  });

  it('a RUNNING erasure whose workflow is gone or closed no longer blocks a new one', async () => {
    for (const workflow of [
      () =>
        workflowStatus.mockRejectedValue(
          new WorkflowNotFoundError('not found', 'sales_erase_x', undefined)
        ),
      () =>
        workflowStatus.mockResolvedValue({ status: { name: 'TERMINATED' } }),
    ]) {
      const stale = await ctx.prisma.salesErasure.create({
        data: {
          organizationId: ctx.a.id,
          kind: 'DELETED_ROWS',
          byId: ctx.a.admin,
        },
        select: { id: true },
      });
      workflow();

      const { id } = await service.startErase(ctx.a.id, ctx.a.admin, {
        kind: 'DELETED_ROWS',
      });

      expect(getHandle).toHaveBeenCalledWith(`sales_erase_${stale.id}`);
      expect(
        await ctx.prisma.salesErasure.findUniqueOrThrow({
          where: { id: stale.id },
        })
      ).toMatchObject({ status: 'FAILED', failure: 'The erasure stopped' });
      expect(start).toHaveBeenLastCalledWith(
        'salesPrivacyEraseWorkflow',
        expect.objectContaining({ workflowId: `sales_erase_${id}` })
      );
      await service.finishErase({ erasureId: id });
    }
  });

  it('erasing a person opts the keys out before it scrubs, so a failed scrub loses none', async () => {
    const person = await seedPerson(ctx.a.id);
    vi.spyOn(SalesPrivacyRepository.prototype, 'eraseRows').mockRejectedValue(
      new Error('connection lost')
    );

    await expect(
      service.erasePerson(ctx.a.id, ctx.a.admin, { email: person.email })
    ).rejects.toThrow('connection lost');

    // the phone was only on the contact row, never typed
    expect(
      await ctx.prisma.salesSuppression.count({
        where: {
          organizationId: ctx.a.id,
          kind: 'PHONE',
          valueHash: prospect.hashKey(
            'PHONE',
            prospect.normalizeKey('PHONE', person.phone)!
          ),
        },
      })
    ).toBe(1);
  });

  it('the deleted-rows purge scrubs only soft-deleted rows and marks erasedAt', async () => {
    const live = await seedPerson(ctx.a.id);
    const deleted = await seedPerson(ctx.a.id);
    await sales.deleteCompany(ctx.a.id, ctx.a.admin, deleted.companyId);
    const snapshot = async (person: Person) => ({
      company: await ctx.prisma.salesCompany.findUniqueOrThrow({
        where: { id: person.companyId },
      }),
      contact: await ctx.prisma.salesContact.findUniqueOrThrow({
        where: { id: person.contactId },
      }),
      deal: await ctx.prisma.salesDeal.findUniqueOrThrow({
        where: { id: person.dealId },
      }),
      activities: await ctx.prisma.salesActivity.findMany({
        where: { id: { in: person.activityIds } },
        orderBy: { id: 'asc' },
      }),
      messages: await ctx.prisma.salesOutboxMessage.findMany({
        where: { dealId: person.dealId },
        orderBy: { id: 'asc' },
      }),
      replies: await ctx.prisma.salesReply.count({
        where: { id: person.replyId },
      }),
      candidates: await ctx.prisma.prospectCandidate.count({
        where: { companyId: person.companyId },
      }),
    });
    const liveBefore = await snapshot(live);
    expect(liveBefore.candidates).toBe(1);
    expect((await snapshot(deleted)).candidates).toBe(1);
    const suppression = await ctx.prisma.salesSuppression.count({
      where: { organizationId: ctx.a.id },
    });

    start.mockReset();
    await service.startErase(ctx.a.id, ctx.a.admin, { kind: 'DELETED_ROWS' });
    await runErase(startedId());

    const after = await snapshot(deleted);
    expect(after.company).toMatchObject({ name: 'Erased', phone: null });
    expect(after.company.erasedAt).toBeInstanceOf(Date);
    expect(after.contact).toMatchObject({ email: null, name: null });
    expect(after.contact.erasedAt).toBeInstanceOf(Date);
    expect(after.deal).toMatchObject({ nextAction: null, lostNote: null });
    for (const activity of after.activities) {
      expect(activity).toMatchObject({ body: null, meta: null });
    }
    expect(after.messages).toEqual([]);
    expect(after.candidates).toBe(0);
    expect(after.replies).toBe(0);
    expect(
      await ctx.prisma.salesEnrollment.count({
        where: { id: deleted.enrollmentId },
      })
    ).toBe(0);
    // the purge is not an opt-out
    expect(
      await ctx.prisma.salesSuppression.count({
        where: { organizationId: ctx.a.id },
      })
    ).toBe(suppression);

    // live rows are untouched
    expect(await snapshot(live)).toEqual(liveBefore);

    // a second run touches nothing
    const erasedBefore = await snapshot(deleted);
    start.mockReset();
    await service.startErase(ctx.a.id, ctx.a.admin, { kind: 'DELETED_ROWS' });
    expect(await runErase(startedId())).toBe(0);
    expect(await snapshot(deleted)).toEqual(erasedBefore);
    expect(await snapshot(live)).toEqual(liveBefore);
  });

  it('an enrollment erased mid-sequence ends without sending', async () => {
    const person = await seedPerson(ctx.a.id, ['SENT', 'APPROVED']);

    await service.erasePerson(ctx.a.id, ctx.a.admin, { email: person.email });

    expect(
      await ctx.prisma.salesEnrollment.count({
        where: { id: person.enrollmentId },
      })
    ).toBe(0);
    // the running enrollment workflow ends at its next tick
    expect(
      await sequence.advance({ enrollmentId: person.enrollmentId })
    ).toEqual({ next: 'done' });
    // and the mailbox's send claim finds no message to send
    expect(await ctx.outreach.claimForSending(person.messageIds.APPROVED)).toBe(
      0
    );
    expect(
      await ctx.prisma.salesOutboxMessage.count({
        where: { enrollmentId: person.enrollmentId },
      })
    ).toBe(0);
  });
});
