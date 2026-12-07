import dns from 'node:dns/promises';
import net from 'node:net';
import { Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { HeaderValue, simpleParser } from 'mailparser';
import {
  IncomingMail,
  MailboxDns,
  MailboxDnsStatus,
  MailboxSecret,
  OutgoingMail,
  SalesChannel,
  SalesChannelAbstract,
  SalesChannelError,
} from '@gitroom/nestjs-libraries/sales-channels/sales.channel.interface';
import { isBlockedIp } from '@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator';

// Looked up, in order, when the mailbox has no DKIM selector of its own
export const DKIM_SELECTORS = [
  'google',
  'default',
  'selector1',
  'selector2',
  'k1',
  's1',
  's2',
  'mail',
  'dkim',
];

// A send must end well before the outbox gives up on a SENDING message
// (10 minutes), so the SMTP and IMAP waits are bounded here
export const MAIL_CONNECTION_TIMEOUT_MS = 30_000;
export const MAIL_GREETING_TIMEOUT_MS = 30_000;
export const MAIL_SOCKET_TIMEOUT_MS = 120_000;

const MAIL_TIMEOUTS = {
  connectionTimeout: MAIL_CONNECTION_TIMEOUT_MS,
  greetingTimeout: MAIL_GREETING_TIMEOUT_MS,
  socketTimeout: MAIL_SOCKET_TIMEOUT_MS,
};

const NOT_REACHABLE = 'This server is not reachable.';

// nodemailer's transaction log names each command it sends. Once DATA is
// sent the message may reach the server, so a failure without a final answer
// after it is not safe to retry
const watchData = (handover: { started: boolean }) => {
  const quiet = (): void => undefined;
  return {
    trace: quiet,
    info: quiet,
    warn: quiet,
    error: quiet,
    fatal: quiet,
    debug: (entry: { tnx?: string } | undefined, message?: string) => {
      if (entry?.tnx === 'client' && message === 'DATA') {
        handover.started = true;
      }
    },
  };
};

// SNI and the certificate check need the name; a typed IP has none
const servername = (host: string) => (net.isIP(host) ? undefined : host);

// The host is typed by the user, so it is resolved once here and the
// connection goes to that address: a name that resolves to a private,
// loopback or metadata address is refused, even next to a public one
export async function resolveSafeHost(host: string): Promise<string> {
  let records: { address: string; family: number }[];
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new SalesChannelError(NOT_REACHABLE, false);
  }

  if (!records.length || records.some((r) => isBlockedIp(r.address))) {
    throw new SalesChannelError(NOT_REACHABLE, true);
  }

  return (records.find((r) => r.family === 4) ?? records[0]).address;
}

const headerText = (value?: HeaderValue): string => {
  if (!value) {
    return '';
  }
  if (Array.isArray(value)) {
    return headerText(value[0] as HeaderValue);
  }
  if (typeof value === 'string') {
    return value;
  }
  return 'value' in value && typeof value.value === 'string' ? value.value : '';
};

@SalesChannel({ identifier: 'smtp', title: 'SMTP / IMAP', kinds: ['EMAIL'] })
export class SmtpImapChannel extends SalesChannelAbstract {
  private readonly _logger = new Logger(SmtpImapChannel.name);

  private async _transport(
    secret: MailboxSecret,
    handover?: { started: boolean }
  ) {
    const ip = await resolveSafeHost(secret.smtpHost);
    return nodemailer.createTransport({
      host: ip,
      port: secret.smtpPort,
      secure: secret.smtpSecure,
      // the password never crosses in clear: no STARTTLS, no login
      requireTLS: !secret.smtpSecure,
      auth: { user: secret.user, pass: secret.password },
      tls: { servername: servername(secret.smtpHost) },
      ...MAIL_TIMEOUTS,
      ...(handover
        ? { transactionLog: true, logger: watchData(handover) }
        : {}),
    });
  }

