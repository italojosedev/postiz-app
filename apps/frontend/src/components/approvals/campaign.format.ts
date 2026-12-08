import { capitalize } from 'lodash';
import type { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { CampaignView } from '@gitroom/frontend/components/approvals/approvals.hooks';
import type { AdCurrency } from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdMoney } from '@gitroom/frontend/components/ads/ads.format';

export type Translate = ReturnType<typeof useT>;

export const formatMoney = (cents: number) => {
  const value = cents / 100;
  return `$${Number.isInteger(value) ? value : value.toFixed(2)}`;
};

// C6-4: the Ads amount left this month, in the organization's ads currency
export const formatLimit = (cents: number, currency: AdCurrency) =>
  formatAdMoney(cents, currency, { whole: true });

// The limit line under a budget; undefined without a limit. It may be
// negative: then it says how much is over
export const limitNote = (
  t: Translate,
  remaining: number | null,
  currency: AdCurrency
) =>
  remaining === null
    ? undefined
    : remaining < 0
    ? t('campaign_over_limit', "{{amount}} over this month's limit", {
        amount: formatLimit(-remaining, currency),
      })
    : t('campaign_left_this_month', 'of {{amount}} left this month', {
        amount: formatLimit(remaining, currency),
      });

export const formatRender = (t: Translate, minutes: number | null) => {
  if (minutes === null) {
    return t('campaign_no_video', 'No video');
  }
  if (minutes < 60) {
    return t('campaign_render_minutes', '{{minutes}} min', { minutes });
  }
  const hours = Math.floor(minutes / 60);
  return minutes % 60
    ? t('campaign_render_hours_minutes', '{{hours}} h {{minutes}}', {
        hours,
        minutes: minutes % 60,
      })
    : t('campaign_render_hours', '{{hours}} h', { hours });
};

export const whatGetsMade = (t: Translate, c: CampaignView) => {
  const parts = [
    c.channels.length === 1
      ? t('campaign_posts_one', '1 post')
      : t('campaign_posts', '{{count}} posts', { count: c.channels.length }),
  ];
  if (c.imagePrompt || c.imageUrl) {
    parts.push(t('campaign_image_one', '1 image'));
  }
  if (c.videoSeconds) {
    parts.push(
      t('campaign_video_one', '1 video, {{seconds}} s', {
        seconds: c.videoSeconds,
      })
    );
  }
  return parts.join(' · ');
};

// providerNames: provider identifier -> display name, see useProviderNames.
// A deleted channel has no provider identifier.
export const providerLabel = (
  t: Translate,
  providerNames: Record<string, string>,
  identifier: string
) =>
  identifier
    ? providerNames[identifier] || capitalize(identifier)
    : t('campaign_disconnected_channel', 'Disconnected channel');

export const channelLabels = (
  t: Translate,
  c: CampaignView,
  providerNames: Record<string, string>
) =>
  Array.from(
    new Set(
      c.channels.map((channel) =>
        providerLabel(t, providerNames, channel.providerIdentifier)
      )
    )
  ).join(' · ');
