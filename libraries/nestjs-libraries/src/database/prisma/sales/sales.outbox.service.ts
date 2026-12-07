import {
  forwardRef,
  HttpException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { SalesOutboxMessage, SalesSuppressionKind } from '@prisma/client';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import {
  ENGAGEMENT_POINTS,
  SalesReplyService,
} from '@gitroom/nestjs-libraries/database/prisma/sales/sales.reply.service';
import { SalesOutreachRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outreach.repository';
import { SalesRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.repository';
import {
  DEAL_CLOSED,
  isLive,
} from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import {
  SalesMailboxService,
  SendSlot,
} from '@gitroom/nestjs-libraries/database/prisma/sales/sales.mailbox.service';
import {
  LINK,
  LINK_END,
  SalesSequenceService,
} from '@gitroom/nestjs-libraries/database/prisma/sales/sales.sequence.service';
import {
  OutgoingMail,
  SalesChannelError,
} from '@gitroom/nestjs-libraries/sales-channels/sales.channel.interface';

dayjs.extend(utc);
dayjs.extend(timezone);

// A SENDING older than this may or may not have left: it is never resent
export const SENDING_STALE_MINUTES = 10;

const STALE_SENDING = "Not sure it was sent; check the mailbox's Sent folder.";
const ON_OPT_OUT_LIST = 'On the opt-out list';
const MAILBOX_PAUSED = 'Mailbox paused';
const MAILBOX_REMOVED = 'Mailbox removed';
const ENROLLMENT_STOPPED = 'The enrollment is no longer active';
const SEQUENCE_DELETED = 'Sequence deleted';
const DEAL_DELETED = 'Deal deleted';
const NOT_APPROVED = 'Not approved by a person';
const SKIPPED = 'Skipped';
const MISSING_VARIABLE = 'MISSING_VARIABLE:';
const UNSUBSCRIBE_LINK = 'UNSUBSCRIBE_LINK';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HTTP_URL = /^https?:\/\//i;

export type OutboxState = 'ready' | 'held' | 'blocked';

export type OutboxFilter = {
  sequenceId?: string;
  mailboxId?: string;
  show?: 'ready' | 'held';
};

type ViewRow = Awaited<
  ReturnType<SalesOutreachRepository['listOutboxView']>
>[number];

type Mailbox = NonNullable<
  Awaited<ReturnType<SalesOutreachRepository['findMailbox']>>
>;

const missingOf = (problem: string | null) =>
  problem?.startsWith(MISSING_VARIABLE)
    ? problem.slice(MISSING_VARIABLE.length).split(',').filter(Boolean)
    : [];

const problemOf = (missing: string[]) =>
  missing.length ? `${MISSING_VARIABLE}${missing.join(',')}` : null;

const problemText = (problem: string) => {
  const missing = missingOf(problem);
  return missing.length ? `Missing variable: ${missing.join(', ')}` : problem;
};

// "today at 08:00", "tomorrow at 08:00" or "Mon, Dec 14 at 08:00", in the
// mailbox's own zone
const goesOut = (nextAt: Date, now: Date, zone: string) => {
  const at = dayjs(nextAt).tz(zone);
  const local = dayjs(now).tz(zone);
  const day =
    at.format('YYYY-MM-DD') === local.format('YYYY-MM-DD')
      ? 'today'
      : at.format('YYYY-MM-DD') === local.add(1, 'day').format('YYYY-MM-DD')
      ? 'tomorrow'
      : at.format('ddd, MMM D');

  return `goes out ${day} at ${at.format('HH:mm')}`;
};

// Why an approved message waits, said from the mailbox's state
const heldText = (
  slot: Exclude<SendSlot, { ok: true }>,
  mailbox: { dailyCap: number; timezone: string },
  sentToday: number,
  now: Date
) => {
  if (slot.reason === 'PAUSED') {
    return MAILBOX_PAUSED;
  }
  const when = goesOut(slot.nextAt, now, mailbox.timezone);
  return slot.reason === 'CAP'
    ? `The mailbox reached its daily cap (${sentToday} of ${mailbox.dailyCap}). Approved, it ${when}.`
    : `Outside the sending hours. Approved, it ${when}.`;
};

@Injectable()
export class SalesOutboxService {
  private readonly _logger = new Logger(SalesOutboxService.name);

  constructor(
    private _outreachRepository: SalesOutreachRepository,
    private _salesRepository: SalesRepository,
    private _prospectService: ProspectService,
    @Inject(forwardRef(() => SalesSequenceService))
    private _sequenceService: SalesSequenceService,
    @Inject(forwardRef(() => SalesMailboxService))
    private _mailboxService: SalesMailboxService,
    @Inject(forwardRef(() => SalesReplyService))
    private _replyService: SalesReplyService
  ) {}

  // ---- Public links of a sent e-mail (the recipient has no account) ----

  // Where a click goes: a link stored in a SENT message, or null (404). Never
  // throws: a failed count or engagement write is logged and the click still
  // goes through
  async click(messageId: string, index: string) {
    const message = await this._publicMessage(messageId, false);
    const links = Array.isArray(message?.links) ? message.links : [];
    const url = /^\d+$/.test(index) ? links[Number(index)] : undefined;
    if (
      !message ||
      message.status !== 'SENT' ||
      typeof url !== 'string' ||
      !HTTP_URL.test(url)
    ) {
      return null;
    }

    try {
      const clicks = await this._outreachRepository.countClick(message.id);
      if (clicks === 1) {
        await this._replyService.addEngagement(
          message.organizationId,
          message.dealId,
          ENGAGEMENT_POINTS.CLICK
        );
      }
    } catch (err) {
      this._logger.error(`Click on ${message.id} not counted: ${err}`);
    }

    return url;
  }

  // The name the page shows: the organization that sent the e-mail, nothing
  // about the recipient
  async unsubscribeInfo(messageId: string) {
    const message = await this._unsubscribable(messageId);

    return { sender: message.organization.name };
  }

  // The recipient asked to stop: the same effect as an opt-out reply. A
  // repeat is a no-op. Only a failure that left no suppression is an error
  async unsubscribe(messageId: string) {
    const message = await this._unsubscribable(messageId, true);

    try {
      await this._replyService.applyOptOut(message.organizationId, {
        email: message.toEmail,
        contactId: message.contactId,
        dealId: message.dealId,
        reason: UNSUBSCRIBE_LINK,
      });
    } catch (err) {
      this._logger.error(`Unsubscribe of ${message.id} failed: ${err}`);
      if (
        !(await this._optedOut(message.organizationId, message.toEmail, null))
      ) {
        throw new HttpException('Could not unsubscribe, try again later', 500);
      }
    }

    return { ok: true };
  }

  // A message that went out (or tried to): a bad id is a 404 without
  // touching the database. With `retry`, a failed read is a 500 so a mail
  // provider's one-click POST is tried again
  private async _unsubscribable(messageId: string, retry = false) {
    const message = await this._publicMessage(messageId, retry);
    if (
      !message ||
      !(message.sentAt || ['SENT', 'BOUNCED'].includes(message.status))
    ) {
      throw new HttpException('Not found', 404);
    }

    return message;
  }

  private async _publicMessage(messageId: string, retry: boolean) {
    if (!UUID.test(messageId)) {
      return null;
    }
    try {
      return await this._outreachRepository.findPublicMessage(messageId);
    } catch (err) {
      this._logger.error(`Public message ${messageId} not read: ${err}`);
      if (retry) {
        throw new HttpException('Could not unsubscribe, try again later', 500);
      }
      return null;
    }
  }

  // Messages waiting for approval, approved ones not sent yet and blocked ones
  // not skipped yet, grouped by sequence, each with whether it can go out and
  // why not
  async outbox(orgId: string, filter: OutboxFilter = {}, now = new Date()) {
    const [rows, sequences, mailboxes, summary] = await Promise.all([
      this._outreachRepository.listOutboxView(orgId, filter),
      this._outreachRepository.listSequences(orgId),
      this._outreachRepository.listMailboxes(orgId),
      this._mailboxService.summary(orgId),
    ]);
    const dayOf = new Map(
      sequences.flatMap(({ steps }) =>
        steps.map((step) => [step.id, step.dayOffset] as const)
      )
    );
    const slots = new Map(
      await Promise.all(
        mailboxes.map(async (mailbox) => {
          const sentToday = await this._mailboxService.sentToday(mailbox, now);
          const slot = this._mailboxService.sendSlot(
            { ...mailbox, sentToday },
            now
          );
          return [mailbox.id, { mailbox, sentToday, slot }] as const;
        })
      )
    );
    const optOuts = await this._optOutDates(
      orgId,
      rows.map((row) => ({ toEmail: row.toEmail, company: row.deal.company }))
    );

    const items = rows.map((row) => {
      const box = slots.get(row.mailboxId);
      const { state, reason } = this._state(
        row,
        optOuts(row.toEmail, row.deal.company),
        box,
        now
      );

      return {
        id: row.id,
        status: row.status,
        state,
        reason,
        missing: missingOf(row.problem),
        sequence: row.enrollment.sequence,
        position: row.position,
        dayOffset: dayOf.get(row.stepId) ?? null,
        asReply: !!row.inReplyTo,
        toEmail: row.toEmail,
        subject: row.subject,
        body: row.body,
        edited: row.edited,
        dueAt: row.dueAt,
        approvedAt: row.approvedAt,
        contact: { name: row.contact.name },
        company: { name: row.deal.company.name },
        source: row.deal.company.source,
        legalBasis: row.contact.legalBasis,
        mailbox: box
          ? { id: box.mailbox.id, address: box.mailbox.address }
          : null,
      };
    });

    const shown = items.filter(({ state }) =>
      filter.show === 'ready'
        ? state === 'ready'
        : filter.show === 'held'
        ? state !== 'ready'
        : true
    );
    const groups = new Map<
      string,
      { sequence: ViewRow['enrollment']['sequence']; items: typeof shown }
    >();
    for (const item of shown) {
      const group = groups.get(item.sequence.id) ?? {
        sequence: item.sequence,
        items: [],
      };
      group.items.push(item);
      groups.set(item.sequence.id, group);
    }
    const count = (state: OutboxState) =>
      items.filter((item) => item.state === state).length;

    return {
      groups: [...groups.values()],
      counts: {
        ready: count('ready'),
        held: count('held'),
        blocked: count('blocked'),
      },
      kpis: {
        waiting: items.length,
        sentToday: summary.sentToday,
        totalCap: summary.totalCap,
        repliesToday: summary.repliesToday,
      },
    };
  }

  // Only a message waiting for approval and with every variable filled is
  // approved; the opt-out list is read again first. Two approvals of the same
  // message at once approve it once: the move is guarded by its status
  async approve(
    orgId: string,
    userId: string,
    ids: string[],
    now = new Date()
  ) {
    const messages = await this._outreachRepository.getOutboxMessages(orgId, [
      ...new Set(ids),
    ]);
    const byId = new Map(messages.map((message) => [message.id, message]));
    const approved: string[] = [];
    const blocked: string[] = [];
    const skipped: string[] = [];

    for (const id of [...new Set(ids)]) {
      const message = byId.get(id);
      if (
        !message ||
        message.status !== 'WAITING_APPROVAL' ||
        message.problem
      ) {
        skipped.push(id);
        continue;
      }

      if (await this._optedOut(orgId, message.toEmail, message.deal.company)) {
        const moved = await this._outreachRepository.setStatus(
          id,
          ['WAITING_APPROVAL'],
          'BLOCKED',
          { reason: ON_OPT_OUT_LIST }
        );
        (moved ? blocked : skipped).push(id);
        if (moved) {
          await this._sequenceService.poke(message.enrollmentId);
        }
      } else {
        const moved = await this._outreachRepository.setStatus(
          id,
          ['WAITING_APPROVAL'],
          'APPROVED',
          { approvedById: userId, approvedAt: now }
        );
        (moved ? approved : skipped).push(id);
        if (moved) {
          await this._sequenceService.poke(message.enrollmentId);
        }
      }
    }

    return { approved, blocked, skipped };
  }

  // The text a person changed is rendered again, so a variable still missing
  // keeps the message from being approved
  async edit(
    orgId: string,
    _userId: string,
    id: string,
    body: { subject: string; body: string }
  ) {
    const message = await this._outreachRepository.getOutboxMessage(orgId, id);
    if (!message) {
      throw new HttpException('Message not found', 404);
    }
    if (message.status !== 'WAITING_APPROVAL') {
      throw new HttpException(
        'Only a message waiting for approval can be edited',
        400
      );
    }
    if (!body.subject?.trim() || !body.body?.trim()) {
      throw new HttpException('The e-mail needs a subject and a text', 400);
    }

    const rendered = this._sequenceService.render(
      { subject: body.subject.trim(), body: body.body },
      await this._sequenceService.contextFor(
        orgId,
        message.dealId,
        message.mailboxId
      )
    );
    const data = {
      subject: rendered.subject,
      body: rendered.body,
      links: rendered.links,
      problem: problemOf(rendered.missing),
      edited: true,
    };
    const changed = await this._outreachRepository.setStatus(
      id,
      ['WAITING_APPROVAL'],
      'WAITING_APPROVAL',
      data
    );
    if (!changed) {
      throw new HttpException(
        'Only a message waiting for approval can be edited',
        400
      );
    }

    return { id, ...data };
  }

  async skip(orgId: string, _userId: string, ids: string[]) {
    const messages = await this._outreachRepository.getOutboxMessages(orgId, [
      ...new Set(ids),
    ]);
    const skipped: string[] = [];

    for (const message of messages) {
      // A blocked message ends its enrollment: once it is SKIPPED the
      // sequence could otherwise go on to the next step
      if (message.status === 'BLOCKED') {
        await this._outreachRepository.stopEnrollment(
          orgId,
          message.enrollmentId,
          message.reason ?? ON_OPT_OUT_LIST
        );
      }
      const moved = await this._outreachRepository.setStatus(
        message.id,
        ['WAITING_APPROVAL', 'APPROVED', 'BLOCKED'],
        'SKIPPED',
        { reason: SKIPPED }
      );
      if (moved) {
        skipped.push(message.id);
        await this._sequenceService.poke(message.enrollmentId);
      }
    }

    return { skipped };
  }

  // What the mailbox sends on this tick: nothing unless it is ACTIVE and in
  // its window, at most what is left of today's cap, oldest approval first
  async due(mailboxId: string, now = new Date()) {
    await this.failStaleSending(mailboxId, now);

    const mailbox = await this._outreachRepository.findMailbox(mailboxId);
    if (!mailbox) {
      return { messageIds: [] as string[], stop: true };
    }

    const sentToday = await this._mailboxService.sentToday(mailbox, now);
    if (!this._mailboxService.sendSlot({ ...mailbox, sentToday }, now).ok) {
      return { messageIds: [] as string[], stop: false };
    }

    const rows = await this._outreachRepository.listApproved(
      mailboxId,
      mailbox.dailyCap - sentToday
    );
    return { messageIds: rows.map(({ id }) => id), stop: false };
  }

  // A SENDING that never got its answer may have left: it becomes FAILED and
  // is never sent again
  async failStaleSending(mailboxId: string, now = new Date()) {
    const stale = await this._outreachRepository.listStaleSending(
      mailboxId,
      dayjs(now).subtract(SENDING_STALE_MINUTES, 'minute').toDate()
    );

    for (const message of stale) {
      const moved = await this._outreachRepository.setStatus(
        message.id,
        ['SENDING'],
        'FAILED',
        { reason: STALE_SENDING }
      );
      if (moved) {
        await this._sequenceService.poke(message.enrollmentId);
      }
    }
  }

  // The message is claimed (APPROVED -> SENDING) before anything else, so a
  // retried or doubled call sends nothing. Everything that can change after
  // approval is checked again before the SMTP call
  async send({ messageId }: { messageId: string }, now = new Date()) {
    if (!(await this._outreachRepository.claimForSending(messageId))) {
      return;
    }

    let prepared: Awaited<ReturnType<SalesOutboxService['_prepare']>>;
    try {
      prepared = await this._prepare(messageId, now);
    } catch (err) {
      // nothing left yet: it waits for the next tick
      this._logger.error(`Message ${messageId} could not be prepared: ${err}`);
      await this._release(messageId, 'APPROVED', { sendingAt: null });
      return;
    }
    if (!prepared) {
      return;
    }

    const { message, mailbox, mail } = prepared;
    let sent: { messageId: string };
    try {
      sent = await this._mailboxService.deliver(mailbox, mail);
    } catch (err) {
      await this._failed(message, mailbox, err);
      await this._sequenceService.poke(message.enrollmentId);
      return;
    }

    // It left: from here nothing may move it back to APPROVED. A failed
    // write leaves it SENDING, which turns FAILED later and is never resent
    try {
      await this._outreachRepository.markSent(message.id, {
        messageId: sent.messageId || mail.messageId,
        inReplyTo: message.inReplyTo,
      });
      // The person was erased while it was being sent: the subject read
      // before the erasure must not come back on the deal
      const stored = await this._outreachRepository.findOutboxMessage(
        message.id
      );
      if (stored?.toEmail) {
        await this._salesRepository.addActivity(message.organizationId, {
          dealId: message.dealId,
          contactId: message.contactId,
          kind: 'EMAIL_SENT',
          body: message.subject,
          meta: {
            outboxMessageId: message.id,
            enrollmentId: message.enrollmentId,
            mailboxId: mailbox.id,
          },
          byId: message.approvedById ?? undefined,
        });
      }
    } catch (err) {
      this._logger.error(`Message ${message.id} sent, not recorded: ${err}`);
    }
    await this._sequenceService.poke(message.enrollmentId);
  }

  // ---- Private ----

  // Blocked when the contact is on the opt-out list (or the message was
  // already blocked), held when a variable is
  // missing or when the approved message cannot leave its mailbox now
  private _state(
    row: ViewRow,
    optedOutAt: Date | null,
    box: { mailbox: Mailbox; sentToday: number; slot: SendSlot } | undefined,
    now: Date
  ): { state: OutboxState; reason: string | null } {
    if (optedOutAt) {
      return {
        state: 'blocked',
        reason: `${ON_OPT_OUT_LIST} since ${dayjs(optedOutAt).format(
          'MMM D, YYYY'
        )}`,
      };
    }
    if (row.status === 'BLOCKED') {
      return { state: 'blocked', reason: row.reason ?? ON_OPT_OUT_LIST };
    }
    if (row.problem) {
      return { state: 'held', reason: problemText(row.problem) };
    }
    if (row.status !== 'APPROVED') {
      return { state: 'ready', reason: null };
    }
    if (!box) {
      return { state: 'held', reason: MAILBOX_REMOVED };
    }
    if ('reason' in box.slot) {
      return {
        state: 'held',
        reason: heldText(box.slot, box.mailbox, box.sentToday, now),
      };
    }
    return { state: 'ready', reason: null };
  }

  // The claimed message with its mailbox and the e-mail to send, or null
  // when a re-check moved it back (held) or out (blocked, skipped)
  private async _prepare(messageId: string, now: Date) {
    const message = await this._outreachRepository.findOutboxMessage(messageId);
    if (!message) {
      return null;
    }
    const orgId = message.organizationId;
    const [enrollment, mailbox, deal] = await Promise.all([
      this._outreachRepository.findEnrollmentById(message.enrollmentId),
      this._outreachRepository.findMailbox(message.mailboxId),
      this._salesRepository.getDeal(orgId, message.dealId),
    ]);
    const sequence = enrollment
      ? await this._outreachRepository.getSequence(orgId, enrollment.sequenceId)
      : null;

    if (await this._optedOut(orgId, message.toEmail, deal?.company ?? null)) {
      await this._release(message.id, 'BLOCKED', { reason: ON_OPT_OUT_LIST });
      await this._sequenceService.poke(message.enrollmentId);
      return null;
    }

    const skipReason = !message.approvedById
      ? NOT_APPROVED
      : enrollment?.status !== 'ACTIVE'
      ? enrollment?.stoppedReason || ENROLLMENT_STOPPED
      : !sequence
      ? SEQUENCE_DELETED
      : !deal
      ? DEAL_DELETED
      : !isLive(deal)
      ? DEAL_CLOSED
      : !mailbox
      ? MAILBOX_REMOVED
      : message.problem
      ? problemText(message.problem)
      : null;
    if (skipReason) {
      await this._release(message.id, 'SKIPPED', { reason: skipReason });
      await this._sequenceService.poke(message.enrollmentId);
      return null;
    }

    const sentToday = await this._mailboxService.sentToday(mailbox!, now);
    const slot = this._mailboxService.sendSlot({ ...mailbox!, sentToday }, now);
    if ('reason' in slot) {
      await this._release(message.id, 'APPROVED', {
        sendingAt: null,
        reason: heldText(slot, mailbox!, sentToday, now),
      });
      return null;
    }

    return {
      message,
      mailbox: mailbox!,
      mail: await this._mail(
        message,
        mailbox!,
        sequence!.locale,
        deal!.company
      ),
    };
  }

  // text/plain only: the body with its links going through the click
  // endpoint, then the footer the sequence text cannot remove
  private async _mail(
    message: SalesOutboxMessage,
    mailbox: Mailbox,
    locale: string,
    company: { id: string; source: string }
  ): Promise<OutgoingMail> {
    const backend = process.env.NEXT_PUBLIC_BACKEND_URL;
    const links = (message.links ?? []) as string[];
    const body = message.body.replace(LINK, (match) => {
      const url = match.replace(LINK_END, '');
      const index = links.indexOf(url);
      return index === -1
        ? match
        : `${backend}/public/sales/c/${message.id}/${index}${match.slice(
            url.length
          )}`;
    });
    const footer = this._sequenceService.footer(
      locale,
      await this._sequenceService.sourceOf(
        message.organizationId,
        locale,
        company
      ),
      `${process.env.FRONTEND_URL}/p/unsubscribe/${message.id}`
    );

    return {
      from: { name: mailbox.fromName, address: mailbox.address },
      to: message.toEmail,
      subject: message.subject,
      text: `${body}\n\n${footer}`,
      messageId: `<sales.${message.id}@${mailbox.address.split('@')[1]}>`,
      ...(message.inReplyTo
        ? { inReplyTo: message.inReplyTo, references: message.inReplyTo }
        : {}),
      headers: {
        'List-Unsubscribe': `<${backend}/public/sales/u/${message.id}>, <mailto:${mailbox.address}?subject=unsubscribe>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    };
  }

  // A message that may have left is never sent again. A refused login is the
  // mailbox's problem: it stops and the message waits, held. A refused
  // address fails only the message; another refusal fails the message and
  // stops the mailbox; anything temporary waits for a later tick
  private async _failed(
    message: SalesOutboxMessage,
    mailbox: Mailbox,
    err: unknown
  ) {
    const error =
      err instanceof SalesChannelError
        ? err
        : new SalesChannelError(String((err as Error)?.message ?? err), false);
    this._logger.warn(`Message ${message.id} not sent: ${error.message}`);

    if (error.uncertain) {
      await this._release(message.id, 'FAILED', { reason: STALE_SENDING });
      return;
    }

    if (error.auth) {
      await this._invalidate(mailbox, error.message);
      await this._release(message.id, 'APPROVED', {
        sendingAt: null,
        reason: MAILBOX_PAUSED,
      });
      return;
    }

    if (!error.permanent) {
      await this._release(message.id, 'APPROVED', {
        sendingAt: null,
        reason: error.message,
      });
      return;
    }

    await this._release(message.id, 'FAILED', { reason: error.message });
    if (!error.recipient) {
      await this._invalidate(mailbox, error.message);
    }
  }

  private async _invalidate(mailbox: Mailbox, reason: string) {
    await this._outreachRepository.updateMailbox(
      mailbox.organizationId,
      mailbox.id,
      { status: 'INVALID', statusReason: reason }
    );
  }

  // Out of SENDING, guarded: a write that fails leaves it SENDING, which
  // turns FAILED later and is never resent
  private async _release(
    id: string,
    to: 'APPROVED' | 'BLOCKED' | 'SKIPPED' | 'FAILED',
    data: Parameters<SalesOutreachRepository['setStatus']>[3]
  ) {
    try {
      await this._outreachRepository.setStatus(id, ['SENDING'], to, data);
    } catch (err) {
      this._logger.error(`Message ${id} could not move to ${to}: ${err}`);
    }
  }

  // The e-mail, its domain and the company's domain against the opt-out
  // list, read again on every call
  private async _optedOut(
    orgId: string,
    toEmail: string,
    company: { domainKey: string | null } | null
  ) {
    return (await this._optOutDates(orgId, [{ toEmail, company }]))(
      toEmail,
      company
    );
  }

  // One read per kind for many messages; the returned lookup gives when the
  // first matching value went on the list, or null
  private async _optOutDates(
    orgId: string,
    messages: {
      toEmail: string;
      company: { domainKey: string | null } | null;
    }[]
  ) {
    const keysOf = (
      toEmail: string,
      company: { domainKey: string | null } | null
    ) => {
      const email = this._prospectService.normalizeKey('EMAIL', toEmail);
      return {
        EMAIL: [email],
        DOMAIN: [
          this._prospectService.normalizeKey('DOMAIN', email?.split('@')[1]),
          company?.domainKey ?? null,
        ],
      };
    };
    const hashes = (kind: 'EMAIL' | 'DOMAIN', keys: (string | null)[]) =>
      keys
        .filter((key): key is string => !!key)
        .map((key) => this._prospectService.hashKey(kind, key));

    const dates = new Map<string, Date>();
    for (const kind of ['EMAIL', 'DOMAIN'] as const) {
      const wanted = [
        ...new Set(
          messages.flatMap((m) =>
            hashes(kind, keysOf(m.toEmail, m.company)[kind])
          )
        ),
      ];
      if (!wanted.length) {
        continue;
      }
      const rows = await this._salesRepository.suppressedSince(
        orgId,
        kind as SalesSuppressionKind,
        wanted
      );
      rows.forEach((row) => dates.set(`${kind}:${row.valueHash}`, row.at));
    }

    return (toEmail: string, company: { domainKey: string | null } | null) => {
      const keys = keysOf(toEmail, company);
      const found = (['EMAIL', 'DOMAIN'] as const)
        .flatMap((kind) =>
          hashes(kind, keys[kind]).map((hash) => dates.get(`${kind}:${hash}`))
        )
        .filter((at): at is Date => !!at)
        .sort((a, b) => a.getTime() - b.getTime());
      return found[0] ?? null;
    };
  }
}
