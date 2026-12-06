'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdAudience,
  AdCampaignView,
  AdCurrency,
  AdDraftLineKey,
  AdObjective,
  AdPlatform,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdMoney } from '@gitroom/frontend/components/ads/ads.format';
import { AdAssetThumb } from '@gitroom/frontend/components/ads/ads.asset.thumb';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';
import { useAudienceChips } from '@gitroom/frontend/components/ads/form/strategy.card';
import { useObjectiveLabels } from '@gitroom/frontend/components/ads/list/ads.table';
import type {
  AdFormAsset,
  AdFormCopy,
} from '@gitroom/frontend/components/ads/form/variants.card';

// Same order as AD_DRAFT_LINES of the backend: the agent writes them one by one
export const AD_DRAFT_LINES: AdDraftLineKey[] = [
  'name',
  'objective',
  'dailyBudget',
  'landingUrl',
  'audience',
  'platforms',
  'copyShort',
  'copyLong',
  'copyAggressive',
  'assets',
];

const COPY_LINES: AdDraftLineKey[] = [
  'copyShort',
  'copyLong',
  'copyAggressive',
];

export const isCopyLine = (key: AdDraftLineKey) => COPY_LINES.includes(key);

// What the form holds for the lines; the AI view reads these (Ruling B-9)
export interface AdDraftFormValues {
  name: string;
  objective: AdObjective | null;
  // null when the budget field does not hold an amount
  dailyBudgetCents: number | null;
  landingUrl: string;
  audience: AdAudience;
  platforms: AdPlatform[];
  copies: AdFormCopy[];
  assets: AdFormAsset[];
}

// The campaign as the server has it, for while the agent writes and the form
// has nothing to edit yet
export const draftFormValues = (
  campaign: AdCampaignView
): AdDraftFormValues => ({
  name: campaign.name,
  objective: campaign.objective,
  dailyBudgetCents: campaign.dailyBudgetCents,
  landingUrl: campaign.landingUrl,
  audience: campaign.audience,
  platforms: campaign.platforms,
  copies: campaign.copies,
  assets: campaign.assets,
});

// A line's value read from the form, in the shape the server stores it: the
// texts trimmed, as the save trims them
export const formLineValue = (
  key: AdDraftLineKey,
  copyId: string | undefined,
  values: AdDraftFormValues
): unknown => {
  switch (key) {
    case 'name':
      return values.name.trim();
    case 'objective':
      return values.objective;
    case 'dailyBudget':
      return values.dailyBudgetCents;
    case 'landingUrl':
      return values.landingUrl.trim();
    case 'audience':
      return {
        ...values.audience,
        interests: values.audience.interests.map((interest) => ({
          ...interest,
          label: interest.label.trim(),
        })),
      };
    case 'platforms':
      return values.platforms;
    case 'assets':
      return values.assets.map(({ mediaId }) => mediaId);
    default:
      return (
        values.copies.find(({ id }) => id && id === copyId)?.text.trim() ?? null
      );
  }
};

// Same comparison as the server's: audience by ages and labels, platforms as
// a set, everything else as it is
const comparable = (key: AdDraftLineKey, value: unknown) => {
  if (key === 'audience' && value) {
    const audience = value as AdAudience;
    return [
      audience.ageMin ?? null,
      audience.ageMax ?? null,
      (audience.interests || []).map(({ label }) => label),
    ];
  }
  if (key === 'platforms' && Array.isArray(value)) {
    return [...value].sort();
  }
  return value ?? null;
};

export const sameLineValue = (
  key: AdDraftLineKey,
  one: unknown,
  other: unknown
) =>
  JSON.stringify(comparable(key, one)) ===
  JSON.stringify(comparable(key, other));

const copyRows = (copies: AdFormCopy[]) =>
  JSON.stringify(copies.map(({ id, name, text }) => [id ?? null, name, text]));

// Whether the form holds something the server does not have yet; Draft again
// and Try again save it first so the agent keeps it
export const formChanged = (
  values: AdDraftFormValues,
  campaign: AdCampaignView
) => {
  const server = draftFormValues(campaign);
  const fields: AdDraftLineKey[] = [
    'name',
    'objective',
    'dailyBudget',
    'landingUrl',
    'audience',
    'platforms',
    'assets',
  ];
  return (
    fields.some(
      (key) =>
        !sameLineValue(
          key,
          formLineValue(key, undefined, values),
          formLineValue(key, undefined, server)
        )
    ) || copyRows(values.copies) !== copyRows(server.copies)
  );
};

