import { Injectable } from '@nestjs/common';
import { AdPlatform } from '@prisma/client';
import { AdsProvider } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';
import { MetaAdsProvider } from '@gitroom/nestjs-libraries/ads/providers/meta.ads.provider';
import { GoogleAdsProvider } from '@gitroom/nestjs-libraries/ads/providers/google.ads.provider';

@Injectable()
export class AdsProviderManager {
  private _providers: AdsProvider[];

  constructor(_meta: MetaAdsProvider, _google: GoogleAdsProvider) {
    this._providers = [_meta, _google];
  }

  get(platform: AdPlatform): AdsProvider {
    const provider = this._providers.find((p) => p.platform === platform);
    if (!provider) {
      throw new Error(`No ads provider for ${platform}`);
    }
    return provider;
  }

  list(): AdsProvider[] {
    return this._providers;
  }
}
