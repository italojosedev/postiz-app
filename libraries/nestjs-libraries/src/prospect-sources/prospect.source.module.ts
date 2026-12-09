import { Module } from '@nestjs/common';
import { GooglePlacesProvider } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';
import { GmapsScraperProvider } from '@gitroom/nestjs-libraries/prospect-sources/gmaps/gmaps.scraper.provider';
import { CnpjaProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpja/cnpja.provider';
import { CasaDosDadosProvider } from '@gitroom/nestjs-libraries/prospect-sources/casadosdados/casa.dos.dados.provider';
import { CnpjWsProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpjws/cnpj.ws.provider';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';

@Module({
  providers: [
    GooglePlacesProvider,
    CnpjLookupProvider,
    GmapsScraperProvider,
    CnpjaProvider,
    CasaDosDadosProvider,
    CnpjWsProvider,
    IbgeDirectory,
    ProspectSourceManager,
  ],
  get exports() {
    return this.providers;
  },
})
export class ProspectSourceModule {}
