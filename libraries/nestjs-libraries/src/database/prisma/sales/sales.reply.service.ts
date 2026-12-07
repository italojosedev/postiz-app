import {
  forwardRef,
  HttpException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import dayjs from 'dayjs';
import {
  Prisma,
  SalesPipeline,
  SalesReplyKind,
  SalesStage,
  SalesWinBackStage,
} from '@prisma/client';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import {
  ReplyCreate,
  SalesOutreachRepository,
} from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outreach.repository';
import { SalesRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.repository';
import { SalesMailboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.mailbox.service';
import { SalesSequenceService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.sequence.service';
import type { ActivityView } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import {
  IncomingMail,
  SalesChannelError,
} from '@gitroom/nestjs-libraries/sales-channels/sales.channel.interface';

export const OPT_OUT_WORDS = [
  'sair',
  'remover',
  'me remova',
  'descadastrar',
  'não tenho interesse',
  'nao tenho interesse',
  'stop',
  'unsubscribe',
];
export const OUT_OF_OFFICE_WORDS = [
  'ausente',
  'férias',
  'ferias',
  'out of office',
  'automatic reply',
  'resposta automática',
  'resposta automatica',
];
export const ENGAGEMENT_POINTS = {
  REPLY: 30,
  INTERESTED: 30,
  CLICK: 10,
  MEETING: 40,
};
// An opt-out detected from words can be undone for this many days after the
// reply was received
export const OPT_OUT_UNDO_DAYS = 7;
export const ENGAGEMENT_DECAY_MONTHLY = 0.4;

// A sender is matched with enrollments that are ACTIVE or ended this recently
const MATCH_DAYS = 30;
const SNIPPET_LENGTH = 500;
const REPLIES_DAYS_DEFAULT = 30;
const REPLIES_DAYS_MAX = 365;
const REPLIED = 'Replied';
const BOUNCED = 'E-mail bounced';
const ON_OPT_OUT_LIST = 'On the opt-out list';
const REPLY_OPT_OUT = 'REPLY_OPT_OUT';
const EMAIL_INVALID = 'invalid';
// What a person can say about a reply: the others were decided by Postiz
const CLASSIFIABLE: SalesReplyKind[] = ['NEW', 'INTERESTED', 'NOT_NOW'];

type Mailbox = NonNullable<
  Awaited<ReturnType<SalesOutreachRepository['findMailbox']>>
>;

type Match = {
  dealId: string | null;
  contactId: string | null;
  enrollmentId: string | null;
  outboxMessageId: string | null;
};

const UNMATCHED: Match = {
  dealId: null,
  contactId: null,
  enrollmentId: null,
  outboxMessageId: null,
};

export type ReplyView = {
  id: string;
  kind: SalesReplyKind;
  detected: string | null;
  fromEmail: string;
  subject: string;
  snippet: string;
  receivedAt: string;
  mailboxId: string;
  enrollmentId: string | null;
  outboxMessageId: string | null;
  classifiedById: string | null;
  deal: {
    id: string;
    pipeline: SalesPipeline;
    stage: SalesStage | null;
    winBackStage: SalesWinBackStage | null;
  } | null;
  company: { id: string; name: string } | null;
  contact: { id: string; name: string | null; legalBasis: string } | null;
};

// The stored value after its monthly decay: 60 is worth 36 thirty days later
export const effectiveEngagement = (
  stored: number,
  at: Date | null,
  now: Date
) =>
  at
    ? Math.round(
        stored *
          Math.pow(
            1 - ENGAGEMENT_DECAY_MONTHLY,
            Math.max(0, dayjs(now).diff(at, 'day', true)) / 30
          )
      )
    : stored;

// What is stored when points are added at `now`: the decayed value plus the
// points, at most 100
export const engagementAfter = (
  stored: number,
  at: Date | null,
  points: number,
  now: Date
) => Math.min(100, effectiveEngagement(stored, at, now) + points);

// Lowercase, without accents, words split by single spaces and a space on
// each side, so a word or phrase is found only whole ("sair" is not in
// "saira")
const plain = (text: string) =>
  ` ${text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;

// The entries of the list found whole in the text, one per spelling
const wordsIn = (words: string[], text: string) => {
  const haystack = plain(text);
  return words.filter(
    (word, i) =>
      haystack.includes(plain(word)) &&
      words.findIndex((other) => plain(other) === plain(word)) === i
  );
};

const quoteHeader = (text: string) => /(wrote|escreveu):$/i.test(text.trim());

// A subject that answers or forwards another ("Re:", "RES:", "AW:", "Enc:"…)
const REPLY_PREFIX = /^\s*((re|res|aw|sv|fw|fwd|enc|tr|wg)\s*:\s*)+/i;

// The text the person wrote: lines quoted with ">" are left out, and so is
// everything from the quoted original's header down ("On … wrote:", "Em …
// escreveu:", "-----Original Message-----", or Outlook's "From:" followed by
// "Sent:")
const ownText = (text: string) => {
  const lines = text.split(/\r?\n/);
  const own: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const next = lines[i + 1]?.trim() ?? '';
    if (/^-{2,}\s*(original message|mensagem original)\s*-{2,}$/i.test(line)) {
      break;
    }
    // a long header is broken over two lines
    if (
      /^(on|em)\s/i.test(line) &&
      (quoteHeader(line) || quoteHeader(`${line} ${next}`))
    ) {
      break;
    }
    if (
      /^(from|de):\s/i.test(line) &&
      lines
        .slice(i + 1, i + 5)
        .some((after) => /^(sent|date|enviado|enviada|data):\s/i.test(after))
    ) {
      break;
    }
    if (!line.startsWith('>')) {
      own.push(lines[i]);
    }
  }

  return own.join('\n').trim();
};

// What a reply is, from the strongest signal down: a bounce, an
// Auto-Submitted header, opt-out words, out-of-office words, else a reply.
// Opt-out wins over out-of-office words, since a reply's subject repeats the
// one Postiz wrote ("Re: Promoção de férias"). So the subject counts for an
// opt-out only when it is one of the words and nothing else (the
// "mailto:…?subject=unsubscribe" of the List-Unsubscribe header), and for
// out-of-office only when it does not answer another subject
const classify = (
  mail: IncomingMail
): { kind: SalesReplyKind; detected: string | null } => {
  if (mail.isBounce) {
    return { kind: 'BOUNCE', detected: null };
  }
  if (mail.autoSubmitted) {
    return { kind: 'OUT_OF_OFFICE', detected: null };
  }

  const own = ownText(mail.text);
  const subject = plain(mail.subject.replace(REPLY_PREFIX, ''));
  const words = [
    ...new Set([
      ...wordsIn(OPT_OUT_WORDS, own),
      ...OPT_OUT_WORDS.filter((word) => plain(word) === subject),
    ]),
  ];
  if (words.length) {
    return { kind: 'OPT_OUT', detected: words.join(', ') };
  }

  const answers = REPLY_PREFIX.test(mail.subject);
  if (
    wordsIn(OUT_OF_OFFICE_WORDS, answers ? own : `${mail.subject}\n${own}`)
      .length
  ) {
    return { kind: 'OUT_OF_OFFICE', detected: null };
  }

  return { kind: 'NEW', detected: null };
};

// Postgres text cannot hold a NUL, and Prisma refuses half of a surrogate
// pair (an emoji cut in two)
const clean = (text: string) =>
  text
    .replace(/\u0000/g, '')
    .replace(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
      ''
    );

// The first characters, never cutting an emoji in two
const snippetOf = (text: string) =>
  Array.from(clean(text)).slice(0, SNIPPET_LENGTH).join('');

const isDuplicate = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

// The database could not be reached or answered in time: the same message is
// read again on the next poll. Any other failure is about that message, which
// is skipped so it never holds the mailbox back
const TRANSIENT_DB_CODES = [
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
  'P2028',
];
const isTransient = (err: unknown) =>
  err instanceof Prisma.PrismaClientInitializationError ||
  err instanceof Prisma.PrismaClientRustPanicError ||
  (err instanceof Prisma.PrismaClientKnownRequestError &&
    TRANSIENT_DB_CODES.includes(err.code)) ||
  (err instanceof SalesChannelError && !err.permanent);

@Injectable()
export class SalesReplyService {
  private readonly _logger = new Logger(SalesReplyService.name);

  constructor(
    private _outreachRepository: SalesOutreachRepository,
    private _salesRepository: SalesRepository,
    private _prospectService: ProspectService,
    @Inject(forwardRef(() => SalesSequenceService))
    private _sequenceService: SalesSequenceService,
    @Inject(forwardRef(() => SalesMailboxService))
    private _mailboxService: SalesMailboxService
  ) {}

  // ---- Reading the inbox ----

  // The mailbox workflow's poll: the new messages of the inbox are saved one
  // by one, then lastUid moves past them. A refused login (or another
  // permanent refusal) marks the mailbox INVALID, which is not read again
  // until a person fixes it; anything else is tried again on the next poll.
  // Never throws, so the workflow does not retry it in a loop
  async poll({ mailboxId }: { mailboxId: string }, now = new Date()) {
    const mailbox = await this._outreachRepository.findMailbox(mailboxId);
    if (!mailbox || mailbox.status === 'INVALID') {
      return;
    }

    let fetched: Awaited<ReturnType<SalesMailboxService['fetchReplies']>>;
    try {
      fetched = await this._mailboxService.fetchReplies(
        mailbox,
        mailbox.lastUid
      );
    } catch (err) {
      const error =
        err instanceof SalesChannelError
          ? err
          : new SalesChannelError(
              String((err as Error)?.message ?? err),
              false
            );
      this._logger.warn(`Mailbox ${mailboxId} not read: ${error.message}`);
      if (error.auth || error.permanent) {
        await this._outreachRepository
          .updateMailbox(mailbox.organizationId, mailboxId, {
            status: 'INVALID',
            statusReason: error.message,
          })
          .catch((e) =>
            this._logger.error(`Mailbox ${mailboxId} not marked: ${e}`)
          );
      }
      return;
    }

    let lastUid = fetched.lastUid ?? mailbox.lastUid;
    for (const mail of [...fetched.replies].sort((a, b) => a.uid - b.uid)) {
      try {
        await this._save(mailbox, mail, now);
      } catch (err) {
        this._logger.error(
          `Reply ${mail.uid} of ${mailboxId} not saved: ${err}`
        );
        if (isTransient(err)) {
          // read again on the next poll, from this message on
          lastUid = mail.uid - 1;
          break;
        }
      }
    }

    try {
      await this._outreachRepository.updateMailbox(
        mailbox.organizationId,
        mailboxId,
        { lastUid, lastPolledAt: now }
      );
    } catch (err) {
      // the replies are saved; the next poll skips them by Message-ID
      this._logger.error(`Mailbox ${mailboxId} lastUid not saved: ${err}`);
    }
  }

  // The whole opt-out in one transaction (Review Focus 2): the e-mail on the
  // opt-out list with `reason` ('REPLY_OPT_OUT', or 'UNSUBSCRIBE_LINK' from
  // the unsubscribe link), every active enrollment of the contact stopped,
  // their unsent messages BLOCKED, a NEW_BUSINESS deal that is not won moved
  // to Lost OPTED_OUT, and an OPT_OUT activity. The reply that asked for it,
  // when there is one, is saved in the same transaction
  async applyOptOut(
    orgId: string,
    body: {
      email: string;
      contactId?: string | null;
      dealId?: string | null;
      reason: string;
      byId?: string;
      reply?: ReplyCreate;
    }
  ) {
    const key = this._prospectService.normalizeKey('EMAIL', body.email);
    const deal = body.dealId
      ? await this._salesRepository.getDeal(orgId, body.dealId)
      : null;
    const from =
      deal?.pipeline === SalesPipeline.NEW_BUSINESS &&
      deal.stage &&
      deal.stage !== SalesStage.WON &&
      deal.stage !== SalesStage.LOST
        ? deal.stage
        : null;

    const { replyId, stopped } = await this._outreachRepository.optOut(orgId, {
      reply: body.reply,
      suppression: key
        ? {
            kind: 'EMAIL',
            valueHash: this._prospectService.hashKey('EMAIL', key),
            valueHint: this._prospectService.hintFor('EMAIL', key),
            reason: body.reason,
            byId: body.byId,
          }
        : null,
      contactId: body.contactId ?? deal?.contactId ?? null,
      stoppedReason: ON_OPT_OUT_LIST,
      lost: from ? { dealId: deal!.id, from, reason: 'OPTED_OUT' } : null,
      activity: { dealId: deal?.id, byId: body.byId, reason: body.reason },
    });
    for (const enrollmentId of stopped) {
      await this._sequenceService.poke(enrollmentId);
    }

    return { replyId };
  }

  // ---- Engagement ----

  async addEngagement(
    orgId: string,
    dealId: string,
    points: number,
    now = new Date()
  ) {
    const deal = await this._salesRepository.getDeal(orgId, dealId);
    if (!deal) {
      return;
    }

    await this._salesRepository.updateDeal(orgId, dealId, {
      engagement: engagementAfter(
        deal.engagement,
        deal.engagementAt,
        points,
        now
      ),
      engagementAt: now,
    });
  }

  // ---- People ----

  async replies(
    orgId: string,
    query: { kind?: SalesReplyKind; days: number },
    now = new Date()
  ): Promise<ReplyView[]> {
    const days = Math.min(
      REPLIES_DAYS_MAX,
      Math.max(1, Math.floor(query.days) || REPLIES_DAYS_DEFAULT)
    );
    const rows = await this._outreachRepository.listReplies(orgId, {
      kind: query.kind,
      since: dayjs(now).subtract(days, 'day').toDate(),
    });

    return this._views(orgId, rows);
  }

  // One reply, with the subject it answered and what Postiz did with it (the
  // activities it wrote)
  async reply(orgId: string, id: string) {
    const row = await this._get(orgId, id);
    const [[view], activities, replied] = await Promise.all([
      this._views(orgId, [row]),
      this._salesRepository.activitiesWith(orgId, row.dealId, {
        key: 'replyId',
        value: row.id,
      }),
      row.outboxMessageId
        ? this._outreachRepository.getOutboxMessage(orgId, row.outboxMessageId)
        : null,
    ]);

    return {
      ...view,
      repliedSubject: replied?.subject ?? null,
      activities: activities.map(
        (activity): ActivityView => ({
          id: activity.id,
          kind: activity.kind,
          body: activity.body,
          meta: activity.meta,
          byId: activity.byId,
          at: activity.at.toISOString(),
        })
      ),
    };
  }

  // A person's reading of a reply. INTERESTED adds its points once per
  // reply: the INTERESTED activity it writes is the record
  async classify(
    orgId: string,
    userId: string,
    id: string,
    kind: 'INTERESTED' | 'NOT_NOW',
    now = new Date()
  ) {
    const reply = await this._get(orgId, id);
    if (!CLASSIFIABLE.includes(reply.kind)) {
      throw new HttpException(
        'Only a reply of the person can be classified',
        400
      );
    }
    if (reply.kind === kind) {
      return this.reply(orgId, id);
    }

    const changed = await this._outreachRepository.updateReply(
      orgId,
      id,
      { kind: reply.kind },
      { kind, classifiedById: userId }
    );
    if (!changed) {
      throw new HttpException('This reply was changed by someone else', 409);
    }

    if (kind === 'INTERESTED' && reply.dealId) {
      const done = await this._salesRepository.activitiesWith(
        orgId,
        reply.dealId,
        { key: 'replyId', value: id },
        ['INTERESTED']
      );
      if (!done.length) {
        await this.addEngagement(
          orgId,
          reply.dealId,
          ENGAGEMENT_POINTS.INTERESTED,
          now
        );
        await this._salesRepository.addActivity(orgId, {
          dealId: reply.dealId,
          contactId: reply.contactId ?? undefined,
          kind: 'INTERESTED',
          meta: { replyId: id, engagement: ENGAGEMENT_POINTS.INTERESTED },
          byId: userId,
        });
      }
    }

    return this.reply(orgId, id);
  }

  // An admin's "not an opt-out": allowed for a reply of kind OPT_OUT that
  // Postiz detected from words (`detected`; an unsubscribe link writes no
  // reply, and a suppression with another reason is never touched) received
  // at most OPT_OUT_UNDO_DAYS ago. Deletes only the suppression rows this
  // reply created (none when the e-mail was on the list before); the deal
  // stays Lost and the enrollments stopped, a person enrolls again by hand
  async undoOptOut(
    orgId: string,
    userId: string,
    id: string,
    now = new Date()
  ) {
    const role = await this._salesRepository.memberRole(orgId, userId);
    if (!role || !['ADMIN', 'SUPERADMIN'].includes(role)) {
      throw new HttpException(
        'Only an admin of this organization can do this.',
        403
      );
    }

    const reply = await this._get(orgId, id);
    if (reply.kind !== 'OPT_OUT' || !reply.detected) {
      throw new HttpException(
        'Only an opt-out detected from the words of a reply can be undone',
        400
      );
    }
    if (dayjs(now).diff(reply.receivedAt, 'day', true) > OPT_OUT_UNDO_DAYS) {
      throw new HttpException(
        `An opt-out can be undone for ${OPT_OUT_UNDO_DAYS} days`,
        400
      );
    }

    const undone = await this._outreachRepository.undoOptOut(
      orgId,
      reply,
      userId
    );
    if (!undone) {
      throw new HttpException('This reply was changed by someone else', 409);
    }

    return this.reply(orgId, id);
  }

  // A reply Postiz could not match, linked by a person: the deal gets what a
  // reply does to it
  async linkToDeal(
    orgId: string,
    userId: string,
    id: string,
    dealId: string,
    now = new Date()
  ) {
    const reply = await this._get(orgId, id);
    const deal = await this._salesRepository.getDeal(orgId, dealId);
    if (!deal) {
      throw new HttpException('Deal not found', 404);
    }
    if (!CLASSIFIABLE.includes(reply.kind)) {
      throw new HttpException('Only a reply of the person can be linked', 400);
    }

    const [active] = await this._outreachRepository.listEnrollments(orgId, {
      status: 'ACTIVE',
      dealId,
    });
    const linked = await this._outreachRepository.updateReply(
      orgId,
      id,
      { dealId: null },
      {
        dealId,
        contactId: deal.contactId,
        enrollmentId: active?.id ?? null,
      }
    );
    if (!linked) {
      throw new HttpException('This reply is already linked to a deal', 409);
    }

    await this._replied(
      orgId,
      { id, dealId, contactId: deal.contactId },
      userId,
      now
    );
    return this.reply(orgId, id);
  }

  // ---- Private ----

  private async _get(orgId: string, id: string) {
    const reply = await this._outreachRepository.getReply(orgId, id);
    if (!reply) {
      throw new HttpException('Reply not found', 404);
    }
    return reply;
  }

  private async _views(
    orgId: string,
    rows: Awaited<ReturnType<SalesOutreachRepository['listReplies']>>
  ): Promise<ReplyView[]> {
    const deals = await this._salesRepository.dealCards(orgId, [
      ...new Set(
        rows.map((row) => row.dealId).filter((id): id is string => !!id)
      ),
    ]);
    const dealOf = new Map(deals.map((deal) => [deal.id, deal]));

    return rows.map((row) => {
      const deal = row.dealId ? dealOf.get(row.dealId) : undefined;
      const contact =
        deal?.contact && !deal.contact.deletedAt ? deal.contact : null;

      return {
        id: row.id,
        kind: row.kind,
        detected: row.detected,
        fromEmail: row.fromEmail,
        subject: row.subject,
        snippet: row.snippet,
        receivedAt: row.receivedAt.toISOString(),
        mailboxId: row.mailboxId,
        enrollmentId: row.enrollmentId,
        outboxMessageId: row.outboxMessageId,
        classifiedById: row.classifiedById,
        deal: deal
          ? {
              id: deal.id,
              pipeline: deal.pipeline,
              stage: deal.stage,
              winBackStage: deal.winBackStage,
            }
          : null,
        company: deal ? deal.company : null,
        contact: contact
          ? {
              id: contact.id,
              name: contact.name,
              legalBasis: contact.legalBasis,
            }
          : null,
      };
    });
  }

  // One message of the inbox, saved once (its Message-ID is unique per
  // mailbox), then what it changes. An opt-out is saved with its effects in
  // one transaction; for the others a failed effect is logged and the reply
  // stays saved
  private async _save(mailbox: Mailbox, mail: IncomingMail, now: Date) {
    if (await this._outreachRepository.findReply(mailbox.id, mail.messageId)) {
      return;
    }

    const orgId = mailbox.organizationId;
    const { kind, detected } = classify(mail);
    const match = await this._match(mailbox, mail, now);
    const reply: ReplyCreate = {
      ...match,
      mailboxId: mailbox.id,
      messageId: mail.messageId,
      fromEmail: clean(mail.from),
      subject: clean(mail.subject),
      snippet: snippetOf(mail.text),
      kind,
      detected,
      receivedAt: mail.receivedAt,
    };

    if (kind === 'OPT_OUT') {
      try {
        await this.applyOptOut(orgId, {
          email: mail.from,
          contactId: match.contactId,
          dealId: match.dealId,
          reason: REPLY_OPT_OUT,
          reply,
        });
      } catch (err) {
        if (!isDuplicate(err)) {
          throw err;
        }
      }
      return;
    }

    let replyId: string;
    try {
      ({ id: replyId } = await this._outreachRepository.createReply(
        orgId,
        reply
      ));
    } catch (err) {
      if (isDuplicate(err)) {
        return;
      }
      throw err;
    }

    try {
      if (kind === 'BOUNCE') {
        await this._bounced(mailbox, replyId, match);
      } else if (kind === 'NEW' && match.dealId) {
        await this._replied(
          orgId,
          { id: replyId, dealId: match.dealId, contactId: match.contactId },
          undefined,
          now
        );
      }
    } catch (err) {
      this._logger.error(`Reply ${replyId} saved, not applied: ${err}`);
    }
  }

  // The message replied to (In-Reply-To, then References, newest first);
  // for a bounce, the last message sent to the address that bounced; else an
  // enrollment of a contact with the sender's e-mail, ACTIVE or ended in the
  // last MATCH_DAYS. Otherwise not matched
  private async _match(
    mailbox: Mailbox,
    mail: IncomingMail,
    now: Date
  ): Promise<Match> {
    const orgId = mailbox.organizationId;
    const ids = [mail.inReplyTo, ...[...mail.references].reverse()].filter(
      (id): id is string => !!id
    );
    if (ids.length) {
      const sent = await this._outreachRepository.findSentByMessageIds(
        orgId,
        ids
      );
      const hit = ids
        .map((id) => sent.find((message) => message.messageId === id))
        .find((message) => !!message);
      if (hit) {
        return {
          dealId: hit.dealId,
          contactId: hit.contactId,
          enrollmentId: hit.enrollmentId,
          outboxMessageId: hit.id,
        };
      }
    }

    if (mail.isBounce) {
      const email = this._prospectService.normalizeKey(
        'EMAIL',
        mail.bouncedRecipient
      );
      const hit = email
        ? await this._outreachRepository.lastSentTo(mailbox.id, email)
        : null;
      return hit
        ? {
            dealId: hit.dealId,
            contactId: hit.contactId,
            enrollmentId: hit.enrollmentId,
            outboxMessageId: hit.id,
          }
        : UNMATCHED;
    }

    const email = this._prospectService.normalizeKey('EMAIL', mail.from);
    const enrollment = email
      ? await this._outreachRepository.recentEnrollmentOf(
          orgId,
          email,
          dayjs(now).subtract(MATCH_DAYS, 'day').toDate()
        )
      : null;
    return enrollment
      ? {
          dealId: enrollment.dealId,
          contactId: enrollment.contactId,
          enrollmentId: enrollment.id,
          outboxMessageId: null,
        }
      : UNMATCHED;
  }

  // The message bounced (it keeps its sentAt), the address is invalid, the
  // enrollment stops, and too many bounces today pause the mailbox
  private async _bounced(mailbox: Mailbox, replyId: string, match: Match) {
    const orgId = mailbox.organizationId;
    if (match.outboxMessageId) {
      await this._outreachRepository.setStatus(
        match.outboxMessageId,
        ['SENT'],
        'BOUNCED',
        { reason: BOUNCED }
      );
    }
    if (match.contactId) {
      await this._salesRepository.updateContact(orgId, match.contactId, {
        emailStatus: EMAIL_INVALID,
      });
    }
    if (match.enrollmentId) {
      await this._outreachRepository.stopEnrollment(
        orgId,
        match.enrollmentId,
        BOUNCED
      );
      await this._sequenceService.poke(match.enrollmentId);
    }
    if (match.dealId) {
      await this._salesRepository.addActivity(orgId, {
        dealId: match.dealId,
        contactId: match.contactId ?? undefined,
        kind: 'EMAIL_BOUNCED',
        meta: {
          replyId,
          outboxMessageId: match.outboxMessageId,
          enrollmentId: match.enrollmentId,
        },
      });
    }

    await this._mailboxService.checkBounces(mailbox.id);
  }

  // What a reply of the person does to its deal (found by Postiz or linked
  // by `byId`): the deal's active enrollments stop with their unsent
  // messages SKIPPED, a deal still in NEW or IN_SEQUENCE moves to REPLIED
  // (a win-back deal IN_SEQUENCE to REENGAGED), and engagement gains REPLY
  private async _replied(
    orgId: string,
    reply: { id: string; dealId: string; contactId: string | null },
    byId: string | undefined,
    now: Date
  ) {
    const deal = await this._salesRepository.getDeal(orgId, reply.dealId);
    if (!deal) {
      return;
    }

    const enrollments = await this._outreachRepository.listEnrollments(orgId, {
      status: 'ACTIVE',
      dealId: deal.id,
    });
    let skipped = 0;
    for (const enrollment of enrollments) {
      const [, unsent] = await this._outreachRepository.stopEnrollment(
        orgId,
        enrollment.id,
        REPLIED
      );
      skipped += unsent.count;
      await this._sequenceService.poke(enrollment.id);
    }

    const isNewBusiness = deal.pipeline === SalesPipeline.NEW_BUSINESS;
    const from = isNewBusiness ? deal.stage : deal.winBackStage;
    const to = isNewBusiness
      ? from === SalesStage.NEW || from === SalesStage.IN_SEQUENCE
        ? SalesStage.REPLIED
        : null
      : from === SalesWinBackStage.IN_SEQUENCE
      ? SalesWinBackStage.REENGAGED
      : null;
    const before: SalesStage[] = [SalesStage.NEW, SalesStage.IN_SEQUENCE];
    if (
      to &&
      (await this._salesRepository.moveDeal(
        orgId,
        deal.id,
        isNewBusiness ? 'stage' : 'winBackStage',
        from!,
        to,
        isNewBusiness && before.includes(deal.furthestStage)
          ? { furthestStage: SalesStage.REPLIED }
          : {}
      ))
    ) {
      await this._salesRepository.addActivity(orgId, {
        dealId: deal.id,
        kind: 'STAGE',
        meta: { from, to, replyId: reply.id },
        byId,
      });
    }

    await this.addEngagement(orgId, deal.id, ENGAGEMENT_POINTS.REPLY, now);
    await this._salesRepository.addActivity(orgId, {
      dealId: deal.id,
      contactId: reply.contactId ?? undefined,
      kind: 'REPLIED',
      meta: {
        replyId: reply.id,
        stopped: enrollments.map((enrollment) => enrollment.id),
        skipped,
        engagement: ENGAGEMENT_POINTS.REPLY,
      },
      byId,
    });
  }
}
