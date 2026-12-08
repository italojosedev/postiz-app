import {
  forwardRef,
  HttpException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import dayjs, { Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { Prisma, SalesMailboxStatus } from '@prisma/client';
import {
  TypedSearchAttributes,
  WorkflowNotFoundError,
} from '@temporalio/common';
import { TemporalService } from 'nestjs-temporal-core';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { SalesOutreachRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outreach.repository';
import { SalesRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.repository';
import { SalesOutboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outbox.service';
import { SalesReplyService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.reply.service';
import { SalesChannelManager } from '@gitroom/nestjs-libraries/sales-channels/sales.channel.manager';
import {
  MailboxDns,
  MailboxSecret,
  OutgoingMail,
  SalesChannelError,
} from '@gitroom/nestjs-libraries/sales-channels/sales.channel.interface';
import { DKIM_SELECTORS } from '@gitroom/nestjs-libraries/sales-channels/smtp/smtp.imap.channel';
import { organizationId } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';

dayjs.extend(utc);
dayjs.extend(timezone);

export const MAILBOX_CAP_DEFAULT = 30;
export const MAILBOX_CAP_MAX = 50;
export const BOUNCE_PAUSE_RATE = 0.02;
export const BOUNCE_PAUSE_MIN = 2;
export const SEND_WINDOW = {
  startHour: 8,
  endHour: 18,
  weekdays: [1, 2, 3, 4, 5],
};
export const SEND_GAP_SECONDS = { min: 60, max: 180 };
export const REPLY_POLL_MINUTES = 5;
// Defined next to the channel that looks them up (Task 2)
export { DKIM_SELECTORS };

const MAILBOX_TIMEZONE_DEFAULT = 'America/Sao_Paulo';
// B has one channel; C adds WhatsApp to the same registry
const EMAIL_CHANNEL = 'smtp';
const REMOVED = 'Mailbox removed';
const BOUNCE_DAYS = 7;

const workflowIdOf = (mailboxId: string) => `sales_mailbox_${mailboxId}`;

// The form's fields. The DTO (Task 13) has this shape and imports nothing
// from here
export type MailboxConnectInput = {
  address: string;
  fromName: string;
  smtpHost: string;
  smtpPort: number;
  imapHost: string;
  imapPort: number;
  password: string;
  dkimSelector?: string;
};

export type MailboxUpdateInput = {
  fromName?: string;
  dailyCap?: number;
  dkimSelector?: string | null;
};

// No credentials: the hosts and ports are the only part of them shown
export type MailboxView = {
  id: string;
  address: string;
  fromName: string;
  hosts: {
    smtpHost: string;
    smtpPort: number;
    imapHost: string;
    imapPort: number;
  } | null;
  dailyCap: number;
  sentToday: number;
  status: SalesMailboxStatus;
  statusReason: string | null;
  dns: MailboxDns | null;
  dkimSelector: string | null;
  bounceRate7d: number;
  timezone: string;
  lastPolledAt: string | null;
};

export type MailboxSummary = {
  mailboxes: number;
  sentToday: number;
  totalCap: number;
  bounceRate7d: number;
  repliesToday: number;
  lastPolledAt: string | null;
};

export type SendSlot =
  | { ok: true }
  | { ok: false; nextAt: Date; reason: 'WINDOW' | 'CAP' | 'PAUSED' };

// What the mailbox workflow does next. The waits come from here, so the
// workflow code keeps no time of its own
export type MailboxDue = {
  messageIds: string[];
  stop: boolean;
  gapSeconds: number[];
  pollMinutes: number;
};

type MailboxRow = NonNullable<
  Awaited<ReturnType<SalesOutreachRepository['getMailbox']>>
>;

// A zone the runtime does not know falls back to São Paulo
const validZone = (zone: string | null) => {
  if (!zone) {
    return MAILBOX_TIMEZONE_DEFAULT;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return MAILBOX_TIMEZONE_DEFAULT;
  }
};

const localMidnight = (now: Date, zone: string) =>
  dayjs.tz(dayjs(now).tz(zone).format('YYYY-MM-DD'), zone).toDate();

// The first window opening on `day` or after it, in the mailbox's zone
const nextOpening = (day: Dayjs, zone: string) => {
  for (let i = 0; i <= 7; i++) {
    const candidate = day.add(i, 'day');
    if (SEND_WINDOW.weekdays.includes(candidate.day())) {
      return dayjs
        .tz(
          `${candidate.format('YYYY-MM-DD')} ${String(
            SEND_WINDOW.startHour
          ).padStart(2, '0')}:00`,
          zone
        )
        .toDate();
    }
  }
  throw new Error('SEND_WINDOW has no weekday');
};

const rate = ({ sent, bounced }: { sent: number; bounced: number }) =>
  sent ? bounced / sent : 0;

const randomGap = () =>
  SEND_GAP_SECONDS.min +
  Math.floor(Math.random() * (SEND_GAP_SECONDS.max - SEND_GAP_SECONDS.min + 1));

@Injectable()
export class SalesMailboxService {
  private readonly _logger = new Logger(SalesMailboxService.name);

  constructor(
    private _outreachRepository: SalesOutreachRepository,
    private _salesRepository: SalesRepository,
    private _salesChannelManager: SalesChannelManager,
    private _temporalService: TemporalService,
    @Inject(forwardRef(() => SalesOutboxService))
    private _outboxService: SalesOutboxService,
    @Inject(forwardRef(() => SalesReplyService))
    private _replyService: SalesReplyService
  ) {}

  private _channel(identifier: string) {
    const channel = this._salesChannelManager.get(identifier);
    if (!channel) {
      throw new HttpException('This mailbox channel is not available', 400);
    }
    return channel.instance;
  }

  // Ids are authorized by the caller (an org-scoped read) before this
  private async _secret(id: string): Promise<MailboxSecret | null> {
    const credentials = await this._outreachRepository.getMailboxSecret(id);
    if (!credentials) {
      return null;
    }
    try {
      return JSON.parse(AuthService.fixedDecryption(credentials));
    } catch (err) {
      this._logger.error(`Mailbox ${id} credentials could not be read: ${err}`);
      return null;
    }
  }

  private async _get(orgId: string, id: string) {
    const mailbox = await this._outreachRepository.getMailbox(orgId, id);
    if (!mailbox) {
      throw new HttpException('Mailbox not found', 404);
    }
    return mailbox;
  }

  private async _view(mailbox: MailboxRow): Promise<MailboxView> {
    const secret = await this._secret(mailbox.id);
    const dns = mailbox.dns as unknown as MailboxDns;

    return {
      id: mailbox.id,
      address: mailbox.address,
      fromName: mailbox.fromName,
      hosts: secret
        ? {
            smtpHost: secret.smtpHost,
            smtpPort: secret.smtpPort,
            imapHost: secret.imapHost,
            imapPort: secret.imapPort,
          }
        : null,
      dailyCap: mailbox.dailyCap,
      sentToday: await this.sentToday(mailbox),
      status: mailbox.status,
      statusReason: mailbox.statusReason,
      dns: dns && 'checkedAt' in dns ? dns : null,
      dkimSelector: mailbox.dkimSelector,
      bounceRate7d: rate(
        await this._outreachRepository.countSent(
          mailbox.id,
          dayjs().subtract(BOUNCE_DAYS, 'day').toDate()
        )
      ),
      timezone: mailbox.timezone,
      lastPolledAt: mailbox.lastPolledAt?.toISOString() ?? null,
    };
  }

  private async _setStatus(
    orgId: string,
    id: string,
    status: SalesMailboxStatus,
    statusReason: string | null
  ) {
    await this._outreachRepository.updateMailbox(orgId, id, {
      status,
      statusReason,
    });
  }

  async mailboxes(orgId: string): Promise<MailboxView[]> {
    const rows = await this._outreachRepository.listMailboxes(orgId);
    return Promise.all(rows.map((row) => this._view(row)));
  }

  async summary(orgId: string): Promise<MailboxSummary> {
    const rows = await this._outreachRepository.listMailboxes(orgId);
    const since = dayjs().subtract(BOUNCE_DAYS, 'day').toDate();
    const parts = await Promise.all(
      rows.map(async (row) => ({
        sentToday: await this.sentToday(row),
        week: await this._outreachRepository.countSent(row.id, since),
        replies: await this._outreachRepository.countReplies(
          row.id,
          localMidnight(new Date(), row.timezone)
        ),
      }))
    );
    const polled = rows
      .map((row) => row.lastPolledAt?.getTime() ?? 0)
      .reduce((max, time) => Math.max(max, time), 0);

    return {
      mailboxes: rows.length,
      sentToday: parts.reduce((sum, part) => sum + part.sentToday, 0),
      totalCap: rows.reduce((sum, row) => sum + row.dailyCap, 0),
      bounceRate7d: rate({
        sent: parts.reduce((sum, part) => sum + part.week.sent, 0),
        bounced: parts.reduce((sum, part) => sum + part.week.bounced, 0),
      }),
      repliesToday: parts.reduce((sum, part) => sum + part.replies, 0),
      lastPolledAt: polled ? new Date(polled).toISOString() : null,
    };
  }

  async connect(
    orgId: string,
    userId: string,
    body: MailboxConnectInput
  ): Promise<MailboxView> {
    const address = body.address.trim().toLowerCase();
    const channel = this._channel(EMAIL_CHANNEL);
    const secret: MailboxSecret = {
      smtpHost: body.smtpHost.trim(),
      smtpPort: body.smtpPort,
      // 465 speaks TLS from the start, the other ports upgrade with STARTTLS
      smtpSecure: body.smtpPort === 465,
      imapHost: body.imapHost.trim(),
      imapPort: body.imapPort,
      user: address,
      password: body.password,
    };

    const check = await channel.checkConnection(secret);
    if ('reason' in check) {
      throw new HttpException(check.reason, 400);
    }

    const existing = await this._outreachRepository.listMailboxes(orgId);
    if (existing.some((mailbox) => mailbox.address.toLowerCase() === address)) {
      throw new HttpException('This mailbox is already connected', 409);
    }

    const client = this._temporalService.client.getRawClient();
    if (!client) {
      throw new HttpException('Mailboxes are not available', 503);
    }

    const dkimSelector = body.dkimSelector?.trim() || null;
    const { id } = await this._outreachRepository.createMailbox(orgId, userId, {
      channel: EMAIL_CHANNEL,
      address,
      fromName: body.fromName.trim(),
      credentials: AuthService.fixedEncryption(JSON.stringify(secret)),
      dailyCap: MAILBOX_CAP_DEFAULT,
      timezone: validZone(
        await this._salesRepository.memberTimezone(orgId, userId)
      ),
      dkimSelector,
      dns: (await channel.checkDns(
        address,
        dkimSelector ?? undefined
      )) as unknown as Prisma.InputJsonObject,
    });

    try {
      await client.workflow.start('salesMailboxWorkflow', {
        workflowId: workflowIdOf(id),
        taskQueue: 'main',
        workflowIdConflictPolicy: 'USE_EXISTING',
        args: [{ mailboxId: id }],
        typedSearchAttributes: new TypedSearchAttributes([
          { key: organizationId, value: orgId },
        ]),
      });
    } catch (err) {
      // without its workflow the mailbox would never send nor read replies
      this._logger.error(`Mailbox ${id} could not start: ${err}`);
      await this._outreachRepository.deleteMailbox(orgId, id);
      throw new HttpException('Mailboxes are not available', 503);
    }

    return this._view(await this._get(orgId, id));
  }

  async update(
    orgId: string,
    id: string,
    body: MailboxUpdateInput
  ): Promise<MailboxView> {
    const mailbox = await this._get(orgId, id);
    if (
      body.dailyCap !== undefined &&
      (!Number.isInteger(body.dailyCap) ||
        body.dailyCap < 1 ||
        body.dailyCap > MAILBOX_CAP_MAX)
    ) {
      throw new HttpException(
        `The daily cap is between 1 and ${MAILBOX_CAP_MAX}`,
        400
      );
    }

    const dkimSelector =
      body.dkimSelector === undefined
        ? undefined
        : body.dkimSelector?.trim() || null;
    await this._outreachRepository.updateMailbox(orgId, id, {
      fromName: body.fromName?.trim() || undefined,
      dailyCap: body.dailyCap,
      dkimSelector,
    });

    // the DKIM result shown was for the other selector
    if (dkimSelector !== undefined && dkimSelector !== mailbox.dkimSelector) {
      return this.recheckDns(orgId, id);
    }

    return this._view(await this._get(orgId, id));
  }

  async recheckDns(orgId: string, id: string): Promise<MailboxView> {
    const mailbox = await this._get(orgId, id);
    const dns = await this._channel(mailbox.channel).checkDns(
      mailbox.address,
      mailbox.dkimSelector ?? undefined
    );
    await this._outreachRepository.updateMailbox(orgId, id, {
      dns: dns as unknown as Prisma.InputJsonObject,
    });

    return this._view(await this._get(orgId, id));
  }

  // The stored credentials against the server: the refusal's reason, or null.
  // A refusal marks the mailbox INVALID
  private async _recheck(mailbox: MailboxRow) {
    const secret = await this._secret(mailbox.id);
    const check = secret
      ? await this._channel(mailbox.channel).checkConnection(secret)
      : { ok: false, reason: 'The mailbox settings could not be read' };
    if (!('reason' in check)) {
      return null;
    }

    await this._setStatus(
      mailbox.organizationId,
      mailbox.id,
      'INVALID',
      check.reason
    );
    return check.reason;
  }

  async test(orgId: string, id: string) {
    const reason = await this._recheck(await this._get(orgId, id));

    return { ...(await this._view(await this._get(orgId, id))), reason };
  }

  // Its approved messages stay approved and wait for the resume
  async pause(orgId: string, _userId: string, id: string, reason: string) {
    await this._get(orgId, id);
    await this._setStatus(orgId, id, 'PAUSED', reason);

    return this._view(await this._get(orgId, id));
  }

  async resume(orgId: string, _userId: string, id: string) {
    const reason = await this._recheck(await this._get(orgId, id));
    if (reason) {
      throw new HttpException(reason, 400);
    }

    await this._setStatus(orgId, id, 'ACTIVE', null);
    return this._view(await this._get(orgId, id));
  }

  async remove(orgId: string, _userId: string, id: string) {
    await this._get(orgId, id);
    await this._outreachRepository.deleteMailbox(orgId, id);
    await this._end(id);

    const enrollments = await this._outreachRepository.listEnrollments(orgId, {
      status: 'ACTIVE',
      mailboxId: id,
    });
    for (const enrollment of enrollments) {
      await this._outreachRepository.updateEnrollment(
        enrollment.id,
        ['ACTIVE'],
        { status: 'STOPPED', stoppedReason: REMOVED }
      );
    }
    await this._outreachRepository.skipUnsent(
      orgId,
      enrollments.map((enrollment) => enrollment.id),
      REMOVED
    );

    return { id };
  }

  // A run that already ended (or never started) is not an error
  private async _end(id: string) {
    try {
      const workflow = await this._temporalService.client.getWorkflowHandle(
        workflowIdOf(id)
      );
      await workflow.terminate();
    } catch (err) {
      if (!(err instanceof WorkflowNotFoundError)) {
        this._logger.warn(`Mailbox ${id} workflow could not be ended: ${err}`);
      }
    }
  }

  // SENT and BOUNCED messages since midnight in the mailbox's own zone
  async sentToday(mailbox: { id: string; timezone: string }, now = new Date()) {
    const { sent } = await this._outreachRepository.countSent(
      mailbox.id,
      localMidnight(now, mailbox.timezone)
    );
    return sent;
  }

  // Whether the mailbox may send at `now`, in its own zone; when not, the
  // time it may send again
  sendSlot(
    mailbox: {
      status: SalesMailboxStatus;
      timezone: string;
      dailyCap: number;
      sentToday: number;
    },
    now: Date
  ): SendSlot {
    const local = dayjs(now).tz(mailbox.timezone);
    const inWindow =
      SEND_WINDOW.weekdays.includes(local.day()) &&
      local.hour() >= SEND_WINDOW.startHour &&
      local.hour() < SEND_WINDOW.endHour;
    const opensAt = nextOpening(
      local.hour() < SEND_WINDOW.startHour ? local : local.add(1, 'day'),
      mailbox.timezone
    );

    if (mailbox.status !== 'ACTIVE') {
      return { ok: false, reason: 'PAUSED', nextAt: opensAt };
    }
    if (!inWindow) {
      return { ok: false, reason: 'WINDOW', nextAt: opensAt };
    }
    if (mailbox.sentToday >= mailbox.dailyCap) {
      return {
        ok: false,
        reason: 'CAP',
        nextAt: nextOpening(local.add(1, 'day'), mailbox.timezone),
      };
    }

    return { ok: true };
  }

  // Called after a bounce is recorded: too many today pause the mailbox
  async checkBounces(mailboxId: string) {
    const mailbox = await this._outreachRepository.findMailbox(mailboxId);
    if (!mailbox || mailbox.status !== 'ACTIVE') {
      return { paused: false };
    }

    const { sent, bounced } = await this._outreachRepository.countSent(
      mailboxId,
      localMidnight(new Date(), mailbox.timezone)
    );
    if (
      bounced < BOUNCE_PAUSE_MIN ||
      rate({ sent, bounced }) <= BOUNCE_PAUSE_RATE
    ) {
      return { paused: false };
    }

    await this._setStatus(
      mailbox.organizationId,
      mailboxId,
      'PAUSED',
      `${bounced} of ${sent} e-mails bounced today`
    );
    return { paused: true };
  }

  // The one place an e-mail leaves the mailbox. The caller has claimed the
  // message and checked it; a failure throws a SalesChannelError
  async deliver(mailbox: { id: string; channel: string }, mail: OutgoingMail) {
    const secret = await this._secret(mailbox.id);
    if (!secret) {
      throw new SalesChannelError(
        'The mailbox settings could not be read',
        true
      );
    }

    return this._channel(mailbox.channel).send(secret, mail);
  }

  // The one place the mailbox's inbox is read, from after `sinceUid`. A
  // failure throws a SalesChannelError
  async fetchReplies(
    mailbox: { id: string; channel: string },
    sinceUid: number | null
  ) {
    const secret = await this._secret(mailbox.id);
    if (!secret) {
      throw new SalesChannelError(
        'The mailbox settings could not be read',
        true
      );
    }

    return this._channel(mailbox.channel).fetchReplies(secret, sinceUid);
  }

  // The mailbox workflow's entry points. The outbox decides what is due and
  // sends it, the replies service reads the inbox. `stop` ends the workflow
  // once the mailbox is removed
  async due(mailboxId: string): Promise<MailboxDue> {
    const { messageIds, stop } = await this._outboxService.due(mailboxId);

    return {
      messageIds,
      stop,
      gapSeconds: messageIds.map(() => randomGap()),
      pollMinutes: REPLY_POLL_MINUTES,
    };
  }

  async send(body: { messageId: string }) {
    return this._outboxService.send(body);
  }

  async poll(body: { mailboxId: string }) {
    return this._replyService.poll(body);
  }
}
