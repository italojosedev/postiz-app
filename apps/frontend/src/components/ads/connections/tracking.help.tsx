'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import type { AdSalesGateway } from '@gitroom/frontend/components/ads/ads.hooks';

const GATEWAYS: AdSalesGateway[] = ['STRIPE', 'PAGARME', 'MERCADOPAGO'];

const fieldClass =
  'rounded-[4px] bg-newColColor px-[6px] py-[1px] font-mono text-[12px]';

// C3-17: the checkout saves the three fields with the order; where they go
// depends on the gateway. Without one, every gateway is listed
export const TrackingHelp: FC<{ gateway?: AdSalesGateway }> = ({ gateway }) => {
  const t = useT();
  const where: Record<AdSalesGateway, string> = {
    STRIPE: t(
      'ads_tracking_help_stripe',
      'Stripe: in the metadata of the Checkout Session: utm_source, utm_campaign, utm_content, and referrer if you have it.'
    ),
    PAGARME: t(
      'ads_tracking_help_pagarme',
      'Pagar.me: in the metadata of the order.'
    ),
    MERCADOPAGO: t(
      'ads_tracking_help_mercadopago',
      'Mercado Pago: in the metadata of the payment or the preference, or utm_campaign in external_reference.'
    ),
  };

  return (
    <div className="flex flex-col gap-[14px] text-[14px] leading-[1.5] text-newTextColor">
      <p>
        {t(
          'ads_tracking_help_intro',
          'Every ad opens your page with three fields in its address. Your checkout has to save them with the order, so the gateway sends them back to Postiz:'
        )}
      </p>
      <p className="flex flex-wrap gap-[6px]">
        {['utm_source', 'utm_campaign', 'utm_content'].map((field) => (
          <code key={field} className={fieldClass}>
            {field}
          </code>
        ))}
      </p>
      <ul className="flex list-disc flex-col gap-[6px] ps-[18px]">
        {(gateway ? [gateway] : GATEWAYS).map((one) => (
          <li key={one}>{where[one]}</li>
        ))}
      </ul>
      <p className="text-textItemBlur">
        {t(
          'ads_tracking_help_read',
          'Read the values from the address of the landing page the ad opened, and keep them until the order is created.'
        )}
      </p>
    </div>
  );
};

export const useTrackingHelp = () => {
  const t = useT();
  const modals = useModals();
  return (gateway?: AdSalesGateway) =>
    modals.openModal({
      title: t('ads_tracking_help', 'How to pass them at checkout'),
      withCloseButton: true,
      children: () => <TrackingHelp gateway={gateway} />,
    });
};
