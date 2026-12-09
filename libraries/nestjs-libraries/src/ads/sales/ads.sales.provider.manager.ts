import { Injectable } from '@nestjs/common';
import { AdSalesGateway } from '@prisma/client';
import { AdsSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';
import { StripeSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/stripe.sales.provider';
import { PagarmeSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/pagarme.sales.provider';
import { MercadoPagoSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/mercadopago.sales.provider';

@Injectable()
export class AdsSalesProviderManager {
  private _providers: AdsSalesProvider[];

  constructor(
    _stripe: StripeSalesProvider,
    _pagarme: PagarmeSalesProvider,
    _mercadoPago: MercadoPagoSalesProvider
  ) {
    this._providers = [_stripe, _pagarme, _mercadoPago];
  }

  get(gateway: AdSalesGateway): AdsSalesProvider {
    const provider = this._providers.find((p) => p.gateway === gateway);
    if (!provider) {
      throw new Error(`No sales provider for ${gateway}`);
    }
    return provider;
  }

  list(): AdsSalesProvider[] {
    return this._providers;
  }
}
