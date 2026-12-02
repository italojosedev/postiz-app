'use client';

import React, {
  FC,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { Marked } from 'marked';
import DOMPurify from 'isomorphic-dompurify';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { countWords } from '@gitroom/helpers/utils/count.length';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  useBrandDna,
  useBrandExport,
  useBrandPermissions,
} from '@gitroom/frontend/components/brand-hub/brand-hub.hooks';

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Raw HTML typed in the document is shown as text, never rendered
const brandMarked = new Marked({
  gfm: true,
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
  },
});

export const renderBrandPreview = (markdown: string) =>
  DOMPurify.sanitize(brandMarked.parse(markdown, { async: false }) as string);

export type BrandDocumentSection = 'brand-voice' | 'positioning';

type Edit = (
  value: string,
  start: number,
  end: number
) => { value: string; start: number; end: number };

// Wraps the selection, B and I
const wrapSelection =
  (marker: string): Edit =>
  (value, start, end) => ({
    value:
      value.slice(0, start) +
      marker +
      value.slice(start, end) +
      marker +
      value.slice(end),
    start: start + marker.length,
    end: end + marker.length,
  });

// Prefixes every selected line, H1, H2 and the list. A heading replaces the
// heading marker the line already has
const prefixLines =
  (prefix: string, replace?: RegExp): Edit =>
  (value, start, selectionEnd) => {
    // at position 0 lastIndexOf would still match a line break at index 0
    const lineStart = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
    // whole selected lines end after their line break, the next line is not
    // part of the selection
    const end =
      selectionEnd > start && value[selectionEnd - 1] === '\n'
        ? selectionEnd - 1
        : selectionEnd;
    const block = value
      .slice(lineStart, end)
      .split('\n')
      .map((line) => prefix + (replace ? line.replace(replace, '') : line))
      .join('\n');

    return {
      value: value.slice(0, lineStart) + block + value.slice(end),
      start: lineStart,
      end: lineStart + block.length,
    };
  };

const insertTable =
  (column: string): Edit =>
  (value, start) => {
    const before = start === 0 || value[start - 1] === '\n' ? '' : '\n\n';
    // a blank line ends the table, or the text after it becomes a row
    const after = value[start] === undefined ? '' : '\n';
    const table = `${before}| ${column} | ${column} |\n| --- | --- |\n|  |  |\n${after}`;

    return {
      value: value.slice(0, start) + table + value.slice(start),
      start: start + table.length,
      end: start + table.length,
    };
  };

const ListIcon = () => (
  <svg width="14" height="12" viewBox="0 0 14 12" fill="none">
    <path
      d="M5 2h8M5 6h8M5 10h8"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
    <circle cx="1.5" cy="2" r="1" fill="currentColor" />
    <circle cx="1.5" cy="6" r="1" fill="currentColor" />
    <circle cx="1.5" cy="10" r="1" fill="currentColor" />
  </svg>
);

const TableIcon = () => (
  <svg width="14" height="12" viewBox="0 0 14 12" fill="none">
    <rect
      x="0.7"
      y="0.7"
      width="12.6"
      height="10.6"
      rx="1.5"
      stroke="currentColor"
      strokeWidth="1.4"
    />
    <path d="M0.7 4.5h12.6M7 4.5v6.8" stroke="currentColor" strokeWidth="1.4" />
  </svg>
);

const VoiceIcon = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
    <path
      d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4A1.5 1.5 0 0 1 4 14.5v-9Z"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path
      d="M8 8.5h8M8 11.5h5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

const PositioningIcon = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
    <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="12" cy="12" r="4.5" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="12" cy="12" r="1.2" fill="currentColor" />
  </svg>
);

