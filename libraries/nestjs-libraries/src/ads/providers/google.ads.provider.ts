import { Injectable } from '@nestjs/common';
import { AdPlatform } from '@prisma/client';
import {
  AdsAuth,
  AdsProvider,
  AdsRemoteAccount,
  AdsRemotePage,
  AdsSyncInput,
  AdsSyncState,
} from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';

// Stub: the real provider comes in a later task
@Injectable()
export class GoogleAdsProvider implements AdsProvider {
  platform: AdPlatform = AdPlatform.GOOGLE_ADS;

  available() {
    return false;
  }

  authUrl(_state: string): string {
    throw new Error('Not built yet');
  }

  authenticate(_code: string): Promise<AdsAuth> {
    throw new Error('Not built yet');
  }

  accounts(
    _auth: AdsAuth
  ): Promise<{ accounts: AdsRemoteAccount[]; pages: AdsRemotePage[] }> {
    throw new Error('Not built yet');
  }

  sync(_input: AdsSyncInput): Promise<AdsSyncState> {
    throw new Error('Not built yet');
  }
}
