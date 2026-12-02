import { HttpException, Injectable } from '@nestjs/common';
import { BrandFileSlot, Prisma, Role } from '@prisma/client';
import { randomBytes } from 'crypto';
import { BrandHubRepository } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.repository';
import {
  BrandContextService,
  EXPORT_CAP,
  exportBodySize,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import { BrandSnapshot } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.snapshot';

type Saver = { name: string | null; lastName: string | null } | null;

@Injectable()
export class BrandHubService {
  constructor(
    private _brandHubRepository: BrandHubRepository,
    private _brandContextService: BrandContextService
  ) {}

  private async canEdit(organizationId: string, userId: string) {
    const membership = await this._brandHubRepository.getMembership(
      organizationId,
      userId
    );

    return (
      !!membership &&
      !membership.disabled &&
      (membership.role === Role.ADMIN || membership.role === Role.SUPERADMIN)
    );
  }

  // The only check of who can change the Brand Hub of an organization
  async assertCanEdit(organizationId: string, userId: string) {
    if (!(await this.canEdit(organizationId, userId))) {
      throw new HttpException('Forbidden', 403);
    }
  }

  async getPermissions(organizationId: string, userId: string) {
    const canEdit = await this.canEdit(organizationId, userId);
    return { canEdit, canManageEditors: canEdit };
  }

  private displayName(saver: Saver) {
    if (!saver) {
      return null;
    }

    return `${saver.name || ''} ${saver.lastName || ''}`.trim() || null;
  }

  // A blank document is stored as null, the same as a part that was never saved
  private partValue(markdown: string) {
    return markdown.trim() === '' ? null : markdown;
  }

  // Runs inside withOrgWriteLock, before the write. A change is refused only when
  // it makes the export bigger and over the cap, so shrinking always succeeds
  private async assertWithinCap(
    organizationId: string,
    change: Partial<BrandSnapshot>,
    tx: Prisma.TransactionClient
  ) {
    const snapshot = await this._brandHubRepository.loadSnapshot(
      organizationId,
      tx
    );
    const now = new Date();
    const current = exportBodySize(
      this._brandContextService.render(snapshot, now)
    );
    const next = exportBodySize(
      this._brandContextService.render({ ...snapshot, ...change }, now)
    );

    if (next > EXPORT_CAP && next > current) {
      throw new HttpException(
        `The context export would have ${next.toLocaleString(
          'en-US'
        )} characters. The limit is ${EXPORT_CAP.toLocaleString('en-US')}.`,
        400
      );
    }
  }

  async getBrandDna(organizationId: string) {
    const brandDna = await this._brandHubRepository.getBrandDna(organizationId);

    return {
      brandVoice: {
        markdown: brandDna?.brandVoiceMd ?? null,
        updatedAt: brandDna?.brandVoiceUpdatedAt ?? null,
        updatedBy: this.displayName(brandDna?.brandVoiceUpdatedBy ?? null),
      },
      positioning: {
        markdown: brandDna?.positioningMd ?? null,
        updatedAt: brandDna?.positioningUpdatedAt ?? null,
        updatedBy: this.displayName(brandDna?.positioningUpdatedBy ?? null),
      },
    };
  }

  async saveBrandVoice(
    organizationId: string,
    userId: string,
    markdown: string
  ) {
    await this.assertCanEdit(organizationId, userId);
    const value = this.partValue(markdown);
    await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        await this.assertWithinCap(organizationId, { brandVoiceMd: value }, tx);
        return this._brandHubRepository.saveBrandVoice(
          organizationId,
          userId,
          value,
          tx
        );
      }
    );

    return this.getBrandDna(organizationId);
  }

  async savePositioning(
    organizationId: string,
    userId: string,
    markdown: string
  ) {
    await this.assertCanEdit(organizationId, userId);
    const value = this.partValue(markdown);
    await this._brandHubRepository.withOrgWriteLock(
      organizationId,
      async (tx) => {
        await this.assertWithinCap(
          organizationId,
          { positioningMd: value },
          tx
        );
        return this._brandHubRepository.savePositioning(
          organizationId,
          userId,
          value,
          tx
        );
      }
    );

    return this.getBrandDna(organizationId);
  }

  // The only place a svgToken is made: 32 random bytes, 43 base64url characters.
  // svg must come from acceptSvg, tx from withOrgWriteLock
  createSvgFile(
    organizationId: string,
    slot: BrandFileSlot,
    name: string,
    svg: string,
    tx: Prisma.TransactionClient
  ) {
    return this._brandHubRepository.createSvgFile(
      organizationId,
      {
        slot,
        name,
        svgToken: randomBytes(32).toString('base64url'),
        svgContent: svg,
      },
      tx
    );
  }

  // The stored SVG of the public file route, or null when there is nothing to
  // serve: unknown token, deleted Organization or a file that is not an SVG
  async getSvgFile(token: string) {
    const file = await this._brandHubRepository.findFileByToken(token);
    if (file?.contentType !== 'image/svg+xml' || file.svgContent === null) {
      return null;
    }

    return file.svgContent;
  }
}
