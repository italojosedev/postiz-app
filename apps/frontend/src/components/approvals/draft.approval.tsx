'use client';

import { FC } from 'react';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { hasExtension } from '@gitroom/helpers/utils/has.extension';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import {
  DraftApprovalItem,
  DraftApprovalRefusal,
  useProviderNames,
} from '@gitroom/frontend/components/approvals/approvals.hooks';
import { Stat } from '@gitroom/frontend/components/approvals/campaign.card';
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

// The first media of the draft: its thumbnail or the image, a video without
// one by its first frame
const DraftThumb: FC<{ item: DraftApprovalItem }> = ({ item }) => {
  const [media] = item.media;
  if (!media) {
    return null;
  }
  return (
    <AdAssetThumb
      asset={{
        ...media,
        kind: hasExtension(media.path, 'mp4') ? 'VIDEO' : 'IMAGE',
      }}
      alt={item.channel.name}
    />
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
      <span className="flex items-center gap-[6px] min-w-0">
        <span className="w-[24px] h-[24px] shrink-0 rounded-[6px] bg-newColColor flex items-center justify-center">
          <img
            src={`/icons/platforms/${item.channel.providerIdentifier}.png`}
            alt={item.channel.name}
            className="w-[14px] h-[14px]"
          />
        </span>
        <small className="text-[12px] text-textItemBlur truncate">
          {item.channel.name}
        </small>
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

const useDraftSubtitle = () => {
  const t = useT();
  const { data: providerNames } = useProviderNames();
  return (item: DraftApprovalItem) =>
    `${providerLabel(
      t,
      providerNames || {},
      item.channel.providerIdentifier
    )} · ${draftDate(item)}`;
};

// The desktop panel of a draft, above its decision buttons
export const DraftPanelBody: FC<{
  item: DraftApprovalItem;
  onDetails: () => void;
}> = ({ item, onDetails }) => {
  const t = useT();
  const subtitle = useDraftSubtitle();
  const text = draftText(item);

  return (
    <>
      <DraftCover item={item} className="shrink-0 h-[190px]" />
      <div className="p-[20px] flex flex-col gap-[14px]">
        <div className="flex items-start justify-between gap-[12px]">
          <div className="min-w-0">
            <h2 className="text-[20px] font-semibold">{item.channel.name}</h2>
            <span className="text-[13px] text-textItemBlur">
              {subtitle(item)}
            </span>
          </div>
          <button
            type="button"
            onClick={onDetails}
            className="shrink-0 text-[13px] font-semibold underline"
          >
            {t('approvals_draft_open_preview', 'Open preview')}
          </button>
        </div>
        {draftLate(item) && <DraftLateBox />}
        <div className="grid grid-cols-2 gap-[10px]">
          <Stat label={t('approvals_draft_media', 'Media')}>
            {item.media.length}
          </Stat>
          <Stat label={t('approvals_draft_comments', 'Comments')}>
            {item.comments}
          </Stat>
        </div>
        {!!text && (
          <div className="flex flex-col gap-[4px]">
            <small className="text-[13px] text-textItemBlur">
              {t('campaign_copy', 'Copy')}
            </small>
            <p className="text-[15px] leading-[1.5] whitespace-pre-wrap">
              {text}
            </p>
          </div>
        )}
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