export const useLineLabels = (): Record<AdDraftLineKey, string> => {
  const t = useT();
  return {
    name: t('ads_draft_key_name', 'Campaign name'),
    objective: t('ads_draft_key_objective', 'Objective'),
    dailyBudget: t('ads_draft_key_budget', 'Daily budget'),
    landingUrl: t('ads_draft_key_landing', 'Landing page'),
    audience: t('ads_draft_key_audience', 'Audience'),
    platforms: t('ads_draft_key_platforms', 'Platforms'),
    copyShort: t('ads_draft_key_copy_short', 'Copy · Short'),
    copyLong: t('ads_draft_key_copy_long', 'Copy · Long'),
    copyAggressive: t('ads_draft_key_copy_aggressive', 'Copy · Aggressive'),
    assets: t('ads_draft_key_assets', 'Assets'),
  };
};

// A value in one line of text, for "The agent wrote: “…”"
export const useLineText = (currency: AdCurrency, assets: AdFormAsset[]) => {
  const t = useT();
  const objectives = useObjectiveLabels();
  return (key: AdDraftLineKey, value: unknown) => {
    switch (key) {
      case 'objective':
        return value ? objectives[value as AdObjective] : '';
      case 'dailyBudget':
        return formatAdMoney(Number(value) || 0, currency);
      case 'audience': {
        const audience = value as AdAudience;
        return [
          ...(audience.ageMin !== null || audience.ageMax !== null
            ? [
                t('ads_audience_ages', 'Ages {{from}} to {{to}}', {
                  from: audience.ageMin ?? 13,
                  to: audience.ageMax ?? 65,
                }),
              ]
            : []),
          ...audience.interests.map(({ label }) => label),
        ].join(', ');
      }
      case 'platforms':
        return (value as AdPlatform[]).map(platformName).join(', ');
      case 'assets':
        return (value as string[])
          .map(
            (mediaId) =>
              assets.find((asset) => asset.mediaId === mediaId)?.name || mediaId
          )
          .join(', ');
      default:
        return String(value ?? '');
    }
  };
};

const AudienceValue: FC<{ audience: AdAudience }> = ({ audience }) => {
  const chips = useAudienceChips(audience);
  return (
    <span className="flex flex-wrap gap-[6px]">
      {chips.map((chip) => (
        <span
          key={chip}
          className="inline-flex h-[26px] items-center rounded-full bg-btnSimple px-[10px] text-[12px] font-semibold"
        >
          {chip}
        </span>
      ))}
    </span>
  );
};

// One line's value, as the draft card shows it
export const DraftLineValue: FC<{
  lineKey: AdDraftLineKey;
  value: unknown;
  currency: AdCurrency;
  // The assets the form and the campaign know, to show a mediaId
  assets: AdFormAsset[];
}> = ({ lineKey, value, currency, assets }) => {
  const t = useT();
  const objectives = useObjectiveLabels();
  switch (lineKey) {
    case 'objective':
      return <span>{value ? objectives[value as AdObjective] : '—'}</span>;
    case 'dailyBudget':
      return (
        <span>
          {value === null
            ? '—'
            : t('ads_draft_budget_value', '{{amount}}, all platforms', {
                amount: formatAdMoney(Number(value), currency),
              })}
        </span>
      );
    case 'audience':
      return <AudienceValue audience={value as AdAudience} />;
    case 'platforms':
      return (
        <span className="flex flex-wrap gap-[14px]">
          {(value as AdPlatform[]).map((platform) => (
            <span key={platform}>{platformName(platform)}</span>
          ))}
        </span>
      );
    case 'assets':
      return (
        <span className="flex flex-wrap gap-[16px]">
          {(value as string[]).map((mediaId) => {
            const asset = assets.find((a) => a.mediaId === mediaId);
            return (
              <span
                key={mediaId}
                className="inline-flex items-center gap-[8px] text-[13px]"
              >
                {asset && (
                  <span className="h-[36px] w-[36px] shrink-0 overflow-hidden rounded-[6px] bg-btnSimple">
                    <AdAssetThumb asset={asset} />
                  </span>
                )}
                {asset?.name || mediaId}
              </span>
            );
          })}
        </span>
      );
    default:
      return <span className="break-words">{String(value ?? '')}</span>;
  }
};
