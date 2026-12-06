'use client';

import { FC } from 'react';
import Link from 'next/link';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdDraftFailureReason,
  AdDraftView,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { AD_DRAFT_LINES } from '@gitroom/frontend/components/ads/form/ai/draft.line.value';

// Where the missing thing is added: the Brand Hub tab or Media (Ruling B-11)
const fixLinks: Partial<
  Record<AdDraftFailureReason, { href: string; media?: boolean }>
> = {
  NO_AUDIENCE: { href: '/brand?tab=audience' },
  NO_LANDING: { href: '/brand?tab=products' },
  NO_MEDIA: { href: '/media', media: true },
};

// Why the agent stopped, for the banner and for the line that failed
export const useFailureTexts = (org: string) => {
  const t = useT();
  const banner: Record<AdDraftFailureReason, string> = {
    NO_AUDIENCE: t(
      'ads_draft_fail_audience',
      'The Brand Hub of {{org}} has no audience yet, so there was nothing to build the audience from.',
      { org }
    ),
    NO_LANDING: t(
      'ads_draft_fail_landing',
      'The brief has no https address and no product of {{org}} has a landing page, so there was no page to send people to.',
      { org }
    ),
    NO_MEDIA: t(
      'ads_draft_fail_media',
      'Media of {{org}} has no image or video ready, so there was nothing to pick.',
      { org }
    ),
    LIMIT_FULL: t(
      'ads_draft_fail_limit',
      'The spending limit of {{org}} has no room left for the minimum daily budget.',
      { org }
    ),
    TIMEOUT: t('ads_draft_fail_timeout', 'The agent took too long to answer.'),
    ERROR: t(
      'ads_draft_fail_error',
      'Something went wrong while the agent was writing.'
    ),
  };
  const line: Record<AdDraftFailureReason, string> = {
    NO_AUDIENCE: t(
      'ads_draft_fail_line_audience',
      'The Brand Hub profile of {{org}} has no audience. Add one there, or write it here.',
      { org }
    ),
    NO_LANDING: t(
      'ads_draft_fail_line_landing',
      'No landing page was found. Add one to a product in the Brand Hub, or write it here.'
    ),
    NO_MEDIA: t(
      'ads_draft_fail_line_media',
      'There is nothing in Media to pick. Upload files there, or pick them here.'
    ),
    LIMIT_FULL: t(
      'ads_draft_fail_line_limit',
      'The spending limit is full. Raise it, or set the budget here.'
    ),
    TIMEOUT: t(
      'ads_draft_fail_line_timeout',
      'The agent took too long. Try again, or write it here.'
    ),
    ERROR: t(
      'ads_draft_fail_line_error',
      'Something went wrong. Try again, or write it here.'
    ),
  };
  return { banner, line };
};

const buttonClass =
  'flex h-[44px] items-center justify-center whitespace-nowrap rounded-[8px] px-[16px] text-[14px] font-semibold disabled:opacity-50';

// #25: the agent stopped at a line; the lines already written are kept
export const DraftFailureBanner: FC<{
  failure: NonNullable<AdDraftView['failure']>;
  org: string;
  written: number;
  busy: boolean;
  onContinue: () => void;
  onRetry: () => void;
}> = ({ failure, org, written, busy, onContinue, onRetry }) => {
  const t = useT();
  const texts = useFailureTexts(org);
  const fix = fixLinks[failure.reason];
  const kept =
    written === 0
      ? ''
      : written === 1
      ? t('ads_draft_kept_one', 'The line already written is kept.')
      : t('ads_draft_kept_many', 'The {{n}} lines already written are kept.', {
          n: written,
        });
  return (
    <div
      role="alert"
      className="flex flex-col gap-[16px] rounded-[12px] border border-[#f97066] bg-[#f97066]/10 px-[20px] py-[16px] md:flex-row md:items-center"
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 16 16"
        fill="none"
        className="shrink-0 text-[#f97066]"
        aria-hidden="true"
      >
        <path
          d="M8 2l6.5 11.5h-13L8 2Z"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path
          d="M8 6.5v3M8 11.5v.3"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      <div className="flex-1">
        <b className="block text-[16px] font-semibold">
          {t(
            'ads_draft_stopped_at',
            'The agent stopped at line {{n}} of {{total}}',
            {
              n: failure.line,
              total: AD_DRAFT_LINES.length,
            }
          )}
        </b>
        <span className="text-[14px] leading-[1.5] text-textItemBlur">
          {`${texts.banner[failure.reason]} ${kept}`.trim()}
        </span>
      </div>
      <div className="flex flex-wrap gap-[12px]">
        <button
          type="button"
          onClick={onContinue}
          className={`${buttonClass} border border-newTableBorder text-newTextColor`}
        >
          {t('ads_draft_continue', 'Continue by hand')}
        </button>
        {fix && (
          <Link
            href={fix.href}
            className={`${buttonClass} bg-btnSimple text-newTextColor`}
          >
            {fix.media
              ? t('ads_draft_open_media', 'Open Media')
              : t('ads_draft_open_brand', 'Open the Brand Hub')}
          </Link>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onRetry}
          className={`${buttonClass} bg-ai text-white`}
        >
          {t('ads_draft_try_again', 'Try again')}
        </button>
      </div>
    </div>
  );
};
