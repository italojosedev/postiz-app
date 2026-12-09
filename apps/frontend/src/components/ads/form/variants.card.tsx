'use client';

import { AdAssetThumb } from '@gitroom/frontend/components/ads/ads.asset.thumb';
import { FC, ReactNode } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdAssetKind,
  AdAuthor,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { MadeBy } from '@gitroom/frontend/components/ads/made.by';
import { PlusIcon } from '@gitroom/frontend/components/ui/icons';
import { Spinner } from '@gitroom/frontend/components/ads/form/ai/draft.lines';

export const MAX_COPIES = 10;
export const MAX_ASSETS = 10;
export const COPY_NAME_MAX = 40;
export const COPY_TEXT_MAX = 2000;
// The longest text the agent rewrites (MAX_AD_COPY_REWRITE of the backend)
export const COPY_REWRITE_MAX = 600;

export interface AdFormCopy {
  id?: string;
  name: string;
  text: string;
  author: AdAuthor;
  authorName: string | null;
  // Set while the text is the one the agent wrote through "Rewrite with AI" or
  // "Write another", so the save keeps it AI (Ruling B-7)
  originalAiText?: string;
  // Only the screen that edits a running campaign sets these
  enabled?: boolean;
  pending?: boolean;
  locked?: boolean;
  codes?: string;
}

export interface AdFormAsset {
  id?: string;
  mediaId: string;
  name: string;
  path: string;
  thumbnail: string | null;
  kind: AdAssetKind;
  enabled?: boolean;
  pending?: boolean;
}

// The copy the agent is writing: into the copy at index, or a new one after it
export interface AdCopyWrite {
  index: number;
  another: boolean;
}

