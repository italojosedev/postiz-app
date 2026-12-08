import { describe, expect, it } from 'vitest';
import { AdPlatform } from '@prisma/client';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';
import { MetaAdsProvider } from '@gitroom/nestjs-libraries/ads/providers/meta.ads.provider';
import { GoogleAdsProvider } from '@gitroom/nestjs-libraries/ads/providers/google.ads.provider';
import { adTrackingUrl } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.interface';
import { createAdsOrgs } from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { OpenaiService } from '@gitroom/nestjs-libraries/openai/openai.service';

describe('AdsProviderManager', () => {
  const meta = new MetaAdsProvider();
  const google = new GoogleAdsProvider({} as OpenaiService);
  const manager = new AdsProviderManager(meta, google);

  it('get returns the provider of each platform', () => {
    expect(manager.get(AdPlatform.META)).toBe(meta);
    expect(manager.get(AdPlatform.GOOGLE_ADS)).toBe(google);
    expect(manager.list()).toEqual([meta, google]);
  });

  it('only Meta needs a Page to run ads', () => {
    expect(meta.needsPage).toBe(true);
    expect(google.needsPage).toBe(false);
    expect([meta.name, google.name]).toEqual(['Meta', 'Google Ads']);
  });

  it('each provider names its utm_source and whether it tracks variants', () => {
    expect([meta.utmSource, google.utmSource]).toEqual(['meta', 'google']);
    expect([meta.variantTracked, google.variantTracked]).toEqual([true, false]);
  });

  it('adTrackingUrl adds the three utm params', () => {
    expect(
      adTrackingUrl('https://gamelo.dev/engine', 'meta', 'uc_8f3a21', 'v-01')
    ).toBe(
      'https://gamelo.dev/engine?utm_source=meta&utm_campaign=uc_8f3a21&utm_content=v-01'
    );
  });

  it('adTrackingUrl keeps an existing query', () => {
    expect(
      adTrackingUrl(
        'https://gamelo.dev/engine?ref=x',
        'google',
        'uc_8f3a21',
        'v-01'
      )
    ).toBe(
      'https://gamelo.dev/engine?ref=x&utm_source=google&utm_campaign=uc_8f3a21&utm_content=v-01'
    );
  });
});

describe('ads fixture', () => {
  it('seedAccount creates a CONNECTED account', async () => {
    const orgs = await createAdsOrgs();
    try {
      const id = await orgs.seedAccount(orgs.a.id, AdPlatform.META);
      const row = await orgs.prisma.adAccount.findUniqueOrThrow({
        where: { id },
      });
      expect(row.status).toBe('CONNECTED');
      expect(row.organizationId).toBe(orgs.a.id);
      expect(row.platform).toBe(AdPlatform.META);
    } finally {
      await orgs.cleanup();
    }
  });
});
