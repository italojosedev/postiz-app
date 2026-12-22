'use client';

import { FC, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { removeMarkdown } from '@gitroom/helpers/utils/remove.markdown';
import {
  BrandProduct,
  useBrandProducts,
} from '@gitroom/frontend/components/brand-hub/brand-hub.hooks';

type Translate = ReturnType<typeof useT>;

// One line of plain text: a list item of the plan notes or a sentence of a
// message. The Brand keeps its texts in Markdown
const oneLine = (text: string) =>
  removeMarkdown({ text: text || '' })
    .replace(/\s+/g, ' ')
    .trim();

// What a sequence message takes from a product: its pitch and its link
export const productPitch = (product: BrandProduct) =>
  [
    oneLine(product.valueProposition || product.description),
    product.landingUrl || '',
  ]
    .filter(Boolean)
    .join('\n');

// What the notes of a sales plan take from a product, as a branch of its map
export const productMarkdown = (t: Translate, product: BrandProduct) =>
  [
    `## ${oneLine(product.name)}`,
    ...[
      oneLine(product.description),
      product.valueProposition &&
        t('sales_brand_value', 'Value proposition: {{text}}', {
          text: oneLine(product.valueProposition),
          // markdown text, not HTML: i18next would escape / & < >
          interpolation: { escapeValue: false },
        }),
      product.landingUrl,
    ]
      .filter(Boolean)
      .map((line) => `- ${line}`),
  ].join('\n');

// The "Import from Brand" menu: the active products of the Brand; the one
// picked fills what the screen can take from it
export const BrandImportMenu: FC<{
  onPick: (product: BrandProduct) => void;
  className: string;
  // the side of the button the menu lines up with, so it stays on screen
  align: 'start' | 'end';
}> = ({ onPick, className, align }) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { data } = useBrandProducts();
  const products = (data || []).filter((product) => product.active);
  const item = 'px-[12px] py-[8px] text-left text-[13px] hover:bg-btnSimple';

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={className}
      >
        {t('sales_brand_import', 'Import from Brand')}
      </button>
      {open && (
        <div
          role="menu"
          className={clsx(
            'absolute z-10',
            align === 'start' ? 'start-0' : 'end-0',
            'mt-[4px] flex max-h-[260px] w-[240px] flex-col overflow-auto rounded-[8px] border border-newTableBorder bg-newBgColor'
          )}
        >
          {products.length ? (
            products.map((product) => (
              <button
                key={product.id}
                type="button"
                role="menuitem"
                className={clsx(item, 'flex flex-col')}
                onClick={() => {
                  setOpen(false);
                  onPick(product);
                }}
              >
                <span className="font-[600] truncate">{product.name}</span>
                {!!product.valueProposition && (
                  <span className="text-[12px] text-textItemBlur truncate">
                    {oneLine(product.valueProposition)}
                  </span>
                )}
              </button>
            ))
          ) : (
            <div className="flex flex-col gap-[6px] px-[12px] py-[10px] text-[13px]">
              <span className="text-textItemBlur">
                {t('sales_brand_no_products', 'No products in the Brand yet.')}
              </span>
              <Link href="/brand" className="font-[600] underline">
                {t('sales_brand_open', 'Add one in Brand')}
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
