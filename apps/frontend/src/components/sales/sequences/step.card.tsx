'use client';

import { FC, useRef, useState } from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import {
  BrandImportMenu,
  productPitch,
} from '@gitroom/frontend/components/sales/brand.import';
import type { BrandProduct } from '@gitroom/frontend/components/brand-hub/brand-hub.hooks';

// The variables the server fills in; {{days_since_post}} is not one of them
export const SEQUENCE_VARIABLES = [
  'first_name',
  'name',
  'company',
  'city',
  'rating',
  'reviews',
  'website',
  'sender_name',
  'sender_company',
];
export const FIRST_EMAIL_MAX_WORDS = 80;

const VARIABLE = /(\{\{\s*\w+\s*\}\})/g;

export interface StepDraft {
  kind: 'EMAIL' | 'TASK';
  dayOffset: number;
  subject: string;
  body: string;
  asReply: boolean;
}

export const wordCount = (text: string) =>
  text.trim() ? text.trim().split(/\s+/).length : 0;

// What every e-mail ends with, said in the sequence's language. The server
// writes the real source and link when it sends; this is read-only
const footerOf = (locale: string) =>
  locale === 'en'
    ? "We found your business on (source). Don't want these e-mails? Reply STOP or visit (unsubscribe link)"
    : 'Encontramos sua empresa em (origem). Não quer mais receber? Responda SAIR ou acesse (link para descadastro)';

// The text with each {{variable}} drawn as a chip. In a field it sits under a
// transparent textarea with the same box, so the chips line up with the typing
export const Chips: FC<{ text: string; className?: string }> = ({
  text,
  className,
}) => (
  <div className={clsx('whitespace-pre-wrap break-words', className)}>
    {text.split(VARIABLE).map((part, index) =>
      index % 2 ? (
        <mark
          key={index}
          className="rounded-[4px] bg-[#612bd3]/30 text-newTextColor"
        >
          {part}
        </mark>
      ) : (
        <span key={index}>{part}</span>
      )
    )}
    {/* keeps the last line when the text ends with a line break */}{' '}
  </div>
);

// Mirror and textarea share one grid cell and the same padding, font and
// wrapping: the mirror sets the height, so the textarea never scrolls
const FIELD_TEXT =
  'px-[12px] py-[8px] text-[14px] leading-[20px] [font:inherit]';

const ChipField: FC<{
  label: string;
  value: string;
  // a subject is one line: line breaks are dropped
  single?: boolean;
  onChange: (value: string) => void;
  onCursor: (position: number) => void;
}> = ({ label, value, single, onChange, onCursor }) => (
  <div className="grid rounded-[8px] border border-newTableBorder bg-newBgColor text-newTextColor">
    <Chips
      text={value}
      className={clsx(
        FIELD_TEXT,
        'pointer-events-none col-start-1 row-start-1',
        !single && 'min-h-[76px]'
      )}
    />
    <textarea
      aria-label={label}
      value={value}
      rows={1}
      onChange={(event) =>
        onChange(
          single ? event.target.value.replace(/\n/g, ' ') : event.target.value
        )
      }
      onSelect={(event) => onCursor(event.currentTarget.selectionStart)}
      onBlur={(event) => onCursor(event.currentTarget.selectionStart)}
      className={clsx(
        FIELD_TEXT,
        'col-start-1 row-start-1 h-full w-full resize-none overflow-hidden whitespace-pre-wrap break-words bg-transparent text-transparent caret-newTextColor outline-none'
      )}
    />
  </div>
);

