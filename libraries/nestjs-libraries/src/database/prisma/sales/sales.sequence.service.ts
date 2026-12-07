import { HttpException, Injectable } from '@nestjs/common';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { ProspectRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.repository';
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

const SEQUENCE_DELETED = 'Sequence deleted';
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
  constructor(
    private _outreachRepository: SalesOutreachRepository,
    private _salesRepository: SalesRepository,
    private _prospectRepository: ProspectRepository,
    private _organizationRepository: OrganizationRepository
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
    const links = (body.match(/https?:\/\/[^\s<>"']+/g) ?? []).map((url) =>
      url.replace(/[.,;:!?)\]]+$/, '')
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

  // ---- Private ----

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
