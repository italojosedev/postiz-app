'use client';

import React, { FC, ReactNode, useCallback, useMemo } from 'react';
import clsx from 'clsx';
import copy from 'copy-to-clipboard';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  BrandPartSize,
  useBrandExport,
} from '@gitroom/frontend/components/brand-hub/brand-hub.hooks';

export type BrandExportLinkTab =
  | 'visual-identity'
  | 'brand-voice'
  | 'positioning'
  | 'products';

const CheckIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
    <path
      d="m8 12.5 2.5 2.5L16 9.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const EmptyCircleIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
    <circle
      cx="12"
      cy="12"
      r="9"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeDasharray="3 3"
    />
  </svg>
);

const FileIcon = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
    <path
      d="M6.5 3h7L19 8.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3Z"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path
      d="M13.5 3v5.5H19M8.5 13h7M8.5 16.5h5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const Card: FC<{
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}> = ({ title, subtitle, actions, children }) => (
  <div className="border border-newBorder rounded-[8px] overflow-hidden">
    <div className="min-h-[52px] flex flex-wrap items-center gap-[12px] px-[16px] py-[10px] border-b border-newBorder bg-newTableHeader">
      <div className="flex-1 min-w-0">
        <div className="font-[600]">{title}</div>
        {!!subtitle && (
          <div className="text-[12px] text-textItemBlur mt-[2px] break-words">
            {subtitle}
          </div>
        )}
      </div>
      {actions}
    </div>
    {children}
  </div>
);

const IncludedRow: FC<{
  label: string;
  value?: string;
  action?: { label: string; onClick: () => void };
}> = ({ label, value, action }) => (
  <div className="flex items-center gap-[12px] px-[16px] py-[12px] border-b border-newBorder last:border-b-0">
    <div className={clsx(value ? 'text-green-500' : 'text-textItemBlur')}>
      {value ? <CheckIcon /> : <EmptyCircleIcon />}
    </div>
    <div className={clsx('flex-1 min-w-0', !value && 'text-textItemBlur')}>
      {label}
    </div>
    {!!value && <div className="text-[12px] text-textItemBlur">{value}</div>}
    {!!action && (
      <button
        type="button"
        onClick={action.onClick}
        className="text-[13px] font-[600] text-btnPrimary hover:underline"
      >
        {action.label}
      </button>
    )}
  </div>
);

