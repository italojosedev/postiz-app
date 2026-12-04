'use client';

import { FC } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { capitalize } from 'lodash';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  CampaignView,
  useProviderNames,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import {
  formatMoney,
  formatRender,
} from '@gitroom/frontend/components/approvals/campaign.format';
import { SwipeDirection } from '@gitroom/frontend/components/approvals/mobile/use.swipe';
import { BottomSheet } from '@gitroom/frontend/components/ui/bottom.sheet.component';
import {
  CheckmarkIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
} from '@gitroom/frontend/components/ui/icons';

const Section: FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <div className="flex flex-col gap-[6px]">
    <small className="text-[13px] text-textItemBlur">{title}</small>
    {children}
  </div>
);

// The classes are written in full so Tailwind finds them
const buttons = [
  { dir: 'left' as const, ring: 'border-[#f97066] text-[#f97066]' },
  { dir: 'down' as const, ring: 'border-[#ffac30] text-[#ffac30]' },
  {
    dir: 'up' as const,
    ring: 'border-newTableTextFocused text-newTableTextFocused',
  },
  { dir: 'right' as const, ring: 'border-[#32d583] text-[#32d583]' },
];

const ButtonIcon: FC<{ dir: SwipeDirection }> = ({ dir }) => {
  if (dir === 'left') {
    return <CloseIcon size={24} />;
  }
  if (dir === 'right') {
    return <CheckmarkIcon width={22} height={16} />;
  }
  const Chevron = dir === 'up' ? ChevronUpIcon : ChevronDownIcon;
  return (
    <span className="flex flex-col items-center -space-y-[10px]">
      <Chevron size={22} />
      <Chevron size={22} />
    </span>
  );
};

export const DetailsSheet: FC<{
  campaign: CampaignView;
  onClose: () => void;
  onDecide: (dir: SwipeDirection) => void;
}> = ({ campaign, onClose, onDecide }) => {
  const t = useT();
  const { data: providerNames } = useProviderNames();
  const kinds = {
    POST: t('campaign_kind_post', 'Post'),
    POST_AND_AD: t('campaign_kind_post_and_ad', 'Post and ad'),
    NEWSLETTER: t('campaign_kind_newsletter', 'Newsletter'),
  };
  const names: Record<SwipeDirection, string> = {
    left: t('campaign_pass', 'Pass'),
    down: t('campaign_rework', 'Rework'),
    up: t('campaign_boost', 'Boost ×2'),
    right: t('campaign_approve', 'Approve'),
  };

  return (
    <BottomSheet
      onClose={onClose}
      title={
        <>
          <div>{campaign.name}</div>
          <div className="text-[13px] font-[400] text-textItemBlur">
            {campaign.organization.name} ·{' '}
            {dayjs(campaign.publishDate).format('ddd, MMM D · h:mm A')}
          </div>
        </>
      }
    >
      <div className="flex flex-col gap-[16px] text-newTextColor pb-[16px]">
        <Section title={t('campaign_copy', 'Copy')}>
          <p className="text-[15px] leading-[1.5] whitespace-pre-wrap">
            {campaign.copy}
          </p>
        </Section>
        {!!campaign.imagePrompt && (
          <Section title={t('campaign_image_prompt', 'Image prompt')}>
            <div className="p-[12px] rounded-[12px] border border-newTableBorder font-mono text-[12px] leading-[1.6]">
              {campaign.imagePrompt}
            </div>
          </Section>
        )}
        <Section title={t('campaign_channels', 'Channels')}>
          <div className="flex flex-col gap-[12px] p-[12px] rounded-[12px] border border-newTableBorder text-[14px]">
            {campaign.channels.map((channel) => (
              <div
                key={channel.integrationId}
                className="flex items-center gap-[12px]"
              >
                <span className="w-[28px] h-[28px] rounded-[8px] bg-newColColor flex items-center justify-center">
                  <img
                    src={`/icons/platforms/${channel.providerIdentifier}.png`}
                    alt={channel.name}
                    className="w-[14px] h-[14px]"
                  />
                </span>
                <span className="flex-1">
                  {providerNames?.[channel.providerIdentifier] ||
                    capitalize(channel.providerIdentifier)}
                </span>
                <span className="text-textItemBlur">
                  {`${kinds[channel.kind]} · ${dayjs(channel.scheduledAt).format(
                    'h:mm A'
                  )}`}
                </span>
              </div>
            ))}
          </div>
        </Section>
        <Section title={t('campaign_cost', 'Cost')}>
          <div className="flex flex-col gap-[8px] p-[12px] rounded-[12px] border border-newTableBorder text-[14px]">
            <div className="flex justify-between gap-2">
              <span>{t('campaign_budget', 'Meta Ads budget')}</span>
              <span>
                <b className="me-2">{formatMoney(campaign.budgetCents)}</b>
                <span className="text-textItemBlur">
                  {t('campaign_with_boost', '{{amount}} with Boost', {
                    amount: formatMoney(campaign.budgetCents * 2),
                  })}
                </span>
              </span>
            </div>
            {campaign.videoSeconds !== null && (
              <div className="flex justify-between gap-2">
                <span>
                  {t(
                    'campaign_local_render',
                    'Local render, 1 video of {{seconds}} s',
                    { seconds: campaign.videoSeconds }
                  )}
                </span>
                <b>{formatRender(t, campaign.renderMinutes)}</b>
              </div>
            )}
          </div>
        </Section>
      </div>
      <div className="sticky bottom-0 flex items-center justify-between px-[8px] py-[16px] bg-newBgColorInner">
        {buttons.map((button) => (
          <button
            key={button.dir}
            type="button"
            aria-label={names[button.dir]}
            onClick={() => onDecide(button.dir)}
            className={clsx(
              'w-[64px] h-[64px] rounded-full border-2 flex items-center justify-center',
              button.ring
            )}
          >
            <ButtonIcon dir={button.dir} />
          </button>
        ))}
      </div>
    </BottomSheet>
  );
};
