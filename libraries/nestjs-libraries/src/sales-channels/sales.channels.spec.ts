import { afterEach, describe, expect, it, vi } from 'vitest';
import dns from 'node:dns/promises';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { ModuleRef } from '@nestjs/core';
import { SalesChannelManager } from '@gitroom/nestjs-libraries/sales-channels/sales.channel.manager';
import {
  MailboxSecret,
  OutgoingMail,
  SalesChannelError,
} from '@gitroom/nestjs-libraries/sales-channels/sales.channel.interface';
import {
  MAIL_CONNECTION_TIMEOUT_MS,
  MAIL_GREETING_TIMEOUT_MS,
  MAIL_SOCKET_TIMEOUT_MS,
  SmtpImapChannel,
} from '@gitroom/nestjs-libraries/sales-channels/smtp/smtp.imap.channel';

vi.mock('node:dns/promises', () => ({
  default: { lookup: vi.fn(), resolveTxt: vi.fn() },
}));

const lookup = vi.mocked(dns.lookup) as unknown as ReturnType<typeof vi.fn>;
const resolveTxt = vi.mocked(dns.resolveTxt);

const secret: MailboxSecret = {
  smtpHost: 'smtp.example.com',
  smtpPort: 465,
  smtpSecure: true,
  imapHost: 'imap.example.com',
  imapPort: 993,
  user: 'ana@example.com',
  password: 'app-password',
};

const mail: OutgoingMail = {
  from: { name: 'Ana', address: 'ana@example.com' },
  to: 'joao@padaria.com.br',
  subject: 'Re: Padaria',
  text: 'Oi João',
  messageId: '<m2@example.com>',
  inReplyTo: '<m1@example.com>',
  references: '<m1@example.com>',
  headers: {
    'List-Unsubscribe':
      '<https://api.example.com/public/sales/u/1>, <mailto:ana@example.com?subject=unsubscribe>',
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  },
};

const dnsError = (code: string) => Object.assign(new Error(code), { code });

const publicHost = () =>
  lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);

const fakeTransport = (sendMail: ReturnType<typeof vi.fn>) =>
  vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
    sendMail,
    verify: vi.fn().mockResolvedValue(true),
    close: vi.fn(),
  } as any);

const smtpError = (props: Record<string, any>) =>
  Object.assign(new Error(props.response || props.code), props);

afterEach(() => {
  vi.restoreAllMocks();
  lookup.mockReset();
  resolveTxt.mockReset();
});

describe('SalesChannelManager', () => {
  const manager = new SalesChannelManager({
    get: (target: any) => new target(),
  } as unknown as ModuleRef);

  it('the manager finds the smtp channel by identifier', () => {
    const channel = manager.get('smtp');
    expect(channel?.title).toBe('SMTP / IMAP');
    expect(channel?.kinds).toEqual(['EMAIL']);
    expect(channel?.instance).toBeInstanceOf(SmtpImapChannel);
    expect(manager.list().map((c) => c.identifier)).toContain('smtp');
    expect(manager.get('nope')).toBeUndefined();
  });
});

