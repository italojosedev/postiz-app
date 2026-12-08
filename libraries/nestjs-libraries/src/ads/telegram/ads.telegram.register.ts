import { Injectable, OnModuleInit } from '@nestjs/common';
import { AdsTelegramClient } from '@gitroom/nestjs-libraries/database/prisma/ads/telegram/ads.telegram.client';

// C4-1: the backend points the "Postiz Ads" bot at its webhook on boot. Only
// the backend registers it, the orchestrator never receives Telegram calls.
// Boot does not wait for Telegram: register never rejects, and a failure is
// logged by the client
@Injectable()
export class AdsTelegramRegister implements OnModuleInit {
  constructor(private _adsTelegramClient: AdsTelegramClient) {}

  async onModuleInit() {
    if (!this._adsTelegramClient.enabled()) {
      return;
    }

    this._adsTelegramClient.register(
      `${process.env.NEXT_PUBLIC_BACKEND_URL}/ads-hooks/telegram`
    );
  }
}
