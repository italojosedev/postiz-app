import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';

export type AdsTelegramButton =
  | { label: string; url: string }
  | { label: string; data: string };

export type AdsTelegramSent = { ok: true } | { ok: false; blocked: boolean };

const failed: AdsTelegramSent = { ok: false, blocked: false };

// A call Telegram does not answer in time fails like any other
const TIMEOUT = 10_000;

// Telegram reads the messages as HTML: every name put in one is escaped
export const escape = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// The "Postiz Ads" bot. It is not the channel bot of telegram.provider.ts:
// this one works on a webhook, so the two cannot share a token.
@Injectable()
export class AdsTelegramClient {
  private _logger = new Logger(AdsTelegramClient.name);

  enabled() {
    return (
      !!process.env.TELEGRAM_ADS_TOKEN && !!process.env.TELEGRAM_ADS_BOT_NAME
    );
  }

  botName() {
    return process.env.TELEGRAM_ADS_BOT_NAME || '';
  }

  webhookSecret() {
    return createHash('sha256')
      .update(process.env.TELEGRAM_ADS_TOKEN || '')
      .digest('hex')
      .slice(0, 48);
  }

  send(chatId: string, html: string, buttons: AdsTelegramButton[][]) {
    return this._call('sendMessage', {
      chat_id: chatId,
      text: html,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: {
        inline_keyboard: buttons.map((row) =>
          row.map((button) =>
            'url' in button
              ? { text: button.label, url: button.url }
              : { text: button.label, callback_data: button.data }
          )
        ),
      },
    });
  }

  closeButtons(chatId: string, messageId: number) {
    return this._call('editMessageReplyMarkup', {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: { inline_keyboard: [] },
    });
  }

  answer(callbackId: string, text: string) {
    return this._call('answerCallbackQuery', {
      callback_query_id: callbackId,
      text,
    });
  }

  register(url: string) {
    return this._call('setWebhook', {
      url,
      secret_token: this.webhookSecret(),
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: false,
    });
  }

  // Never throws, and never logs the token: only the method and the status
  private async _call(
    method: string,
    body: Record<string, unknown>
  ): Promise<AdsTelegramSent> {
    if (!this.enabled()) {
      return failed;
    }

    try {
      const response = await fetch(
        `https://api.telegram.org/bot${process.env.TELEGRAM_ADS_TOKEN}/${method}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT),
        }
      );

      if (response.ok) {
        return { ok: true };
      }

      this._logger.error(`Telegram ${method} failed with ${response.status}`);
      return { ok: false, blocked: response.status === 403 };
    } catch {
      this._logger.error(`Telegram ${method} failed to reach Telegram`);
      return failed;
    }
  }
}
