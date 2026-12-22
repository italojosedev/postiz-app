'use client';

import { FC, useState } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { hasExtension } from '@gitroom/helpers/utils/has.extension';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import {
  DraftApprovalItem,
  DraftApprovalRefusal,
  useProviderNames,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import { PlatformIcon } from '@gitroom/frontend/components/ui/platform.icon.component';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
} from '@gitroom/frontend/components/ui/icons';
import { AdAssetThumb } from '@gitroom/frontend/components/ads/ads.asset.thumb';
import {
  providerLabel,
  Translate,
} from '@gitroom/frontend/components/approvals/campaign.format';
import type { PanelAction } from '@gitroom/frontend/components/approvals/desktop/campaign.panel';

// The draft posts of the Approvals queue: the row of the desktop table, the
// body of the desktop panel, the card of the mobile deck, the confirms before
// a pass or a late approve and the outcome of each decision

export type DraftGesture = 'pass' | 'approve';

// A draft is approved as it is or passed; the other gestures are hidden
export const draftGestures: DraftGesture[] = ['pass', 'approve'];

export const draftGesture = (action: PanelAction) =>
  draftGestures.find((gesture) => gesture === action);

// The public preview page the calendar "Preview" button opens
export const draftHref = ({ id }: DraftApprovalItem) => `/p/${id}?share=true`;

// Its time has passed: approving publishes it right away
export const draftLate = ({ publishDate }: DraftApprovalItem) =>
  dayjs(publishDate).isBefore(dayjs());

const draftDate = ({ publishDate }: DraftApprovalItem) =>
  dayjs(publishDate).format('ddd, MMM D · h:mm A');

// The text of the post, one line per paragraph
export const draftText = ({ content }: DraftApprovalItem) =>
  stripHtmlValidation('normal', content || '', false, true).trim();

// A draft has no name: its first line stands for it
const draftName = (t: Translate, item: DraftApprovalItem) =>
  draftText(item).split('\n').find(Boolean) ||
  t('approvals_draft_no_text', 'Post without text');

type DraftMediaItem = DraftApprovalItem['media'][number];

const isVideo = ({ path }: DraftMediaItem) => hasExtension(path, 'mp4');

const playPath =
  'M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z';

// The play mark over the picture of a video
const VideoMark: FC<{ className?: string }> = ({ className }) => (
  <span
    className={clsx(
      'absolute flex items-center justify-center rounded-full bg-black/60 text-white',
      className
    )}
  >
    <svg viewBox="0 0 24 24" fill="currentColor" className="w-[55%] h-[55%]">
      <path d={playPath} />
    </svg>
  </span>
);

// The first media of the draft: its thumbnail or the image, a video without
// one by its first frame, marked as a video
const DraftThumb: FC<{ item: DraftApprovalItem }> = ({ item }) => {
  const [media] = item.media;
  if (!media) {
    return null;
  }
  const video = isVideo(media);
  return (
    <span className="relative block h-full w-full">
      <AdAssetThumb
        asset={{ ...media, kind: video ? 'VIDEO' : 'IMAGE' }}
        alt={item.channel.name}
      />
      {video && (
        <VideoMark className="start-[6px] bottom-[6px] w-[20px] h-[20px]" />
      )}
    </span>
  );
};

