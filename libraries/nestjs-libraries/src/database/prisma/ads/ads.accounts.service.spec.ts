import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  AdAccountStatus,
  AdAlertKind,
  AdCampaignStatus,
  AdCurrency,
  AdPlatform,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { AdsAccountsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.repository';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import {
  AdsAuthExpiredError,
  AdsRemoteAccount,
  AdsRemotePage,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

const ACCESS = 'access-token-secret';
const REFRESH = 'refresh-token-secret';

// Encrypts for real enough to tell it from the plain value
class FakeEncryption extends EncryptionService {
  async encrypt(value: string) {
    return value
      ? `enc:v1:test:${Buffer.from(value).toString('base64')}`
      : value;
  }
  async decrypt(value: string) {
    return value?.startsWith('enc:v1:test:')
      ? Buffer.from(value.slice(12), 'base64').toString('utf8')
      : value;
  }
}

describe('AdsAccountsService', () => {
  let ctx: AdsOrgs;
  let service: AdsAccountsService;
  let remote: AdsRemoteAccount[];
  let pages: AdsRemotePage[];
  let authenticate: ReturnType<typeof vi.fn>;
  const states: string[] = [];

  const good = (over: Partial<AdsRemoteAccount> = {}): AdsRemoteAccount => ({
    externalId: `act_${makeId(10)}`,
    name: 'Remote account',
    currency: 'USD',
    country: 'US',
    fundingOk: true,
    ...over,
  });

  const provider = {
    platform: AdPlatform.META,
    name: 'Meta',
    needsPage: false,
    utmSource: 'meta',
    variantTracked: true,
    available: () => true,
    authUrl: (state: string) => `https://platform.test/auth?state=${state}`,
    authenticate: (code: string) => authenticate(code),
    accounts: async () => ({ accounts: remote, pages }),
    sync: vi.fn(),
    insights: vi.fn().mockResolvedValue([]),
  };
  const manager = {
    get: () => provider,
    list: () => [
      provider,
      { ...provider, platform: AdPlatform.GOOGLE_ADS, available: () => false },
    ],
  } as unknown as AdsProviderManager;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    service = new AdsAccountsService(
      new AdsAccountsRepository(
        new PrismaRepository<'adAccount'>(ctx.prisma),
        new FakeEncryption()
      ),
      ctx.repository,
      manager,
      new FakeEncryption()
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    provider.needsPage = false;
    for (const state of states.splice(0)) {
      await ioRedis.del(`ads-auth:${state}`);
      await ioRedis.del(`ads-auth-token:${state}`);
    }
    await ctx.prisma.adDeployment.deleteMany({
      where: {
        adAccount: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
      },
    });
    await ctx.prisma.adAccount.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
    await ctx.prisma.adAlert.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  // sign in as `userId`: the url, then the platform sends the code back
  const signIn = async (userId: string, reconnectId?: string) => {
    authenticate = vi.fn(async () => ({
      accessToken: ACCESS,
      refreshToken: REFRESH,
      expiresAt: null,
      userName: 'Remote Person',
    }));
    const { url } = await service.authUrl(userId, 'meta', reconnectId);
    const state = new URL(url).searchParams.get('state')!;
    states.push(state);
    const choices = await service.callback(userId, 'meta', 'the-code', state);
    return { state, choices };
  };

  it('the auth url stores the state for 15 minutes', async () => {
    const set = vi.spyOn(ioRedis, 'set');
    const { url } = await service.authUrl(ctx.a.admin, 'meta');
    const state = new URL(url).searchParams.get('state')!;
    states.push(state);

    expect(set).toHaveBeenCalledWith(
      `ads-auth:${state}`,
      expect.any(String),
      'EX',
      15 * 60
    );
    expect(JSON.parse((await ioRedis.get(`ads-auth:${state}`))!)).toEqual({
      userId: ctx.a.admin,
      platform: AdPlatform.META,
      reconnectId: null,
    });
    await expect(service.authUrl(ctx.a.admin, 'tiktok')).rejects.toThrow(
      NotFoundException
    );
  });

  it('callback answers the accounts and the orgs and keeps the tokens encrypted', async () => {
    remote = [good(), good({ fundingOk: false }), good({ country: null })];
    pages = [{ id: 'p1', name: 'Page one' }];
    const set = vi.spyOn(ioRedis, 'set');

    const { state, choices } = await signIn(ctx.a.admin);

    expect(choices.userName).toBe('Remote Person');
    expect(choices.pages).toEqual(pages);
    expect(choices.needsPage).toBe(false);
    expect(choices.accounts.map((a) => [a.selectable, a.reason])).toEqual([
      [true, null],
      [false, 'NO_PAYMENT'],
      [false, 'NO_COUNTRY'],
    ]);
    expect(choices.organizations).toEqual([
      { id: ctx.a.id, name: expect.any(String), currency: AdCurrency.USD },
    ]);
    expect(JSON.stringify(choices)).not.toContain(ACCESS);
    expect(JSON.stringify(choices)).not.toContain(REFRESH);

    const stored = (await ioRedis.get(`ads-auth-token:${state}`))!;
    expect(stored.startsWith('enc:v1:')).toBe(true);
    expect(stored).not.toContain(ACCESS);
    expect(set).toHaveBeenCalledWith(
      `ads-auth-token:${state}`,
      stored,
      'EX',
      15 * 60
    );
    expect(await ioRedis.get(`ads-auth:${state}`)).toBeFalsy();
  });

  it('callback turns a provider refusal into a 400 and an unknown state into a 404', async () => {
    const { url } = await service.authUrl(ctx.a.admin, 'meta');
    const state = new URL(url).searchParams.get('state')!;
    states.push(state);
    authenticate = vi.fn(async () => {
      throw new AdsAuthExpiredError('bad code ' + ACCESS);
    });
    const refused = service.callback(ctx.a.admin, 'meta', 'bad', state);
    await expect(refused).rejects.toThrow(BadRequestException);
    await expect(refused).rejects.not.toThrow(ACCESS);

    await expect(
      service.callback(ctx.a.admin, 'meta', 'x', 'no-such-state')
    ).rejects.toThrow(NotFoundException);
    // somebody else's state
    const mine = await signIn(ctx.a.admin);
    await expect(
      service.callback(ctx.b.admin, 'meta', 'x', mine.state)
    ).rejects.toThrow(NotFoundException);
  });

  it('connect saves the account and never returns a token', async () => {
    const account = good({ externalId: 'act_1234567890123456' });
    remote = [account];
    pages = [{ id: 'p1', name: 'Page one' }];
    const { state } = await signIn(ctx.a.admin);

    const view = await service.connect(ctx.a.admin, {
      state,
      externalId: account.externalId,
      organizationId: ctx.a.id,
      pageId: 'p1',
    });

    expect(JSON.stringify(view)).not.toContain(ACCESS);
    expect(JSON.stringify(view)).not.toContain(REFRESH);
    expect(view).toMatchObject({
      platform: AdPlatform.META,
      externalId: 'act_1234 … 3456',
      name: 'Remote account',
      organization: { id: ctx.a.id },
      currency: AdCurrency.USD,
      country: 'US',
      pageName: 'Page one',
      connectedBy: { id: ctx.a.admin },
      status: AdAccountStatus.CONNECTED,
      expiredAt: null,
      campaigns: { running: 0, paused: 0 },
    });

    const row = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id: view.id },
    });
    expect(row.accessToken.startsWith('enc:v1:')).toBe(true);
    expect(row.pageId).toBe('p1');
    expect(await service.forSync(view.id)).toEqual({
      externalId: account.externalId,
      accessToken: ACCESS,
      refreshToken: REFRESH,
      country: 'US',
      pageId: 'p1',
    });
    expect(await ioRedis.get(`ads-auth-token:${state}`)).toBeFalsy();
    await expect(
      service.connect(ctx.a.admin, {
        state,
        externalId: account.externalId,
        organizationId: ctx.a.id,
        pageId: 'p1',
      })
    ).rejects.toThrow(NotFoundException);
  });

  it('connect refuses an account without payment, in another currency, or a second account of that platform', async () => {
    const noPayment = good({ fundingOk: false });
    const brl = good({ currency: 'BRL' });
    const fine = good();
    const noCountry = good({ country: null });
    remote = [noPayment, brl, fine, noCountry];
    pages = [];
    const { state } = await signIn(ctx.a.admin);
    const body = (externalId: string) => ({
      state,
      externalId,
      organizationId: ctx.a.id,
    });

    await expect(
      service.connect(ctx.a.admin, body(noPayment.externalId))
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.connect(ctx.a.admin, body(brl.externalId))
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.connect(ctx.a.admin, body(noCountry.externalId))
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.connect(ctx.a.admin, body('act_not_there'))
    ).rejects.toThrow(NotFoundException);

    await service.connect(ctx.a.admin, body(fine.externalId));
    const again = await signIn(ctx.a.admin);
    await expect(
      service.connect(ctx.a.admin, {
        ...body(fine.externalId),
        state: again.state,
      })
    ).rejects.toThrow(ConflictException);
  });

  it('connect requires a page when the provider needs one', async () => {
    provider.needsPage = true;
    const account = good();
    remote = [account];
    pages = [{ id: 'p1', name: 'Page one' }];
    const { state } = await signIn(ctx.a.admin);

    for (const pageId of [undefined, 'other']) {
      await expect(
        service.connect(ctx.a.admin, {
          state,
          externalId: account.externalId,
          organizationId: ctx.a.id,
          pageId,
        })
      ).rejects.toThrow(BadRequestException);
    }

    const view = await service.connect(ctx.a.admin, {
      state,
      externalId: account.externalId,
      organizationId: ctx.a.id,
      pageId: 'p1',
    });
    expect(view.pageName).toBe('Page one');
  });

  it('callback refuses a provider that needs a Page when there is none', async () => {
    provider.needsPage = true;
    remote = [good()];
    pages = [];
    const set = vi.spyOn(ioRedis, 'set');

    const signedIn = signIn(ctx.a.admin);
    await expect(signedIn).rejects.toThrow(BadRequestException);
    await expect(signedIn).rejects.toThrow(
      'Meta needs a Page to run ads. Create a Page, then connect again.'
    );
    // no tokens wait for a choice, and the state cannot be used again
    const state = states[states.length - 1];
    expect(
      set.mock.calls.some(([key]) => key === `ads-auth-token:${state}`)
    ).toBe(false);
    expect(await ioRedis.get(`ads-auth:${state}`)).toBeFalsy();
  });

  it('a provider that needs no page connects without one', async () => {
    const account = good();
    remote = [account];
    pages = [];
    const { state, choices } = await signIn(ctx.a.admin);
    expect(choices.needsPage).toBe(false);

    const view = await service.connect(ctx.a.admin, {
      state,
      externalId: account.externalId,
      organizationId: ctx.a.id,
    });
    expect(view.pageName).toBeNull();
  });

  it('reconnect updates the same account and clears expired', async () => {
    const externalId = 'act_reconnect_0001';
    const id = await ctx.seedAccount(ctx.a.id, AdPlatform.META, {
      externalId,
      status: 'EXPIRED',
    });
    await ctx.prisma.adAccount.update({
      where: { id },
      data: { expiredAt: new Date() },
    });
    remote = [good({ externalId, name: 'Renamed' })];
    pages = [{ id: 'p9', name: 'Page nine' }];

    const { state, choices } = await signIn(ctx.a.admin, id);
    expect(choices.reconnectId).toBe(id);
    const view = await service.connect(ctx.a.admin, {
      state,
      externalId,
      organizationId: ctx.a.id,
      pageId: 'p9',
    });

    expect(view.id).toBe(id);
    expect(view.status).toBe(AdAccountStatus.CONNECTED);
    expect(view.expiredAt).toBeNull();
    expect(view.name).toBe('Renamed');
    expect((await service.forSync(id))!.accessToken).toBe(ACCESS);
    expect(
      await ctx.prisma.adAccount.count({ where: { organizationId: ctx.a.id } })
    ).toBe(1);

    // another account than the one being reconnected is still a second account
    remote = [good()];
    const other = await signIn(ctx.a.admin, id);
    await expect(
      service.connect(ctx.a.admin, {
        state: other.state,
        externalId: remote[0].externalId,
        organizationId: ctx.a.id,
        pageId: 'p9',
      })
    ).rejects.toThrow(ConflictException);
  });

  it('a non-admin gets 404 on every route', async () => {
    const id = await ctx.seedAccount(ctx.a.id, AdPlatform.META);
    for (const userId of [ctx.a.user, ctx.a.disabledAdmin]) {
      await expect(service.list(userId)).rejects.toThrow(NotFoundException);
      await expect(service.platforms(userId)).rejects.toThrow(
        NotFoundException
      );
      await expect(service.authUrl(userId, 'meta')).rejects.toThrow(
        NotFoundException
      );
      await expect(service.callback(userId, 'meta', 'c', 's')).rejects.toThrow(
        NotFoundException
      );
      await expect(
        service.connect(userId, {
          state: 's',
          externalId: 'e',
          organizationId: ctx.a.id,
        })
      ).rejects.toThrow(NotFoundException);
      await expect(service.disconnect(userId, id)).rejects.toThrow(
        NotFoundException
      );
    }
    // an admin of another org cannot reach it either
    await expect(service.disconnect(ctx.b.admin, id)).rejects.toThrow(
      NotFoundException
    );
    // nor reconnect it, nor connect into an org they do not admin
    await expect(service.authUrl(ctx.b.admin, 'meta', id)).rejects.toThrow(
      NotFoundException
    );
    remote = [good()];
    pages = [];
    const { state } = await signIn(ctx.b.admin);
    await expect(
      service.connect(ctx.b.admin, {
        state,
        externalId: remote[0].externalId,
        organizationId: ctx.a.id,
      })
    ).rejects.toThrow(NotFoundException);
  });

  it('list masks the external id and counts running/paused', async () => {
    const id = await ctx.seedAccount(ctx.a.id, AdPlatform.META, {
      externalId: 'act_9876543210123456',
    });
    await ctx.seedAccount(ctx.a.id, AdPlatform.GOOGLE_ADS, {
      deletedAt: new Date(),
    });
    await ctx.seedAccount(ctx.b.id, AdPlatform.META);
    const statuses = [
      AdCampaignStatus.APPROVED,
      AdCampaignStatus.ACTIVE,
      AdCampaignStatus.PAUSED,
      AdCampaignStatus.ENDED,
    ];
    for (const status of statuses) {
      const adCampaignId = await ctx.seedCampaign(ctx.a.id, { status });
      await ctx.prisma.adDeployment.create({
        data: {
          adCampaignId,
          adAccountId: id,
          platform: AdPlatform.META,
          dailyBudgetCents: 500,
        },
      });
    }

    const list = await service.list(ctx.a.admin);

    expect(list).toHaveLength(1);
    expect(list[0].externalId).toBe('act_9876 … 3456');
    expect(list[0].campaigns).toEqual({ running: 2, paused: 1 });
    expect(JSON.stringify(list)).not.toContain('enc-');
    expect(await service.platforms(ctx.a.admin)).toEqual([
      { platform: AdPlatform.META, available: true },
      { platform: AdPlatform.GOOGLE_ADS, available: false },
    ]);
  });

  it('disconnect removes the account, wipes its tokens and answers the list', async () => {
    const id = await ctx.seedAccount(ctx.a.id, AdPlatform.META);
    const keep = await ctx.seedAccount(ctx.a.id, AdPlatform.GOOGLE_ADS);

    const list = await service.disconnect(ctx.a.admin, id);

    expect(list.map((a) => a.id)).toEqual([keep]);
    const row = await ctx.prisma.adAccount.findUniqueOrThrow({ where: { id } });
    expect(row.deletedAt).not.toBeNull();
    expect(row.accessToken).toBe('');
    expect(row.refreshToken).toBe('');
  });

  it('markExpired turns a connected account expired', async () => {
    const id = await ctx.seedAccount(ctx.a.id, AdPlatform.META);
    await service.markExpired(id);
    const row = await ctx.prisma.adAccount.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe(AdAccountStatus.EXPIRED);
    expect(row.expiredAt).not.toBeNull();
  });

  it('forOrganization answers null for a member who is not an admin', async () => {
    await ctx.seedAccount(ctx.a.id, AdPlatform.META);

    expect(await service.forOrganization(ctx.a.user, ctx.a.id)).toBeNull();
    expect(
      await service.forOrganization(ctx.a.disabledAdmin, ctx.a.id)
    ).toBeNull();
    expect(await service.forOrganization(ctx.a.admin, ctx.b.id)).toBeNull();
  });

  it('forOrganization answers only the accounts of the asked organization', async () => {
    await ctx.prisma.userOrganization.create({
      data: {
        userId: ctx.a.admin,
        organizationId: ctx.b.id,
        role: 'ADMIN',
      },
    });
    await ctx.seedAccount(ctx.a.id, AdPlatform.META, { name: 'Account A' });
    await ctx.seedAccount(ctx.b.id, AdPlatform.GOOGLE_ADS, {
      name: 'Account B',
    });

    const view = await service.forOrganization(ctx.a.admin, ctx.a.id);

    expect(view).toEqual({
      accounts: [
        {
          platform: AdPlatform.META,
          name: 'Account A',
          status: 'CONNECTED',
          currency: expect.any(String),
        },
      ],
      spendingLimitSet: false,
    });
  });

  it('forOrganization tells whether the organization has a spending limit', async () => {
    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsMonthlyLimitCents: 50000 },
    });

    try {
      expect(
        (await service.forOrganization(ctx.a.admin, ctx.a.id))?.spendingLimitSet
      ).toBe(true);
    } finally {
      await ctx.prisma.organization.update({
        where: { id: ctx.a.id },
        data: { adsMonthlyLimitCents: null },
      });
    }
  });

  // C4-8: only the CONNECTED -> EXPIRED change raises it
  it('an expired account raises one alert', async () => {
    const id = await ctx.seedAccount(ctx.a.id, AdPlatform.META, {
      name: 'Gamelo Ads',
    });

    expect(await service.markExpired(id)).toEqual({ count: 1 });
    expect(await service.markExpired(id)).toEqual({ count: 0 });

    const { expiredAt } = await ctx.prisma.adAccount.findUniqueOrThrow({
      where: { id },
      select: { expiredAt: true },
    });
    expect(
      await ctx.prisma.adAlert.findMany({
        where: { organizationId: ctx.a.id },
        select: { kind: true, adCampaignId: true, key: true, data: true },
      })
    ).toEqual([
      {
        kind: AdAlertKind.CONNECTION_EXPIRED,
        adCampaignId: null,
        key: `connection-expired:${id}:${expiredAt!.toISOString()}`,
        data: { platform: AdPlatform.META, accountName: 'Gamelo Ads' },
      },
    ]);
  });

  it('an alert that cannot be written never fails markExpired', async () => {
    const id = await ctx.seedAccount(ctx.a.id, AdPlatform.META);
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    vi.spyOn(ctx.repository, 'saveAlert').mockRejectedValue(
      new Error('database is down')
    );

    expect(await service.markExpired(id)).toEqual({ count: 1 });
    expect(error).toHaveBeenCalled();
    expect(
      (
        await ctx.prisma.adAccount.findUniqueOrThrow({
          where: { id },
          select: { status: true },
        })
      ).status
    ).toBe(AdAccountStatus.EXPIRED);
  });
});
