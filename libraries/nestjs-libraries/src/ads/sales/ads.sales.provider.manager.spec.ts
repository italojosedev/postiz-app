import { describe, expect, it } from 'vitest';
import { AdSalesGateway } from '@prisma/client';
import { AdsSalesProviderManager } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.manager';
import { StripeSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/stripe.sales.provider';
import { PagarmeSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/pagarme.sales.provider';
import { MercadoPagoSalesProvider } from '@gitroom/nestjs-libraries/ads/sales/mercadopago.sales.provider';

describe('AdsSalesProviderManager', () => {
  const manager = new AdsSalesProviderManager(
    new StripeSalesProvider(),
    new PagarmeSalesProvider(),
    new MercadoPagoSalesProvider()
  );

  it('the manager finds each gateway', () => {
    expect(manager.get(AdSalesGateway.STRIPE)).toBeInstanceOf(
      StripeSalesProvider
    );
    expect(manager.get(AdSalesGateway.PAGARME)).toBeInstanceOf(
      PagarmeSalesProvider
    );
    expect(manager.get(AdSalesGateway.MERCADOPAGO)).toBeInstanceOf(
      MercadoPagoSalesProvider
    );
    expect(manager.list().map((p) => p.gateway)).toEqual([
      AdSalesGateway.STRIPE,
      AdSalesGateway.PAGARME,
      AdSalesGateway.MERCADOPAGO,
    ]);
  });

  it('refuses a gateway it does not know', () => {
    expect(() => manager.get('PAYPAL' as AdSalesGateway)).toThrow();
  });
});