// The media as the feed shows it: in its own proportions, a video playing
// muted with its controls, several media one at a time. Keyed by the draft,
// so another draft starts on its first media
const DraftMedia: FC<{ item: DraftApprovalItem }> = ({ item }) => {
  const t = useT();
  const [index, setIndex] = useState(0);
  // a refresh can drop media under the one shown
  const media = item.media[index] || item.media[0];
  if (!media) {
    return null;
  }
  const total = item.media.length;
  const video = isVideo(media);
  const position = item.media.indexOf(media);
  const step = (by: number) => setIndex((position + by + total) % total);
  const arrow =
    'absolute top-1/2 -translate-y-1/2 w-[32px] h-[32px] rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80';

  return (
    <div className="relative shrink-0 h-[min(46vh,480px)] bg-black flex items-center justify-center overflow-hidden">
      {video ? (
        <video
          key={media.path}
          src={media.path}
          poster={media.thumbnail || undefined}
          autoPlay
          muted
          loop
          playsInline
          controls
          className="max-w-full max-h-full"
        />
      ) : (
        <img
          key={media.path}
          src={media.path}
          alt={item.channel.name}
          className="max-w-full max-h-full object-contain"
        />
      )}
      {video && (
        <span className="absolute top-3 start-3 h-[26px] ps-[6px] pe-[10px] rounded-full bg-black/60 text-white text-[12px] font-semibold flex items-center gap-[4px]">
          <svg
            viewBox="0 0 24 24"
            fill="currentColor"
            className="w-[14px] h-[14px]"
          >
            <path d={playPath} />
          </svg>
          {t('approvals_draft_video', 'Video')}
        </span>
      )}
      {total > 1 && (
        <>
          <span className="absolute top-3 end-3 h-[26px] px-[10px] rounded-full bg-black/60 text-white text-[12px] tabular-nums flex items-center">
            {t('approvals_draft_media_of', '{{n}} of {{total}}', {
              n: position + 1,
              total,
            })}
          </span>
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label={t('approvals_draft_previous_media', 'Previous media')}
            className={clsx(arrow, 'start-3')}
          >
            <ChevronLeftIcon size={18} className="rtl:rotate-180" />
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            aria-label={t('approvals_draft_next_media', 'Next media')}
            className={clsx(arrow, 'end-3')}
          >
            <ChevronRightIcon size={18} className="rtl:rotate-180" />
          </button>
        </>
      )}
    </div>
  );
};

const DraftChip: FC = () => {
  const t = useT();
  return (
    <span className="shrink-0 px-[6px] rounded-[4px] bg-[#ffac30]/15 border border-[#ffac30] text-[#ffac30] text-[11px]">
      {t('approvals_draft_kind', 'Draft')}
    </span>
  );
};

// The four cells of the desktop table row, in its Campaign, Budget, Render
// and Channels columns
export const DraftRowCells: FC<{ item: DraftApprovalItem }> = ({ item }) => {
  const t = useT();
  const network = useNetworkName();
  return (
    <>
      <span className="flex items-center gap-[12px] min-w-0">
        <span className="w-[56px] h-[56px] shrink-0 rounded-[8px] bg-newColColor overflow-hidden">
          <DraftThumb item={item} />
        </span>
        <span className="min-w-0 flex flex-col">
          <span className="flex items-center gap-[8px]">
            <b className="text-[15px] font-semibold truncate">
              {draftName(t, item)}
            </b>
            <DraftChip />
          </span>
          <small className="text-[12px] text-textItemBlur truncate">
            {item.organization.name} · {draftDate(item)}
          </small>
        </span>
      </span>
      <span className="text-[16px] font-semibold">{t('ads_none', '—')}</span>
      <span className="text-[16px] font-semibold">{t('ads_none', '—')}</span>
      <span className="flex items-center gap-[8px] min-w-0">
        <PlatformIcon
          identifier={item.channel.providerIdentifier}
          size={24}
          className="shrink-0"
          iconClassName="rounded-[6px]"
        />
        <span className="min-w-0 flex flex-col leading-tight">
          <small className="text-[12px] text-newTextColor truncate">
            {item.channel.name}
          </small>
          <small className="text-[11px] text-textItemBlur truncate">
            {network(item)}
          </small>
        </span>
      </span>
    </>
  );
};

// The media with the organization and kind chips over it
const DraftCover: FC<{ item: DraftApprovalItem; className: string }> = ({
  item,
  className,
}) => {
  const t = useT();
  return (
    <div className={`relative bg-newColColor ${className}`}>
      <span className="absolute inset-0">
        <DraftThumb item={item} />
      </span>
      <span className="absolute top-3 left-3 h-[26px] px-[10px] rounded-full bg-black/60 text-white text-[12px] font-semibold flex items-center">
        {item.organization.name}
      </span>
      <span className="absolute top-3 right-3 h-[26px] px-[10px] rounded-full bg-black/60 text-white text-[12px] flex items-center">
        {t('approvals_draft_kind', 'Draft')}
      </span>
    </div>
  );
};

