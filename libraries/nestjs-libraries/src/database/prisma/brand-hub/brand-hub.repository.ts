import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { BrandFileSlot, Prisma } from '@prisma/client';
import { BrandSnapshot } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.snapshot';

const saverSelect = { select: { name: true, lastName: true } };

@Injectable()
export class BrandHubRepository {
  constructor(
    private _brandDna: PrismaRepository<'brandDna'>,
    private _brandFile: PrismaRepository<'brandFile'>,
    private _organization: PrismaRepository<'organization'>,
    private _userOrganization: PrismaRepository<'userOrganization'>,
    private _transaction: PrismaTransaction
  ) {}

  // The only way to write the Brand DNA of an organization: the row is created on
  // the first save, and the revision bump takes its row lock, so concurrent writes
  // of the same organization run one after the other. Two first saves can still
  // race on the insert, the loser gets P2002 and its rolled back transaction is
  // retried once, when the row exists
  async withOrgWriteLock<T>(
    organizationId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>
  ): Promise<T> {
    try {
      return await this.runWriteLock(organizationId, fn);
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return this.runWriteLock(organizationId, fn);
      }
      throw err;
    }
  }

  private runWriteLock<T>(
    organizationId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>
  ) {
    return this._transaction.model.$transaction(async (tx) => {
      await tx.brandDna.upsert({
        where: { organizationId },
        create: { organizationId },
        update: {},
        select: { id: true },
      });

      await tx.brandDna.update({
        where: { organizationId },
        data: { revision: { increment: 1 } },
        select: { id: true },
      });

      return fn(tx);
    });
  }

  // The only builder of a BrandSnapshot. Pass tx inside withOrgWriteLock to read
  // what the locked transaction sees
  async loadSnapshot(
    organizationId: string,
    tx?: Prisma.TransactionClient
  ): Promise<BrandSnapshot> {
    const organization = await (
      tx || this._organization.model
    ).organization.findUnique({
      where: { id: organizationId },
      select: { name: true },
    });

    const brandDna = await (tx || this._brandDna.model).brandDna.findUnique({
      where: { organizationId },
      select: { brandVoiceMd: true, positioningMd: true },
    });

    return {
      organizationName: organization?.name ?? '',
      brandVoiceMd: brandDna?.brandVoiceMd ?? null,
      positioningMd: brandDna?.positioningMd ?? null,
    };
  }

  getBrandDna(organizationId: string) {
    return this._brandDna.model.brandDna.findUnique({
      where: { organizationId },
      select: {
        brandVoiceMd: true,
        brandVoiceUpdatedAt: true,
        brandVoiceUpdatedBy: saverSelect,
        positioningMd: true,
        positioningUpdatedAt: true,
        positioningUpdatedBy: saverSelect,
      },
    });
  }

  saveBrandVoice(
    organizationId: string,
    userId: string,
    markdown: string | null,
    tx: Prisma.TransactionClient
  ) {
    return tx.brandDna.update({
      where: { organizationId },
      data: {
        brandVoiceMd: markdown,
        brandVoiceUpdatedAt: new Date(),
        brandVoiceUpdatedById: userId,
      },
      select: { id: true },
    });
  }

  savePositioning(
    organizationId: string,
    userId: string,
    markdown: string | null,
    tx: Prisma.TransactionClient
  ) {
    return tx.brandDna.update({
      where: { organizationId },
      data: {
        positioningMd: markdown,
        positioningUpdatedAt: new Date(),
        positioningUpdatedById: userId,
      },
      select: { id: true },
    });
  }

  // The only method without an organizationId: the token is the credential of
  // the public file route, and a deleted Organization serves nothing
  findFileByToken(token: string) {
    return this._brandFile.model.brandFile.findFirst({
      where: { svgToken: token, organization: { deletedAt: null } },
      select: { svgContent: true, contentType: true },
    });
  }

  createSvgFile(
    organizationId: string,
    file: {
      slot: BrandFileSlot;
      name: string;
      svgToken: string;
      svgContent: string;
    },
    tx: Prisma.TransactionClient
  ) {
    return tx.brandFile.create({
      data: {
        organizationId,
        slot: file.slot,
        name: file.name,
        contentType: 'image/svg+xml',
        svgToken: file.svgToken,
        svgContent: file.svgContent,
      },
      select: { id: true, svgToken: true },
    });
  }

  getMembership(organizationId: string, userId: string) {
    return this._userOrganization.model.userOrganization.findUnique({
      where: { userId_organizationId: { userId, organizationId } },
      select: { role: true, disabled: true },
    });
  }
}
