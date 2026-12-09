'use client';

import React, { FC, useCallback, useMemo } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import {
  findHelpPage,
  helpSections,
} from '@gitroom/frontend/components/help/help.pages';
import { renderHelpMarkdown } from '@gitroom/frontend/components/help/help.render';

export const HelpComponent: FC<{ slug: string }> = ({ slug }) => {
  const router = useRouter();
  const { mcpUrl, backendUrl, frontEndUrl } = useVariables();
  const page = findHelpPage(slug);
  const html = useMemo(
    () =>
      page
        ? renderHelpMarkdown(page.body, {
            MCP_URL: mcpUrl || backendUrl,
            APP_URL: frontEndUrl,
          })
        : '',
    [page, mcpUrl, backendUrl, frontEndUrl]
  );

  const onArticleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const href = (e.target as HTMLElement)
        .closest('a')
        ?.getAttribute('href');
      if (
        !href ||
        !href.startsWith('/') ||
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }
      e.preventDefault();
      router.push(href);
    },
    [router]
  );

  return (
    <div className="bg-newBgColorInner flex flex-1 gap-[1px] mobile:flex-col">
      <div className="w-[240px] mobile:w-full shrink-0 border-e border-newBorder mobile:border-e-0 mobile:border-b p-[16px] flex flex-col gap-[16px]">
        <select
          className="hidden mobile:block bg-newBgColorInner border border-newBorder rounded-[8px] px-[12px] py-[8px]"
          value={slug}
          onChange={(e) => router.push(`/help/${e.target.value}`)}
        >
          {helpSections.map((section) => (
            <optgroup key={section.title} label={section.title}>
              {section.pages.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.title}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <div className="flex flex-col gap-[16px] mobile:hidden">
          {helpSections.map((section) => (
            <div key={section.title} className="flex flex-col gap-[4px]">
              <div className="text-[12px] font-[600] text-textItemBlur uppercase">
                {section.title}
              </div>
              {section.pages.map((p) => (
                <Link
                  key={p.slug}
                  href={`/help/${p.slug}`}
                  className={clsx(
                    'hover:bg-boxHover rounded-[8px] px-[12px] py-[8px]',
                    p.slug === slug && 'bg-boxHover'
                  )}
                >
                  {p.title}
                </Link>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div
        className="flex-1 min-w-0 overflow-auto px-[32px] py-[24px] mobile:px-[16px] leading-[1.6] break-words [&_h1]:text-[26px] [&_h1]:font-[600] [&_h1]:mb-[12px] [&_h2]:text-[18px] [&_h2]:font-[600] [&_h2]:mt-[24px] [&_h2]:mb-[8px] [&_h3]:font-[600] [&_h3]:mt-[16px] [&_h3]:mb-[4px] [&_p]:mb-[8px] [&_ul]:list-disc [&_ul]:ps-[18px] [&_ul]:mb-[8px] [&_ol]:list-decimal [&_ol]:ps-[18px] [&_ol]:mb-[8px] [&_a]:underline [&_code]:font-mono [&_pre]:font-mono [&_pre]:whitespace-pre-wrap [&_pre]:bg-newBgColorInnerInner [&_pre]:p-[12px] [&_pre]:rounded-[8px] [&_pre]:mb-[8px] [&_table]:block [&_table]:overflow-x-auto [&_table]:mb-[8px] [&_table]:border-collapse [&_th]:border [&_th]:border-newTableBorder [&_th]:px-[8px] [&_th]:py-[4px] [&_th]:text-start [&_td]:border [&_td]:border-newTableBorder [&_td]:px-[8px] [&_td]:py-[4px] [&_blockquote]:border-s-[3px] [&_blockquote]:border-newBorder [&_blockquote]:ps-[12px] [&_blockquote]:text-textItemBlur [&_[data-callout]]:border-s-[3px] [&_[data-callout]]:ps-[12px] [&_[data-callout]]:py-[4px] [&_[data-callout]]:mb-[8px] [&_[data-callout=note]]:border-blue-400 [&_[data-callout=tip]]:border-green-400 [&_[data-callout=warning]]:border-orange-400"
        onClick={onArticleClick}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
};
