import { Injectable } from '@nestjs/common';
import {
  AdAccountStatus,
  AdCurrency,
  AdPlatform,
  Prisma,
} from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  EncryptionService,
  adAccountEncryptedFields,
} from '@gitroom/nestjs-libraries/services/encryption.service';

// Never the tokens: they only leave through forSync
const viewSelect = {
  id: true,
  platform: true,
  externalId: true,
  name: true,
  currency: true,
  country: true,
  pageName: true,
  status: true,
  expiredAt: true,
  connectedAt: true,
  organization: { select: { id: true, name: true } },
  connectedBy: { select: { id: true, name: true } },
  deployments: { select: { adCampaign: { select: { status: true } } } },
} satisfies Prisma.AdAccountSelect;

export type AdAccountRow = Prisma.AdAccountGetPayload<{
  select: typeof viewSelect;
}>;

export type AdAccountNew = {
  organizationId: string;
  platform: AdPlatform;
  externalId: string;
  name: string;
  currency: AdCurrency;
  country: string;
  pageId: string | null;
  pageName: string | null;
  fundingOk: boolean | null;
  userName: string;
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: Date | null;
  connectedById: string;
};

export type AdAccountRenew = Omit<
  AdAccountNew,
  'organizationId' | 'platform' | 'externalId' | 'connectedById'
>;

// The tokens are encrypted when they are written and decrypted when they are
// read, so everything above this repository only sees the plain tokens
@Injectable()
export class AdsAccountsRepository {
  constructor(
    private _account: PrismaRepository<'adAccount'>,
    private _encryptionService: EncryptionService
  ) {}

  list(orgIds: string[]) {
    return this._account.model.adAccount.findMany({
      where: { organizationId: { in: orgIds }, deletedAt: null },
      orderBy: { connectedAt: 'desc' },
      select: viewSelect,
    });
  }

  get(id: string, orgIds: string[]) {
    return this._account.model.adAccount.findFirst({
      where: { id, organizationId: { in: orgIds }, deletedAt: null },
      select: viewSelect,
    });
  }

  // The account of this organization on this platform that is still in use
  inUse(organizationId: string, platform: AdPlatform) {
    return this._account.model.adAccount.findFirst({
      where: {
        organizationId,
        platform,
        deletedAt: null,
        status: { in: [AdAccountStatus.CONNECTED, AdAccountStatus.EXPIRED] },
      },
      select: { id: true, externalId: true },
    });
  }

  async forSync(id: string) {
    const account = await this._account.model.adAccount.findFirst({
      where: { id, deletedAt: null },
      select: {
        externalId: true,
        accessToken: true,
        refreshToken: true,
        country: true,
        pageId: true,
      },
    });

    return account
      ? this._encryptionService.decryptFields(account, adAccountEncryptedFields)
      : null;
  }

  async create(data: AdAccountNew) {
    const { id } = await this._account.model.adAccount.create({
      data: await this._encryptionService.encryptFields(
        data,
        adAccountEncryptedFields
      ),
      select: { id: true },
    });

    return id;
  }

  async renew(id: string, data: AdAccountRenew) {
    await this._account.model.adAccount.update({
      where: { id },
      data: {
        ...(await this._encryptionService.encryptFields(
          data,
          adAccountEncryptedFields
        )),
        status: AdAccountStatus.CONNECTED,
        expiredAt: null,
      },
      select: { id: true },
    });

    return id;
  }

  markExpired(id: string) {
    return this._account.model.adAccount.updateMany({
      where: { id, status: AdAccountStatus.CONNECTED },
      data: { status: AdAccountStatus.EXPIRED, expiredAt: new Date() },
    });
  }

  // The tokens are wiped: a disconnected account keeps nothing that can act
  disconnect(id: string) {
    return this._account.model.adAccount.updateMany({
      where: { id, deletedAt: null },
      data: { deletedAt: new Date(), accessToken: '', refreshToken: '' },
    });
  }
}