  private async _imap(secret: MailboxSecret) {
    const ip = await resolveSafeHost(secret.imapHost);
    const client = new ImapFlow({
      host: ip,
      port: secret.imapPort,
      // 143 is the STARTTLS port, every other one speaks TLS from the start.
      // On 143 the upgrade is required, so the password never crosses in clear
      secure: secret.imapPort !== 143,
      doSTARTTLS: secret.imapPort === 143 ? true : undefined,
      servername: servername(secret.imapHost),
      auth: { user: secret.user, pass: secret.password },
      logger: false,
      ...MAIL_TIMEOUTS,
    });
    // A socket error also rejects the pending call; without a listener the
    // emitted event would crash the process
    client.on('error', () => undefined);
    return client;
  }

  // A 5xx or a refused password will fail the same way next time
  private _smtpError(err: any, handover = { started: false }) {
    if (err instanceof SalesChannelError) {
      return err;
    }
    if (err?.code === 'EAUTH' || err?.responseCode === 535) {
      return new SalesChannelError(
        'The SMTP server refused the e-mail or the app password.',
        true,
        false,
        { auth: true }
      );
    }
    // Handed over (or handing over) with no final answer from the server: a
    // timeout or a dropped connection may come after the server took it
    if ((handover.started || err?.command === 'DATA') && !err?.responseCode) {
      return new SalesChannelError(err?.message || 'SMTP error', true, false, {
        uncertain: true,
      });
    }
    const message = err?.response || err?.message || 'SMTP error';
    const permanent = err?.responseCode >= 500;
    // A 550/551/553 or a 5.1.x answer to RCPT TO is about that address, not
    // about the mailbox, which can keep sending to the others
    const recipient =
      permanent &&
      err?.command === 'RCPT TO' &&
      ([550, 551, 553].includes(err.responseCode) ||
        /\b5\.1\.\d+\b/.test(err?.response || ''));
    return new SalesChannelError(message, permanent, recipient);
  }

  private _imapError(err: any) {
    if (err instanceof SalesChannelError) {
      return err;
    }
    if (err?.authenticationFailed) {
      return new SalesChannelError(
        'The IMAP server refused the e-mail or the app password.',
        true,
        false,
        { auth: true }
      );
    }
    return new SalesChannelError(err?.message || 'IMAP error', false);
  }

  async checkConnection(
    secret: MailboxSecret
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    try {
      const transport = await this._transport(secret);
      try {
        await transport.verify();
      } finally {
        transport.close();
      }
    } catch (err) {
      return { ok: false, reason: this._smtpError(err).message };
    }

    try {
      const client = await this._imap(secret);
      await client.connect();
      await client.logout().catch(() => undefined);
    } catch (err) {
      return { ok: false, reason: this._imapError(err).message };
    }

    return { ok: true };
  }

  async send(secret: MailboxSecret, mail: OutgoingMail) {
    const handover = { started: false };
    try {
      const transport = await this._transport(secret, handover);
      try {
        const info = await transport.sendMail({
          from: mail.from,
          to: mail.to,
          subject: mail.subject,
          text: mail.text,
          messageId: mail.messageId,
          inReplyTo: mail.inReplyTo,
          references: mail.references,
          headers: mail.headers,
        });
        return { messageId: info.messageId || mail.messageId };
      } finally {
        transport.close();
      }
    } catch (err) {
      throw this._smtpError(err, handover);
    }
  }

  // `fallbackId` stands in for a missing Message-ID, which replies are
  // stored by: the same message always gets the same one
  private async _parse(
    uid: number,
    source: Buffer,
    fallbackId: string
  ): Promise<IncomingMail> {
    const parsed = await simpleParser(source, { keepDeliveryStatus: true });
    const from = (parsed.from?.value?.[0]?.address || '').toLowerCase();
    const contentType = parsed.headers.get('content-type') as any;

    const autoSubmitted = headerText(parsed.headers.get('auto-submitted'))
      .trim()
      .toLowerCase();

    const deliveryStatus = parsed.attachments.find(
      (a) => a.contentType === 'message/delivery-status'
    );
    const finalRecipient = deliveryStatus?.content
      .toString()
      .match(/^Final-Recipient:\s*[^;]*;\s*(\S+)/im)?.[1];

    return {
      uid,
      messageId: parsed.messageId || fallbackId,
      ...(parsed.inReplyTo ? { inReplyTo: parsed.inReplyTo } : {}),
      references: ([] as string[]).concat(parsed.references || []),
      from,
      subject: parsed.subject || '',
      text: (parsed.text || '').trim(),
      receivedAt: parsed.date || new Date(),
      autoSubmitted:
        (!!autoSubmitted && autoSubmitted !== 'no') ||
        parsed.headers.has('x-autoreply') ||
        parsed.headers.has('x-autorespond'),
      isBounce:
        (contentType?.value === 'multipart/report' &&
          contentType?.params?.['report-type'] === 'delivery-status') ||
        /^(mailer-daemon|postmaster)@/.test(from),
      ...(finalRecipient
        ? { bouncedRecipient: finalRecipient.toLowerCase() }
        : {}),
    };
  }

