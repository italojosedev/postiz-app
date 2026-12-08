import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { AdAlertKind } from '@prisma/client';
import { randomBytes, timingSafeEqual } from 'crypto';
import { AdsTelegramRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.telegram.repository';
import {
  AdsTelegramClient,
  escape,
} from '@gitroom/nestjs-libraries/ads/telegram/ads.telegram.client';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsRoasService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.roas.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { AdsProposalService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.service';
import { ProposalFailedData } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.alerts.service';

// C4-4: the bot speaks English only, there is no translation on the server
const CONNECTED =
  'Connected. Postiz will send the ads alerts of the organizations you administer here.';
const EXPIRED =
  'This link has expired. Open Settings in Postiz and connect Telegram again.';
const HELP = 'This bot only sends ads alerts. Manage them in Postiz.';

// C4-7: the answers to a button
const CONNECT = 'Connect this Telegram in Postiz Settings first.';
const CANNOT = 'You cannot change this campaign.';
const DONE = 'Done';
const CLOSED = 'This alert is closed.';
const TRYING = 'Trying again now.';
const NOT_TRYING = 'Could not try now. Postiz tries again every hour.';

// The buttons the alerts carry (ads.alerts.service.ts): ad:<alertId>:<K|T|R|V>
const BUTTON = /^ad:([^:]+):([KTRV])$/;
const CHOICES = {
  K: { choice: 'KEEP', label: 'Keep running' },
  T: { choice: 'TURN_OFF', label: 'Turn off only' },
  V: { choice: 'V2', label: 'Turn off and propose' },
} as const;

const CODE_LIFETIME = 15 * 60 * 1000;

// The parts of a Telegram update Postiz reads. Telegram signs nothing but the
// header, so every field is checked before it is used
interface TelegramMessage {
  chat?: { id?: unknown; type?: unknown } | null;
  from?: { first_name?: unknown } | null;
  text?: unknown;
}

interface TelegramCallbackQuery {
  id?: unknown;
  data?: unknown;
  // the message the button was on
  message?: { message_id?: unknown; chat?: { id?: unknown } | null } | null;
}

interface TelegramUpdate {
  message?: unknown;
  callback_query?: unknown;
}

// Only the kind of the error: its message may carry what was sent
const errorName = (err: unknown) =>
  err instanceof Error ? err.name : 'Unknown error';

const sameSecret = (secret: string | undefined, expected: string) => {
  const candidate = Buffer.from(secret || '');
  const wanted = Buffer.from(expected);
  return (
    candidate.length === wanted.length && timingSafeEqual(candidate, wanted)
  );
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object';

@Injectable()
export class AdsTelegramService {
  private readonly _logger = new Logger(AdsTelegramService.name);

  constructor(
    private _adsTelegramRepository: AdsTelegramRepository,
    private _adsTelegramClient: AdsTelegramClient,
    private _adsRepository: AdsRepository,
    private _adsService: AdsService,
    private _adsRoasService: AdsRoasService,
    private _adsSyncService: AdsSyncService,
    private _adsProposalService: AdsProposalService
  ) {}

  async status(userId: string) {
    return {
      enabled: this._adsTelegramClient.enabled(),
      ...(await this._adsTelegramRepository.status(userId)),
    };
  }

  // A new request replaces the code of the user (C4-2)
  async link(
    userId: string
  ): Promise<{ url: string } | { reason: 'DISABLED' }> {
    if (!this._adsTelegramClient.enabled()) {
      return { reason: 'DISABLED' };
    }

    // the code links a chat to the user, so it is not guessable: 32
    // characters of A-Za-z0-9_-, inside Telegram's 64 for a start parameter
    const code = randomBytes(24).toString('base64url');
    await this._adsTelegramRepository.newCode(
      userId,
      code,
      new Date(Date.now() + CODE_LIFETIME)
    );

    return {
      url: `https://t.me/${this._adsTelegramClient.botName()}?start=${code}`,
    };
  }

  async unlink(userId: string) {
    await this._adsTelegramRepository.unlink(userId);
    return { ok: true as const };
  }

  // Called by Telegram's webhook: never throws. received is true when the
  // call carried the secret and an update Postiz reads
  async update(
    body: unknown,
    secret: string | undefined
  ): Promise<{ received: boolean }> {
    try {
      // without the bot the secret would be the hash of an empty token
      if (
        !this._adsTelegramClient.enabled() ||
        !sameSecret(secret, this._adsTelegramClient.webhookSecret())
      ) {
        this._logger.warn('Ads Telegram hook without the right secret');
        return { received: false };
      }

      const update: TelegramUpdate = isObject(body) ? body : {};
      if (isObject(update.message)) {
        await this._onMessage(update.message);
        return { received: true };
      }

      if (isObject(update.callback_query)) {
        await this._onButton(update.callback_query);
        return { received: true };
      }

      return { received: false };
    } catch (err) {
      this._logger.error(`Ads Telegram hook failed: ${errorName(err)}`);
      return { received: false };
    }
  }

  private async _onMessage(message: TelegramMessage) {
    const id = message.chat?.id;
    if (typeof id !== 'number' && typeof id !== 'string') {
      return;
    }

    const chatId = String(id);
    const text = typeof message.text === 'string' ? message.text.trim() : '';
    if (text !== '/start' && !text.startsWith('/start ')) {
      // a group the bot was added to gets no answer to its talk
      if (message.chat?.type === 'private') {
        await this._adsTelegramClient.send(chatId, HELP, []);
      }
      return;
    }

    const code = text.slice('/start'.length).trim();
    const firstName = message.from?.first_name;
    const linked =
      message.chat?.type === 'private' &&
      !!code &&
      (await this._linkChat(
        code,
        chatId,
        typeof firstName === 'string' ? firstName : ''
      ));

    await this._adsTelegramClient.send(
      chatId,
      linked ? CONNECTED : EXPIRED,
      []
    );
  }

  // The code is never logged: it would link the chat of whoever reads the log
  private async _linkChat(code: string, chatId: string, chatName: string) {
    const link = await this._adsTelegramRepository.byCode(code);
    if (!link) {
      this._logger.warn(
        'Ads Telegram /start with a used, expired or unknown code'
      );
      return false;
    }

    try {
      await this._adsTelegramRepository.link(link.userId, chatId, chatName);
      return true;
    } catch (err) {
      // two /start for the same chat at once: the unique chatId refuses one
      this._logger.warn(
        `Ads Telegram link of user ${link.userId} was refused: ${errorName(
          err
        )}`
      );
      return false;
    }
  }

  // C4-7: every press is answered, even on an error, so the button stops
  // spinning
  private async _onButton(query: TelegramCallbackQuery) {
    if (typeof query.id !== 'string') {
      return;
    }

    let text: string;
    try {
      text = await this._press(query);
    } catch (err) {
      const data = typeof query.data === 'string' ? query.data : '';
      this._logger.warn(
        `Ads Telegram button ${data} was refused: ${errorName(err)}`
      );
      text = CANNOT;
    }

    await this._adsTelegramClient.answer(query.id, text);
  }

  // The answer to a press. Data that names no button of its alert gets an
  // empty one. Throws when the user does not administer the campaign
  private async _press(query: TelegramCallbackQuery): Promise<string> {
    const button =
      typeof query.data === 'string' ? BUTTON.exec(query.data) : null;
    const chat = query.message?.chat?.id;
    if (!button || (typeof chat !== 'number' && typeof chat !== 'string')) {
      return '';
    }

    const chatId = String(chat);
    const link = await this._adsTelegramRepository.byChat(chatId);
    if (!link) {
      return CONNECT;
    }

    const [, alertId, action] = button;
    const alert = await this._adsRepository.alertForButton(alertId);
    const kinds: AdAlertKind[] =
      action === 'R'
        ? [AdAlertKind.TURN_OFF_FAILED, AdAlertKind.PROPOSAL_FAILED]
        : [AdAlertKind.LOSING_MONEY];
    if (!alert?.adCampaignId || !kinds.includes(alert.kind)) {
      return '';
    }

    const campaignId = alert.adCampaignId;
    if (action === 'R' && alert.kind === AdAlertKind.PROPOSAL_FAILED) {
      try {
        // the proposal of the alert: a button of an older one is closed
        await this._adsProposalService.retry(
          link.userId,
          campaignId,
          (alert.data as unknown as ProposalFailedData | null)?.proposalId
        );
      } catch (err) {
        // the proposal moved on: only a refusal of the proposal closes the
        // alert, an admin check or a failure is answered by _onButton
        if (err instanceof ConflictException) {
          return CLOSED;
        }
        throw err;
      }
      return TRYING;
    }

    if (action === 'R') {
      // not found unless the user administers its organization
      await this._adsService.get(link.userId, campaignId);
      // false when the sync could not be asked for (Temporal is down)
      return (await this._adsSyncService.request(campaignId))
        ? TRYING
        : NOT_TRYING;
    }

    const { choice, label } = CHOICES[action as keyof typeof CHOICES];
    // the proposed version, named on the button of the alert
    const chosen =
      action === 'V'
        ? `${label} V${
            (await this._adsService.get(link.userId, campaignId)).version + 1
          }`
        : label;
    let closed = alert;
    if (!alert.choice) {
      // choose checks the admin and writes the choice once
      const result = await this._adsRoasService.choose(
        link.userId,
        campaignId,
        choice
      );
      if (result.ok) {
        // only the pressed message: the copies of the other admins keep
        // their buttons. Its text is not sent again, a press carries it as
        // plain text only
        const messageId = query.message?.message_id;
        if (typeof messageId === 'number') {
          await this._adsTelegramClient.closeButtons(chatId, messageId);
        }
        // the "chose" line is sent as HTML: the name is escaped
        await this._adsTelegramClient.send(
          chatId,
          `${escape(link.user.name || 'Someone')} chose “${chosen}”.`,
          []
        );
        return DONE;
      }

      // somebody chose first, or the campaign stopped meanwhile
      closed = (await this._adsRepository.alertForButton(alertId)) ?? alert;
    } else {
      // who chose is told to an admin only
      await this._adsService.get(link.userId, campaignId);
    }

    return closed.chooser
      ? `Already chosen by ${closed.chooser.name || 'another admin'}.`
      : CLOSED;
  }
}
