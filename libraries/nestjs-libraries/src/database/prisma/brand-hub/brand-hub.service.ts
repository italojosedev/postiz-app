import { HttpException, Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { BrandHubRepository } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.repository';

type Saver = { name: string | null; lastName: string | null } | null;

@Injectable()
export class BrandHubService {
  constructor(private _brandHubRepository: BrandHubRepository) {}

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
    await this._brandHubRepository.withOrgWriteLock(organizationId, (tx) =>
      this._brandHubRepository.saveBrandVoice(
        organizationId,
        userId,
        this.partValue(markdown),
        tx
      )
    );

    return this.getBrandDna(organizationId);
  }

  async savePositioning(
    organizationId: string,
    userId: string,
    markdown: string
  ) {
    await this.assertCanEdit(organizationId, userId);
    await this._brandHubRepository.withOrgWriteLock(organizationId, (tx) =>
      this._brandHubRepository.savePositioning(
        organizationId,
        userId,
        this.partValue(markdown),
        tx
      )
    );

    return this.getBrandDna(organizationId);
  }
}