export const Toggle: FC<{
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}> = ({ checked, label, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative h-[20px] w-[36px] shrink-0 rounded-full transition-colors ${
      checked ? 'bg-btnPrimary' : 'bg-btnSimple'
    }`}
  >
    <span
      className={`absolute top-1/2 h-[14px] w-[14px] -translate-y-1/2 rounded-full bg-white transition-all ${
        checked ? 'start-[19px]' : 'start-[2px]'
      }`}
    />
  </button>
);

const inputClass =
  'w-full rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[14px] text-newTextColor outline-none';

export const VariantsCard: FC<{
  copies: AdFormCopy[];
  assets: AdFormAsset[];
  counter: string;
  failed: boolean;
  copiesError?: string;
  copyTextErrors?: number[];
  assetsError?: string;
  googleMax?: number;
  // A running campaign: rows switch on and off, only waiting rows can be removed
  running?: boolean;
  note?: string;
  // The id of a copy's text area by copy id, so a line of an agent draft can
  // open it (Ruling B-9)
  copyFieldIds?: Record<string, string>;
  // "Rewrite with AI" and "Write another" (#5); the running edit leaves it out
  ai?: {
    writing: AdCopyWrite | null;
    onWrite: (write: AdCopyWrite) => void;
  };
  // The V2 editor (C5-12 #9): a tag beside a copy's name and a line under its
  // text; a line under an asset's name and an action beside it
  copyExtra?: (
    copy: AdFormCopy,
    index: number
  ) => { tag?: ReactNode; note?: ReactNode };
  assetExtra?: (
    asset: AdFormAsset,
    index: number
  ) => { note?: ReactNode; action?: ReactNode };
  onCopies: (copies: AdFormCopy[]) => void;
  onAssets: (assets: AdFormAsset[]) => void;
  onPickAssets: () => void;
}> = ({
  copies,
  assets,
  counter,
  failed,
  copiesError,
  copyTextErrors = [],
  assetsError,
  googleMax,
  running,
  note,
  copyFieldIds = {},
  ai,
  copyExtra,
  assetExtra,
  onCopies,
  onAssets,
  onPickAssets,
}) => {
  const t = useT();
  const change = (index: number, value: Partial<AdFormCopy>) =>
    onCopies(copies.map((c, i) => (i === index ? { ...c, ...value } : c)));
  const changeAsset = (index: number, value: Partial<AdFormAsset>) =>
    onAssets(assets.map((a, i) => (i === index ? { ...a, ...value } : a)));
  const removable = (row: { id?: string; pending?: boolean }) =>
    !running || row.pending || !row.id;
  // While the agent writes, the list keeps its order so the copy lands in place
  const writing = (!running && ai?.writing) || null;
  const aiButton = (
    index: number,
    another: boolean,
    label: string,
    disabled = false
  ) => {
    const busy = writing?.index === index && writing.another === another;
    return (
      <button
        type="button"
        aria-busy={busy}
        disabled={!!writing || disabled}
        onClick={() => ai?.onWrite({ index, another })}
        className="flex items-center gap-[6px] disabled:opacity-50"
      >
        {busy && <Spinner />}
        {label}
      </button>
    );
  };
  const pendingMarker = (
    <span className="rounded-full bg-[#ffac30]/15 px-[8px] py-[2px] text-[11px] text-[#ffac30]">
      {t('ads_pending_marker', 'Waiting for approval')}
    </span>
  );

  return (
    <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner">
      <div className="flex items-start justify-between gap-[12px] px-[20px] py-[14px] border-b border-newTableBorder">
        <div>
          <b className="text-[15px] font-semibold">
            {t('ads_variants', 'Variants')}
          </b>
          <div className="text-[12px] text-textItemBlur">
            {note ||
              t(
                'ads_variants_note',
                'Every copy is paired with every asset. Each pair is tracked on its own.'
              )}
          </div>
        </div>
        <span
          className={`text-[13px] ${
            failed ? 'text-[#f97066]' : 'text-textItemBlur'
          }`}
        >
          {counter}
        </span>
      </div>
      <div className="grid gap-[20px] p-[20px] md:grid-cols-2">
        <div className="flex flex-col gap-[10px]">
          <span className="text-[14px]">{t('ads_copies', 'Copies')}</span>
          {copies.map((copy, index) => {
            const extra = copyExtra?.(copy, index);
            return (
              <div
                key={copy.id || index}
                data-copy={index}
                className={`flex flex-col gap-[8px] rounded-[10px] border p-[12px] ${
                  copy.author === 'AI' && !running
                    ? 'border-ai/50'
                    : 'border-newTableBorder'
                } ${copy.enabled === false ? 'opacity-60' : ''}`}
              >
                <div className="flex items-center gap-[8px]">
                  <input
                    aria-label={t('ads_copy_name', 'Copy name')}
                    className={inputClass}
                    maxLength={COPY_NAME_MAX}
                    readOnly={writing?.index === index && !writing.another}
                    value={copy.name}
                    placeholder={t('ads_copy_name_ph', 'Name, like Short')}
                    onChange={(e) => change(index, { name: e.target.value })}
                  />
                  {extra?.tag}
                  <MadeBy
                    by={copy.author === 'AI' ? 'ai' : 'human'}
                    name={
                      copy.author === 'AI'
                        ? t('ads_ai_agent', 'AI agent')
                        : copy.authorName || ''
                    }
                  />
                  {running && (
                    <Toggle
                      checked={copy.enabled !== false}
                      label={
                        copy.name ||
                        t('ads_copy_default_name', 'Copy {{n}}', {
                          n: index + 1,
                        })
                      }
                      onChange={(enabled) => change(index, { enabled })}
                    />
                  )}
                </div>
                <textarea
                  id={copy.id ? copyFieldIds[copy.id] : undefined}
                  aria-label={t('ads_copy_text', 'Copy text')}
                  className={`${inputClass} min-h-[72px]`}
                  maxLength={COPY_TEXT_MAX}
                  readOnly={
                    copy.locked ||
                    (writing?.index === index && !writing.another)
                  }
                  value={copy.text}
                  onChange={(e) => change(index, { text: e.target.value })}
                />
                {copyTextErrors.includes(index) && (
                  <span className="text-[12px] text-[#f97066]">
                    {t(
                      'ads_copy_text_required',
                      'Write the text or remove this copy.'
                    )}
                  </span>
                )}
                {extra?.note}
                <div className="flex items-center justify-between text-[12px] text-textItemBlur">
                  <span
                    className={
                      googleMax && copy.text.length > googleMax
                        ? 'text-[#ffac30]'
                        : ''
                    }
                  >
                    {t('ads_characters', '{{n}} characters', {
                      n: copy.text.length,
                    })}
                  </span>
                  {running && (
                    <span className="flex items-center gap-[8px]">
                      {copy.codes}
                      {copy.pending && pendingMarker}
                    </span>
                  )}
                  <span className="flex items-center gap-[12px]">
                    {ai &&
                      !running &&
                      (copy.author === 'AI'
                        ? copies.length < MAX_COPIES &&
                          aiButton(
                            index,
                            true,
                            t('ads_copy_write_another', 'Write another')
                          )
                        : aiButton(
                            index,
                            false,
                            copy.text.trim()
                              ? t('ads_copy_rewrite_ai', 'Rewrite with AI')
                              : t('ads_copy_write_ai', 'Write with AI'),
                            copy.text.trim().length > COPY_REWRITE_MAX
                          ))}
                    {removable(copy) && (
                      <button
                        type="button"
                        disabled={!!writing}
                        onClick={() =>
                          onCopies(copies.filter((_, i) => i !== index))
                        }
                        className="disabled:opacity-50"
                      >
                        {t('ads_remove', 'Remove')}
                      </button>
                    )}
                  </span>
                </div>
              </div>
            );
          })}
          {copiesError && (
            <span className="text-[12px] text-[#f97066]">{copiesError}</span>
          )}
          {copies.length < MAX_COPIES && (
            <button
              type="button"
              disabled={!!writing}
              onClick={() =>
                onCopies([
                  ...copies,
                  {
                    name: '',
                    text: '',
                    author: 'HUMAN',
                    authorName: null,
                    ...(running ? { enabled: true, pending: true } : {}),
                  },
                ])
              }
              className="flex items-center justify-center gap-[6px] rounded-[10px] border border-dashed border-newTableBorder py-[10px] text-[13px] text-textItemBlur disabled:opacity-50"
            >
              <PlusIcon size={14} />
              {t('ads_add_copy', 'Add a copy')}
            </button>
          )}
        </div>
        <div
          id="ads-field-assets"
          tabIndex={-1}
          className="flex flex-col gap-[10px] outline-none"
        >
          <span className="text-[14px]">{t('ads_assets', 'Assets')}</span>
          {assets.map((asset, index) => {
            const extra = assetExtra?.(asset, index);
            return (
              <div
                key={asset.mediaId}
                className={`flex items-center gap-[12px] rounded-[10px] border border-newTableBorder p-[8px] ${
                  asset.enabled === false ? 'opacity-60' : ''
                }`}
              >
                <div className="h-[44px] w-[44px] shrink-0 overflow-hidden rounded-[6px] bg-btnSimple">
                  <AdAssetThumb asset={asset} />
                </div>
                <div className="min-w-0 flex-1 text-[13px]">
                  <b className="block truncate">{asset.name}</b>
                  {running && asset.pending ? (
                    pendingMarker
                  ) : extra?.note ? (
                    extra.note
                  ) : (
                    <span className="text-[12px] text-textItemBlur">
                      {t('ads_from_media', 'From Media')}
                    </span>
                  )}
                </div>
                {extra?.action}
                {removable(asset) && (
                  <button
                    type="button"
                    className="text-[12px] text-textItemBlur"
                    onClick={() =>
                      onAssets(assets.filter((_, i) => i !== index))
                    }
                  >
                    {t('ads_remove', 'Remove')}
                  </button>
                )}
                {running && (
                  <Toggle
                    checked={asset.enabled !== false}
                    label={asset.name}
                    onChange={(enabled) => changeAsset(index, { enabled })}
                  />
                )}
              </div>
            );
          })}
          {assetsError && (
            <span className="text-[12px] text-[#f97066]">{assetsError}</span>
          )}
          {assets.length < MAX_ASSETS && (
            <button
              type="button"
              onClick={onPickAssets}
              className={`flex items-center justify-center gap-[6px] rounded-[10px] border border-dashed py-[10px] text-[13px] ${
                assetsError
                  ? 'border-[#f97066] text-[#f97066]'
                  : 'border-newTableBorder text-textItemBlur'
              }`}
            >
              <PlusIcon size={14} />
              {t('ads_add_from_media', 'Add from Media')}
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
