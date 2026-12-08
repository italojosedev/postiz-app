import { Injectable, Logger } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { AdsTelegramRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.telegram.repository';
import { AdsTelegramClient } from '@gitroom/nestjs-libraries/ads/telegram/ads.telegram.client';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

// C4-4: the bot speaks English only, there is no translation on the server
const CONNECTED =
  'Connected. Postiz will send the ads alerts of the organizations you administer here.';
const EXPIRED =
  'This link has expired. Open Settings in Postiz and connect Telegram again.';
const HELP = 'This bot only sends ads alerts. Manage them in Postiz.';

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
    private _adsTelegramClient: AdsTelegramClient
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

    const code = makeId(32);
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

  // Task 5 answers the buttons of the alerts. Until then a press only stops
  // the spinner of the button
  private async _onButton(query: TelegramCallbackQuery) {
    if (typeof query.id === 'string') {
      await this._adsTelegramClient.answer(query.id, '');
    }
  }
}
