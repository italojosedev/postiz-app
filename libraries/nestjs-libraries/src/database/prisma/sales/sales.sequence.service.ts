import { HttpException, Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import {
  TypedSearchAttributes,
  WorkflowNotFoundError,
} from '@temporalio/common';
import { TemporalService } from 'nestjs-temporal-core';
import {
  SalesEnrollment,
  SalesOutboxStatus,
  SalesPipeline,
  SalesSequenceStep,
  SalesStage,
  SalesWinBackStage,
} from '@prisma/client';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { ProspectRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.repository';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import {
  DEAL_CLOSED,
  isLive,
} from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { organizationId } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';
import {
  SalesOutreachRepository,
  SequenceStepInput,
} from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outreach.repository';
import { SalesRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.repository';
import {
  SEQUENCE_STEP_KINDS,
  SalesSequenceDto,
} from '@gitroom/nestjs-libraries/dtos/sales/sales.sequence.dto';

export const SEQUENCE_MAX_STEPS = 7;
export const FIRST_EMAIL_MAX_WORDS = 80;
export const SEQUENCE_VARIABLES = [
  'first_name',
  'name',
  'company',
  'city',
  'rating',
  'reviews',
  'website',
  'sender_name',
  'sender_company',
] as const;

// A step waiting on a person (an e-mail to approve or send, a task to do)
// is looked at again after this, or sooner when the workflow is poked
export const ENROLLMENT_RECHECK_HOURS = 6;
export const TASK_DONE_AFTER_DAYS = 2;

// A link in an e-mail body, and the punctuation after it that is not part
// of it. The sender rewrites the same links that render stored
export const LINK = /https?:\/\/[^\s<>"']+/g;
export const LINK_END = /[.,;:!?)\]]+$/;

// Why an enrollment stopped or a message was not sent, stored on the row and
// compared across the sales services
export const SEQUENCE_DELETED = 'Sequence deleted';
export const DEAL_DELETED = 'Deal deleted';
export const ON_OPT_OUT_LIST = 'On the opt-out list';
const COULD_NOT_START = 'Could not start';
const NO_EMAIL = 'The contact has no e-mail';
// An e-mail in one of these is never resent, so its enrollment stops
const EMAIL_ENDED: Partial<Record<SalesOutboxStatus, string>> = {
  BLOCKED: 'E-mail blocked',
  BOUNCED: 'E-mail bounced',
  FAILED: 'E-mail failed',
};
// What a person writes on the deal that marks a TASK step as done. Winning
// or losing the deal is not one: it stops the sequence instead
const TASK_DONE_KINDS = ['NOTE', 'STAGE'];
// The win-back stages a sequence moves on to IN_SEQUENCE
const WIN_BACK_BEFORE_SEQUENCE: SalesWinBackStage[] = [
  'ELIGIBLE',
  'REQUALIFY',
  'NEW_OFFER',
];
const UNSUBSCRIBE_PLACEHOLDER = {
  pt: '(link para descadastro)',
  en: '(unsubscribe link)',
};
const IMPORTED_LIST = { pt: 'uma lista importada', en: 'an imported list' };
const REFERRAL = { pt: 'indicação', en: 'a referral' };

type Locale = 'pt' | 'en';
type Variable = (typeof SEQUENCE_VARIABLES)[number];

export type RenderContext = Record<Variable, string>;

export type SequenceStepView = {
  kind: string;
  dayOffset: number;
  subject: string | null;
  body: string;
  asReply: boolean;
};

export type EnrollSkipReason =
  | 'NO_EMAIL'
  | 'SUPPRESSED'
  | 'ALREADY_ACTIVE'
  | 'ALREADY_ENROLLED'
  | 'CLOSED'
  | 'NO_MAILBOX'
  | 'COULD_NOT_START';

export type EnrollmentNext = { next: 'wait'; ms: number } | { next: 'done' };

type Deal = NonNullable<Awaited<ReturnType<SalesRepository['getDeal']>>>;

const workflowIdOf = (enrollmentId: string) =>
  `sales_enrollment_${enrollmentId}`;

export type Rendered = {
  subject: string;
  body: string;
  links: string[];
  missing: string[];
};

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

const localeOf = (locale: string): Locale => (locale === 'en' ? 'en' : 'pt');

const DEFAULT_STEPS: Record<Locale, SequenceStepView[]> = {
  en: [
    {
      kind: 'EMAIL',
      dayOffset: 0,
      subject: 'A quick idea for {{company}}',
      body: 'Hi {{first_name}},\n\nI came across {{company}} and had an idea that could bring you more customers. Would you be open to a short chat this week?\n\n{{sender_name}}\n{{sender_company}}',
      asReply: false,
    },
    {
      kind: 'TASK',
      dayOffset: 2,
      subject: null,
      body: 'Call or LinkedIn: reach {{name}} at {{company}} by phone or on LinkedIn.',
      asReply: false,
    },
    {
      kind: 'EMAIL',
      dayOffset: 4,
      subject: null,
      body: 'Hi {{first_name}}, just following up on my last e-mail. Is this something you could look at this week?\n\n{{sender_name}}',
      asReply: true,
    },
    {
      kind: 'EMAIL',
      dayOffset: 8,
      subject: 'Should I close the file on {{company}}?',
      body: 'Hi {{first_name}},\n\nThis is my last message. If now is not the right time, no problem. If it is, just reply and we talk.\n\n{{sender_name}}\n{{sender_company}}',
      asReply: false,
    },
  ],
  pt: [
    {
      kind: 'EMAIL',
      dayOffset: 0,
      subject: 'Uma ideia rápida para a {{company}}',
      body: 'Olá {{first_name}},\n\nConheci a {{company}} e tive uma ideia que pode trazer mais clientes para vocês. Podemos conversar rapidamente esta semana?\n\n{{sender_name}}\n{{sender_company}}',
      asReply: false,
    },
    {
      kind: 'TASK',
      dayOffset: 2,
      subject: null,
      body: 'Ligar ou LinkedIn: fale com {{name}} da {{company}} por telefone ou no LinkedIn.',
      asReply: false,
    },
    {
      kind: 'EMAIL',
      dayOffset: 4,
      subject: null,
      body: 'Olá {{first_name}}, só retomando meu último e-mail. Faz sentido olharmos isso esta semana?\n\n{{sender_name}}',
      asReply: true,
    },
    {
      kind: 'EMAIL',
      dayOffset: 8,
      subject: 'Posso encerrar por aqui, {{first_name}}?',
      body: 'Olá {{first_name}},\n\nEsta é minha última mensagem. Se agora não é o momento, tudo bem. Se for, é só responder e conversamos.\n\n{{sender_name}}\n{{sender_company}}',
      asReply: false,
    },
  ],
};

@Injectable()
export class SalesSequenceService {
  private readonly _logger = new Logger(SalesSequenceService.name);

  constructor(
    private _outreachRepository: SalesOutreachRepository,
    private _salesRepository: SalesRepository,
    private _prospectRepository: ProspectRepository,
    private _organizationRepository: OrganizationRepository,
    private _prospectService: ProspectService,
    private _temporalService: TemporalService
  ) {}

  async sequences(orgId: string) {
    const [rows, counts] = await Promise.all([
      this._outreachRepository.listSequences(orgId),
      this._outreachRepository.sequenceCounts(orgId),
    ]);

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      locale: row.locale,
      planId: row.planId,
      steps: row.steps.length,
      activeEnrollments: counts.active.get(row.id) ?? 0,
      replies: counts.replies.get(row.id) ?? 0,
    }));
  }

  async sequence(orgId: string, id: string) {
    const sequence = await this._get(orgId, id);
    const count = sequence.steps[0] ? words(sequence.steps[0].body) : 0;

    return {
      ...sequence,
      warning:
        count > FIRST_EMAIL_MAX_WORDS
          ? `The first e-mail has ${count} words; short first e-mails get more replies.`
          : null,
    };
  }

  async createSequence(orgId: string, userId: string, dto: SalesSequenceDto) {
    const steps = this._validate(dto);
    await this._checkPlan(orgId, dto.planId);

    const { id } = await this._outreachRepository.createSequence(
      orgId,
      userId,
      { name: dto.name, locale: dto.locale, planId: dto.planId ?? null },
      steps
    );

    return this.sequence(orgId, id);
  }

  async updateSequence(orgId: string, id: string, dto: SalesSequenceDto) {
    await this._get(orgId, id);
    const steps = this._validate(dto);
    await this._checkPlan(orgId, dto.planId);

    await this._outreachRepository.replaceSteps(
      orgId,
      id,
      { name: dto.name, locale: dto.locale, planId: dto.planId ?? null },
      steps
    );

    return this.sequence(orgId, id);
  }

  async deleteSequence(orgId: string, id: string) {
    await this._get(orgId, id);
    await this._outreachRepository.deleteSequenceStopping(
      orgId,
      id,
      SEQUENCE_DELETED
    );

    return { deleted: true };
  }

  // The preset a new sequence starts from: D1 a short e-mail, D3 a task,
  // D5 an e-mail written as a reply, D9 the last e-mail
  defaultSteps(locale: string) {
    return DEFAULT_STEPS[localeOf(locale)];
  }

  // Unknown variables stay as typed, empty ones are blank: both are listed so
  // a person sees them before the message is approved
  render(
    step: { subject?: string | null; body: string },
    ctx: RenderContext
  ): Rendered {
    const missing: string[] = [];
    const fill = (text: string) =>
      text.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) => {
        const known = (SEQUENCE_VARIABLES as readonly string[]).includes(name);
        const value = known ? ctx[name as Variable]?.trim() ?? '' : null;
        if (!value && !missing.includes(name)) {
          missing.push(name);
        }
        return value === null ? match : value;
      });
    const subject = fill(step.subject ?? '');
    const body = fill(step.body);
    const links = (body.match(LINK) ?? []).map((url) =>
      url.replace(LINK_END, '')
    );

    return { subject, body, links, missing };
  }

  async contextFor(
    orgId: string,
    dealId: string,
    mailboxId: string | null
  ): Promise<RenderContext> {
    const deal = await this._salesRepository.getDeal(orgId, dealId);
    if (!deal) {
      throw new HttpException('Deal not found', 404);
    }
    const mailbox = mailboxId
      ? await this._outreachRepository.getMailbox(orgId, mailboxId)
      : null;
    if (mailboxId && !mailbox) {
      throw new HttpException('Mailbox not found', 404);
    }
    const organization = await this._organizationRepository.getOrgById(orgId);
    const name = deal.contact?.name?.trim() ?? '';
    const { company } = deal;

    return {
      first_name: name.split(/\s+/)[0],
      name,
      company: company.name,
      city: company.city ?? '',
      rating: company.rating != null ? String(company.rating) : '',
      reviews: company.reviewsCount != null ? String(company.reviewsCount) : '',
      website: company.website ?? '',
      sender_name: mailbox?.fromName ?? '',
      sender_company: organization?.name ?? '',
    };
  }

  // The lines every e-mail ends with: the sequence text cannot remove them
  footer(locale: string, source: string, unsubscribeUrl: string) {
    return localeOf(locale) === 'en'
      ? `We found your business on ${source}. Don't want these e-mails? Reply STOP or visit ${unsubscribeUrl}`
      : `Encontramos sua empresa em ${source}. Não quer mais receber? Responda SAIR ou acesse ${unsubscribeUrl}`;
  }

  // Where the company was found, said in the sequence's language
  async sourceOf(
    orgId: string,
    locale: string,
    company: { id: string; source: string }
  ) {
    const lang = localeOf(locale);

    switch (company.source) {
      case 'google':
      case 'scraper':
        return 'Google Maps';
      case 'cnpj':
        return 'Receita Federal (CNPJ)';
      case 'csv':
        return (
          (await this._prospectRepository.importOrigin(orgId, company.id)) ??
          IMPORTED_LIST[lang]
        );
      default:
        return REFERRAL[lang];
    }
  }

  async preview(orgId: string, sequenceId: string, dealId: string) {
    const sequence = await this._get(orgId, sequenceId);
    const mailbox = (await this._outreachRepository.listMailboxes(orgId))[0];
    const ctx = await this.contextFor(orgId, dealId, mailbox?.id ?? null);
    const deal = (await this._salesRepository.getDeal(orgId, dealId))!;
    const footer = this.footer(
      sequence.locale,
      await this.sourceOf(orgId, sequence.locale, deal.company),
      UNSUBSCRIBE_PLACEHOLDER[localeOf(sequence.locale)]
    );

    return sequence.steps.map((step) => {
      const rendered = this.render(step, ctx);

      return {
        position: step.position,
        kind: step.kind,
        dayOffset: step.dayOffset,
        asReply: step.asReply,
        subject: rendered.subject,
        body:
          step.kind === 'EMAIL'
            ? `${rendered.body}\n\n${footer}`
            : rendered.body,
        links: rendered.links,
        missing: rendered.missing,
      };
    });
  }

  // ---- Enrollment ----

  // Each deal is checked, enrolled, given its workflow and only then moved
  // into the sequence. A deal that cannot go in is listed with the reason
  async enroll(
    orgId: string,
    userId: string,
    body: { sequenceId: string; dealIds: string[]; mailboxId?: string }
  ) {
    const sequence = await this._get(orgId, body.sequenceId);
    const mailboxes = (await this._outreachRepository.listMailboxes(orgId))
      .filter(({ status }) => status === 'ACTIVE')
      .filter(({ id }) => !body.mailboxId || id === body.mailboxId)
      .map(({ id }) => id);
    const load = await this._outreachRepository.activeByMailbox(orgId);
    const enrolled: string[] = [];
    const skipped: { dealId: string; reason: EnrollSkipReason }[] = [];

    for (const dealId of [...new Set(body.dealIds)]) {
      const deal = await this._salesRepository.getDeal(orgId, dealId);
      // The mailbox with the fewest active enrollments, this batch included
      const mailboxId = mailboxes.reduce<string | null>(
        (best, id) =>
          best === null || (load.get(id) ?? 0) < (load.get(best) ?? 0)
            ? id
            : best,
        null
      );
      const reason =
        (await this._cannotEnroll(orgId, deal)) ??
        (mailboxId
          ? await this._start(orgId, userId, deal!, sequence, mailboxId)
          : 'NO_MAILBOX');

      if (reason) {
        skipped.push({ dealId, reason });
        continue;
      }
      load.set(mailboxId!, (load.get(mailboxId!) ?? 0) + 1);
      enrolled.push(dealId);
    }

    return { enrolled, skipped };
  }

  async stopEnrollment(
    orgId: string,
    _userId: string,
    id: string,
    reason: string
  ) {
    if (!(await this._outreachRepository.getEnrollment(orgId, id))) {
      throw new HttpException('Enrollment not found', 404);
    }

    await this._outreachRepository.stopEnrollment(orgId, id, reason);
    await this.poke(id);

    return { id };
  }

  // Wakes the enrollment's workflow so it looks at its steps now. A run that
  // already ended (or never started) is not an error
  async poke(enrollmentId: string) {
    try {
      await this._temporalService.client
        .getRawClient()
        ?.workflow.getHandle(workflowIdOf(enrollmentId))
        .signal('salesEnrollmentPoke');
    } catch (err) {
      if (!(err instanceof WorkflowNotFoundError)) {
        this._logger.warn(
          `Enrollment ${enrollmentId} workflow could not be poked: ${err}`
        );
      }
    }
  }

  // The enrollment workflow's tick: start every step that is due, then say
  // how long to wait. Every time is computed here, none in the workflow
  async advance(
    { enrollmentId }: { enrollmentId: string },
    now = new Date()
  ): Promise<EnrollmentNext> {
    // Each pass starts one step or returns, so this bounds a run of due steps
    for (let pass = 0; pass <= SEQUENCE_MAX_STEPS; pass++) {
      const enrollment = await this._outreachRepository.findEnrollmentById(
        enrollmentId
      );
      // Erased, stopped or done
      if (enrollment?.status !== 'ACTIVE') {
        return { next: 'done' };
      }

      const orgId = enrollment.organizationId;
      const sequence = await this._outreachRepository.getSequence(
        orgId,
        enrollment.sequenceId
      );
      const deal = await this._salesRepository.getDeal(
        orgId,
        enrollment.dealId
      );
      if (!sequence || !deal) {
        await this._outreachRepository.stopEnrollment(
          orgId,
          enrollment.id,
          sequence ? DEAL_DELETED : SEQUENCE_DELETED
        );
        return { next: 'done' };
      }
      // Won or lost: nothing more goes to the contact
      if (!isLive(deal)) {
        await this._outreachRepository.stopEnrollment(
          orgId,
          enrollment.id,
          DEAL_CLOSED
        );
        return { next: 'done' };
      }

      const { steps } = sequence;
      const { position } = enrollment;
      // The last step started; the sequence may have lost steps since
      const previous = position
        ? steps[Math.min(position, steps.length) - 1]
        : undefined;
      const completed = previous
        ? await this._completedAt(enrollment, previous, now)
        : enrollment.startedAt;
      if (completed === null) {
        return { next: 'done' };
      }
      if (typeof completed === 'number') {
        return { next: 'wait', ms: completed };
      }

      const step = steps[position];
      if (!step) {
        await this._outreachRepository.updateEnrollment(
          enrollment.id,
          ['ACTIVE'],
          { status: 'DONE' }
        );
        return { next: 'done' };
      }

      const dueAt = previous
        ? dayjs(completed)
            .add(step.dayOffset - previous.dayOffset, 'day')
            .toDate()
        : enrollment.startedAt;
      if (dueAt > now) {
        return { next: 'wait', ms: dueAt.getTime() - now.getTime() };
      }

      if (step.kind === 'TASK') {
        await this._startTask(enrollment, deal, step, dueAt, now);
      } else {
        await this._startEmail(enrollment, deal, step, dueAt, now);
      }
    }

    return { next: 'wait', ms: ENROLLMENT_RECHECK_HOURS * 3_600_000 };
  }

  // ---- Private ----

  private async _cannotEnroll(
    orgId: string,
    deal: Deal | null
  ): Promise<EnrollSkipReason | null> {
    if (!deal || !isLive(deal)) {
      return 'CLOSED';
    }

    const contact = deal.contact?.deletedAt ? null : deal.contact;
    const email = this._prospectService.normalizeKey('EMAIL', contact?.email);
    if (!email) {
      return 'NO_EMAIL';
    }

    if (await this._suppressed(orgId, email, deal.company.domainKey)) {
      return 'SUPPRESSED';
    }

    const active = await this._outreachRepository.listEnrollments(orgId, {
      dealId: deal.id,
      status: 'ACTIVE',
    });
    return active.length ? 'ALREADY_ACTIVE' : null;
  }

  // The e-mail, its domain or the company's domain on the opt-out list
  private _suppressed(orgId: string, email: string, domainKey: string | null) {
    return this._prospectService.anySuppressed(orgId, {
      EMAIL: [email],
      DOMAIN: [
        this._prospectService.normalizeKey('DOMAIN', email.split('@')[1]),
        domainKey,
      ],
      PHONE: [],
    });
  }

  // null once the workflow runs and the deal is in the sequence
  private async _start(
    orgId: string,
    userId: string,
    deal: Deal,
    sequence: { id: string; name: string },
    mailboxId: string
  ): Promise<EnrollSkipReason | null> {
    let id: string;
    try {
      ({ id } = await this._outreachRepository.createEnrollment(orgId, userId, {
        dealId: deal.id,
        sequenceId: sequence.id,
        contactId: deal.contactId!,
        mailboxId,
      }));
    } catch (err: any) {
      // The deal went through this sequence before
      if (err?.code === 'P2002') {
        return 'ALREADY_ENROLLED';
      }
      throw err;
    }

    if (!(await this._startWorkflow(orgId, id))) {
      // without its workflow no step would ever be due
      await this._outreachRepository.updateEnrollment(id, ['ACTIVE'], {
        status: 'STOPPED',
        stoppedReason: COULD_NOT_START,
      });
      return 'COULD_NOT_START';
    }

    await this._moveIntoSequence(orgId, userId, deal);
    await this._salesRepository.addActivity(orgId, {
      dealId: deal.id,
      kind: 'ENROLLED',
      body: sequence.name,
      meta: { enrollmentId: id, sequenceId: sequence.id, mailboxId },
      byId: userId,
    });

    return null;
  }

  private async _startWorkflow(orgId: string, enrollmentId: string) {
    try {
      const client = this._temporalService.client.getRawClient();
      if (!client) {
        throw new Error('Temporal is not connected');
      }
      await client.workflow.start('salesSequenceWorkflow', {
        workflowId: workflowIdOf(enrollmentId),
        taskQueue: 'main',
        args: [{ enrollmentId }],
        typedSearchAttributes: new TypedSearchAttributes([
          { key: organizationId, value: orgId },
        ]),
      });
      return true;
    } catch (err) {
      this._logger.error(`Enrollment ${enrollmentId} could not start: ${err}`);
      return false;
    }
  }

  // NEW (or a win-back stage before the sequence) to IN_SEQUENCE, guarded:
  // a deal someone moved in the meantime stays where it is
  private async _moveIntoSequence(orgId: string, userId: string, deal: Deal) {
    const isNewBusiness = deal.pipeline === SalesPipeline.NEW_BUSINESS;
    const from = isNewBusiness ? deal.stage : deal.winBackStage;
    const movable = isNewBusiness
      ? from === SalesStage.NEW
      : WIN_BACK_BEFORE_SEQUENCE.includes(from as SalesWinBackStage);
    if (!movable) {
      return;
    }

    const to = isNewBusiness
      ? SalesStage.IN_SEQUENCE
      : SalesWinBackStage.IN_SEQUENCE;
    const moved = await this._salesRepository.moveDeal(
      orgId,
      deal.id,
      isNewBusiness ? 'stage' : 'winBackStage',
      from!,
      to,
      isNewBusiness && deal.furthestStage === SalesStage.NEW
        ? { furthestStage: SalesStage.IN_SEQUENCE }
        : {}
    );
    if (moved) {
      await this._salesRepository.addActivity(orgId, {
        dealId: deal.id,
        kind: 'STAGE',
        meta: { from, to },
        byId: userId,
      });
    }
  }

  // When the step started last was completed, or how long to wait for it:
  // an e-mail sent or skipped, a task followed by a note or a stage change
  // (or taken as done after TASK_DONE_AFTER_DAYS). null when its e-mail can
  // no longer go out, which stops the enrollment
  private async _completedAt(
    enrollment: SalesEnrollment,
    step: SalesSequenceStep,
    now: Date
  ): Promise<Date | number | null> {
    const recheck = ENROLLMENT_RECHECK_HOURS * 3_600_000;
    const startedAt = enrollment.lastStepAt ?? enrollment.startedAt;

    if (step.kind === 'TASK') {
      const deadline = dayjs(startedAt).add(TASK_DONE_AFTER_DAYS, 'day');
      const done = await this._salesRepository.firstActivityAfter(
        enrollment.organizationId,
        enrollment.dealId,
        TASK_DONE_KINDS,
        startedAt
      );
      if (done) {
        return deadline.isBefore(done.at) ? deadline.toDate() : done.at;
      }
      return deadline.isAfter(now)
        ? Math.min(recheck, deadline.diff(now))
        : deadline.toDate();
    }

    const message = (
      await this._outreachRepository.listOutbox(enrollment.organizationId, {
        enrollmentId: enrollment.id,
      })
    ).find(({ stepId }) => stepId === step.id);
    // The step became an e-mail after it started: nothing to wait for
    if (!message) {
      return startedAt;
    }

    if (message.status === 'SENT') {
      return message.sentAt!;
    }
    if (message.status === 'SKIPPED') {
      return message.updatedAt;
    }

    // Never resent: the sequence cannot go on after it
    const reason = EMAIL_ENDED[message.status];
    if (reason) {
      await this._outreachRepository.stopEnrollment(
        enrollment.organizationId,
        enrollment.id,
        reason
      );
      return null;
    }
    return recheck;
  }

  // The message waits for a person to approve it. It is created at most once
  // per step: a retried tick hits @@unique([enrollmentId, stepId])
  private async _startEmail(
    enrollment: SalesEnrollment,
    deal: Deal,
    step: SalesSequenceStep,
    dueAt: Date,
    now: Date
  ) {
    const orgId = enrollment.organizationId;
    const contact = await this._salesRepository.getContact(
      orgId,
      enrollment.contactId
    );
    const email = this._prospectService.normalizeKey('EMAIL', contact?.email);
    if (!email) {
      await this._outreachRepository.stopEnrollment(
        orgId,
        enrollment.id,
        NO_EMAIL
      );
      return;
    }

    const suppressed = await this._suppressed(
      orgId,
      email,
      deal.company.domainKey
    );
    const rendered = this.render(
      step,
      await this.contextFor(orgId, deal.id, enrollment.mailboxId)
    );
    // A reply goes in the thread of the first e-mail that left
    const thread = step.asReply
      ? (
          await this._outreachRepository.listOutbox(orgId, {
            enrollmentId: enrollment.id,
            status: ['SENT'],
          })
        ).sort((a, b) => a.sentAt!.getTime() - b.sentAt!.getTime())[0]
      : undefined;

    try {
      await this._outreachRepository.createOutboxMessage(orgId, {
        enrollmentId: enrollment.id,
        dealId: deal.id,
        contactId: enrollment.contactId,
        mailboxId: enrollment.mailboxId,
        stepId: step.id,
        position: step.position,
        toEmail: email,
        subject:
          thread && !step.subject ? `Re: ${thread.subject}` : rendered.subject,
        body: rendered.body,
        links: rendered.links,
        dueAt,
        inReplyTo: thread?.messageId ?? null,
        ...(suppressed
          ? { status: 'BLOCKED' as const, reason: ON_OPT_OUT_LIST }
          : {
              status: 'WAITING_APPROVAL' as const,
              problem: rendered.missing.length
                ? `MISSING_VARIABLE:${rendered.missing.join(',')}`
                : null,
            }),
      });
    } catch (err: any) {
      if (err?.code !== 'P2002') {
        throw err;
      }
    }

    await this._outreachRepository.advanceEnrollment(
      enrollment.id,
      enrollment.position,
      { position: enrollment.position + 1, lastStepAt: now }
    );
    // Nothing more goes to a contact on the opt-out list
    if (suppressed) {
      await this._outreachRepository.stopEnrollment(
        orgId,
        enrollment.id,
        ON_OPT_OUT_LIST
      );
    }
  }

  // The task becomes the deal's next action. The step is claimed first, so a
  // retried tick never writes the task twice
  private async _startTask(
    enrollment: SalesEnrollment,
    deal: Deal,
    step: SalesSequenceStep,
    dueAt: Date,
    now: Date
  ) {
    const orgId = enrollment.organizationId;
    const claimed = await this._outreachRepository.advanceEnrollment(
      enrollment.id,
      enrollment.position,
      { position: enrollment.position + 1, lastStepAt: now }
    );
    if (!claimed) {
      return;
    }

    const { body } = this.render(
      step,
      await this.contextFor(orgId, deal.id, enrollment.mailboxId)
    );
    await this._salesRepository.updateDeal(orgId, deal.id, {
      nextAction: body,
      nextActionAt: dueAt,
    });
    await this._salesRepository.addActivity(orgId, {
      dealId: deal.id,
      kind: 'TASK',
      body,
      meta: {
        enrollmentId: enrollment.id,
        stepId: step.id,
        position: step.position,
      },
    });
  }

  private async _get(orgId: string, id: string) {
    const sequence = await this._outreachRepository.getSequence(orgId, id);
    if (!sequence) {
      throw new HttpException('Sequence not found', 404);
    }
    return sequence;
  }

  private async _checkPlan(orgId: string, planId?: string) {
    if (planId && !(await this._salesRepository.getPlan(orgId, planId))) {
      throw new HttpException('Plan not found', 404);
    }
  }

  private _validate(dto: SalesSequenceDto): SequenceStepInput[] {
    const { steps } = dto;
    if (!steps.length || steps.length > SEQUENCE_MAX_STEPS) {
      throw new HttpException(
        `A sequence has 1 to ${SEQUENCE_MAX_STEPS} steps`,
        400
      );
    }

    steps.forEach((step, position) => {
      const label = `Step ${position + 1}`;
      const before = steps.slice(0, position);
      if (!(SEQUENCE_STEP_KINDS as readonly string[]).includes(step.kind)) {
        throw new HttpException(`${label}: this kind is not available`, 400);
      }
      if (position && step.dayOffset <= steps[position - 1].dayOffset) {
        throw new HttpException(
          `${label}: the day must come after the previous step`,
          400
        );
      }
      if (step.asReply && step.kind !== 'EMAIL') {
        throw new HttpException(`${label}: only an e-mail can be a reply`, 400);
      }
      if (step.asReply && !before.some(({ kind }) => kind === 'EMAIL')) {
        throw new HttpException(
          `${label}: a reply needs an earlier e-mail`,
          400
        );
      }
      if (step.kind === 'EMAIL' && !step.asReply && !step.subject?.trim()) {
        throw new HttpException(`${label}: the e-mail needs a subject`, 400);
      }
    });
    if (steps[0].kind !== 'EMAIL' || steps[0].asReply) {
      throw new HttpException(
        'The first step must be an e-mail, not a reply',
        400
      );
    }

    return steps.map((step, position) => ({
      position,
      kind: step.kind,
      dayOffset: step.dayOffset,
      subject: step.subject?.trim() || null,
      body: step.body,
      asReply: !!step.asReply,
    }));
  }
}
