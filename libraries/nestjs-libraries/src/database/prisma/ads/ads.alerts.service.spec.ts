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
import { Logger } from '@nestjs/common';
import {
  AdAlertKind,
  AdCurrency,
  AdPlatform,
  Prisma,
  Provider,
  Role,
} from '@prisma/client';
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
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import {
  AdAlertToDeliver,
  AdsAlertsService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.alerts.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

const FRONTEND = 'https://app.postiz.test';
const HOUR = 60 * 60 * 1000;

// The names of the platforms come from the providers, never from the service
const providers = {
  get: (platform: AdPlatform) => ({
    name: platform === AdPlatform.META ? 'Meta' : 'Google',
  }),
} as unknown as AdsProviderManager;

const ok = () =>
  Promise.resolve({ ok: true, status: 200, json: () => ({ ok: true }) });

// What a message of the alert says, built by hand
const alertOf = (
  kind: AdAlertKind,
  data: Record<string, unknown>,
  campaign: AdAlertToDeliver['campaign'] = null
): AdAlertToDeliver => ({
  id: 'alert-1',
  organizationId: 'org-1',
  adCampaignId: campaign ? 'campaign-1' : null,
  kind,
  data: data as Prisma.JsonValue,
  createdAt: new Date(2026, 11, 7, 10),
  organization: { name: 'Acme', adsCurrency: AdCurrency.BRL },
  campaign,
});

const summerSale = {
  name: 'Summer sale',
  version: 1,
  createdByAi: true,
  creatorName: null,
  platforms: [AdPlatform.META, AdPlatform.GOOGLE_ADS],
};

describe('AdsAlertsService', () => {
  let ctx: AdsOrgs;
  let telegram: AdsTelegramRepository;
  let service: AdsAlertsService;
  let inAppNotification: ReturnType<typeof vi.fn>;
  let fetchMock: ReturnType<typeof vi.fn>;
  // a second admin of A, so one blocked chat does not stop the other
  let superAdmin: string;

  // The Telegram messages sent to one chat
  const sentTo = (chatId: string) =>
    fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith('/sendMessage'))
      .map(([, init]) => JSON.parse((init as { body: string }).body))
      .filter((body) => body.chat_id === chatId);

  // The in-app notifications of one organization
  const inAppOf = (orgId: string) =>
    inAppNotification.mock.calls.filter(([id]) => id === orgId);

  const link = (userId: string, chatId: string) =>
    ctx.prisma.adTelegramLink.create({
      data: { userId, chatId, chatName: 'Ana', linkedAt: new Date() },
    });

  const seedAlert = async (
    orgId: string,
    kind: AdAlertKind,
    data: Prisma.InputJsonValue,
    extra: Partial<Prisma.AdAlertUncheckedCreateInput> = {}
  ) => {
    const { id } = await ctx.prisma.adAlert.create({
      data: {
        organizationId: orgId,
        kind,
        key: `test:${makeId(12)}`,
        data,
        ...extra,
      },
      select: { id: true },
    });

    return id;
  };

  const expiredAlert = (orgId: string, extra = {}) =>
    seedAlert(
      orgId,
      AdAlertKind.CONNECTION_EXPIRED,
      { platform: AdPlatform.META, accountName: 'Main account' },
      extra
    );

  const deliveredAt = async (id: string) =>
    (
      await ctx.prisma.adAlert.findUniqueOrThrow({
        where: { id },
        select: { deliveredAt: true },
      })
    ).deliveredAt;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    telegram = new AdsTelegramRepository(
      new PrismaRepository<'adTelegramLink'>(ctx.prisma),
      new PrismaTransaction(ctx.prisma)
    );
    const { id } = await ctx.prisma.user.create({
      data: {
        email: `ads-alerts-${makeId(8)}@fixture.test`,
        providerName: Provider.LOCAL,
        timezone: 0,
        name: 'Bea',
        organizations: {
          create: { organizationId: ctx.a.id, role: Role.SUPERADMIN },
        },
      },
      select: { id: true },
    });
    superAdmin = id;
  });

  beforeEach(() => {
    process.env.TELEGRAM_ADS_TOKEN = '123456:SECRET-token';
    process.env.TELEGRAM_ADS_BOT_NAME = 'postiz_ads_bot';
    vi.stubEnv('FRONTEND_URL', FRONTEND);
    fetchMock = vi.fn(ok);
    vi.stubGlobal('fetch', fetchMock);
    inAppNotification = vi.fn().mockResolvedValue(undefined);
    service = new AdsAlertsService(
      ctx.repository,
      telegram,
      new AdsTelegramClient(),
      providers,
      { inAppNotification } as unknown as NotificationService
    );
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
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
            superAdmin,
          ],
        },
      },
    });
    await ctx.prisma.adAlert.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
  });

  afterAll(async () => {
    await ctx.prisma.userOrganization.deleteMany({
      where: { userId: superAdmin },
    });
    await ctx.prisma.user.deleteMany({ where: { id: superAdmin } });
    await ctx.cleanup();
  });

  describe('each kind reads like the frames', () => {
    it('the loss alert offers V2 first', () => {
      const { buttons } = service.message(
        alertOf(
          AdAlertKind.LOSING_MONEY,
          {
            roas: 0.62,
            spentCents: 12000,
            revenueCents: 7450,
            currency: AdCurrency.USD,
          },
          { ...summerSale, version: 2 }
        )
      );

      expect(buttons[0]).toEqual([
        { label: 'Turn off and propose V3', data: 'ad:alert-1:V' },
      ]);
      expect(buttons.flat()).toHaveLength(4);
    });

    it('LOSING_MONEY', () => {
      expect(
        service.message(
          alertOf(
            AdAlertKind.LOSING_MONEY,
            {
              roas: 0.62,
              spentCents: 12000,
              revenueCents: 7450,
              currency: AdCurrency.USD,
            },
            summerSale
          )
        )
      ).toEqual({
        title: 'Campaign losing money',
        body:
          '<b>Summer sale</b> of Acme has had ROAS below 1.0 for the last 48 hours.\n\n' +
          'Spent <b>$120.00</b> · Back <b>$74.50</b> · ROAS <b>0.6</b>\n' +
          'Made by the AI agent, running on Meta and Google.\n\n' +
          'Turn it off?',
        buttons: [
          [{ label: 'Turn off and propose V2', data: 'ad:alert-1:V' }],
          [
            { label: 'Turn off only', data: 'ad:alert-1:T' },
            { label: 'Keep running', data: 'ad:alert-1:K' },
          ],
          [{ label: 'Open in Postiz', url: `${FRONTEND}/ads/campaign-1` }],
        ],
        inApp: { title: 'Campaign losing money', name: 'Summer sale' },
      });
    });

    it('LOSING_MONEY made by a person, or by nobody known', () => {
      const data = {
        roas: 0.5,
        spentCents: 1000,
        revenueCents: 500,
        currency: AdCurrency.USD,
      };
      const byAna = service.message(
        alertOf(AdAlertKind.LOSING_MONEY, data, {
          ...summerSale,
          createdByAi: false,
          creatorName: 'Ana',
          platforms: [AdPlatform.META],
        })
      );
      expect(byAna.body).toContain('Made by Ana, running on Meta.');

      const byNobody = service.message(
        alertOf(AdAlertKind.LOSING_MONEY, data, {
          ...summerSale,
          createdByAi: false,
          creatorName: null,
        })
      );
      expect(byNobody.body).toContain(
        'Made by a person, running on Meta and Google.'
      );
    });

    it('LIMIT_WARNING', () => {
      expect(
        service.message(
          alertOf(AdAlertKind.LIMIT_WARNING, {
            limitCents: 100000,
            spentCents: 82000,
            warnPercent: 80,
            dailyCents: 5000,
          })
        )
      ).toEqual({
        title: '82% of the limit used',
        body: '<b>Acme</b> has spent R$820.00 of its R$1,000.00 for December. R$180.00 is left, and its campaigns use R$50.00 a day.',
        buttons: [
          [{ label: 'Open spending limits', url: `${FRONTEND}/ads/limits` }],
        ],
        inApp: { title: 'Spending limit warning', name: 'Acme' },
      });
    });

    it('LIMIT_WARNING written before the daily spend was kept', () => {
      expect(
        service.message(
          alertOf(AdAlertKind.LIMIT_WARNING, {
            limitCents: 100000,
            spentCents: 82000,
            warnPercent: 80,
          })
        ).body
      ).toBe(
        '<b>Acme</b> has spent R$820.00 of its R$1,000.00 for December. R$180.00 is left.'
      );
    });

    it('LIMIT_REACHED', () => {
      expect(
        service.message(
          alertOf(AdAlertKind.LIMIT_REACHED, {
            limitCents: 100000,
            spentCents: 100000,
            campaigns: 3,
          })
        )
      ).toEqual({
        title: 'Spending limit reached',
        body: '<b>Acme</b> reached its R$1,000.00 for December. Postiz turned off 3 campaigns. They come back on the 1st, or when an admin raises the limit.',
        buttons: [
          [
            {
              label: 'Raise the limit in Postiz',
              url: `${FRONTEND}/ads/limits`,
            },
          ],
          [{ label: 'See what ran', url: `${FRONTEND}/ads` }],
        ],
        inApp: { title: 'Spending limit reached', name: 'Acme' },
      });

      expect(
        service.message(
          alertOf(AdAlertKind.LIMIT_REACHED, {
            limitCents: 100000,
            spentCents: 100000,
            campaigns: 1,
          })
        ).body
      ).toContain('Postiz turned off 1 campaign. They come back');
    });

    it('TURN_OFF_FAILED', () => {
      expect(
        service.message(
          alertOf(
            AdAlertKind.TURN_OFF_FAILED,
            { platform: AdPlatform.META },
            summerSale
          )
        )
      ).toEqual({
        title: 'Summer sale is still on at Meta',
        body: '<b>Summer sale</b> of Acme is off in Postiz, but Meta refused to turn it off, so it may still be spending there. Postiz tries again every hour.',
        buttons: [
          [{ label: 'Try again', data: 'ad:alert-1:R' }],
          [{ label: 'Open in Postiz', url: `${FRONTEND}/ads/campaign-1` }],
        ],
        inApp: { title: 'Summer sale is still on at Meta', name: '' },
      });
    });

    it('CONNECTION_EXPIRED', () => {
      expect(
        service.message(
          alertOf(AdAlertKind.CONNECTION_EXPIRED, {
            platform: AdPlatform.GOOGLE_ADS,
            accountName: 'Main account',
          })
        )
      ).toEqual({
        title: 'Google needs to be connected again',
        body: 'The access of Postiz to the Google account <b>Main account</b> of Acme expired. Postiz cannot read its spend or turn its campaigns off until it is connected again.',
        buttons: [
          [
            {
              label: 'Reconnect in Postiz',
              url: `${FRONTEND}/ads/connections`,
            },
          ],
        ],
        inApp: {
          title: 'Google needs to be connected again',
          name: 'Main account',
        },
      });
    });
  });

  describe('each proposal alert reads like C5-11', () => {
    const open = {
      label: 'Open in Postiz',
      url: `${FRONTEND}/ads/campaign-1/proposal`,
    };

    it('PROPOSAL_V1_OFF', () => {
      expect(
        service.message(
          alertOf(
            AdAlertKind.PROPOSAL_V1_OFF,
            {
              proposalId: 'proposal-1',
              version: 2,
              platforms: [AdPlatform.META, AdPlatform.GOOGLE_ADS],
            },
            summerSale
          )
        )
      ).toEqual({
        title: 'V1 is off',
        body: '<b>Summer sale</b> of Acme is paused on Meta and Google. Nothing is being spent. The agent is writing V2 now.',
        buttons: [[open]],
        inApp: { title: 'V1 is off', name: 'Summer sale' },
      });
    });

    it('PROPOSAL_READY', () => {
      const ready = (summary: Record<string, number>) =>
        service.message(
          alertOf(
            AdAlertKind.PROPOSAL_READY,
            {
              proposalId: 'proposal-1',
              version: 3,
              summary,
              fromDailyCents: 5000,
              dailyCents: 4000,
              currency: AdCurrency.USD,
            },
            summerSale
          )
        );

      expect(
        ready({ kept: 2, rewritten: 1, replaced: 2, new: 0, removed: 0 })
      ).toEqual({
        title: 'V3 proposal is ready',
        body: '<b>Summer sale</b> of Acme: 2 parts kept, 1 rewritten, 2 replaced. Daily budget $50.00 → $40.00. Nothing runs until an admin approves it.',
        buttons: [
          [
            {
              label: 'Review V3 in Postiz',
              url: `${FRONTEND}/ads/campaign-1/proposal`,
            },
          ],
        ],
        inApp: { title: 'V3 proposal is ready', name: 'Summer sale' },
      });
      // zero counts are left out, and one part is a part
      expect(
        ready({ kept: 0, rewritten: 1, replaced: 0, new: 2, removed: 1 }).body
      ).toContain('Acme: 1 part rewritten, 2 new, 1 removed. Daily budget');
    });

    it('PROPOSAL_FAILED while on hold', () => {
      expect(
        service.message(
          alertOf(
            AdAlertKind.PROPOSAL_FAILED,
            {
              proposalId: 'proposal-1',
              version: 2,
              state: 'ON_HOLD',
              step: 2,
              key: 'OFF',
              platform: AdPlatform.GOOGLE_ADS,
              reason: 'ACCOUNT_EXPIRED',
              label: null,
              notOff: [AdPlatform.GOOGLE_ADS],
            },
            summerSale
          )
        )
      ).toEqual({
        title: 'V1 is still spending on Google',
        body: '<b>Summer sale</b> of Acme: Google refused to turn V1 off (access expired). The V2 proposal waits, and Postiz tries again every hour.',
        buttons: [[{ label: 'Try again', data: 'ad:alert-1:R' }], [open]],
        inApp: { title: 'V1 is still spending on Google', name: 'Summer sale' },
      });
    });

    it('PROPOSAL_FAILED on a turn-off blames the platform, not the agent', () => {
      const offFailed = (
        state: 'ON_HOLD' | 'STOPPED',
        reason: string,
        key = 'OFF'
      ) =>
        service.message(
          alertOf(
            AdAlertKind.PROPOSAL_FAILED,
            {
              proposalId: 'proposal-1',
              version: 2,
              state,
              step: 2,
              key,
              platform: key === 'OFF' ? AdPlatform.GOOGLE_ADS : null,
              reason,
              label: null,
              notOff: key === 'OFF' ? [AdPlatform.GOOGLE_ADS] : [],
            },
            summerSale
          )
        );

      // the workflow holds with ERROR: most refusals are stored as ERROR
      expect(offFailed('ON_HOLD', 'ERROR')).toMatchObject({
        title: 'V1 is still spending on Google',
        body: '<b>Summer sale</b> of Acme: Google refused to turn V1 off (it refused the request). The V2 proposal waits, and Postiz tries again every hour.',
        inApp: { title: 'V1 is still spending on Google', name: 'Summer sale' },
      });
      expect(offFailed('ON_HOLD', 'TIMEOUT').body).toContain(
        'Google refused to turn V1 off (it did not answer).'
      );
      // stopped after 7 days on hold
      expect(offFailed('STOPPED', 'ERROR').body).toBe(
        '<b>Summer sale</b> of Acme: it refused the request. V1 may still be spending on Google.'
      );
      expect(offFailed('STOPPED', 'TIMEOUT').body).toBe(
        '<b>Summer sale</b> of Acme: it did not answer. V1 may still be spending on Google.'
      );
      // a step of the agent keeps its reason
      expect(offFailed('STOPPED', 'ERROR', 'READ').body).toBe(
        '<b>Summer sale</b> of Acme: the agent could not finish. V1 is off and nothing is being spent.'
      );
    });

    it('PROPOSAL_FAILED once stopped, with each reason', () => {
      const stopped = (reason: string, label: string | null = null) =>
        service.message(
          alertOf(
            AdAlertKind.PROPOSAL_FAILED,
            {
              proposalId: 'proposal-1',
              version: 2,
              state: 'STOPPED',
              step: 5,
              key: 'CUT',
              platform: null,
              reason,
              label,
              notOff: [],
            },
            summerSale
          )
        );

      expect(stopped('TIMEOUT')).toEqual({
        title: 'V2 proposal could not be finished',
        body: '<b>Summer sale</b> of Acme: the agent could not finish. V1 is off and nothing is being spent.',
        buttons: [[{ label: 'Try again', data: 'ad:alert-1:R' }], [open]],
        inApp: {
          title: 'V2 proposal could not be finished',
          name: 'Summer sale',
        },
      });
      const reasons: [string, string | null, string][] = [
        ['ACCOUNT_EXPIRED', null, 'access expired'],
        ['RATE_LIMITED', null, 'too many requests'],
        [
          'WORKER_OFFLINE',
          'Video C',
          'the render machine is offline, so Video C could not be cut',
        ],
        [
          'WORKER_FAILED',
          'Video C',
          'the render machine could not cut Video C',
        ],
        ['ERROR', null, 'the agent could not finish'],
        ['UNAVAILABLE', null, 'the agent could not start'],
        ['REJECTED', null, 'it refused the request'],
      ];
      for (const [reason, label, text] of reasons) {
        expect(stopped(reason, label).body).toBe(
          `<b>Summer sale</b> of Acme: ${text}. V1 is off and nothing is being spent.`
        );
      }
      // the label is a name of the campaign's files: escaped
      expect(stopped('WORKER_FAILED', '<Video>').body).toContain(
        'could not cut &lt;Video&gt;.'
      );
    });

    it('PROPOSAL_FAILED once stopped while V1 may still run', () => {
      const stopped = (notOff: AdPlatform[]) =>
        service.message(
          alertOf(
            AdAlertKind.PROPOSAL_FAILED,
            {
              proposalId: 'proposal-1',
              version: 2,
              state: 'STOPPED',
              step: 1,
              key: 'OFF',
              platform: AdPlatform.META,
              reason: 'ACCOUNT_EXPIRED',
              label: null,
              notOff,
            },
            summerSale
          )
        );

      // stopped after 7 days on hold: one platform never turned off
      expect(stopped([AdPlatform.META])).toMatchObject({
        title: 'V2 proposal could not be finished',
        body: '<b>Summer sale</b> of Acme: access expired. V1 may still be spending on Meta.',
        inApp: {
          title: 'V2 proposal could not be finished',
          name: 'Summer sale',
        },
      });
      // the agent could not start: none was turned off yet
      expect(stopped([AdPlatform.META, AdPlatform.GOOGLE_ADS]).body).toBe(
        '<b>Summer sale</b> of Acme: access expired. V1 may still be spending on Meta and Google.'
      );
      // every platform off
      expect(stopped([]).body).toBe(
        '<b>Summer sale</b> of Acme: access expired. V1 is off and nothing is being spent.'
      );
    });
  });

  it('reads the campaign, its creator and its platforms', async () => {
    const campaignId = await ctx.seedCampaign(ctx.a.id, {
      name: 'Winter sale',
      createdById: ctx.a.admin,
    });
    for (const platform of [AdPlatform.GOOGLE_ADS, AdPlatform.META]) {
      await ctx.prisma.adDeployment.create({
        data: {
          adCampaignId: campaignId,
          adAccountId: await ctx.seedAccount(ctx.a.id, platform),
          platform,
          dailyBudgetCents: 1000,
        },
      });
    }
    const id = await seedAlert(
      ctx.a.id,
      AdAlertKind.LOSING_MONEY,
      {
        roas: 0.5,
        spentCents: 1000,
        revenueCents: 500,
        currency: AdCurrency.USD,
      },
      { adCampaignId: campaignId }
    );

    const alert = (
      await ctx.repository.undeliveredAlerts(new Date(Date.now() - HOUR))
    ).find((row) => row.id === id);

    expect(alert?.organization.adsCurrency).toBe(AdCurrency.USD);
    expect(alert?.campaign).toEqual({
      name: 'Winter sale',
      createdByAi: false,
      creatorName: 'Admin',
      platforms: [AdPlatform.META, AdPlatform.GOOGLE_ADS],
      version: 1,
    });
  });

  it('an alert is delivered once', async () => {
    await link(ctx.a.admin, 'chat-a-admin');
    const id = await expiredAlert(ctx.a.id);

    await Promise.all([service.deliver(), service.deliver()]);
    await service.deliver();

    expect(sentTo('chat-a-admin')).toHaveLength(1);
    expect(inAppOf(ctx.a.id)).toHaveLength(1);
    expect(await deliveredAt(id)).not.toBeNull();
  });

  it('only admins with a link receive it', async () => {
    await link(ctx.a.admin, 'chat-a-admin');
    await link(ctx.a.user, 'chat-a-user');
    await link(ctx.a.disabledAdmin, 'chat-a-disabled');
    await link(ctx.b.admin, 'chat-b-admin');
    await expiredAlert(ctx.a.id);

    await service.deliver();

    const [sent] = sentTo('chat-a-admin');
    expect(sent.text).toBe(
      '<b>Meta needs to be connected again</b>\n\n' +
        `The access of Postiz to the Meta account <b>Main account</b> of ${
          (await ctx.prisma.organization.findUniqueOrThrow({
            where: { id: ctx.a.id },
            select: { name: true },
          }))!.name
        } expired. Postiz cannot read its spend or turn its campaigns off until it is connected again.`
    );
    expect(sent.parse_mode).toBe('HTML');
    expect(sent.reply_markup.inline_keyboard).toEqual([
      [{ text: 'Reconnect in Postiz', url: `${FRONTEND}/ads/connections` }],
    ]);
    expect(sentTo('chat-a-user')).toHaveLength(0);
    expect(sentTo('chat-a-disabled')).toHaveLength(0);
    expect(sentTo('chat-b-admin')).toHaveLength(0);
  });

  it('telegram failing still writes the notification', async () => {
    await link(ctx.a.admin, 'chat-a-admin');
    fetchMock.mockRejectedValue(new Error('Telegram is down'));
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const id = await expiredAlert(ctx.a.id);

    await expect(service.deliver()).resolves.toEqual(
      expect.objectContaining({ delivered: expect.any(Number) })
    );

    expect(inAppOf(ctx.a.id)).toHaveLength(1);
    expect(await deliveredAt(id)).not.toBeNull();
  });

  it('the notification is plain text with the first link', async () => {
    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsCurrency: AdCurrency.USD },
    });
    await seedAlert(ctx.a.id, AdAlertKind.LIMIT_REACHED, {
      limitCents: 50000,
      spentCents: 50000,
      campaigns: 2,
    });

    await service.deliver();

    const [[, title, text, sendEmail, digest, type]] = inAppOf(ctx.a.id);
    expect(title).toBe('Spending limit reached');
    expect(text).toMatch(
      /^Spending limit reached: Ads fixture .+\. https:\/\/app\.postiz\.test\/ads\/limits$/
    );
    expect([sendEmail, digest, type]).toEqual([false, false, 'info']);
  });

  // C4-5 (user decision 2026-12-08): notifications are org-wide and on the
  // public API, so the in-app text carries no money, ROAS, percent or limit
  it('the notification carries no amount, whatever the kind', async () => {
    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsCurrency: AdCurrency.USD },
    });
    const org = (
      await ctx.prisma.organization.findUniqueOrThrow({
        where: { id: ctx.a.id },
        select: { name: true },
      })
    ).name;
    const campaignId = await ctx.seedCampaign(ctx.a.id, {
      name: 'Summer sale',
    });
    // amounts, a percent or a ROAS, in any currency
    const amount = /[$%€£]|R\$|ROAS|\d[.,]\d/;

    // the text of the one alert of this kind, delivered now
    const inAppText = async (
      kind: AdAlertKind,
      data: Prisma.InputJsonValue,
      extra: Partial<Prisma.AdAlertUncheckedCreateInput> = {}
    ) => {
      inAppNotification.mockClear();
      await seedAlert(ctx.a.id, kind, data, extra);
      await service.deliver();
      const [[, title, text]] = inAppOf(ctx.a.id);
      expect(title).not.toMatch(amount);
      return text as string;
    };

    const losing = await inAppText(
      AdAlertKind.LOSING_MONEY,
      {
        roas: 0.62,
        spentCents: 12000,
        revenueCents: 7450,
        currency: AdCurrency.USD,
      },
      { adCampaignId: campaignId }
    );
    expect(losing).toBe(
      `Campaign losing money: Summer sale. ${FRONTEND}/ads/${campaignId}`
    );
    expect(losing).not.toMatch(amount);

    const warning = await inAppText(AdAlertKind.LIMIT_WARNING, {
      limitCents: 100000,
      spentCents: 82000,
      warnPercent: 80,
      dailyCents: 5000,
    });
    expect(warning).toBe(
      `Spending limit warning: ${org}. ${FRONTEND}/ads/limits`
    );
    expect(warning).not.toMatch(amount);

    const reached = await inAppText(AdAlertKind.LIMIT_REACHED, {
      limitCents: 100000,
      spentCents: 100000,
      campaigns: 3,
    });
    expect(reached).toBe(
      `Spending limit reached: ${org}. ${FRONTEND}/ads/limits`
    );
    expect(reached).not.toMatch(amount);

    const failed = await inAppText(
      AdAlertKind.TURN_OFF_FAILED,
      { platform: AdPlatform.META },
      { adCampaignId: campaignId }
    );
    expect(failed).toBe(
      `Summer sale is still on at Meta. ${FRONTEND}/ads/${campaignId}`
    );
    expect(failed).not.toMatch(amount);

    const expired = await inAppText(AdAlertKind.CONNECTION_EXPIRED, {
      platform: AdPlatform.META,
      accountName: 'Main account',
    });
    expect(expired).toBe(
      `Meta needs to be connected again: Main account. ${FRONTEND}/ads/connections`
    );
    expect(expired).not.toMatch(amount);
  });

  it('in-app proposal alerts carry no money', async () => {
    const campaignId = await ctx.seedCampaign(ctx.a.id, {
      name: 'Summer sale',
    });
    const amount = /[$%€£]|R\$|ROAS|\d[.,]\d|→/;
    const base = { proposalId: 'proposal-1', version: 2 };

    const texts: string[] = [];
    for (const [kind, data] of [
      [AdAlertKind.PROPOSAL_V1_OFF, { ...base, platforms: [AdPlatform.META] }],
      [
        AdAlertKind.PROPOSAL_READY,
        {
          ...base,
          summary: { kept: 2, rewritten: 1, replaced: 2, new: 0, removed: 0 },
          fromDailyCents: 5000,
          dailyCents: 4000,
          currency: AdCurrency.USD,
        },
      ],
      [
        AdAlertKind.PROPOSAL_FAILED,
        {
          ...base,
          state: 'STOPPED',
          step: 3,
          key: 'COPIES',
          platform: null,
          reason: 'ERROR',
          label: null,
          notOff: [],
        },
      ],
    ] as const) {
      inAppNotification.mockClear();
      await seedAlert(
        ctx.a.id,
        kind,
        data as unknown as Prisma.InputJsonValue,
        {
          adCampaignId: campaignId,
        }
      );
      await service.deliver();
      const [[, title, text]] = inAppOf(ctx.a.id);
      expect(title).not.toMatch(amount);
      expect(text).not.toMatch(amount);
      texts.push(text as string);
    }

    expect(texts).toEqual([
      `V1 is off: Summer sale. ${FRONTEND}/ads/${campaignId}/proposal`,
      `V2 proposal is ready: Summer sale. ${FRONTEND}/ads/${campaignId}/proposal`,
      `V2 proposal could not be finished: Summer sale. ${FRONTEND}/ads/${campaignId}/proposal`,
    ]);
  });

  it('a blocked chat is unlinked', async () => {
    await link(ctx.a.admin, 'chat-a-admin');
    await link(superAdmin, 'chat-a-super');
    fetchMock.mockImplementation((_url: string, init: { body: string }) =>
      JSON.parse(init.body).chat_id === 'chat-a-admin'
        ? Promise.resolve({ ok: false, status: 403, json: () => ({}) })
        : ok()
    );
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await expiredAlert(ctx.a.id);

    await service.deliver();

    expect(sentTo('chat-a-super')).toHaveLength(1);
    const links = await ctx.prisma.adTelegramLink.findMany({
      where: { userId: { in: [ctx.a.admin, superAdmin] } },
      select: { userId: true, chatId: true },
    });
    expect(links).toEqual(
      expect.arrayContaining([
        { userId: ctx.a.admin, chatId: null },
        { userId: superAdmin, chatId: 'chat-a-super' },
      ])
    );
  });

  it('alerts older than 24 hours are not sent', async () => {
    await link(ctx.a.admin, 'chat-a-admin');
    const id = await expiredAlert(ctx.a.id, {
      createdAt: new Date(Date.now() - 25 * HOUR),
    });

    await service.deliver();

    expect(sentTo('chat-a-admin')).toHaveLength(0);
    expect(inAppOf(ctx.a.id)).toHaveLength(0);
    // marked, so it is never read again
    expect(await deliveredAt(id)).not.toBeNull();
  });

  it('a chosen alert is not sent', async () => {
    await link(ctx.a.admin, 'chat-a-admin');
    const campaignId = await ctx.seedCampaign(ctx.a.id);
    await seedAlert(
      ctx.a.id,
      AdAlertKind.LOSING_MONEY,
      {
        roas: 0.5,
        spentCents: 1000,
        revenueCents: 500,
        currency: AdCurrency.USD,
      },
      {
        adCampaignId: campaignId,
        choice: 'KEEP',
        choiceById: ctx.a.admin,
        choiceAt: new Date(),
      }
    );

    await service.deliver();

    expect(sentTo('chat-a-admin')).toHaveLength(0);
    expect(inAppOf(ctx.a.id)).toHaveLength(0);
  });

  it('no bot, only the in-app notification', async () => {
    delete process.env.TELEGRAM_ADS_TOKEN;
    await link(ctx.a.admin, 'chat-a-admin');
    const id = await expiredAlert(ctx.a.id);

    await service.deliver();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(inAppOf(ctx.a.id)).toHaveLength(1);
    expect(await deliveredAt(id)).not.toBeNull();
  });

  it('names are escaped', async () => {
    await link(ctx.a.admin, 'chat-a-admin');
    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { name: 'A&B <Shop>' },
    });
    const campaignId = await ctx.seedCampaign(ctx.a.id, {
      name: '<b>Big</b> "sale"',
    });
    await seedAlert(
      ctx.a.id,
      AdAlertKind.TURN_OFF_FAILED,
      { platform: AdPlatform.META },
      { adCampaignId: campaignId }
    );

    await service.deliver();

    const [sent] = sentTo('chat-a-admin');
    expect(sent.text).toBe(
      '<b>&lt;b&gt;Big&lt;/b&gt; &quot;sale&quot; is still on at Meta</b>\n\n' +
        '<b>&lt;b&gt;Big&lt;/b&gt; &quot;sale&quot;</b> of A&amp;B &lt;Shop&gt; is off in Postiz, but Meta refused to turn it off, so it may still be spending there. Postiz tries again every hour.'
    );
    // the notification is plain text, so it shows the names as they are
    const [[, , text]] = inAppOf(ctx.a.id);
    expect(text).toBe(
      `<b>Big</b> "sale" is still on at Meta. ${FRONTEND}/ads/${campaignId}`
    );
  });
});
