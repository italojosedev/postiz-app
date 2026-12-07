import { Injectable } from '@nestjs/common';

export interface MailboxSecret {
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  imapHost: string;
  imapPort: number;
  user: string;
  password: string;
}

export interface OutgoingMail {
  from: { name: string; address: string };
  to: string;
  subject: string;
  text: string;
  messageId: string;
  inReplyTo?: string;
  references?: string;
  headers: Record<string, string>;
}

export interface IncomingMail {
  uid: number;
  messageId: string;
  inReplyTo?: string;
  references: string[];
  from: string;
  subject: string;
  text: string;
  receivedAt: Date;
  autoSubmitted: boolean;
  isBounce: boolean;
  bouncedRecipient?: string;
}

export type MailboxDnsStatus = 'pass' | 'missing' | 'unknown';

export interface MailboxDns {
  spf: MailboxDnsStatus;
  dkim: MailboxDnsStatus;
  dmarc: MailboxDnsStatus;
  checkedAt: string;
}

export type SalesChannelKind = 'EMAIL';

// A channel call that failed: `permanent` says whether trying again can work
// (a timeout, a 4xx) or not (a 5xx, a refused password, a blocked host), and
// `recipient` says the failure is about the address mailed, not the mailbox.
// `uncertain`: the message was being handed over and no final answer came,
// so it may have gone out. `auth`: the server refused the login, before
// anything was sent
export class SalesChannelError extends Error {
  public uncertain: boolean;
  public auth: boolean;

  constructor(
    message: string,
    public permanent: boolean,
    public recipient = false,
    flags: { uncertain?: boolean; auth?: boolean } = {}
  ) {
    super(message);
    this.uncertain = !!flags.uncertain;
    this.auth = !!flags.auth;
  }
}

export abstract class SalesChannelAbstract {
  abstract checkConnection(
    secret: MailboxSecret
  ): Promise<{ ok: true } | { ok: false; reason: string }>;
  // Throws a SalesChannelError when the message is not accepted
  abstract send(
    secret: MailboxSecret,
    mail: OutgoingMail
  ): Promise<{ messageId: string }>;
  // Throws a SalesChannelError when the mailbox cannot be read
  abstract fetchReplies(
    secret: MailboxSecret,
    sinceUid: number | null
  ): Promise<{ replies: IncomingMail[]; lastUid: number | null }>;
  abstract checkDns(
    address: string,
    dkimSelector?: string
  ): Promise<MailboxDns>;
}

export interface SalesChannelParams {
  identifier: string;
  title: string;
  kinds: SalesChannelKind[];
}

export function SalesChannel(params: SalesChannelParams) {
  return function (target: any) {
    // Apply @Injectable decorator to the target class
    Injectable()(target);

    // Retrieve existing metadata or initialize an empty array
    const existingMetadata =
      Reflect.getMetadata('sales:channel', SalesChannelAbstract) || [];

    // Add the metadata information for this channel
    existingMetadata.push({ target, ...params });

    // Define metadata on the abstract class (so it can be retrieved from it)
    Reflect.defineMetadata(
      'sales:channel',
      existingMetadata,
      SalesChannelAbstract
    );
  };
}
