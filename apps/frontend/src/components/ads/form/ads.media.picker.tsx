'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useAdMedia } from '@gitroom/frontend/components/ads/ads.hooks';
import type { AdFormAsset } from '@gitroom/frontend/components/ads/form/variants.card';

// The Media of the organization chosen in the form, not of the current one
export const AdsMediaPicker: FC<{
  orgId: string;
  picked: string[];
  room: number;
  onAdd: (assets: AdFormAsset[]) => void;
  close: () => void;
}> = ({ orgId, picked, room, onAdd, close }) => {
  const t = useT();
  const [page, setPage] = useState(1);
  const [chosen, setChosen] = useState<AdFormAsset[]>([]);
  const { data } = useAdMedia(orgId, page);

  const toggle = (asset: AdFormAsset) =>
    setChosen(
      chosen.some((c) => c.mediaId === asset.mediaId)
        ? chosen.filter((c) => c.mediaId !== asset.mediaId)
        : chosen.length < room
        ? [...chosen, asset]
        : chosen
    );

  return (
    <div className="flex flex-col gap-[16px] text-newTextColor">
      {data && !data.results.length && (
        <span className="text-[13px] text-textItemBlur">
          {t(
            'ads_media_empty',
            'This organization has no images or videos yet.'
          )}
        </span>
      )}
      <div className="grid grid-cols-3 gap-[10px] md:grid-cols-4">
        {(data?.results || []).map((media) => {
          const asset: AdFormAsset = {
            mediaId: media.id,
            name: media.name,
            path: media.path,
            thumbnail: media.thumbnail,
            kind: media.type === 'video' ? 'VIDEO' : 'IMAGE',
          };
          const already = picked.includes(media.id);
          const selected = chosen.some((c) => c.mediaId === media.id);
          return (
            <button
              key={media.id}
              type="button"
              disabled={already}
              aria-pressed={selected}
              onClick={() => toggle(asset)}
              className={`relative aspect-square overflow-hidden rounded-[8px] border-2 bg-btnSimple ${
                selected ? 'border-btnPrimary' : 'border-transparent'
              } ${already ? 'opacity-40' : ''}`}
            >
              {(asset.thumbnail || asset.kind === 'IMAGE') && (
                <img
                  alt={media.name}
                  src={asset.thumbnail || asset.path}
                  className="h-full w-full object-cover"
                />
              )}
              {asset.kind === 'VIDEO' && (
                <span className="absolute bottom-[4px] start-[4px] rounded bg-black/60 px-[5px] text-[10px] text-white">
                  {t('ads_video', 'Video')}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!!data && data.pages > 1 && (
        <div className="flex items-center justify-center gap-[12px] text-[13px]">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            {t('ads_previous', 'Previous')}
          </button>
          <span>
            {t('ads_page_of', '{{page}} of {{pages}}', {
              page,
              pages: data.pages,
            })}
          </span>
          <button
            type="button"
            disabled={page >= data.pages}
            onClick={() => setPage(page + 1)}
          >
            {t('ads_next', 'Next')}
          </button>
        </div>
      )}
      <div className="flex justify-end gap-[8px]">
        <button
          type="button"
          onClick={close}
          className="h-[40px] rounded-[8px] bg-btnSimple px-[16px] text-[14px]"
        >
          {t('ads_cancel', 'Cancel')}
        </button>
        <button
          type="button"
          disabled={!chosen.length}
          onClick={() => {
            onAdd(chosen);
            close();
          }}
          className="h-[40px] rounded-[8px] bg-btnPrimary px-[16px] text-[14px] text-white disabled:opacity-50"
        >
          {t('ads_add', 'Add')}
        </button>
      </div>
    </div>
  );
};
