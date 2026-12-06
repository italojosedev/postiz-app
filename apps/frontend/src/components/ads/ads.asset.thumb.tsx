'use client';

import { FC } from 'react';
import { AdAssetKind } from '@gitroom/frontend/components/ads/ads.hooks';

// A picture of the asset: its thumbnail, else the file itself. A video without
// a thumbnail shows its first frame
export const AdAssetThumb: FC<{
  asset: { path: string; thumbnail: string | null; kind: AdAssetKind };
  alt?: string;
}> = ({ asset, alt = '' }) =>
  asset.thumbnail || asset.kind === 'IMAGE' ? (
    <img
      alt={alt}
      src={asset.thumbnail || asset.path}
      className="h-full w-full object-cover"
    />
  ) : (
    <video
      src={`${asset.path}#t=0.1`}
      preload="metadata"
      muted
      className="h-full w-full object-cover"
    />
  );
