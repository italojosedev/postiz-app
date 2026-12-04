import type { CampaignView } from '@gitroom/frontend/components/approvals/approvals.hooks';

export const formatMoney = (cents: number) => {
  const value = cents / 100;
  return `$${Number.isInteger(value) ? value : value.toFixed(2)}`;
};

export const formatRender = (minutes: number | null) => {
  if (minutes === null) {
    return 'No video';
  }
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest}` : `${minutes / 60} h`;
};

export const whatGetsMade = (c: CampaignView) => {
  const parts = [`${c.channels.length} post${c.channels.length === 1 ? '' : 's'}`];
  if (c.imagePrompt || c.imageUrl) {
    parts.push('1 image');
  }
  if (c.videoSeconds) {
    parts.push(`1 video, ${c.videoSeconds} s`);
  }
  return parts.join(' · ');
};

export const channelLabels = (c: CampaignView) =>
  Array.from(new Set(c.channels.map((channel) => channel.name))).join(' · ');
