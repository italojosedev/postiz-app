import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AdAlertKind, AdCampaignStatus, AdPlatform } from '@prisma/client';
import { AdsAccountsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.repository';
import type { AdAccountRow } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.repository';
import { AdsRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import {
  AdsAuth,
  AdsAuthExpiredError,
  AdsRemoteAccount,
  AdsRemotePage,
  AdsSyncError,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { AdAccountConnectDto } from '@gitroom/nestjs-libraries/dtos/ads/ad.account.dto';

const STATE_SECONDS = 15 * 60;

// What the redirect uri of each platform calls it
const PLATFORM_SLUGS: Record<string, AdPlatform> = {
  meta: AdPlatform.META,
  'google-ads': AdPlatform.GOOGLE_ADS,
};

const RUNNING: AdCampaignStatus[] = [
  AdCampaignStatus.APPROVED,
  AdCampaignStatus.ACTIVE,
];

export type AdAccountChoice = AdsRemoteAccount & {
  selectable: boolean;
  reason: 'NO_PAYMENT' | 'CURRENCY' | 'NO_COUNTRY' | null;
};

export type AdAccountChoices = {
  userName: string;
  reconnectId: string | null;
  accounts: AdAccountChoice[];
  pages: AdsRemotePage[];
  needsPage: boolean;
  organizations: { id: string; name: string; currency: string }[];
};

export type AdAccountView = {
  id: string;
  platform: AdPlatform;
  externalId: string;
  name: string;
  organization: { id: string; name: string };
  currency: string;
  country: string;
  pageName: string | null;
  // null once the person who connected it is gone
  connectedBy: { id: string; name: string | null } | null;
  connectedAt: Date;
  status: string;
  expiredAt: Date | null;
  campaigns: { running: number; paused: number };
};

// What waits in Redis between the callback and the person picking an account
type PendingAuth = {
  userId: string;
  platform: AdPlatform;
  reconnectId: string | null;
  auth: Omit<AdsAuth, 'expiresAt'> & { expiresAt: string | null };
};

const maskExternalId = (externalId: string) =>
  externalId.length > 12
    ? `${externalId.slice(0, 8)} … ${externalId.slice(-4)}`
    : externalId;

const toView = (row: AdAccountRow): AdAccountView => {
  const { deployments, ...account } = row;
  const statuses = deployments.map((d) => d.adCampaign.status);

  return {
    ...account,
    externalId: maskExternalId(account.externalId),
    campaigns: {
      running: statuses.filter((s) => RUNNING.includes(s)).length,
      paused: statuses.filter((s) => s === AdCampaignStatus.PAUSED).length,
    },
  };
};

@Injectable()
export class AdsAccountsService {
  private readonly _logger = new Logger(AdsAccountsService.name);

  constructor(
    private _adsAccountsRepository: AdsAccountsRepository,
    private _adsRepository: AdsRepository,
    private _adsProviderManager: AdsProviderManager,
    private _encryptionService: EncryptionService
  ) {}

  // Only the admins of an organization reach its ad accounts
  private async _orgs(userId: string) {
    const orgs = await this._adsRepository.adminOrgs(userId);
    if (!orgs.length) {
      throw new NotFoundException();
    }

    return orgs;
  }

  private _platform(slug: string) {
    const platform = PLATFORM_SLUGS[slug];
    if (!platform) {
      throw new NotFoundException();
    }

    return platform;
  }

  // A refusal of the platform is the person's to fix, never a server error
  private async _remote<T>(call: () => Promise<T>) {
    try {
      return await call();
    } catch (err) {
      if (err instanceof AdsAuthExpiredError || err instanceof AdsSyncError) {
        throw new BadRequestException(
          'The platform did not accept the sign in, try again.'
        );
      }
      throw err;
    }
  }

  private async _pending(userId: string, state: string) {
    const stored = await ioRedis.get(`ads-auth-token:${state}`);
    if (!stored) {
      throw new NotFoundException();
    }

    const pending: PendingAuth = JSON.parse(
      await this._encryptionService.decrypt(stored)
    );
    if (pending.userId !== userId) {
      throw new NotFoundException();
    }

    return pending;
  }

  async platforms(userId: string) {
    await this._orgs(userId);

    return this._adsProviderManager.list().map((provider) => ({
      platform: provider.platform,
      available: provider.available(),
    }));
  }

  // The accounts of one organization the user administers and whether it has
  // a monthly spending limit, null for anyone else: it never throws, the setup
  // status of a member who is not an admin
  async forOrganization(userId: string, organizationId: string) {
    const org = (await this._adsRepository.adminOrgs(userId)).find(
      ({ id }) => id === organizationId
    );
    if (!org) {
      return null;
    }

    const rows = await this._adsAccountsRepository.list([organizationId]);

    return {
      accounts: rows.map(({ platform, name, status, currency }) => ({
        platform,
        name,
        status: status as 'CONNECTED' | 'EXPIRED',
        currency,
      })),
      spendingLimitSet: org.adsMonthlyLimitCents != null,
    };
  }

  async list(userId: string) {
    const orgs = await this._orgs(userId);
    const rows = await this._adsAccountsRepository.list(orgs.map((o) => o.id));

    return rows.map(toView);
  }

  async authUrl(userId: string, slug: string, reconnectId?: string) {
    const orgs = await this._orgs(userId);
    const platform = this._platform(slug);
    if (
      reconnectId &&
      !(await this._adsAccountsRepository.get(
        reconnectId,
        orgs.map((o) => o.id)
      ))
    ) {
      throw new NotFoundException();
    }

    const state = makeId(32);
    await ioRedis.set(
      `ads-auth:${state}`,
      JSON.stringify({ userId, platform, reconnectId: reconnectId ?? null }),
      'EX',
      STATE_SECONDS
    );

    return { url: this._adsProviderManager.get(platform).authUrl(state) };
  }

  async callback(
    userId: string,
    slug: string,
    code: string,
    state: string
  ): Promise<AdAccountChoices> {
    const orgs = await this._orgs(userId);
    const platform = this._platform(slug);
    const stored = await ioRedis.get(`ads-auth:${state}`);
    const waiting: {
      userId: string;
      platform: AdPlatform;
      reconnectId: string | null;
    } | null = stored ? JSON.parse(stored) : null;
    if (
      !waiting ||
      waiting.userId !== userId ||
      waiting.platform !== platform
    ) {
      throw new NotFoundException();
    }

    // a code can be used once
    await ioRedis.del(`ads-auth:${state}`);
    const provider = this._adsProviderManager.get(platform);
    const { auth, remote } = await this._remote(async () => {
      const auth = await provider.authenticate(code);
      return { auth, remote: await provider.accounts(auth) };
    });
    if (provider.needsPage && !remote.pages.length) {
      throw new BadRequestException(
        `${provider.name} needs a Page to run ads. Create a Page, then connect again.`
      );
    }

    const pending: PendingAuth = {
      userId,
      platform,
      reconnectId: waiting.reconnectId,
      auth: { ...auth, expiresAt: auth.expiresAt?.toISOString() ?? null },
    };
    await ioRedis.set(
      `ads-auth-token:${state}`,
      await this._encryptionService.encrypt(JSON.stringify(pending)),
      'EX',
      STATE_SECONDS
    );

    return {
      userName: auth.userName,
      reconnectId: waiting.reconnectId,
      accounts: remote.accounts.map((account) => ({
        ...account,
        selectable: account.fundingOk !== false && !!account.country,
        reason:
          account.fundingOk === false
            ? 'NO_PAYMENT'
            : !account.country
            ? 'NO_COUNTRY'
            : null,
      })),
      pages: remote.pages,
      needsPage: provider.needsPage,
      organizations: orgs.map((org) => ({
        id: org.id,
        name: org.name,
        currency: org.adsCurrency,
      })),
    };
  }

  async connect(userId: string, body: AdAccountConnectDto) {
    const orgs = await this._orgs(userId);
    const org = orgs.find((o) => o.id === body.organizationId);
    if (!org) {
      throw new NotFoundException();
    }

    const pending = await this._pending(userId, body.state);
    const auth: AdsAuth = {
      ...pending.auth,
      expiresAt: pending.auth.expiresAt
        ? new Date(pending.auth.expiresAt)
        : null,
    };
    const provider = this._adsProviderManager.get(pending.platform);
    const { accounts, pages } = await this._remote(() =>
      provider.accounts(auth)
    );
    const account = accounts.find((a) => a.externalId === body.externalId);
    if (!account) {
      throw new NotFoundException();
    }

    if (account.fundingOk === false) {
      throw new BadRequestException('This ad account has no payment method.');
    }
    if (!account.country) {
      throw new BadRequestException('This ad account has no country.');
    }
    if (account.currency !== org.adsCurrency) {
      throw new BadRequestException(
        `This ad account uses ${account.currency}, this organization uses ${org.adsCurrency}.`
      );
    }

    const page = pages.find((p) => p.id === body.pageId);
    if (provider.needsPage && !page) {
      throw new BadRequestException('Choose one of your pages.');
    }

    const inUse = await this._adsAccountsRepository.inUse(
      org.id,
      pending.platform
    );
    const reconnecting =
      !!inUse &&
      inUse.id === pending.reconnectId &&
      inUse.externalId === account.externalId;
    if (inUse && !reconnecting) {
      throw new ConflictException(
        'This organization already has an ad account on this platform.'
      );
    }

    const data = {
      name: account.name,
      currency: org.adsCurrency,
      country: account.country,
      pageId: page?.id ?? null,
      pageName: page?.name ?? null,
      fundingOk: account.fundingOk,
      userName: auth.userName,
      accessToken: auth.accessToken,
      refreshToken: auth.refreshToken,
      tokenExpiresAt: auth.expiresAt,
    };
    const id = inUse
      ? await this._adsAccountsRepository.renew(inUse.id, data)
      : await this._adsAccountsRepository.create({
          ...data,
          organizationId: org.id,
          platform: pending.platform,
          externalId: account.externalId,
          connectedById: userId,
        });

    await ioRedis.del(`ads-auth-token:${body.state}`);

    return toView((await this._adsAccountsRepository.get(id, [org.id]))!);
  }

  // An account of an organization this user administers, 404 otherwise
  async owned(userId: string, id: string) {
    const orgs = await this._orgs(userId);
    const account = await this._adsAccountsRepository.get(
      id,
      orgs.map((o) => o.id)
    );
    if (!account) {
      throw new NotFoundException();
    }

    return toView(account);
  }

  // AdsSyncService.disconnect retires it and turns the campaigns on it off
  // first
  async disconnect(userId: string, id: string) {
    const orgs = await this._orgs(userId);
    const ids = orgs.map((o) => o.id);
    if (!(await this._adsAccountsRepository.disconnect(id, ids))) {
      throw new NotFoundException();
    }

    return (await this._adsAccountsRepository.list(ids)).map(toView);
  }

  // Gone for the syncs that start from now on, tokens kept
  retire(accountId: string) {
    return this._adsAccountsRepository.retire(accountId);
  }

  restore(accountId: string) {
    return this._adsAccountsRepository.restore(accountId);
  }

  // C4-8: only the change from CONNECTED raises the alert, once
  async markExpired(accountId: string) {
    const result = await this._adsAccountsRepository.markExpired(accountId);
    if (result.count > 0) {
      await this._expiredAlert(accountId);
    }

    return result;
  }

  // Called from the sync and the pull: an alert that cannot be written is
  // logged, the account stays expired
  private async _expiredAlert(accountId: string) {
    try {
      const account = await this._adsAccountsRepository.expired(accountId);
      if (!account?.expiredAt) {
        return;
      }

      await this._adsRepository.saveAlert({
        organizationId: account.organizationId,
        kind: AdAlertKind.CONNECTION_EXPIRED,
        key: `connection-expired:${accountId}:${account.expiredAt.toISOString()}`,
        data: { platform: account.platform, accountName: account.name },
      });
    } catch (err) {
      this._logger.error(
        `The expired connection alert of ad account ${accountId} was not written: ${err}`
      );
    }
  }

  // Decrypted, only for the code that talks to the platform
  async forSync(accountId: string) {
    const account = await this._adsAccountsRepository.forSync(accountId);
    if (!account) {
      throw new NotFoundException();
    }

    return account;
  }

  // Decrypted, only for the pause of a disconnect, once the account is retired
  async forDisconnect(accountId: string) {
    const account = await this._adsAccountsRepository.forDisconnect(accountId);
    if (!account) {
      throw new NotFoundException();
    }

    return account;
  }
}