describe('SmtpImapChannel connections', () => {
  const channel = new SmtpImapChannel();

  it('an SMTP host resolving to 127.0.0.1 is refused before connecting', async () => {
    lookup.mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
    const createTransport = vi
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({} as any);

    await expect(channel.send(secret, mail)).rejects.toMatchObject({
      message: 'This server is not reachable.',
      permanent: true,
    });
    expect(lookup).toHaveBeenCalledWith('smtp.example.com', { all: true });
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('the metadata IP 169.254.169.254 is refused', async () => {
    // one public address does not make up for a blocked one
    lookup.mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
      { address: '169.254.169.254', family: 4 },
    ]);
    const connect = vi
      .spyOn(ImapFlow.prototype, 'connect')
      .mockResolvedValue(undefined);
    const createTransport = vi
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({} as any);

    expect(await channel.checkConnection(secret)).toEqual({
      ok: false,
      reason: 'This server is not reachable.',
    });
    await expect(channel.fetchReplies(secret, 10)).rejects.toThrow(
      'This server is not reachable.'
    );
    expect(createTransport).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it('send passes Message-ID, In-Reply-To and the List-Unsubscribe headers', async () => {
    publicHost();
    const sendMail = vi
      .fn()
      .mockResolvedValue({ messageId: '<m2@example.com>', response: '250' });
    const createTransport = fakeTransport(sendMail);

    expect(await channel.send(secret, mail)).toEqual({
      messageId: '<m2@example.com>',
    });

    // connects to the resolved IP, keeping the host name for TLS
    expect(createTransport.mock.calls[0][0]).toMatchObject({
      host: '93.184.216.34',
      port: 465,
      secure: true,
      requireTLS: false,
      auth: { user: 'ana@example.com', pass: 'app-password' },
      tls: { servername: 'smtp.example.com' },
    });
    expect(sendMail).toHaveBeenCalledWith({
      from: { name: 'Ana', address: 'ana@example.com' },
      to: 'joao@padaria.com.br',
      subject: 'Re: Padaria',
      text: 'Oi João',
      messageId: '<m2@example.com>',
      inReplyTo: '<m1@example.com>',
      references: '<m1@example.com>',
      headers: mail.headers,
    });
  });

  it('the SMTP and IMAP connections are bounded by the mail timeouts', async () => {
    publicHost();
    const timeouts = {
      connectionTimeout: MAIL_CONNECTION_TIMEOUT_MS,
      greetingTimeout: MAIL_GREETING_TIMEOUT_MS,
      socketTimeout: MAIL_SOCKET_TIMEOUT_MS,
    };
    // well under the 10 minutes after which a SENDING message is given up
    expect(
      MAIL_CONNECTION_TIMEOUT_MS +
        MAIL_GREETING_TIMEOUT_MS +
        MAIL_SOCKET_TIMEOUT_MS
    ).toBeLessThan(10 * 60 * 1000);

    const createTransport = fakeTransport(vi.fn());
    const imapOptions: any[] = [];
    vi.spyOn(ImapFlow.prototype, 'connect').mockImplementation(async function (
      this: any
    ) {
      imapOptions.push(this.options);
    });
    vi.spyOn(ImapFlow.prototype, 'logout').mockResolvedValue(undefined);

    expect(await channel.checkConnection(secret)).toEqual({ ok: true });
    expect(createTransport.mock.calls[0][0]).toMatchObject(timeouts);
    expect(imapOptions[0]).toMatchObject(timeouts);
  });

  it('a login over STARTTLS requires TLS on SMTP and IMAP', async () => {
    publicHost();
    const createTransport = fakeTransport(vi.fn());
    const imapOptions: any[] = [];
    vi.spyOn(ImapFlow.prototype, 'connect').mockImplementation(async function (
      this: any
    ) {
      imapOptions.push(this.options);
    });
    vi.spyOn(ImapFlow.prototype, 'logout').mockResolvedValue(undefined);

    expect(
      await channel.checkConnection({
        ...secret,
        smtpHost: '93.184.216.34',
        smtpPort: 587,
        smtpSecure: false,
        imapPort: 143,
      })
    ).toEqual({ ok: true });

    // the server cannot skip the upgrade and get the password in clear
    expect(createTransport.mock.calls[0][0]).toMatchObject({
      secure: false,
      requireTLS: true,
    });
    expect(imapOptions[0]).toMatchObject({ secure: false, doSTARTTLS: true });
    // a typed IP has no name for SNI
    expect((createTransport.mock.calls[0][0] as any).tls.servername).toBe(
      undefined
    );
    expect(imapOptions[0].servername).toBe('imap.example.com');
  });

  it('a 550 from the server is a permanent error', async () => {
    publicHost();
    fakeTransport(
      vi.fn().mockRejectedValue(
        smtpError({
          code: 'EENVELOPE',
          command: 'RCPT TO',
          responseCode: 550,
          response: '550 5.1.1 User unknown',
        })
      )
    );

    const error = await channel.send(secret, mail).catch((e) => e);
    expect(error).toBeInstanceOf(SalesChannelError);
    expect(error.permanent).toBe(true);
    // about that address only, the mailbox can keep sending
    expect(error.recipient).toBe(true);
    expect(error.message).toBe('550 5.1.1 User unknown');

    fakeTransport(
      vi
        .fn()
        .mockRejectedValue(
          smtpError({ code: 'EAUTH', responseCode: 535, response: '535 Bad' })
        )
    );
    expect(await channel.send(secret, mail).catch((e) => e)).toMatchObject({
      permanent: true,
      recipient: false,
      auth: true,
      uncertain: false,
    });
  });

  it('a timeout is not permanent', async () => {
    publicHost();
    fakeTransport(vi.fn().mockRejectedValue(smtpError({ code: 'ETIMEDOUT' })));
    expect(await channel.send(secret, mail).catch((e) => e)).toMatchObject({
      permanent: false,
      uncertain: false,
    });

    fakeTransport(
      vi.fn().mockRejectedValue(
        smtpError({
          code: 'EMESSAGE',
          responseCode: 451,
          response: '451 Later',
        })
      )
    );
    expect(await channel.send(secret, mail).catch((e) => e)).toMatchObject({
      permanent: false,
    });
  });
});

describe('SmtpImapChannel hand-over', () => {
  const channel = new SmtpImapChannel();

  // A transport that logs the commands it sends to the logger it was given,
  // as nodemailer does with transactionLog, then fails with `error`
  const failingAfter = (commands: string[], error: Error) =>
    vi.spyOn(nodemailer, 'createTransport').mockImplementation(
      (options: any) =>
        ({
          sendMail: vi.fn(async () => {
            for (const command of commands) {
              options.logger?.debug({ tnx: 'client' }, command);
            }
            throw error;
          }),
          close: vi.fn(),
        } as any)
    );

  it('a timeout after DATA without an answer is uncertain', async () => {
    publicHost();
    const createTransport = failingAfter(
      ['EHLO postiz', 'MAIL FROM:<ana@example.com>', 'DATA'],
      smtpError({ code: 'ETIMEDOUT', command: 'CONN' })
    );

    expect(await channel.send(secret, mail).catch((e) => e)).toMatchObject({
      uncertain: true,
      permanent: true,
      recipient: false,
      auth: false,
    });
    expect(createTransport.mock.calls[0][0]).toMatchObject({
      transactionLog: true,
    });
  });

  it('a connection closed after DATA without an answer is uncertain', async () => {
    publicHost();
    failingAfter(['DATA'], smtpError({ code: 'ECONNECTION', command: 'CONN' }));

    expect((await channel.send(secret, mail).catch((e) => e)).uncertain).toBe(
      true
    );
  });

  it('a final answer after DATA is not uncertain', async () => {
    publicHost();
    failingAfter(
      ['DATA'],
      smtpError({
        code: 'EMESSAGE',
        command: 'DATA',
        responseCode: 451,
        response: '451 Later',
      })
    );

    expect(await channel.send(secret, mail).catch((e) => e)).toMatchObject({
      uncertain: false,
      permanent: false,
    });
  });

  it('a timeout before DATA is temporary, not uncertain', async () => {
    publicHost();
    failingAfter(
      ['EHLO postiz', 'MAIL FROM:<ana@example.com>'],
      smtpError({ code: 'ETIMEDOUT', command: 'CONN' })
    );

    expect(await channel.send(secret, mail).catch((e) => e)).toMatchObject({
      uncertain: false,
      permanent: false,
    });
  });
});

describe('SmtpImapChannel replies', () => {
  const channel = new SmtpImapChannel();

  const raw = (lines: string[]) => Buffer.from(lines.join('\r\n'));

  const reply = raw([
    'From: Joao <joao@padaria.com.br>',
    'To: ana@example.com',
    'Subject: Re: Padaria',
    'Message-ID: <r1@padaria.com.br>',
    'In-Reply-To: <m1@example.com>',
    'References: <m0@example.com> <m1@example.com>',
    'Date: Mon, 07 Dec 2026 12:00:00 +0000',
    '',
    'Tenho interesse',
  ]);

  const dsn = raw([
    'From: Mail Delivery Subsystem <mailer-daemon@googlemail.com>',
    'To: ana@example.com',
    'Subject: Delivery Status Notification (Failure)',
    'Message-ID: <b1@google.com>',
    'Content-Type: multipart/report; report-type=delivery-status; boundary="XX"',
    '',
    '--XX',
    'Content-Type: text/plain',
    '',
    'Your message was not delivered.',
    '--XX',
    'Content-Type: message/delivery-status',
    '',
    'Reporting-MTA: dns; googlemail.com',
    '',
    'Final-Recipient: rfc822; Gone@Padaria.com.br',
    'Action: failed',
    'Status: 5.1.1',
    '--XX--',
    '',
  ]);

  const autoReply = raw([
    'From: Maria <maria@salao.com.br>',
    'To: ana@example.com',
    'Subject: Ausente',
    'Message-ID: <o1@salao.com.br>',
    'Auto-Submitted: auto-replied',
    '',
    'Estou de férias',
  ]);

  const imap = (messages: { uid: number; source: Buffer }[]) => {
    const host: string[] = [];
    vi.spyOn(ImapFlow.prototype, 'connect').mockImplementation(async function (
      this: ImapFlow
    ) {
      host.push(this.host, this.servername as string);
      (this as any).mailbox = { path: 'INBOX', uidNext: 43, uidValidity: 7n };
    });
    const lock = vi
      .spyOn(ImapFlow.prototype, 'getMailboxLock')
      .mockResolvedValue({ path: 'INBOX', release: vi.fn() });
    const fetch = vi
      .spyOn(ImapFlow.prototype, 'fetch')
      .mockImplementation(async function* () {
        for (const message of messages) {
          yield message as any;
        }
      });
    const logout = vi
      .spyOn(ImapFlow.prototype, 'logout')
      .mockResolvedValue(undefined);
    return { host, lock, fetch, logout };
  };

  it('fetchReplies reads only uids after sinceUid', async () => {
    publicHost();
    // "41:*" answers the last message even when it is older than 41
    const { host, lock, fetch, logout } = imap([
      { uid: 40, source: autoReply },
      { uid: 42, source: reply },
    ]);

    const result = await channel.fetchReplies(secret, 40);

    expect(host).toEqual(['93.184.216.34', 'imap.example.com']);
    expect(lock).toHaveBeenCalledWith('INBOX');
    expect(fetch.mock.calls[0][0]).toBe('41:*');
    expect(fetch.mock.calls[0][2]).toEqual({ uid: true });
    expect(logout).toHaveBeenCalled();
    expect(result.lastUid).toBe(42);
    expect(result.replies).toEqual([
      {
        uid: 42,
        messageId: '<r1@padaria.com.br>',
        inReplyTo: '<m1@example.com>',
        references: ['<m0@example.com>', '<m1@example.com>'],
        from: 'joao@padaria.com.br',
        subject: 'Re: Padaria',
        text: 'Tenho interesse',
        receivedAt: new Date('2026-12-07T12:00:00Z'),
        autoSubmitted: false,
        isBounce: false,
      },
    ]);
  });

  it('the first poll reads nothing and starts after the newest uid', async () => {
    publicHost();
    const { fetch } = imap([{ uid: 42, source: reply }]);

    expect(await channel.fetchReplies(secret, null)).toEqual({
      replies: [],
      lastUid: 42,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('a message without Message-ID gets a stable one from its uid', async () => {
    publicHost();
    const noId = raw([
      'From: Joao <joao@padaria.com.br>',
      'Subject: Oi',
      '',
      'Sem id',
    ]);
    imap([
      { uid: 43, source: noId },
      { uid: 44, source: noId },
    ]);

    const { replies } = await channel.fetchReplies(secret, 42);

    expect(replies.map((r) => r.messageId)).toEqual([
      '<imap-uid-43.7@imap.example.com>',
      '<imap-uid-44.7@imap.example.com>',
    ]);
  });

  it('an unreadable message is skipped and the poll moves past it', async () => {
    publicHost();
    imap([
      { uid: 43, source: reply },
      { uid: 44, source: autoReply },
    ]);
    const local = new SmtpImapChannel();
    const parse = (local as any)._parse.bind(local);
    vi.spyOn(local as any, '_parse').mockImplementation(
      (uid: any, source: any, fallbackId: any) =>
        uid === 43
          ? Promise.reject(new Error('bad MIME'))
          : parse(uid, source, fallbackId)
    );
    const log = vi
      .spyOn((local as any)._logger, 'error')
      .mockImplementation(() => undefined);

    const { replies, lastUid } = await local.fetchReplies(secret, 42);

    expect(lastUid).toBe(44);
    expect(replies.map((r) => r.uid)).toEqual([44]);
    expect(log).toHaveBeenCalled();
  });

  it('a refused IMAP password is permanent', async () => {
    publicHost();
    vi.spyOn(ImapFlow.prototype, 'connect').mockRejectedValue(
      Object.assign(new Error('Command failed'), {
        authenticationFailed: true,
      })
    );

    expect(
      await channel.fetchReplies(secret, 42).catch((e) => e)
    ).toMatchObject({
      message: 'The IMAP server refused the e-mail or the app password.',
      permanent: true,
    });
  });

  it('a delivery-status report is a bounce with its Final-Recipient', async () => {
    publicHost();
    imap([{ uid: 43, source: dsn }]);

    const { replies, lastUid } = await channel.fetchReplies(secret, 42);

    expect(lastUid).toBe(43);
    expect(replies[0]).toMatchObject({
      isBounce: true,
      bouncedRecipient: 'gone@padaria.com.br',
      autoSubmitted: false,
    });
  });

  it('Auto-Submitted auto-replied is an auto reply', async () => {
    publicHost();
    imap([{ uid: 43, source: autoReply }]);

    const { replies } = await channel.fetchReplies(secret, 42);

    expect(replies[0]).toMatchObject({
      from: 'maria@salao.com.br',
      autoSubmitted: true,
      isBounce: false,
    });
  });
});

describe('SmtpImapChannel DNS', () => {
  const channel = new SmtpImapChannel();

  it('checkDns finds DKIM under the google selector', async () => {
    resolveTxt.mockImplementation(async (name: string) => {
      if (name === 'padaria.com.br') {
        return [['v=spf1 include:_spf.google.com ~all']];
      }
      if (name === '_dmarc.padaria.com.br') {
        return [['v=DMARC1; p=none']];
      }
      if (name === 'google._domainkey.padaria.com.br') {
        return [['v=DKIM1; k=rsa; ', 'p=MIIB']];
      }
      throw dnsError('ENOTFOUND');
    });

    const result = await channel.checkDns('ana@Padaria.com.br');
    expect(result).toMatchObject({ spf: 'pass', dkim: 'pass', dmarc: 'pass' });
    expect(typeof result.checkedAt).toBe('string');

    // a given selector is the only one looked up
    expect((await channel.checkDns('ana@padaria.com.br', 'mail')).dkim).toBe(
      'missing'
    );
  });

  it('a DKIM key without v= is found by its p= tag', async () => {
    resolveTxt.mockImplementation(async (name: string) => {
      if (name === 'selector1._domainkey.padaria.com.br') {
        return [['k=rsa; p=MIIBIjANBgkq']];
      }
      if (name === 's1._domainkey.padaria.com.br') {
        // a record that is not a key does not count
        return [['some-verification=abc']];
      }
      throw dnsError('ENOTFOUND');
    });

    expect((await channel.checkDns('ana@padaria.com.br')).dkim).toBe('pass');
    expect((await channel.checkDns('ana@padaria.com.br', 's1')).dkim).toBe(
      'missing'
    );
  });

  it('a missing DMARC record is missing, a SERVFAIL is unknown', async () => {
    resolveTxt.mockImplementation(async (name: string) => {
      if (name === '_dmarc.padaria.com.br') {
        throw dnsError('ENODATA');
      }
      if (name === 'padaria.com.br') {
        throw dnsError('ESERVFAIL');
      }
      throw dnsError('ENOTFOUND');
    });

    expect(await channel.checkDns('ana@padaria.com.br')).toMatchObject({
      spf: 'unknown',
      dkim: 'missing',
      dmarc: 'missing',
    });
  });
});
