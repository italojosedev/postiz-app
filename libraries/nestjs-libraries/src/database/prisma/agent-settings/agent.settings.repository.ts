import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';

@Injectable()
export class AgentSettingsRepository {
  constructor(
    private _agentSettings: PrismaRepository<'agentSettings'>,
    private _encryptionService: EncryptionService
  ) {}

  // The key is never stored plain: it is encrypted by the encryption provider
  // when there is one, otherwise like the api keys of the third parties
  private async encryptKey(apiKey: string) {
    return this._encryptionService.canEncrypt()
      ? this._encryptionService.encrypt(apiKey)
      : AuthService.fixedEncryption(apiKey);
  }

  // A key that cannot be decrypted anymore (the encryption key was replaced)
  // counts as no key, so the agent falls back to the key of the instance
  private async decryptKey(apiKey: string | null) {
    if (!apiKey) {
      return null;
    }

    try {
      return this._encryptionService.isEncrypted(apiKey)
        ? await this._encryptionService.decrypt(apiKey)
        : AuthService.fixedDecryption(apiKey);
    } catch (err) {
      console.error('Could not decrypt the agent api key', err);
      return null;
    }
  }

  async getSettings(org: string) {
    const settings = await this._agentSettings.model.agentSettings.findUnique({
      where: { organizationId: org },
      select: {
        apiKey: true,
        model: true,
      },
    });

    if (!settings) {
      return null;
    }

    return {
      model: settings.model,
      apiKey: await this.decryptKey(settings.apiKey),
    };
  }

  // Without an apiKey the stored one stays as it is
  async saveSettings(org: string, model: string | null, apiKey?: string) {
    const key = apiKey ? { apiKey: await this.encryptKey(apiKey) } : {};
    return this._agentSettings.model.agentSettings.upsert({
      where: { organizationId: org },
      create: {
        organizationId: org,
        model,
        ...key,
      },
      update: {
        model,
        ...key,
      },
      select: { id: true },
    });
  }

  deleteSettings(org: string) {
    return this._agentSettings.model.agentSettings.deleteMany({
      where: { organizationId: org },
    });
  }
}
