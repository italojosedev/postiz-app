import { Module } from '@nestjs/common';
import { GooglePlacesProvider } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';
import { GmapsScraperProvider } from '@gitroom/nestjs-libraries/prospect-sources/gmaps/gmaps.scraper.provider';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';

@Module({
  providers: [
    GooglePlacesProvider,
    CnpjLookupProvider,
    GmapsScraperProvider,
    ProspectSourceManager,
  ],
  get exports() {
    return this.providers;
  },
})
export class ProspectSourceModule {}