  async fetchReplies(
    secret: MailboxSecret,
    sinceUid: number | null
  ): Promise<{ replies: IncomingMail[]; lastUid: number | null }> {
    const sources: { uid: number; source: Buffer }[] = [];
    let lastUid = sinceUid;
    let uidValidity = '0';

    try {
      const client = await this._imap(secret);
      await client.connect();
      try {
        const lock = await client.getMailboxLock('INBOX');
        try {
          if (sinceUid === null) {
            // The first poll starts from now: what is already in the inbox
            // came before any e-mail of ours
            const mailbox = client.mailbox;
            return {
              replies: [],
              lastUid: mailbox ? mailbox.uidNext - 1 : null,
            };
          }

          uidValidity = String(client.mailbox ? client.mailbox.uidValidity : 0);
          for await (const message of client.fetch(
            `${sinceUid + 1}:*`,
            { uid: true, source: true },
            { uid: true }
          )) {
            // "n:*" also answers the newest message when it is older than n
            if (message.uid > sinceUid && message.source) {
              sources.push({ uid: message.uid, source: message.source });
            }
          }
        } finally {
          lock.release();
        }
      } finally {
        await client.logout().catch(() => undefined);
      }
    } catch (err) {
      throw this._imapError(err);
    }

    const replies: IncomingMail[] = [];
    for (const { uid, source } of sources) {
      // A message that cannot be parsed is skipped, never read again, so it
      // cannot hold the mailbox back
      lastUid = Math.max(lastUid || 0, uid);
      try {
        replies.push(
          await this._parse(
            uid,
            source,
            `<imap-uid-${uid}.${uidValidity}@${secret.imapHost}>`
          )
        );
      } catch (err) {
        this._logger.error(
          `Skipped unreadable message ${uid} in ${secret.imapHost}: ${
            (err as Error)?.message
          }`
        );
      }
    }

    return { replies, lastUid };
  }

  private async _txt(
    name: string,
    matches: (record: string) => boolean
  ): Promise<MailboxDnsStatus> {
    try {
      const records = await dns.resolveTxt(name);
      return records.some((parts) =>
        matches(parts.join('').trim().toLowerCase())
      )
        ? 'pass'
        : 'missing';
    } catch (err: any) {
      return err?.code === 'ENOTFOUND' || err?.code === 'ENODATA'
        ? 'missing'
        : 'unknown';
    }
  }

  async checkDns(address: string, dkimSelector?: string): Promise<MailboxDns> {
    const domain = (address.split('@')[1] || '').trim().toLowerCase();
    const selectors = dkimSelector ? [dkimSelector] : DKIM_SELECTORS;

    const [spf, dmarc, ...dkims] = await Promise.all([
      this._txt(domain, (r) => r.startsWith('v=spf1')),
      this._txt(`_dmarc.${domain}`, (r) => r.startsWith('v=dmarc1')),
      // v= is optional in a DKIM key record (RFC 6376), the p= tag is not
      ...selectors.map((selector) =>
        this._txt(
          `${selector}._domainkey.${domain}`,
          (r) => r.includes('v=dkim1') || /(?:^|;)\s*p=[^;\s]/.test(r)
        )
      ),
    ]);

    const dkim = dkims.includes('pass')
      ? 'pass'
      : dkims.includes('unknown')
      ? 'unknown'
      : 'missing';

    return { spf, dkim, dmarc, checkedAt: new Date().toISOString() };
  }
}
