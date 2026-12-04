import type {
  AdAssetKind,
  AdCurrency,
} from '@gitroom/frontend/components/ads/ads.hooks';

const LOCALES: Record<AdCurrency, string> = {
  USD: 'en-US',
  BRL: 'pt-BR',
};

export const formatAdMoney = (
  cents: number,
  currency: AdCurrency,
  options?: { whole?: boolean }
) => {
  const digits = options?.whole && cents % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat(LOCALES[currency], {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(cents / 100);
};

// "25", "25.00", "25,00", "$1,234.56", "R$ 1.234,56" -> cents, null when it is
// not an amount. A last separator followed by 1 or 2 digits is the decimal one,
// any other separator groups thousands. Both currencies read the same way.
export const parseAdMoney = (text: string, _currency: AdCurrency) => {
  const clean = text.replace(/[^\d.,]/g, '');
  if (!/\d/.test(clean)) {
    return null;
  }
  const decimal = clean.match(/[.,](\d{1,2})$/);
  const whole = (decimal ? clean.slice(0, -decimal[0].length) : clean).replace(
    /[.,]/g,
    ''
  );
  const fraction = (decimal?.[1] ?? '').padEnd(2, '0');
  return Number(whole || '0') * 100 + Number(fraction);
};

export const variantCount = (copies: number, assets: number) => copies * assets;

// The part of a variant code that names the asset: IMG1, VID2
export const assetLabel = (kind: AdAssetKind, index: number) =>
  `${kind === 'VIDEO' ? 'VID' : 'IMG'}${index + 1}`;
