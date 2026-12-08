import { createHash } from 'crypto';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AdsTelegramClient,
  escape,
} from '@gitroom/nestjs-libraries/ads/telegram/ads.telegram.client';

const TOKEN = '123456:SECRET-token';

const reply = (status: number, body: unknown = { ok: status === 200 }) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });

describe('AdsTelegramClient', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const client = new AdsTelegramClient();

  beforeEach(() => {
    process.env.TELEGRAM_ADS_TOKEN = TOKEN;
    process.env.TELEGRAM_ADS_BOT_NAME = 'postiz_ads_bot';
    fetchMock = vi.fn(() => reply(200));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete process.env.TELEGRAM_ADS_TOKEN;
    delete process.env.TELEGRAM_ADS_BOT_NAME;
  });

  it('send posts the html and the keyboard', async () => {
    const result = await client.send('42', '<b>Hi</b>', [
      [{ label: 'Open', url: 'https://x.test/ads' }],
      [
        { label: 'Keep', data: 'ad:1:K' },
        { label: 'Off', data: 'ad:1:T' },
      ],
    ]);

    expect(result).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      chat_id: '42',
      text: '<b>Hi</b>',
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: {
        inline_keyboard: [
          [{ text: 'Open', url: 'https://x.test/ads' }],
          [
            { text: 'Keep', callback_data: 'ad:1:K' },
            { text: 'Off', callback_data: 'ad:1:T' },
          ],
        ],
      },
    });
  });

  it('closeButtons, answer and register call their methods', async () => {
    await client.closeButtons('42', 7);
    await client.answer('cb1', 'Done');
    await client.register('https://b.test/ads-hooks/telegram');

    const calls = fetchMock.mock.calls.map(([url, init]) => [
      url.split('/').pop(),
      JSON.parse(init.body),
    ]);
    expect(calls).toEqual([
      [
        'editMessageReplyMarkup',
        {
          chat_id: '42',
          message_id: 7,
          reply_markup: { inline_keyboard: [] },
        },
      ],
      ['answerCallbackQuery', { callback_query_id: 'cb1', text: 'Done' }],
      [
        'setWebhook',
        {
          url: 'https://b.test/ads-hooks/telegram',
          secret_token: client.webhookSecret(),
          allowed_updates: ['message', 'callback_query'],
          drop_pending_updates: false,
        },
      ],
    ]);
  });

  it('the webhook secret is the first 48 hex of the token hash', () => {
    expect(client.webhookSecret()).toBe(
      createHash('sha256').update(TOKEN).digest('hex').slice(0, 48)
    );
  });

  it('a 403 is blocked', async () => {
    fetchMock.mockImplementation(() => reply(403, { ok: false }));
    expect(await client.send('42', 'x', [])).toEqual({
      ok: false,
      blocked: true,
    });
  });

  it('another failure is not blocked', async () => {
    fetchMock.mockImplementation(() => reply(500, { ok: false }));
    expect(await client.send('42', 'x', [])).toEqual({
      ok: false,
      blocked: false,
    });
  });

  it('a network error is a failed send, not a throw', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new Error('down')));
    expect(await client.send('42', 'x', [])).toEqual({
      ok: false,
      blocked: false,
    });
  });

  it('a call Telegram does not answer in 10 s is a failed send, not a throw', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const hung = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(hung.signal);
    // like fetch, it rejects only when its signal aborts
    fetchMock.mockImplementation(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          init.signal.addEventListener('abort', () =>
            reject(new DOMException('The operation timed out.', 'TimeoutError'))
          )
        )
    );

    const result = client.send('42', 'x', []);
    hung.abort();

    expect(await result).toEqual({ ok: false, blocked: false });
    expect(timeout).toHaveBeenCalledWith(10_000);
  });

  it('escape keeps names from reading as HTML', () => {
    expect(escape('<b>A&B</b> "sale"')).toBe(
      '&lt;b&gt;A&amp;B&lt;/b&gt; &quot;sale&quot;'
    );
  });

  it('the token never appears in a log', async () => {
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    fetchMock.mockImplementation(() =>
      Promise.reject(new Error(`failed https://api.telegram.org/bot${TOKEN}/x`))
    );
    await client.send('42', 'x', []);
    fetchMock.mockImplementation(() => reply(500));
    await client.send('42', 'x', []);

    expect(error).toHaveBeenCalledTimes(2);
    const logged = JSON.stringify(error.mock.calls);
    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toContain('SECRET');
    expect(logged).toContain('sendMessage');
  });

  it('disabled without both envs', async () => {
    expect(client.enabled()).toBe(true);
    expect(client.botName()).toBe('postiz_ads_bot');

    delete process.env.TELEGRAM_ADS_BOT_NAME;
    expect(client.enabled()).toBe(false);

    process.env.TELEGRAM_ADS_BOT_NAME = 'postiz_ads_bot';
    delete process.env.TELEGRAM_ADS_TOKEN;
    expect(client.enabled()).toBe(false);
    expect(await client.send('42', 'x', [])).toEqual({
      ok: false,
      blocked: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