// The amber box of a draft whose time has passed
const DraftLateBox: FC = () => {
  const t = useT();
  return (
    <div className="rounded-[12px] border border-[#ffac30] bg-[#ffac30]/10 p-[14px] text-[13px]">
      <b className="block text-[14px]">
        {t('approvals_draft_late', 'Its time has passed')}
      </b>
      <span className="text-textItemBlur">
        {t(
          'approvals_draft_late_note',
          'Approving it publishes the post right away.'
        )}
      </span>
    </div>
  );
};

// The social network of the draft's channel, by its name in the app
const useNetworkName = () => {
  const t = useT();
  const { data: providerNames } = useProviderNames();
  return (item: DraftApprovalItem) =>
    providerLabel(t, providerNames || {}, item.channel.providerIdentifier);
};

const useDraftSubtitle = () => {
  const network = useNetworkName();
  return (item: DraftApprovalItem) => `${network(item)} · ${draftDate(item)}`;
};

// The desktop panel of a draft, above its decision buttons: the post as the
// feed of its network shows it, the channel over its media and the caption
// under it
export const DraftPanelBody: FC<{
  item: DraftApprovalItem;
  onDetails: () => void;
}> = ({ item, onDetails }) => {
  const t = useT();
  const network = useNetworkName();
  const text = draftText(item);

  return (
    <>
      <div className="px-[20px] py-[14px] flex items-center gap-[12px]">
        <img
          src={item.channel.picture || '/no-picture.jpg'}
          alt=""
          className="shrink-0 w-[40px] h-[40px] rounded-full object-cover bg-newColColor"
        />
        <div className="flex-1 min-w-0">
          <h2 className="text-[15px] font-semibold truncate">
            {item.channel.name}
          </h2>
          <span className="flex items-center gap-[6px] text-[12px] text-textItemBlur min-w-0">
            <PlatformIcon
              identifier={item.channel.providerIdentifier}
              size={14}
              className="shrink-0"
              iconClassName="rounded-[3px]"
            />
            <span className="truncate">{network(item)}</span>
          </span>
        </div>
        <button
          type="button"
          onClick={onDetails}
          className="shrink-0 text-[13px] font-semibold underline underline-offset-[3px]"
        >
          {t('approvals_draft_open_preview', 'Open preview')}
        </button>
      </div>
      <DraftMedia key={item.id} item={item} />
      <div className="p-[20px] flex flex-col gap-[14px]">
        {draftLate(item) && <DraftLateBox />}
        {!!text && (
          <p className="text-[14px] leading-[1.55] whitespace-pre-wrap">
            {text}
          </p>
        )}
        <div className="flex flex-wrap gap-x-[12px] gap-y-[4px] text-[12px] text-textItemBlur tabular-nums">
          <span>{draftDate(item)}</span>
          <span>{item.organization.name}</span>
          <span>
            {t('approvals_draft_media', 'Media')} · {item.media.length}
          </span>
          <span>
            {t('approvals_draft_comments', 'Comments')} · {item.comments}
          </span>
        </div>
      </div>
    </>
  );
};

// The card of a draft in the mobile deck, in the layout of CampaignCard
export const DraftCard: FC<{
  item: DraftApprovalItem;
  onDetails: () => void;
}> = ({ item, onDetails }) => {
  const t = useT();
  const subtitle = useDraftSubtitle();
  const text = draftText(item);
  return (
    <article className="w-full h-full flex flex-col bg-newBgColorInner border border-newTableBorder rounded-[20px] overflow-hidden text-newTextColor">
      <DraftCover item={item} className="flex-1 min-h-[200px]" />
      <div className="p-4 flex flex-col gap-[14px]">
        <div className="min-w-0">
          <h2 className="text-[18px] font-semibold truncate">
            {item.channel.name}
          </h2>
          <span className="text-[13px] text-textItemBlur">
            {subtitle(item)}
          </span>
        </div>
        {draftLate(item) && <DraftLateBox />}
        {!!text && (
          <p className="text-[15px] leading-[1.5] overflow-hidden [display:-webkit-box] [-webkit-line-clamp:4] [-webkit-box-orient:vertical]">
            {text}
          </p>
        )}
        <div className="flex justify-end text-[13px]">
          <button
            type="button"
            className="text-newTextColor font-semibold underline"
            onClick={onDetails}
          >
            {t('campaign_details', 'Details')}
          </button>
        </div>
      </div>
    </article>
  );
};

