import { Injectable } from '@nestjs/common';
import { AgentSettingsRepository } from '@gitroom/nestjs-libraries/database/prisma/agent-settings/agent.settings.repository';
import { AgentSettingsDto } from '@gitroom/nestjs-libraries/dtos/settings/agent.settings.dto';

export const defaultAgentModel = 'gpt-6.2-sol';

@Injectable()
export class AgentSettingsService {
  constructor(private _agentSettingsRepository: AgentSettingsRepository) {}

  // Only the start and the end of the key ever leave the server
  private maskKey(apiKey: string) {
    if (apiKey.length < 20) {
      return '*'.repeat(apiKey.length);
    }

    return `${apiKey.slice(0, 7)}${'*'.repeat(12)}${apiKey.slice(-4)}`;
  }

  async getSettings(org: string) {
    const settings = await this._agentSettingsRepository.getSettings(org);
    return {
      model: settings?.model || '',
      apiKey: settings?.apiKey ? this.maskKey(settings.apiKey) : '',
      defaultModel: defaultAgentModel,
    };
  }

  async saveSettings(org: string, body: AgentSettingsDto) {
    await this._agentSettingsRepository.saveSettings(
      org,
      body.model || null,
      body.apiKey
    );

    return this.getSettings(org);
  }

  async deleteSettings(org: string) {
    await this._agentSettingsRepository.deleteSettings(org);
    return this.getSettings(org);
  }

  // What the agent runs with: the key and the model of the organization, or
  // the ones of the instance. The model of the organization only counts with
  // its own key, it cannot pick what runs on the key of the instance. Failing
  // to load the settings must not stop the agent of everybody else.
  async getOpenAi(org?: string) {
    const settings = org
      ? await this._agentSettingsRepository.getSettings(org).catch((err) => {
          console.error('Could not load the agent settings', err);
          return null;
        })
      : null;

    if (!settings?.apiKey) {
      return {
        apiKey: process.env.OPENAI_API_KEY || '',
        model: defaultAgentModel,
        custom: false,
      };
    }

    return {
      apiKey: settings.apiKey,
      model: settings.model || defaultAgentModel,
      custom: true,
    };
  }
}