const VariableMenu: FC<{ onPick: (name: string) => void }> = ({ onPick }) => {
  const t = useT();
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="h-[28px] rounded-[8px] bg-btnSimple px-[10px] text-[12px]"
      >
        {t('sales_insert_variable', 'Insert variable')}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute left-0 z-10 mt-[4px] flex max-h-[220px] w-[180px] flex-col overflow-auto rounded-[8px] border border-newTableBorder bg-newBgColor"
        >
          {SEQUENCE_VARIABLES.map((name) => (
            <button
              key={name}
              type="button"
              role="menuitem"
              className="px-[12px] py-[6px] text-left text-[13px] hover:bg-btnSimple"
              onClick={() => {
                setOpen(false);
                onPick(name);
              }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const StepCard: FC<{
  step: StepDraft;
  index: number;
  total: number;
  locale: string;
  onChange: (step: StepDraft) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}> = ({ step, index, total, locale, onChange, onMove, onRemove }) => {
  const t = useT();
  // the field and the place the next variable goes to
  const cursor = useRef<{ field: 'subject' | 'body'; at: number }>({
    field: 'body',
    at: -1,
  });
  const email = step.kind === 'EMAIL';
  const words = wordCount(step.body);
  const long = index === 0 && email && words > FIRST_EMAIL_MAX_WORDS;

  const title = !email
    ? t('sales_step_task', 'Task')
    : step.asReply
    ? t('sales_step_reply', 'Written as a reply')
    : index === 0
    ? t('sales_step_first', 'First contact')
    : index === total - 1
    ? t('sales_step_last', 'Last e-mail')
    : t('sales_step_email', 'E-mail');
  const meta = !email
    ? t('sales_step_task_note', 'Owner does it by hand, then marks done')
    : [
        step.asReply ? t('sales_step_same_thread', 'Same thread') : '',
        t('sales_step_words', '{{n}} words', { n: words }),
        index === 0 ? t('sales_step_waits', 'waits for approval') : '',
      ]
        .filter(Boolean)
        .join(' · ');

  const remember = (field: 'subject' | 'body') => (at: number) => {
    cursor.current = { field, at };
  };

  const put = (piece: string) => {
    const { field } = cursor.current;
    const text = step[field];
    const at = cursor.current.at < 0 ? text.length : cursor.current.at;
    cursor.current = { field, at: at + piece.length };
    onChange({ ...step, [field]: text.slice(0, at) + piece + text.slice(at) });
  };

  const insert = (name: string) => put(`{{${name}}}`);

  // The pitch and the link of a product of the Brand as a paragraph of the
  // message, after the line the cursor is on, so no sentence is split
  const importProduct = (product: BrandProduct) => {
    const { body } = step;
    const from =
      cursor.current.field === 'body' && cursor.current.at >= 0
        ? cursor.current.at
        : body.length;
    const lineEnd = body.indexOf('\n', from);
    const at = lineEnd < 0 ? body.length : lineEnd;
    cursor.current = { field: 'body', at };
    put(
      (body.slice(0, at).trim() ? '\n\n' : '') +
        productPitch(product) +
        (at < body.length ? '\n' : '')
    );
  };

  const arrow =
    'h-[28px] w-[28px] rounded-[8px] bg-btnSimple disabled:opacity-40';

  return (
    <div className="flex gap-[12px]">
      <div className="flex w-[40px] flex-col items-center">
        <span className="flex h-[26px] min-w-[34px] items-center justify-center rounded-full bg-btnPrimary px-[6px] text-[12px] font-[600] text-white">
          {`D${step.dayOffset}`}
        </span>
        <span className="w-[1px] flex-1 bg-newTableBorder" />
      </div>
      <article className="mb-[12px] flex min-w-0 flex-1 flex-col gap-[10px] rounded-[12px] border border-newTableBorder bg-newBgColor p-[14px]">
        <div className="flex flex-wrap items-center gap-[8px]">
          <select
            aria-label={t('sales_step_type', 'Step type')}
            className="h-[28px] rounded-[6px] bg-btnSimple px-[6px] text-[11px] font-[600] uppercase"
            value={step.kind}
            onChange={(event) =>
              onChange({
                ...step,
                kind: event.target.value as StepDraft['kind'],
              })
            }
          >
            <option value="EMAIL">
              {t('sales_step_kind_email', 'E-mail')}
            </option>
            <option value="TASK">{t('sales_step_kind_task', 'Task')}</option>
          </select>
          <b className="flex-1 text-[14px] font-[600]">{title}</b>
          <span className="text-[12px] text-textItemBlur">{meta}</span>
        </div>

        <div className="flex flex-wrap items-center gap-[8px] text-[12px]">
          <label htmlFor={`day-${index}`} className="text-textItemBlur">
            {t('sales_step_day', 'Day')}
          </label>
          <input
            id={`day-${index}`}
            type="number"
            min={0}
            max={365}
            className={clsx(inputClass, '!h-[28px] !w-[70px]')}
            value={step.dayOffset}
            onChange={(event) =>
              onChange({ ...step, dayOffset: Number(event.target.value) || 0 })
            }
          />
          {email && index > 0 && (
            <label className="flex items-center gap-[6px]">
              <input
                type="checkbox"
                checked={step.asReply}
                onChange={(event) =>
                  onChange({ ...step, asReply: event.target.checked })
                }
              />
              {t('sales_step_as_reply', 'Send as a reply in the same thread')}
            </label>
          )}
          <span className="flex-1" />
          <BrandImportMenu
            onPick={importProduct}
            align="end"
            className="h-[28px] rounded-[8px] bg-btnSimple px-[10px] text-[12px]"
          />
          {email && <VariableMenu onPick={insert} />}
          <button
            type="button"
            aria-label={t('sales_step_up', 'Move up')}
            disabled={index === 0}
            onClick={() => onMove(index - 1)}
            className={arrow}
          >
            ↑
          </button>
          <button
            type="button"
            aria-label={t('sales_step_down', 'Move down')}
            disabled={index === total - 1}
            onClick={() => onMove(index + 1)}
            className={arrow}
          >
            ↓
          </button>
          <button
            type="button"
            aria-label={t('sales_step_remove', 'Remove step')}
            onClick={onRemove}
            className={clsx(arrow, 'text-[#f97066]')}
          >
            ×
          </button>
        </div>

        {email && !step.asReply && (
          <ChipField
            label={t('sales_step_subject', 'Subject')}
            value={step.subject}
            single
            onChange={(subject) => onChange({ ...step, subject })}
            onCursor={remember('subject')}
          />
        )}
        <ChipField
          label={t('sales_step_message', 'Message')}
          value={step.body}
          onChange={(body) => onChange({ ...step, body })}
          onCursor={remember('body')}
        />

        {long && (
          <p className="rounded-[8px] border border-[#ffac30] bg-[#ffac30]/10 px-[10px] py-[8px] text-[12px]">
            {t(
              'sales_step_long',
              'The first e-mail has {{n}} words; short first e-mails get more replies.',
              { n: words }
            )}
          </p>
        )}
        {email && (
          <p
            data-footer
            className="select-none border-t border-dashed border-newTableBorder pt-[8px] text-[12px] text-textItemBlur"
          >
            {footerOf(locale)}
          </p>
        )}
      </article>
    </div>
  );
};
