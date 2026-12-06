'use client';

import { FC, ReactNode } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdDraftSources,
  AdOrganization,
} from '@gitroom/frontend/components/ads/ads.hooks';

export const AD_BRIEF_MAX = 2000;

export type AdFormMode = 'manual' | 'ai';

// "Write it yourself | Draft with the AI agent" (Ruling B-10)
export const DraftModeSegment: FC<{
  mode: AdFormMode;
  // While the agent writes (the draft or a copy), the mode stays as it is
  locked: boolean;
  note?: string;
  onMode: (mode: AdFormMode) => void;
}> = ({ mode, locked, note, onMode }) => {
  const t = useT();
  const options: { value: AdFormMode; label: string }[] = [
    { value: 'manual', label: t('ads_mode_manual', 'Write it yourself') },
    { value: 'ai', label: t('ads_mode_ai', 'Draft with the AI agent') },
  ];
  return (
    <div className="flex items-center gap-[12px]">
      <div className="flex shrink-0 rounded-[8px] border border-newTableBorder p-[3px]">
        {options.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            disabled={locked && value !== mode}
            onClick={() => onMode(value)}
            className={`h-[34px] whitespace-nowrap rounded-[6px] px-[12px] text-[14px] font-medium disabled:opacity-50 ${
              mode === value
                ? 'bg-boxFocused text-textItemFocused'
                : 'text-textItemBlur'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {note && (
        <div className="flex-1 text-[13px] text-textItemBlur">{note}</div>
      )}
    </div>
  );
};

const Chip: FC<{ dashed?: boolean; children: ReactNode }> = ({
  dashed,
  children,
}) => (
  <span
    className={`inline-flex h-[26px] items-center rounded-full px-[10px] text-[12px] font-semibold ${
      dashed
        ? 'border border-dashed border-newTableBorder text-textItemBlur'
        : 'bg-btnSimple'
    }`}
  >
    {children}
  </span>
);

// "The agent read" chips; "Media, next" until the assets line is written
export const DraftSourceChips: FC<{
  sources: AdDraftSources | null;
  mediaNext: boolean;
}> = ({ sources, mediaNext }) => {
  const t = useT();
  const chips = [
    ...(sources?.brandVoice ? [t('ads_draft_read_voice', 'Brand Voice')] : []),
    ...(sources?.positioning
      ? [t('ads_draft_read_positioning', 'Positioning')]
      : []),
    ...(sources?.productName
      ? [
          t('ads_draft_read_product', 'Product · {{name}}', {
            name: sources.productName,
          }),
        ]
      : []),
    ...(!mediaNext && typeof sources?.mediaCount === 'number'
      ? [
          t('ads_draft_read_media', 'Media · {{n}} files', {
            n: sources.mediaCount,
          }),
        ]
      : []),
  ];
  if (!chips.length && !mediaNext) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-[8px]">
      <span className="me-[4px] text-[12px] text-textItemBlur">
        {t('ads_draft_read', 'The agent read')}
      </span>
      {chips.map((chip) => (
        <Chip key={chip}>{chip}</Chip>
      ))}
      {mediaNext && (
        <Chip dashed>{t('ads_draft_read_media_next', 'Media, next')}</Chip>
      )}
    </div>
  );
};

// What the person asked the agent for. The organization is chosen only before
// the first draft; the brief can be changed for "Draft again"
export const BriefCard: FC<{
  organizations: AdOrganization[];
  organizationId: string;
  // Left out once the campaign exists
  onOrganization?: (id: string) => void;
  brief: string;
  readOnly: boolean;
  onBrief: (brief: string) => void;
  chips?: ReactNode;
  action?: ReactNode;
}> = ({
  organizations,
  organizationId,
  onOrganization,
  brief,
  readOnly,
  onBrief,
  chips,
  action,
}) => {
  const t = useT();
  return (
    <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner">
      <div className="border-b border-newTableBorder px-[20px] py-[14px]">
        <b className="text-[15px] font-semibold">{t('ads_brief', 'Brief')}</b>
        <div className="text-[12px] text-textItemBlur">
          {t('ads_brief_note', 'What you asked the agent for.')}
        </div>
      </div>
      <div className="flex flex-col gap-[14px] p-[20px]">
        <div className="flex flex-col gap-[16px] md:flex-row md:items-start">
          <div className="flex flex-col gap-[6px] md:w-[260px] md:shrink-0">
            <label htmlFor="ads-brief-org" className="text-[14px]">
              {t('ads_organization', 'Organization')}
            </label>
            <select
              id="ads-brief-org"
              disabled={!onOrganization}
              className="w-full rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[10px] text-[14px] text-newTextColor outline-none disabled:opacity-70"
              value={organizationId}
              onChange={(e) => onOrganization?.(e.target.value)}
            >
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-1 flex-col gap-[6px]">
            <label htmlFor="ads-brief" className="text-[14px]">
              {t('ads_brief_label', 'What do you want to advertise?')}
            </label>
            <textarea
              id="ads-brief"
              maxLength={AD_BRIEF_MAX}
              readOnly={readOnly}
              placeholder={t(
                'ads_brief_ph',
                'For example: promote the student plan before the semester starts, around $25 a day.'
              )}
              className={`min-h-[74px] w-full rounded-[8px] border border-newTableBorder bg-newBgColor px-[16px] py-[11px] text-[14px] leading-[1.5] outline-none ${
                readOnly ? 'text-textItemBlur' : 'text-newTextColor'
              }`}
              value={brief}
              onChange={(e) => onBrief(e.target.value)}
            />
          </div>
        </div>
        {(chips || action) && (
          <div className="flex flex-wrap items-center gap-[8px]">
            <div className="flex-1">{chips}</div>
            {action}
          </div>
        )}
      </div>
    </section>
  );
};
