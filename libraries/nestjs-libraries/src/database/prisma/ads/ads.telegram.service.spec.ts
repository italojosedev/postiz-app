import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { createHash } from 'crypto';
import { Logger } from '@nestjs/common';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { AdsTelegramRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.telegram.repository';
import { AdsTelegramClient } from '@gitroom/nestjs-libraries/ads/telegram/ads.telegram.client';
import { AdsTelegramService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.telegram.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

const TOKEN = '123456:SECRET-token';
const SECRET = createHash('sha256').update(TOKEN).digest('hex').slice(0, 48);

const CONNECTED =
  'Connected. Postiz will send the ads alerts of the organizations you administer here.';
const EXPIRED =
  'This link has expired. Open Settings in Postiz and connect Telegram again.';
const HELP = 'This bot only sends ads alerts. Manage them in Postiz.';

const reply = () =>
  Promise.resolve({ ok: true, status: 200, json: () => ({ ok: true }) });

describe('AdsTelegramService', () => {
  let ctx: AdsOrgs;
  let repository: AdsTelegramRepository;
  let service: AdsTelegramService;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    repository = new AdsTelegramRepository(
      new PrismaRepository<'adTelegramLink'>(ctx.prisma),
      new PrismaTransaction(ctx.prisma)
    );
    service = new AdsTelegramService(repository, new AdsTelegramClient());
  });

  beforeEach(() => {
    process.env.TELEGRAM_ADS_TOKEN = TOKEN;
    process.env.TELEGRAM_ADS_BOT_NAME = 'postiz_ads_bot';
    fetchMock = vi.fn(reply);
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete process.env.TELEGRAM_ADS_TOKEN;
    delete process.env.TELEGRAM_ADS_BOT_NAME;
    await ctx.prisma.adTelegramLink.deleteMany({
      where: {
        userId: {
          in: [
            ctx.a.admin,
            ctx.a.user,
            ctx.a.disabledAdmin,
            ctx.b.admin,
            ctx.b.user,
          ],
        },
      },
    });
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  // The code inside the URL that link() hands back
  const newCode = async (userId: string) => {
    const result = await service.link(userId);
    if (!('url' in result)) {
      throw new Error('the bot should be configured');
    }
    return new URL(result.url).searchParams.get('start')!;
  };

  const message = (
    text: string,
    chat: { id: number; type: string } = { id: 4242, type: 'private' }
  ) => ({
    update_id: 1,
    message: {
      message_id: 7,
      from: { id: chat.id, first_name: 'Ana' },
      chat,
      text,
    },
  });

  const sent = () =>
    fetchMock.mock.calls.map(([url, init]) => ({
      method: String(url).split('/').pop(),
      body: JSON.parse(init.body),
    }));

  it('a call without the secret is ignored', async () => {
    const code = await newCode(ctx.a.admin);

    for (const secret of [undefined, '', 'wrong', SECRET.slice(0, 47)]) {
      expect(await service.update(message(`/start ${code}`), secret)).toEqual({
        received: false,
      });
    }
    expect(await service.update(null, SECRET)).toEqual({ received: false });
    expect(await service.update({ update_id: 1 }, SECRET)).toEqual({
      received: false,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await service.status(ctx.a.admin)).toMatchObject({ linked: false });
    // the code was not spent
    expect(await repository.byCode(code)).toEqual({ userId: ctx.a.admin });
  });

  it('a call is ignored when the bot is not configured', async () => {
    const code = await newCode(ctx.a.admin);
    delete process.env.TELEGRAM_ADS_TOKEN;
    // what webhookSecret() gives without a token
    const empty = createHash('sha256').update('').digest('hex').slice(0, 48);

    for (const secret of [empty, SECRET, undefined]) {
      expect(await service.update(message(`/start ${code}`), secret)).toEqual({
        received: false,
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await repository.byCode(code)).toEqual({ userId: ctx.a.admin });
  });

  it('start with a valid code links the private chat and replies', async () => {
    const code = await newCode(ctx.a.admin);

    expect(await service.update(message(`/start ${code}`), SECRET)).toEqual({
      received: true,
    });

    expect(await service.status(ctx.a.admin)).toEqual({
      enabled: true,
      linked: true,
      name: 'Ana',
    });
    const found = await repository.byChat('4242');
    expect(found?.userId).toBe(ctx.a.admin);
    expect(sent()).toEqual([
      {
        method: 'sendMessage',
        body: expect.objectContaining({ chat_id: '4242', text: CONNECTED }),
      },
    ]);
  });

  it('a used, expired or unknown code is refused', async () => {
    const used = await newCode(ctx.a.admin);
    await service.update(message(`/start ${used}`), SECRET);
    fetchMock.mockClear();

    const expired = makeId(32);
    await repository.newCode(ctx.a.user, expired, new Date(Date.now() - 1000));

    for (const text of [
      `/start ${used}`,
      `/start ${expired}`,
      `/start ${makeId(32)}`,
      '/start',
    ]) {
      expect(
        await service.update(
          message(text, { id: 5151, type: 'private' }),
          SECRET
        )
      ).toEqual({ received: true });
    }

    expect(await repository.byChat('5151')).toBeNull();
    expect(await service.status(ctx.a.user)).toMatchObject({ linked: false });
    expect(sent().map(({ body }) => [body.chat_id, body.text])).toEqual([
      ['5151', EXPIRED],
      ['5151', EXPIRED],
      ['5151', EXPIRED],
      ['5151', EXPIRED],
    ]);
  });

  it('a group chat is refused', async () => {
    const code = await newCode(ctx.b.admin);

    for (const type of ['group', 'supergroup', 'channel']) {
      expect(
        await service.update(
          message(`/start ${code}`, { id: -100, type }),
          SECRET
        )
      ).toEqual({ received: true });
    }

    expect(await repository.byChat('-100')).toBeNull();
    // the code still works from a private chat
    expect(await repository.byCode(code)).toEqual({ userId: ctx.b.admin });
    expect(sent().map(({ body }) => body.text)).toEqual([
      EXPIRED,
      EXPIRED,
      EXPIRED,
    ]);
  });

  it('another message gets the help reply', async () => {
    expect(await service.update(message('hello'), SECRET)).toEqual({
      received: true,
    });
    // a photo has no text
    const photo = message('');
    delete (photo.message as { text?: string }).text;
    expect(await service.update(photo, SECRET)).toEqual({ received: true });

    expect(sent().map(({ body }) => [body.chat_id, body.text])).toEqual([
      ['4242', HELP],
      ['4242', HELP],
    ]);
  });

  it('a group message gets no reply', async () => {
    for (const type of ['group', 'supergroup', 'channel']) {
      expect(
        await service.update(message('hello', { id: -100, type }), SECRET)
      ).toEqual({ received: true });
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('two starts racing for the same chat are refused, not thrown', async () => {
    const code = await newCode(ctx.a.admin);
    const warn = vi.spyOn(Logger.prototype, 'warn');
    const error = vi.spyOn(Logger.prototype, 'error');
    vi.spyOn(repository, 'link').mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
    );

    expect(await service.update(message(`/start ${code}`), SECRET)).toEqual({
      received: true,
    });

    expect(sent().map(({ body }) => body.text)).toEqual([EXPIRED]);
    const logged = [...warn.mock.calls, ...error.mock.calls]
      .map((call) => String(call[0]))
      .join('\n');
    expect(logged).toContain('was refused');
    expect(logged).not.toContain(code);
    expect(logged).not.toContain(TOKEN);
  });

  it('a button press is answered', async () => {
    expect(
      await service.update(
        {
          update_id: 2,
          callback_query: {
            id: 'cb-1',
            from: { id: 4242, first_name: 'Ana' },
            data: 'ad:x:K',
          },
        },
        SECRET
      )
    ).toEqual({ received: true });

    expect(sent()).toEqual([
      {
        method: 'answerCallbackQuery',
        body: { callback_query_id: 'cb-1', text: '' },
      },
    ]);
  });

  it('link is refused when the bot is not configured', async () => {
    const url = (await service.link(ctx.a.admin)) as { url: string };
    expect(url.url).toMatch(
      /^https:\/\/t\.me\/postiz_ads_bot\?start=[A-Za-z0-9]{32}$/
    );

    delete process.env.TELEGRAM_ADS_BOT_NAME;
    expect(await service.link(ctx.b.admin)).toEqual({ reason: 'DISABLED' });
    expect(await service.status(ctx.b.admin)).toEqual({
      enabled: false,
      linked: false,
      name: null,
    });
  });

  it('status says the linked name', async () => {
    expect(await service.status(ctx.a.admin)).toEqual({
      enabled: true,
      linked: false,
      name: null,
    });

    const code = await newCode(ctx.a.admin);
    await service.update(message(`/start ${code}`), SECRET);
    expect(await service.status(ctx.a.admin)).toEqual({
      enabled: true,
      linked: true,
      name: 'Ana',
    });

    expect(await service.unlink(ctx.a.admin)).toEqual({ ok: true });
    expect(await service.status(ctx.a.admin)).toEqual({
      enabled: true,
      linked: false,
      name: null,
    });
  });
});
