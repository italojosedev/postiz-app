import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import {
  RenderContext,
  SalesSequenceService,
} from '@gitroom/nestjs-libraries/database/prisma/sales/sales.sequence.service';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { TemporalService } from 'nestjs-temporal-core';
import {
  SalesSequenceDto,
  SalesSequenceStepDto,
} from '@gitroom/nestjs-libraries/dtos/sales/sales.sequence.dto';

const status = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 200;
  } catch (err: any) {
    return err.getStatus?.() ?? 500;
  }
};

const step = (
  overrides: Partial<SalesSequenceStepDto> = {}
): SalesSequenceStepDto => ({
  kind: 'EMAIL',
  dayOffset: 0,
  subject: 'Hello {{company}}',
  body: 'Hi {{first_name}}',
  ...overrides,
});

const ctx = (overrides: Partial<RenderContext> = {}): RenderContext => ({
  first_name: 'Ana',
  name: 'Ana Souza',
  company: 'Acme',
  city: 'Recife',
  rating: '4.8',
  reviews: '120',
  website: 'acme.test',
  sender_name: 'Lena',
  sender_company: 'Postiz',
  ...overrides,
});

describe('SalesSequenceService', () => {
  let fixture: SalesOrgs;
  let service: SalesSequenceService;

  beforeAll(async () => {
    fixture = await createSalesOrgs();
    service = new SalesSequenceService(
      fixture.outreach,
      fixture.sales,
      fixture.prospect,
      {
        getOrgById: (id: string) =>
          fixture.prisma.organization.findUnique({ where: { id } }),
      } as unknown as OrganizationRepository,
      {} as ProspectService,
      {} as TemporalService
    );
  });

  afterAll(async () => {
    await fixture.cleanup();
  });

  const dto = (steps: SalesSequenceStepDto[], locale: 'pt' | 'en' = 'pt') =>
    ({ name: 'Seq', locale, steps } as SalesSequenceDto);

  it('a WHATSAPP step is refused in B', async () => {
    const whatsapp = step({ dayOffset: 2, kind: 'WHATSAPP' as any });
    const errors = await validate(
      plainToInstance(SalesSequenceStepDto, whatsapp)
    );
    expect(errors.map(({ property }) => property)).toContain('kind');
    expect(
      await status(
        service.createSequence(
          fixture.a.id,
          fixture.a.admin,
          dto([step(), whatsapp])
        )
      )
    ).toBe(400);
  });

  it('dayOffset must increase', async () => {
    expect(
      await status(
        service.createSequence(
          fixture.a.id,
          fixture.a.admin,
          dto([step({ dayOffset: 3 }), step({ dayOffset: 3 })])
        )
      )
    ).toBe(400);
  });

  it('an asReply first step is refused', async () => {
    expect(
      await status(
        service.createSequence(
          fixture.a.id,
          fixture.a.admin,
          dto([step({ asReply: true })])
        )
      )
    ).toBe(400);
  });

  it('keeps step ids by position when a sequence is edited', async () => {
    const created = await service.createSequence(
      fixture.a.id,
      fixture.a.admin,
      dto([step(), step({ dayOffset: 3 }), step({ dayOffset: 6 })])
    );
    const ids = created.steps.map(({ id }) => id);
    const updated = await service.updateSequence(
      fixture.a.id,
      created.id,
      dto([step({ body: 'New' }), step({ dayOffset: 4 })])
    );
    expect(updated.steps.map(({ id }) => id)).toEqual(ids.slice(0, 2));
    expect(updated.steps[0].body).toBe('New');
  });

  it('warns when the first e-mail is long but still saves it', async () => {
    const created = await service.createSequence(
      fixture.a.id,
      fixture.a.admin,
      dto([step({ body: 'word '.repeat(81) })])
    );
    expect(created.warning).toBe(
      'The first e-mail has 81 words; short first e-mails get more replies.'
    );
  });

  it('render fills company and first_name', () => {
    const rendered = service.render(
      {
        subject: 'Hi {{company}}',
        body: 'Hello {{ first_name }}, see https://acme.test/a.',
      },
      ctx()
    );
    expect(rendered.subject).toBe('Hi Acme');
    expect(rendered.body).toBe('Hello Ana, see https://acme.test/a.');
    expect(rendered.links).toEqual(['https://acme.test/a']);
    expect(rendered.missing).toEqual([]);
  });

  it('an empty first_name is listed as missing', () => {
    const rendered = service.render(
      { body: 'Hi {{first_name}}' },
      ctx({ first_name: '' })
    );
    expect(rendered.missing).toEqual(['first_name']);
  });

  it('an unknown {{days_since_post}} is kept and listed as missing', () => {
    const rendered = service.render(
      { body: 'It was {{days_since_post}}' },
      ctx()
    );
    expect(rendered.body).toBe('It was {{days_since_post}}');
    expect(rendered.missing).toEqual(['days_since_post']);
  });

  it('the preset starts with a short e-mail and has a reply and a task', () => {
    for (const locale of ['pt', 'en']) {
      const steps = service.defaultSteps(locale);
      expect(steps[0].body.split(/\s+/).length).toBeLessThan(80);
      expect(steps.map(({ dayOffset }) => dayOffset)).toEqual([0, 2, 4, 8]);
      expect(steps[1].kind).toBe('TASK');
      expect(steps[2].asReply).toBe(true);
    }
  });

  it('the footer is pt for a pt sequence and names Google Maps for a google company', async () => {
    const companyId = await fixture.seedCompany(fixture.a.id, {
      source: 'google',
    });
    const dealId = await fixture.seedDeal(fixture.a.id, { companyId });
    const sequence = await service.createSequence(
      fixture.a.id,
      fixture.a.admin,
      dto([step()])
    );
    const [first] = await service.preview(fixture.a.id, sequence.id, dealId);
    expect(first.body).toContain(
      'Encontramos sua empresa em Google Maps. Não quer mais receber? Responda SAIR ou acesse (link para descadastro)'
    );

    const english = await service.createSequence(
      fixture.a.id,
      fixture.a.admin,
      dto([step()], 'en')
    );
    const [firstEn] = await service.preview(fixture.a.id, english.id, dealId);
    expect(firstEn.body).toContain(
      "We found your business on Google Maps. Don't want these e-mails? Reply STOP or visit (unsubscribe link)"
    );
  });

  it('names the import origin for a csv company', async () => {
    const companyId = await fixture.seedCompany(fixture.a.id, {
      source: 'csv',
    });
    const { id: searchId } = await fixture.prisma.prospectSearch.create({
      data: {
        organizationId: fixture.a.id,
        provider: 'csv',
        query: { text: 'Expo 2026', origin: 'Expo 2026', limit: 1 },
        createdById: fixture.a.admin,
      },
      select: { id: true },
    });
    await fixture.prisma.prospectCandidate.create({
      data: {
        organizationId: fixture.a.id,
        searchId,
        sourceRef: `csv:${companyId}`,
        companyId,
        review: 'ACCEPTED',
        raw: {},
      },
    });

    expect(
      await service.sourceOf(fixture.a.id, 'pt', {
        id: companyId,
        source: 'csv',
      })
    ).toBe('Expo 2026');
    expect(
      await service.sourceOf(fixture.a.id, 'en', { id: 'none', source: 'csv' })
    ).toBe('an imported list');
    expect(
      await service.sourceOf(fixture.a.id, 'en', { id: 'x', source: 'manual' })
    ).toBe('a referral');
  });

  it('preview renders every step for the deal', async () => {
    const companyId = await fixture.seedCompany(fixture.a.id, {
      name: 'Acme',
      source: 'cnpj',
    });
    const dealId = await fixture.seedDeal(fixture.a.id, { companyId });
    const sequence = await service.createSequence(
      fixture.a.id,
      fixture.a.admin,
      dto([
        step(),
        step({ kind: 'TASK', dayOffset: 2, subject: undefined, body: 'Call' }),
        step({ dayOffset: 4, asReply: true, subject: undefined }),
      ])
    );
    const steps = await service.preview(fixture.a.id, sequence.id, dealId);

    expect(steps).toHaveLength(3);
    expect(steps[0].subject).toBe('Hello Acme');
    expect(steps[0].missing).toEqual(['first_name']);
    expect(steps[0].body).toContain('Receita Federal (CNPJ)');
    expect(steps[1].body).toBe('Call');
    expect(
      await status(service.preview(fixture.b.id, sequence.id, dealId))
    ).toBe(404);
  });

  it('deleting a sequence stops its active enrollments', async () => {
    const dealId = await fixture.seedDeal(fixture.a.id);
    const mailboxId = await fixture.seedMailbox(fixture.a.id, fixture.a.admin);
    const sequenceId = await fixture.seedSequence(
      fixture.a.id,
      fixture.a.admin,
      2
    );
    const enrollmentId = await fixture.seedEnrollment(
      fixture.a.id,
      fixture.a.admin,
      { dealId, sequenceId, mailboxId }
    );
    const messageId = await fixture.seedOutbox(fixture.a.id, {
      enrollmentId,
      dealId,
      mailboxId,
      status: 'APPROVED',
    });
    const sent = await fixture.seedOutbox(fixture.a.id, {
      enrollmentId,
      dealId,
      mailboxId,
      stepId: 'other',
      status: 'SENT',
    });

    const [row] = (await service.sequences(fixture.a.id)).filter(
      ({ id }) => id === sequenceId
    );
    expect(row).toMatchObject({ steps: 2, activeEnrollments: 1, replies: 0 });

    expect(await status(service.deleteSequence(fixture.b.id, sequenceId))).toBe(
      404
    );
    await service.deleteSequence(fixture.a.id, sequenceId);

    const enrollment = await fixture.prisma.salesEnrollment.findUniqueOrThrow({
      where: { id: enrollmentId },
    });
    expect(enrollment).toMatchObject({
      status: 'STOPPED',
      stoppedReason: 'Sequence deleted',
    });
    const message = await fixture.prisma.salesOutboxMessage.findUniqueOrThrow({
      where: { id: messageId },
    });
    expect(message).toMatchObject({
      status: 'SKIPPED',
      reason: 'Sequence deleted',
    });
    expect(
      (
        await fixture.prisma.salesOutboxMessage.findUniqueOrThrow({
          where: { id: sent },
        })
      ).status
    ).toBe('SENT');
    expect(await status(service.sequence(fixture.a.id, sequenceId))).toBe(404);
  });
});