// The confirm before a pass (the draft is deleted) and before approving a
// draft whose time has passed (it is published right away)
export const draftConfirmCopy = (
  t: Translate,
  item: DraftApprovalItem,
  gesture: DraftGesture
) =>
  ({
    pass: {
      title: t('approvals_draft_pass_title', 'Delete this draft?'),
      text: t(
        'approvals_draft_pass_confirm',
        'The draft for {{channel}} is deleted and leaves the calendar too.',
        { channel: item.channel.name }
      ),
      yes: t('approvals_draft_pass_yes', 'Yes, delete it'),
    },
    approve: {
      title: t('approvals_draft_late_title', 'Publish it now?'),
      text: t(
        'approvals_draft_late_confirm',
        'This draft was set for {{date}}, which has passed. Approving it publishes the post on {{channel}} right away.',
        { date: draftDate(item), channel: item.channel.name }
      ),
      yes: t('approvals_draft_late_yes', 'Yes, publish now'),
    },
  }[gesture]);

// The content is rendered inside the desktop modal or the mobile sheet, whose
// title is draftConfirmCopy().title
export const DraftConfirm: FC<{
  item: DraftApprovalItem;
  gesture: DraftGesture;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ item, gesture, onConfirm, onCancel }) => {
  const t = useT();
  const copy = draftConfirmCopy(t, item, gesture);
  return (
    <div className="flex flex-col gap-[12px] text-newTextColor">
      <p className="text-[14px] leading-[1.5] text-textItemBlur">{copy.text}</p>
      <button
        type="button"
        onClick={onConfirm}
        className={`h-[44px] rounded-[8px] text-[15px] font-[600] ${
          gesture === 'pass'
            ? 'bg-[#f97066] text-white'
            : 'bg-[#32d583] text-black'
        }`}
      >
        {copy.yes}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="h-[44px] text-[14px] font-[600]"
      >
        {t('ads_proposal_cancel_no', 'No, keep it')}
      </button>
    </div>
  );
};

// What a decision on a draft says
export const useDraftOutcome = () => {
  const t = useT();
  const vars = (item: DraftApprovalItem) => ({
    org: item.organization.name,
    channel: item.channel.name,
    date: draftDate(item),
  });

  const decided = (
    item: DraftApprovalItem,
    gesture: DraftGesture
  ): { title: string; body?: string } =>
    gesture === 'pass'
      ? {
          title: t(
            'approvals_draft_deleted_toast',
            'Draft deleted · {{org}} {{channel}}',
            vars(item)
          ),
        }
      : {
          title: t(
            'approvals_draft_approved_toast',
            'Approved · {{org}} {{channel}}',
            vars(item)
          ),
          body: draftLate(item)
            ? t('approvals_draft_publishing', 'The post is being published.')
            : t(
                'approvals_draft_on_calendar',
                'The post is on the calendar for {{date}}.',
                vars(item)
              ),
        };

  // A 404 or a 409 is a decision made elsewhere once the draft left the
  // list; still listed, it changed since it was opened
  const conflict = (listed: boolean) =>
    listed
      ? t(
          'approvals_ad_changed',
          'This changed since you opened it. Check it again.'
        )
      : t('approvals_draft_already_decided', 'This draft was already decided.');

  const refused = (item: DraftApprovalItem, refusal: DraftApprovalRefusal) =>
    refusal.problem === 'DISCONNECTED'
      ? t(
          'approvals_draft_disconnected',
          'Reconnect {{channel}} before approving this post.',
          vars(item)
        )
      : t(
          'approvals_draft_invalid',
          'This post cannot be scheduled: {{reason}}',
          { reason: refusal.reason || '' }
        );

  return { decided, refused, conflict };
};
