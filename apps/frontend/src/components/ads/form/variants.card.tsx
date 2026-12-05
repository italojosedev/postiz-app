'use client';

import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdAssetKind,
  AdAuthor,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { MadeBy } from '@gitroom/frontend/components/ads/made.by';
import { PlusIcon } from '@gitroom/frontend/components/ui/icons';

export const MAX_COPIES = 10;
export const MAX_ASSETS = 10;
export const COPY_NAME_MAX = 40;
export const COPY_TEXT_MAX = 2000;

export interface AdFormCopy {
  id?: string;
  name: string;
  text: string;
  author: AdAuthor;
  authorName: string | null;
}

export interface AdFormAsset {
  id?: string;
  mediaId: string;
  name: string;
  path: string;
  thumbnail: string | null;
  kind: AdAssetKind;
}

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
  onCopies,
  onAssets,
  onPickAssets,
}) => {
  const t = useT();
  const change = (index: number, value: Partial<AdFormCopy>) =>
    onCopies(copies.map((c, i) => (i === index ? { ...c, ...value } : c)));

  return (
    <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner">
      <div className="flex items-start justify-between gap-[12px] px-[20px] py-[14px] border-b border-newTableBorder">
        <div>
          <b className="text-[15px] font-semibold">
            {t('ads_variants', 'Variants')}
          </b>
          <div className="text-[12px] text-textItemBlur">
            {t(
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
          {copies.map((copy, index) => (
            <div
              key={copy.id || index}
              className="flex flex-col gap-[8px] rounded-[10px] border border-newTableBorder p-[12px]"
            >
              <div className="flex items-center gap-[8px]">
                <input
                  aria-label={t('ads_copy_name', 'Copy name')}
                  className={inputClass}
                  maxLength={COPY_NAME_MAX}
                  value={copy.name}
                  placeholder={t('ads_copy_name_ph', 'Name, like Short')}
                  onChange={(e) => change(index, { name: e.target.value })}
                />
                <MadeBy
                  by={copy.author === 'AI' ? 'ai' : 'human'}
                  name={
                    copy.author === 'AI'
                      ? t('ads_ai_agent', 'AI agent')
                      : copy.authorName || ''
                  }
                />
              </div>
              <textarea
                aria-label={t('ads_copy_text', 'Copy text')}
                className={`${inputClass} min-h-[72px]`}
                maxLength={COPY_TEXT_MAX}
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
                <button
                  type="button"
                  onClick={() => onCopies(copies.filter((_, i) => i !== index))}
                >
                  {t('ads_remove', 'Remove')}
                </button>
              </div>
            </div>
          ))}
          {copiesError && (
            <span className="text-[12px] text-[#f97066]">{copiesError}</span>
          )}
          {copies.length < MAX_COPIES && (
            <button
              type="button"
              onClick={() =>
                onCopies([
                  ...copies,
                  { name: '', text: '', author: 'HUMAN', authorName: null },
                ])
              }
              className="flex items-center justify-center gap-[6px] rounded-[10px] border border-dashed border-newTableBorder py-[10px] text-[13px] text-textItemBlur"
            >
              <PlusIcon size={14} />
              {t('ads_add_copy', 'Add a copy')}
            </button>
          )}
        </div>
        <div className="flex flex-col gap-[10px]">
          <span className="text-[14px]">{t('ads_assets', 'Assets')}</span>
          {assets.map((asset, index) => (
            <div
              key={asset.mediaId}
              className="flex items-center gap-[12px] rounded-[10px] border border-newTableBorder p-[8px]"
            >
              <div className="h-[44px] w-[44px] shrink-0 overflow-hidden rounded-[6px] bg-btnSimple">
                {(asset.thumbnail || asset.kind === 'IMAGE') && (
                  <img
                    alt=""
                    src={asset.thumbnail || asset.path}
                    className="h-full w-full object-cover"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1 text-[13px]">
                <b className="block truncate">{asset.name}</b>
                <span className="text-[12px] text-textItemBlur">
                  {t('ads_from_media', 'From Media')}
                </span>
              </div>
              <button
                type="button"
                className="text-[12px] text-textItemBlur"
                onClick={() => onAssets(assets.filter((_, i) => i !== index))}
              >
                {t('ads_remove', 'Remove')}
              </button>
            </div>
          ))}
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