export const BrandContextExport: FC<{
  onOpenTab: (tab: BrandExportLinkTab) => void;
}> = ({ onOpenTab }) => {
  const t = useT();
  const toaster = useToaster();
  const { backendUrl } = useVariables();
  const { data, error } = useBrandExport();

  const url = `${backendUrl}/public/v1/context/export`;
  const curl = `curl -H "Authorization: Bearer <YOUR_API_KEY>" "${url}"`;

  // a refused request leaves its error body in the cache, not the export
  const exportData = typeof data?.markdown === 'string' ? data : undefined;
  const brandVoice = exportData?.included?.brandVoice ?? null;
  const positioning = exportData?.included?.positioning ?? null;
  const visualIdentity = exportData?.included?.visualIdentity ?? null;
  const products = exportData?.included?.products ?? null;
  const empty = !brandVoice && !positioning && !visualIdentity && !products;

  const copyText = useCallback(
    (text: string, message: string) => () => {
      if (!copy(text)) {
        toaster.show(
          t('brand_export_copy_failed', 'Could not copy to the clipboard.'),
          'warning'
        );
        return;
      }
      toaster.show(message, 'success');
    },
    [toaster, t]
  );

  const download = useCallback(() => {
    if (!exportData) {
      return;
    }
    const href = URL.createObjectURL(
      new Blob([exportData.markdown], { type: 'text/markdown;charset=utf-8' })
    );
    const link = document.createElement('a');
    link.href = href;
    link.download = 'brand-context.md';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }, [exportData]);

  const lines = useMemo(
    () => (exportData ? exportData.markdown.split('\n') : []),
    [exportData]
  );

  if (!data && !error) {
    return null;
  }

  const words = (part: BrandPartSize | null) =>
    part
      ? t('brand_words', '{{count}} words', {
          count: part.words,
        })
      : undefined;

  const header = (
    <div>
      <h3 className="text-[20px]">
        {t('brand_context_export', 'Context Export')}
      </h3>
      <div className="text-textItemBlur mt-[4px]">
        {t(
          'brand_export_subtitle',
          'Everything in the Brand Hub as one Markdown file, built on request. Point Claude, Cursor or your own scripts at it.'
        )}
      </div>
    </div>
  );

  if (!exportData) {
    return (
      <div className="flex flex-col gap-[16px]">
        {header}
        <div className="flex flex-col items-center justify-center text-center p-[48px] border border-newBorder rounded-[8px] text-textItemBlur">
          {t('brand_export_load_failed', 'The export could not be loaded.')}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[16px]">
      {header}
      <div className="flex items-start gap-[16px] mobile:flex-col">
        <div className="flex flex-col gap-[16px] w-[440px] max-w-full shrink-0 mobile:w-full">
          <Card
            title={t('brand_export_endpoint', 'Endpoint')}
            subtitle={t(
              'brand_export_returns_markdown',
              'Returns text/markdown'
            )}
          >
            <div className="flex flex-col gap-[12px] p-[16px]">
              <div className="flex flex-wrap items-center gap-[12px]">
                <div className="w-full min-w-0 flex items-center gap-[10px] px-[12px] h-[40px] rounded-[8px] bg-newColColor">
                  <span className="px-[8px] py-[2px] rounded-[4px] bg-btnPrimary text-white text-[11px] font-[700]">
                    GET
                  </span>
                  <span
                    data-testid="brand-export-url"
                    className="font-mono text-[13px] truncate"
                    title={url}
                  >
                    {url}
                  </span>
                </div>
                <Button
                  secondary={true}
                  className="rounded-[8px]"
                  onClick={copyText(
                    url,
                    t('brand_export_url_copied', 'URL copied to clipboard')
                  )}
                >
                  {t('brand_export_copy_url', 'Copy URL')}
                </Button>
                <Button
                  secondary={true}
                  className="rounded-[8px]"
                  onClick={copyText(
                    curl,
                    t(
                      'brand_export_curl_copied',
                      'curl command copied to clipboard'
                    )
                  )}
                >
                  {t('brand_export_copy_curl', 'Copy curl')}
                </Button>
              </div>
              <div className="text-[12px] text-textItemBlur">
                {empty
                  ? t(
                      'brand_export_hint_empty',
                      'The endpoint already works. It returns an empty file until a section is filled in.'
                    )
                  : t(
                      'brand_export_hint',
                      'Send your API key as a Bearer token. You can find it under Settings > Agents / Dev.'
                    )}
              </div>
              <div className="text-[12px] text-textItemBlur">
                {t(
                  'brand_export_public_urls',
                  'Any URL listed in this file can be opened by anyone who has it.'
                )}
              </div>
            </div>
          </Card>
          <Card
            title={t('brand_export_included', 'Included')}
            subtitle={
              empty
                ? t(
                    'brand_export_included_empty',
                    'Nothing yet. Fill in a section to add it to the file.'
                  )
                : t(
                    'brand_export_included_subtitle',
                    'Edit a section to change what the file says.'
                  )
            }
          >
            <IncludedRow
              label={t('brand_voice', 'Brand Voice')}
              value={words(brandVoice)}
              action={
                brandVoice
                  ? undefined
                  : {
                      label: t('brand_export_write_it', 'Write it'),
                      onClick: () => onOpenTab('brand-voice'),
                    }
              }
            />
            <IncludedRow
              label={t('brand_positioning', 'Positioning')}
              value={words(positioning)}
              action={
                positioning
                  ? undefined
                  : {
                      label: t('brand_export_write_it', 'Write it'),
                      onClick: () => onOpenTab('positioning'),
                    }
              }
            />
            <IncludedRow
              label={t('brand_visual_identity', 'Visual Identity')}
              value={
                !visualIdentity
                  ? undefined
                  : visualIdentity.lines === 1
                  ? t('brand_export_value_one', '1 value')
                  : t('brand_export_values', '{{count}} values', {
                      count: visualIdentity.lines,
                    })
              }
              action={
                visualIdentity
                  ? undefined
                  : {
                      label: t('brand_export_set_it_up', 'Set it up'),
                      onClick: () => onOpenTab('visual-identity'),
                    }
              }
            />
            <IncludedRow
              label={t('brand_products', 'Products')}
              value={
                !products
                  ? undefined
                  : products.count === 1
                  ? t('brand_export_product_one', '1 product')
                  : t('brand_export_products', '{{count}} products', {
                      count: products.count,
                    })
              }
              action={
                products
                  ? undefined
                  : {
                      label: t('brand_export_manage_products', 'Manage products'),
                      onClick: () => onOpenTab('products'),
                    }
              }
            />
          </Card>
        </div>
        <div className="flex-1 min-w-0 mobile:w-full">
          <Card
            title={t('brand_preview', 'Preview')}
            subtitle={
              <span data-testid="brand-export-meta">
                {empty
                  ? t('brand_export_meta_empty', 'brand-context.md · empty')
                  : t(
                      'brand_export_meta',
                      'brand-context.md · {{chars}} characters · about {{tokens}} tokens (approximate)',
                      {
                        chars: exportData.chars.toLocaleString('en-US'),
                        tokens: exportData.tokensApprox.toLocaleString('en-US'),
                      }
                    )}
              </span>
            }
            actions={
              <div className="flex gap-[8px]">
                <Button
                  secondary={true}
                  className="rounded-[8px]"
                  disabled={empty}
                  onClick={copyText(
                    exportData.markdown,
                    t(
                      'brand_export_markdown_copied',
                      'Markdown copied to clipboard'
                    )
                  )}
                >
                  {t('brand_export_copy_markdown', 'Copy Markdown')}
                </Button>
                <Button
                  className="rounded-[8px]"
                  disabled={empty}
                  onClick={download}
                >
                  {t('brand_export_download', 'Download .md')}
                </Button>
              </div>
            }
          >
            {empty ? (
              <div className="flex flex-col items-center justify-center gap-[12px] text-center p-[48px]">
                <div className="w-[64px] h-[64px] rounded-full bg-newColColor flex items-center justify-center text-textItemBlur">
                  <FileIcon />
                </div>
                <div className="text-[20px] font-[600]">
                  {t('brand_export_empty', 'Nothing to export yet')}
                </div>
                <div className="text-textItemBlur max-w-[420px] leading-[1.5]">
                  {t(
                    'brand_export_empty_description',
                    'The file is built from the sections of the Brand Hub. Once you fill in at least one of them, its content shows up here.'
                  )}
                </div>
              </div>
            ) : (
              <pre
                data-testid="brand-export-preview"
                className="max-h-[560px] overflow-auto p-[16px] font-mono text-[13px] leading-[1.75] whitespace-pre-wrap break-words text-newTextColor"
              >
                {lines.map((line, index) => (
                  <React.Fragment key={index}>
                    {/^#{1,6}(\s|$)/.test(line) ? (
                      <span className="text-btnPrimary font-[600]">{line}</span>
                    ) : (
                      line
                    )}
                    {index < lines.length - 1 && '\n'}
                  </React.Fragment>
                ))}
              </pre>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