const useSectionConfig = (section: BrandDocumentSection) => {
  const t = useT();
  return useMemo(() => {
    if (section === 'positioning') {
      return {
        dataKey: 'positioning' as 'brandVoice' | 'positioning',
        endpoint: '/brand-hub/positioning',
        title: t('brand_positioning', 'Positioning'),
        subtitle: t(
          'brand_positioning_subtitle',
          'Where you compete: your category, your direct competitors and what sets you apart from each one.'
        ),
        placeholder: t(
          'brand_positioning_placeholder',
          'Write your positioning in Markdown...'
        ),
        emptyTitle: t('brand_positioning_empty', 'No positioning yet'),
        emptyDescription: t(
          'brand_positioning_empty_description',
          'Say which category you are in, who you sell to and how you differ from each direct competitor. Start typing on the left, or begin from an outline.'
        ),
        hint: t(
          'brand_positioning_hint',
          'Category · Who it is for · Direct competitors · One-line pitch'
        ),
        outline: `# ${t('brand_positioning', 'Positioning')}\n\n## ${t(
          'brand_outline_category',
          'Category'
        )}\n\n\n## ${t(
          'brand_outline_who_it_is_for',
          'Who it is for'
        )}\n\n\n## ${t(
          'brand_outline_direct_competitors',
          'Direct competitors'
        )}\n\n| ${t('brand_outline_competitor', 'Competitor')} | ${t(
          'brand_outline_how_we_differ',
          'How we differ'
        )} |\n| --- | --- |\n|  |  |\n\n## ${t(
          'brand_outline_one_line_pitch',
          'One-line pitch'
        )}\n`,
        icon: <PositioningIcon />,
        extra: {
          label: t('brand_toolbar_table', 'Table'),
          icon: <TableIcon />,
          edit: insertTable(t('brand_table_column', 'Column')),
        },
      };
    }

    return {
      dataKey: 'brandVoice' as 'brandVoice' | 'positioning',
      endpoint: '/brand-hub/brand-voice',
      title: t('brand_voice', 'Brand Voice'),
      subtitle: t(
        'brand_voice_subtitle',
        'One Markdown document with the persona, tone and writing limits. The AI reads it exactly as written.'
      ),
      placeholder: t(
        'brand_voice_placeholder',
        'Write your brand voice in Markdown...'
      ),
      emptyTitle: t('brand_voice_empty', 'No brand voice yet'),
      emptyDescription: t(
        'brand_voice_empty_description',
        'Describe who is speaking, how they sound and what they never say. Start typing on the left, or begin from an outline with the usual sections.'
      ),
      hint: t('brand_voice_hint', 'Persona · Tone · Always · Never · Limits'),
      outline: `# ${t('brand_voice', 'Brand Voice')}\n\n${[
        t('brand_outline_persona', 'Persona'),
        t('brand_outline_tone', 'Tone'),
        t('brand_outline_always', 'Always'),
        t('brand_outline_never', 'Never'),
        t('brand_outline_limits', 'Limits'),
      ]
        .map((heading) => `## ${heading}\n`)
        .join('\n\n')}`,
      icon: <VoiceIcon />,
      extra: {
        label: t('brand_toolbar_list', 'List'),
        icon: <ListIcon />,
        edit: prefixLines('- '),
      },
    };
  }, [section, t]);
};

const ToolbarButton: FC<{
  label: string;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}> = ({ label, onClick, className, children }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    // keeps the textarea selection
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
    className={clsx(
      'w-[28px] h-[28px] rounded-[6px] bg-newColColor text-newTextColor flex items-center justify-center text-[12px] font-[700] hover:bg-boxHover',
      className
    )}
  >
    {children}
  </button>
);

export const BrandDocumentEditor: FC<{
  section: BrandDocumentSection;
  onDirtyChange: (dirty: boolean) => void;
}> = ({ section, onDirtyChange }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const config = useSectionConfig(section);
  const { data, mutate } = useBrandDna();
  const { data: permissions } = useBrandPermissions();
  const { data: exportData, mutate: mutateExport } = useBrandExport();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const brandDocument = data?.[config.dataKey];
  const saved = brandDocument?.markdown ?? '';
  const value = text ?? saved;
  const dirty = text !== null && text !== saved;
  const canEdit = !!permissions?.canEdit;

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty]);

  const preview = useMemo(() => renderBrandPreview(value), [value]);

  const applyEdit = useCallback(
    (edit: Edit) => () => {
      const element = textareaRef.current;
      if (!element || saving) {
        return;
      }
      const result = edit(value, element.selectionStart, element.selectionEnd);
      setText(result.value);
      requestAnimationFrame(() => {
        element.focus();
        element.setSelectionRange(result.start, result.end);
      });
    },
    [value, saving]
  );

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const response = await fetch(config.endpoint, {
        method: 'PUT',
        body: JSON.stringify({ markdown: value }),
      });

      if (!response.ok) {
        const { message } = await response.json().catch(() => ({}));
        toaster.show(
          (Array.isArray(message) ? message.join(' ') : message) ||
            t('brand_save_failed', 'The changes could not be saved.'),
          'warning'
        );
        return;
      }

      await mutate(await response.json(), { revalidate: false });
      setText(null);
      mutateExport();
    } catch (err) {
      toaster.show(
        t('brand_save_failed', 'The changes could not be saved.'),
        'warning'
      );
    } finally {
      setSaving(false);
    }
  }, [config.endpoint, value, mutate, mutateExport]);

  const discard = useCallback(() => {
    setText(null);
  }, []);

  // an error body is cached as data too, editing it would overwrite the
  // stored document on Save
  if (!data || !brandDocument || !permissions) {
    return null;
  }

  // a refused request leaves its error body in the cache, not the size
  const exportSize =
    typeof exportData?.chars === 'number' && typeof exportData?.cap === 'number'
      ? exportData
      : undefined;
  const exportWarning = !!exportSize && exportSize.chars > 0.8 * exportSize.cap;

  return (
    <div className="flex flex-col gap-[16px] flex-1 min-h-0">
      <div className="flex items-center gap-[12px]">
        <div className="flex-1">
          <h3 className="text-[20px]">{config.title}</h3>
          <div className="text-textItemBlur mt-[4px]">{config.subtitle}</div>
        </div>
        {canEdit && (
          <>
            {dirty && (
              <Button
                secondary={true}
                className="rounded-[8px]"
                onClick={discard}
                disabled={saving}
              >
                {t('brand_discard', 'Discard')}
              </Button>
            )}
            <Button
              className="rounded-[8px]"
              onClick={save}
              disabled={!dirty}
              loading={saving}
            >
              {t('brand_save_changes', 'Save changes')}
            </Button>
          </>
        )}
      </div>
      <div className="flex flex-1 min-h-[480px] border border-newBorder rounded-[8px] overflow-hidden mobile:flex-col">
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="h-[44px] flex-none flex items-center gap-[6px] px-[12px] border-b border-newBorder bg-newTableHeader text-[12px] text-textItemBlur">
            {canEdit && (
              <>
                <ToolbarButton
                  label={t('brand_toolbar_h1', 'Heading 1')}
                  onClick={applyEdit(prefixLines('# ', /^#{1,6}\s+/))}
                >
                  H1
                </ToolbarButton>
                <ToolbarButton
                  label={t('brand_toolbar_h2', 'Heading 2')}
                  onClick={applyEdit(prefixLines('## ', /^#{1,6}\s+/))}
                >
                  H2
                </ToolbarButton>
                <ToolbarButton
                  label={t('brand_toolbar_bold', 'Bold')}
                  onClick={applyEdit(wrapSelection('**'))}
                >
                  B
                </ToolbarButton>
                <ToolbarButton
                  label={t('brand_toolbar_italic', 'Italic')}
                  onClick={applyEdit(wrapSelection('_'))}
                  className="italic"
                >
                  I
                </ToolbarButton>
                <ToolbarButton
                  label={config.extra.label}
                  onClick={applyEdit(config.extra.edit)}
                >
                  {config.extra.icon}
                </ToolbarButton>
              </>
            )}
            <div className="flex-1" />
            {t('brand_markdown', 'Markdown')}
          </div>
          <textarea
            ref={textareaRef}
            value={value}
            readOnly={!canEdit || saving}
            placeholder={config.placeholder}
            onChange={(e) => setText(e.target.value)}
            className="flex-1 min-h-[320px] p-[16px] bg-transparent outline-none resize-none font-mono text-[13px] leading-[1.75] text-newTextColor placeholder:text-textItemBlur"
          />
        </div>
        <div className="flex-1 min-w-0 flex flex-col border-s border-newBorder mobile:border-s-0 mobile:border-t">
          <div className="h-[44px] flex-none flex items-center px-[12px] border-b border-newBorder bg-newTableHeader text-[12px] text-textItemBlur">
            {t('brand_preview', 'Preview')}
          </div>
          {value === '' ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-[12px] text-center p-[24px]">
              <div className="w-[64px] h-[64px] rounded-full bg-newColColor flex items-center justify-center text-textItemBlur">
                {config.icon}
              </div>
              <div className="text-[20px] font-[600]">{config.emptyTitle}</div>
              <div className="text-textItemBlur max-w-[380px] leading-[1.5]">
                {config.emptyDescription}
              </div>
              {canEdit && (
                <Button
                  secondary={true}
                  className="rounded-[8px]"
                  onClick={() => setText(config.outline)}
                >
                  {t('brand_insert_outline', 'Insert outline')}
                </Button>
              )}
              <div className="text-[12px] text-textItemBlur">{config.hint}</div>
            </div>
          ) : (
            <div
              className="flex-1 overflow-auto px-[24px] py-[20px] leading-[1.6] break-words [&_h1]:text-[22px] [&_h1]:font-[600] [&_h1]:mb-[12px] [&_h2]:text-[16px] [&_h2]:font-[600] [&_h2]:mt-[16px] [&_h2]:mb-[6px] [&_h3]:font-[600] [&_h3]:mt-[12px] [&_h3]:mb-[4px] [&_p]:mb-[8px] [&_ul]:list-disc [&_ul]:ps-[18px] [&_ul]:mb-[8px] [&_ol]:list-decimal [&_ol]:ps-[18px] [&_ol]:mb-[8px] [&_a]:underline [&_code]:font-mono [&_pre]:font-mono [&_pre]:whitespace-pre-wrap [&_pre]:mb-[8px] [&_table]:mb-[8px] [&_table]:border-collapse [&_th]:border [&_th]:border-newTableBorder [&_th]:px-[8px] [&_th]:py-[4px] [&_th]:text-start [&_td]:border [&_td]:border-newTableBorder [&_td]:px-[8px] [&_td]:py-[4px] [&_blockquote]:border-s-[3px] [&_blockquote]:border-newBorder [&_blockquote]:ps-[12px] [&_blockquote]:text-textItemBlur"
              dangerouslySetInnerHTML={{ __html: preview }}
            />
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-[16px] text-textItemBlur text-[12px]">
        <span>
          {t('brand_words', '{{count}} words', {
            count: countWords(value),
          })}
        </span>
        <span>
          {t('brand_characters', '{{count}} characters', {
            count: [...value].length,
          })}
        </span>
        {!!exportSize && (
          <span
            data-testid="brand-export-size"
            className={clsx(exportWarning && 'text-orange-400 font-[600]')}
          >
            {t('brand_export_size', 'Export size {{chars}} / {{cap}}', {
              chars: exportSize.chars.toLocaleString('en-US'),
              cap: exportSize.cap.toLocaleString('en-US'),
            })}
          </span>
        )}
        <div className="flex-1" />
        <span>
          {!brandDocument?.updatedAt
            ? t('brand_not_saved', 'Not saved yet')
            : brandDocument.updatedBy
            ? t('brand_last_saved_by', 'Last saved {{date}} by {{name}}', {
                date: dayjs(brandDocument.updatedAt).format(
                  'MMM D, YYYY HH:mm'
                ),
                name: brandDocument.updatedBy,
              })
            : t(
                'brand_last_saved_former',
                'Last saved {{date}} by a former member',
                {
                  date: dayjs(brandDocument.updatedAt).format(
                    'MMM D, YYYY HH:mm'
                  ),
                }
              )}
        </span>
      </div>
    </div>
  );
};
