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
import { ConflictException, Logger } from '@nestjs/common';
import { AdAlertKind, AdCampaignStatus, Prisma, Role } from '@prisma/client';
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
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsRoasService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.roas.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { AdsProposalService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.proposal.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';

const TOKEN = '123456:SECRET-token';
const SECRET = createHash('sha256').update(TOKEN).digest('hex').slice(0, 48);

const CONNECTED =
  'Connected. Postiz will send the ads alerts of the organizations you administer here.';
const EXPIRED =
  'This link has expired. Open Settings in Postiz and connect Telegram again.';
const HELP = 'This bot only sends ads alerts. Manage them in Postiz.';
// C4-7
const CONNECT = 'Connect this Telegram in Postiz Settings first.';
const CANNOT = 'You cannot change this campaign.';

const reply = () =>
  Promise.resolve({ ok: true, status: 200, json: () => ({ ok: true }) });

describe('AdsTelegramService', () => {
  let ctx: AdsOrgs;
  let repository: AdsTelegramRepository;
  let service: AdsTelegramService;
  let fetchMock: ReturnType<typeof vi.fn>;
  let requested: string[];
  // what AdsSyncService.request answers: false when Temporal is down
  let syncAsked: boolean;
  // the proposals the buttons start or try again
  let proposals: {
    start: ReturnType<typeof vi.fn>;
    retry: ReturnType<typeof vi.fn>;
  };

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    repository = new AdsTelegramRepository(
      new PrismaRepository<'adTelegramLink'>(ctx.prisma),
      new PrismaTransaction(ctx.prisma)
    );
    const sync = {
      request: async (id: string) => {
        requested.push(id);

        return syncAsked;
      },
    } as unknown as AdsSyncService;
    const ads = new AdsService(
      ctx.repository,
      {} as MediaService,
      sync,
      ctx.metrics,
      ctx.sales
    );
    proposals = { start: vi.fn(), retry: vi.fn() };
    service = new AdsTelegramService(
      repository,
      new AdsTelegramClient(),
      ctx.repository,
      ads,
      new AdsRoasService(
        ads,
        ctx.repository,
        ctx.metrics,
        ctx.sales,
        proposals as unknown as AdsProposalService
      ),
      sync,
      proposals as unknown as AdsProposalService
    );
    // the names the answers show
    await ctx.prisma.user.update({
      where: { id: ctx.a.admin },
      data: { name: 'Ana' },
      select: { id: true },
    });
    await ctx.prisma.user.update({
      where: { id: ctx.b.admin },
      data: { name: 'Bruno' },
      select: { id: true },
    });
  });

  beforeEach(() => {
    process.env.TELEGRAM_ADS_TOKEN = TOKEN;
    process.env.TELEGRAM_ADS_BOT_NAME = 'postiz_ads_bot';
    fetchMock = vi.fn(reply);
    vi.stubGlobal('fetch', fetchMock);
    requested = [];
    syncAsked = true;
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
    const orgs = { organizationId: { in: [ctx.a.id, ctx.b.id] } };
    await ctx.prisma.adAlert.deleteMany({ where: orgs });
    await ctx.prisma.adCampaign.deleteMany({ where: orgs });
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

  it('link is refused when the bot is not configured', async () => {
    const url = (await service.link(ctx.a.admin)) as { url: string };
    expect(url.url).toMatch(
      /^https:\/\/t\.me\/postiz_ads_bot\?start=[A-Za-z0-9_-]{32}$/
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

  // C4-7: the buttons of the alerts
  describe('buttons', () => {
    // An ACTIVE campaign of A with an alert of this kind, waiting for a
    // choice unless extra says otherwise
    const alertOn = async (
      kind: AdAlertKind = AdAlertKind.LOSING_MONEY,
      extra: Partial<Prisma.AdAlertUncheckedCreateInput> = {}
    ) => {
      const campaignId = await ctx.seedCampaign(ctx.a.id, {
        status: AdCampaignStatus.ACTIVE,
      });
      const { id } = await ctx.prisma.adAlert.create({
        data: {
          organizationId: ctx.a.id,
          adCampaignId: campaignId,
          kind,
          key: `test:${makeId(12)}`,
          ...extra,
        },
        select: { id: true },
      });

      return { campaignId, alertId: id };
    };

    // A press in a private chat, on the alert message 77
    const press = (data: unknown, chatId = 4242, callbackId = 'cb-1') => ({
      update_id: 2,
      callback_query: {
        id: callbackId,
        from: { id: chatId, first_name: 'Ana' },
        message: {
          message_id: 77,
          chat: { id: chatId, type: 'private' },
          text: 'Campaign losing money',
        },
        data,
      },
    });

    const answers = () =>
      sent()
        .filter(({ method }) => method === 'answerCallbackQuery')
        .map(({ body }) => body.text);

    const chose = () =>
      sent()
        .filter(({ method }) => method === 'sendMessage')
        .map(({ body }) => body.text);

    const alertRow = (id: string) =>
      ctx.prisma.adAlert.findUniqueOrThrow({
        where: { id },
        select: { choice: true, choiceById: true },
      });

    const statusOf = async (id: string) =>
      (
        await ctx.prisma.adCampaign.findUniqueOrThrow({
          where: { id },
          select: { status: true },
        })
      ).status;

    // a.admin under another name for one test
    const renamed = async (name: string | null, test: () => Promise<void>) => {
      await ctx.prisma.user.update({
        where: { id: ctx.a.admin },
        data: { name },
        select: { id: true },
      });
      try {
        await test();
      } finally {
        await ctx.prisma.user.update({
          where: { id: ctx.a.admin },
          data: { name: 'Ana' },
          select: { id: true },
        });
      }
    };

    it('keep running from the chat records the choice, closes the buttons and says who chose', async () => {
      await repository.link(ctx.a.admin, '4242', 'Ana');
      const { campaignId, alertId } = await alertOn();

      expect(await service.update(press(`ad:${alertId}:K`), SECRET)).toEqual({
        received: true,
      });

      expect(await alertRow(alertId)).toEqual({
        choice: 'KEEP',
        choiceById: ctx.a.admin,
      });
      expect(await statusOf(campaignId)).toBe(AdCampaignStatus.ACTIVE);
      expect(requested).toEqual([]);
      // the alert text is not sent again: only its buttons go
      expect(sent()).toEqual([
        {
          method: 'editMessageReplyMarkup',
          body: {
            chat_id: '4242',
            message_id: 77,
            reply_markup: { inline_keyboard: [] },
          },
        },
        {
          method: 'sendMessage',
          body: expect.objectContaining({
            chat_id: '4242',
            text: 'Ana chose “Keep running”.',
          }),
        },
        {
          method: 'answerCallbackQuery',
          body: { callback_query_id: 'cb-1', text: 'Done' },
        },
      ]);
    });

    it('turn off only pauses the campaign', async () => {
      await repository.link(ctx.a.admin, '4242', 'Ana');
      const { campaignId, alertId } = await alertOn();

      await service.update(press(`ad:${alertId}:T`), SECRET);

      expect(await alertRow(alertId)).toEqual({
        choice: 'TURN_OFF',
        choiceById: ctx.a.admin,
      });
      expect(await statusOf(campaignId)).toBe(AdCampaignStatus.PAUSED);
      expect(requested).toEqual([campaignId]);
      expect(sent().map(({ method }) => method)).toEqual([
        'editMessageReplyMarkup',
        'sendMessage',
        'answerCallbackQuery',
      ]);
      expect(chose()).toEqual(['Ana chose “Turn off only”.']);
      expect(answers()).toEqual(['Done']);
    });

    it('a second press says who chose', async () => {
      await repository.link(ctx.a.admin, '4242', 'Ana');
      const { campaignId, alertId } = await alertOn();
      await service.update(press(`ad:${alertId}:K`), SECRET);
      fetchMock.mockClear();

      // the other button of the same message, or of another copy
      await service.update(press(`ad:${alertId}:T`), SECRET);
      await service.update(press(`ad:${alertId}:K`), SECRET);

      expect(await alertRow(alertId)).toEqual({
        choice: 'KEEP',
        choiceById: ctx.a.admin,
      });
      expect(await statusOf(campaignId)).toBe(AdCampaignStatus.ACTIVE);
      // nothing edited, nothing sent: only the answers
      expect(sent().map(({ method }) => method)).toEqual([
        'answerCallbackQuery',
        'answerCallbackQuery',
      ]);
      expect(answers()).toEqual([
        'Already chosen by Ana.',
        'Already chosen by Ana.',
      ]);

      // the system closed this one: nobody chose
      const recovered = await alertOn(AdAlertKind.LOSING_MONEY, {
        choice: 'RECOVERED',
        choiceAt: new Date(),
      });
      fetchMock.mockClear();
      await service.update(press(`ad:${recovered.alertId}:K`), SECRET);

      expect(answers()).toEqual(['This alert is closed.']);
      expect(await alertRow(recovered.alertId)).toEqual({
        choice: 'RECOVERED',
        choiceById: null,
      });
    });

    it('two admins at once, one choice', async () => {
      // Bruno administers A too
      await ctx.prisma.userOrganization.create({
        data: {
          userId: ctx.b.admin,
          organizationId: ctx.a.id,
          role: Role.ADMIN,
        },
        select: { id: true },
      });
      try {
        await repository.link(ctx.a.admin, '4242', 'Ana');
        await repository.link(ctx.b.admin, '5151', 'Bruno');
        const { campaignId, alertId } = await alertOn();

        expect(
          await Promise.all([
            service.update(press(`ad:${alertId}:K`, 4242, 'cb-ana'), SECRET),
            service.update(press(`ad:${alertId}:T`, 5151, 'cb-bruno'), SECRET),
          ])
        ).toEqual([{ received: true }, { received: true }]);

        const row = await alertRow(alertId);
        expect([ctx.a.admin, ctx.b.admin]).toContain(row.choiceById);
        const winner = row.choiceById === ctx.a.admin ? 'Ana' : 'Bruno';
        expect(row.choice).toBe(winner === 'Ana' ? 'KEEP' : 'TURN_OFF');
        expect(await statusOf(campaignId)).toBe(
          winner === 'Ana' ? AdCampaignStatus.ACTIVE : AdCampaignStatus.PAUSED
        );

        // one message closed, one "chose" line, one "already chosen"
        expect(
          sent().filter(({ method }) => method === 'editMessageReplyMarkup')
        ).toHaveLength(1);
        expect(chose()).toEqual([
          winner === 'Ana'
            ? 'Ana chose “Keep running”.'
            : 'Bruno chose “Turn off only”.',
        ]);
        expect(answers().sort()).toEqual(
          ['Done', `Already chosen by ${winner}.`].sort()
        );
      } finally {
        await ctx.prisma.userOrganization.deleteMany({
          where: { userId: ctx.b.admin, organizationId: ctx.a.id },
        });
      }
    });

    it('a chat linked to nobody is told to connect', async () => {
      const { campaignId, alertId } = await alertOn();

      expect(
        await service.update(press(`ad:${alertId}:T`, 9999), SECRET)
      ).toEqual({ received: true });

      expect(await alertRow(alertId)).toEqual({
        choice: null,
        choiceById: null,
      });
      expect(await statusOf(campaignId)).toBe(AdCampaignStatus.ACTIVE);
      expect(sent()).toEqual([
        {
          method: 'answerCallbackQuery',
          body: { callback_query_id: 'cb-1', text: CONNECT },
        },
      ]);
    });

    it('a non-admin cannot change the campaign', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn');
      const error = vi.spyOn(Logger.prototype, 'error');
      // a USER of A, and the admin of another organization
      await repository.link(ctx.a.user, '6161', 'Uma');
      await repository.link(ctx.b.admin, '5151', 'Bruno');
      const { campaignId, alertId } = await alertOn();
      const failed = await alertOn(AdAlertKind.TURN_OFF_FAILED);
      // who chose is not told to them either
      const chosen = await alertOn(AdAlertKind.LOSING_MONEY, {
        choice: 'KEEP',
        choiceById: ctx.a.admin,
        choiceAt: new Date(),
      });

      for (const chat of [6161, 5151]) {
        await service.update(press(`ad:${alertId}:T`, chat), SECRET);
        await service.update(press(`ad:${alertId}:K`, chat), SECRET);
        await service.update(press(`ad:${failed.alertId}:R`, chat), SECRET);
        await service.update(press(`ad:${chosen.alertId}:K`, chat), SECRET);
      }

      expect(await alertRow(alertId)).toEqual({
        choice: null,
        choiceById: null,
      });
      expect(await statusOf(campaignId)).toBe(AdCampaignStatus.ACTIVE);
      expect(requested).toEqual([]);
      expect(sent().map(({ method }) => method)).toEqual(
        Array(8).fill('answerCallbackQuery')
      );
      expect(answers()).toEqual(Array(8).fill(CANNOT));
      const logged = [...warn.mock.calls, ...error.mock.calls]
        .map((call) => String(call[0]))
        .join('\n');
      expect(logged).toContain(alertId);
      expect(logged).not.toContain(TOKEN);
    });

    it('try again asks for a sync', async () => {
      await repository.link(ctx.a.admin, '4242', 'Ana');
      const { campaignId, alertId } = await alertOn(
        AdAlertKind.TURN_OFF_FAILED
      );

      await service.update(press(`ad:${alertId}:R`), SECRET);

      expect(requested).toEqual([campaignId]);
      // the alert keeps its buttons: the platform may refuse again
      expect(sent()).toEqual([
        {
          method: 'answerCallbackQuery',
          body: { callback_query_id: 'cb-1', text: 'Trying again now.' },
        },
      ]);
    });

    it('try again says so when the sync could not be asked for', async () => {
      await repository.link(ctx.a.admin, '4242', 'Ana');
      const { campaignId, alertId } = await alertOn(
        AdAlertKind.TURN_OFF_FAILED
      );
      syncAsked = false;

      await service.update(press(`ad:${alertId}:R`), SECRET);

      expect(requested).toEqual([campaignId]);
      expect(sent()).toEqual([
        {
          method: 'answerCallbackQuery',
          body: {
            callback_query_id: 'cb-1',
            text: 'Could not try now. Postiz tries again every hour.',
          },
        },
      ]);
    });

    it('V from the chat starts a proposal and says who chose', async () => {
      await repository.link(ctx.a.admin, '4242', 'Ana');
      const { campaignId, alertId } = await alertOn();

      await service.update(press(`ad:${alertId}:V`), SECRET);

      expect(await alertRow(alertId)).toEqual({
        choice: 'V2',
        choiceById: ctx.a.admin,
      });
      expect(proposals.start).toHaveBeenCalledWith(ctx.a.admin, campaignId);
      expect(sent().map(({ method }) => method)).toEqual([
        'editMessageReplyMarkup',
        'sendMessage',
        'answerCallbackQuery',
      ]);
      expect(chose()).toEqual(['Ana chose “Turn off and propose V2”.']);
      expect(answers()).toEqual(['Done']);

      // the second press starts nothing
      fetchMock.mockClear();
      await service.update(press(`ad:${alertId}:V`, 4242, 'cb-2'), SECRET);
      expect(proposals.start).toHaveBeenCalledTimes(1);
      expect(answers()).toEqual(['Already chosen by Ana.']);
    });

    it('R on a proposal alert tries again', async () => {
      await repository.link(ctx.a.admin, '4242', 'Ana');
      const { campaignId, alertId } = await alertOn(
        AdAlertKind.PROPOSAL_FAILED,
        { data: { proposalId: 'proposal-1' } }
      );

      await service.update(press(`ad:${alertId}:R`), SECRET);

      // only the proposal the alert is about is tried again
      expect(proposals.retry).toHaveBeenCalledWith(
        ctx.a.admin,
        campaignId,
        'proposal-1'
      );
      expect(requested).toEqual([]);
      expect(sent()).toEqual([
        {
          method: 'answerCallbackQuery',
          body: { callback_query_id: 'cb-1', text: 'Trying again now.' },
        },
      ]);
    });

    it('a refused try again is answered, never thrown', async () => {
      await repository.link(ctx.a.admin, '4242', 'Ana');
      const { alertId } = await alertOn(AdAlertKind.PROPOSAL_FAILED);
      proposals.retry.mockRejectedValue(new ConflictException('moved on'));

      expect(await service.update(press(`ad:${alertId}:R`), SECRET)).toEqual({
        received: true,
      });
      expect(answers()).toEqual(['This alert is closed.']);
    });

    it('bad callback data is answered and ignored', async () => {
      await repository.link(ctx.a.admin, '4242', 'Ana');
      const loss = await alertOn();
      const failed = await alertOn(AdAlertKind.TURN_OFF_FAILED);
      const limit = await alertOn(AdAlertKind.LIMIT_REACHED);

      for (const data of [
        undefined,
        42,
        '',
        'ad',
        `ad:${loss.alertId}`,
        `ad:${loss.alertId}:X`,
        `ad:${loss.alertId}:KK`,
        `xx:${loss.alertId}:K`,
        'ad::K',
        `ad:${makeId(12)}:K`,
        // a button another kind of alert does not have
        `ad:${loss.alertId}:R`,
        `ad:${failed.alertId}:K`,
        `ad:${limit.alertId}:T`,
      ]) {
        expect(await service.update(press(data), SECRET)).toEqual({
          received: true,
        });
      }
      // a press without the message it was on
      const bare = press(`ad:${loss.alertId}:K`);
      delete (bare.callback_query as { message?: unknown }).message;
      await service.update(bare, SECRET);

      expect(await alertRow(loss.alertId)).toEqual({
        choice: null,
        choiceById: null,
      });
      expect(await statusOf(loss.campaignId)).toBe(AdCampaignStatus.ACTIVE);
      expect(requested).toEqual([]);
      expect(sent()).toEqual(
        Array(14).fill({
          method: 'answerCallbackQuery',
          body: { callback_query_id: 'cb-1', text: '' },
        })
      );
    });

    it('a user without a name is someone', () =>
      renamed(null, async () => {
        await repository.link(ctx.a.admin, '4242', 'Ana');
        const { alertId } = await alertOn();

        await service.update(press(`ad:${alertId}:K`), SECRET);
        await service.update(press(`ad:${alertId}:K`), SECRET);

        expect(chose()).toEqual(['Someone chose “Keep running”.']);
        expect(answers()).toEqual(['Done', 'Already chosen by another admin.']);
      }));

    it('the name is escaped in the message, not in the answer', () =>
      renamed('A&B <Shop>', async () => {
        await repository.link(ctx.a.admin, '4242', 'Ana');
        const { alertId } = await alertOn();

        await service.update(press(`ad:${alertId}:K`), SECRET);
        await service.update(press(`ad:${alertId}:K`), SECRET);

        expect(chose()).toEqual(['A&amp;B &lt;Shop&gt; chose “Keep running”.']);
        // an answer is plain text
        expect(answers()).toEqual(['Done', 'Already chosen by A&B <Shop>.']);
      }));

    it('an error is answered, never thrown', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn');
      const error = vi.spyOn(Logger.prototype, 'error');
      await repository.link(ctx.a.admin, '4242', 'Ana');
      const { alertId } = await alertOn();
      vi.spyOn(ctx.repository, 'chooseAlert').mockRejectedValueOnce(
        new Error('db down')
      );

      expect(await service.update(press(`ad:${alertId}:K`), SECRET)).toEqual({
        received: true,
      });

      expect(answers()).toEqual([CANNOT]);
      expect(
        [...warn.mock.calls, ...error.mock.calls]
          .map((call) => String(call[0]))
          .join('\n')
      ).toContain(alertId);
    });
  });
});
