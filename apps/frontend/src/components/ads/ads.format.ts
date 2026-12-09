import type {
  AdAssetKind,
  AdCampaignView,
  AdCurrency,
  AdSummary,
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

// C2-12: the spend of the list, one amount per currency ("$40.00 · R$
// 120,00"); null before it loads
export const summarySpend = (summary?: AdSummary) =>
  summary?.spend.length
    ? summary.spend
        .map(({ currency, cents }) => formatAdMoney(cents, currency))
        .join(' · ')
    : null;

// C3-10: ROAS reads one decimal, floored, so a ROAS under 1 never reads
// "1.0"; below is the "Below 1.0" flag, taken from the same raw value
export const formatAdRoas = (roas: number) => ({
  text: (Math.floor(roas * 10) / 10).toFixed(1),
  below: roas < 1,
});

// C3-20: the ROAS of the list, one per currency that has one ("2.3", or
// "2.3 USD · 0.8 BRL"); null when none has
export const summaryRoas = (summary?: AdSummary) => {
  const known = (summary?.roas || []).filter(({ roas }) => roas !== null);
  return known.length
    ? known
        .map(({ currency, roas }) =>
          known.length > 1
            ? `${formatAdRoas(roas as number).text} ${currency}`
            : formatAdRoas(roas as number).text
        )
        .join(' · ')
    : null;
};

// A count (impressions) written the way the currency's country writes numbers
export const formatAdCount = (count: number, currency: AdCurrency) =>
  new Intl.NumberFormat(LOCALES[currency]).format(count);

// "25", "25.00", "$1,234.56", "R$ 1.234,56" -> cents, null when it is not an
// amount. The currency says which separator is the decimal one: "." in USD, ","
// in BRL. With both separators the last one is the decimal one. A lone separator
// of the other kind groups thousands (groups of 3 digits). Decimals past the
// second must be zeros ("1.500" in USD is 1.50), anything else is null.
export const parseAdMoney = (text: string, currency: AdCurrency) => {
  if (text.includes('-')) {
    return null;
  }
  const clean = text.replace(/[^\d.,]/g, '');
  if (!/\d/.test(clean)) {
    return null;
  }
  const decimalSeparator = currency === 'BRL' ? ',' : '.';
  const separators = clean.replace(/\d/g, '');
  const both = separators.includes('.') && separators.includes(',');
  const last = clean.slice(
    Math.max(clean.lastIndexOf('.'), clean.lastIndexOf(','))
  )[0];

  let whole = clean;
  let fraction = '';
  if (both || (separators && last === decimalSeparator)) {
    // only the last separator can be the decimal one, and only once
    if (!both && separators.length > 1) {
      return null;
    }
    const at = clean.lastIndexOf(last);
    whole = clean.slice(0, at);
    fraction = clean.slice(at + 1);
    if (fraction.length > 2 && /[1-9]/.test(fraction.slice(2))) {
      return null;
    }
  }
  const groups = whole.split(/[.,]/);
  if (
    groups.length > 1 &&
    (groups[0].length > 3 || groups.slice(1).some((g) => g.length !== 3))
  ) {
    return null;
  }
  return (
    Number(groups.join('') || '0') * 100 +
    Number(fraction.slice(0, 2).padEnd(2, '0'))
  );
};

export const variantCount = (copies: number, assets: number) => copies * assets;

// The part of a variant code that names the asset: IMG1, VID2
export const assetLabel = (kind: AdAssetKind, index: number) =>
  `${kind === 'VIDEO' ? 'VID' : 'IMG'}${index + 1}`;

export const toBudgetText = (cents: number, currency: string) =>
  (cents / 100).toFixed(2).replace('.', currency === 'BRL' ? ',' : '.');

// The server answers a 400 with the reason in `message`
export const serverMessage = (body: unknown) => {
  const message = (body as { message?: unknown } | undefined)?.message;
  return Array.isArray(message)
    ? message.join(' ')
    : typeof message === 'string'
    ? message
    : '';
};

// The platforms the sync has not reached yet: starting, or turning off after
// a Pause or an End. One on an expired account is not synced, so it would
// wait forever
export const pendingDeployments = ({
  deployments,
}: Pick<AdCampaignView, 'deployments'>) =>
  (deployments || []).filter(
    ({ syncStatus, account }) =>
      syncStatus === 'PENDING' && account.status === 'CONNECTED'
  );

// A paused, ended or off-limit campaign has its platforms turned off by the
// sync
export const turnsOff = (status: AdCampaignView['status']) =>
  status === 'PAUSED' || status === 'ENDED' || status === 'OFF_LIMIT';

// Same rule as maskExternalId of the backend AdsAccountsService, for the ids
// of the accounts to choose from, which come whole
export const maskAdAccountId = (externalId: string) =>
  externalId.length > 12
    ? `${externalId.slice(0, 8)} … ${externalId.slice(-4)}`
    : externalId;
