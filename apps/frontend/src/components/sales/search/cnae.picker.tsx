'use client';

import { FC, useEffect, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  SalesIbgeCnae,
  useIbgeCnaes,
} from '@gitroom/frontend/components/sales/sales.hooks';

export const CNAE_MAX = 5;
const SUGGEST_MIN_CHARS = 2;
const SUGGEST_DEBOUNCE_MS = 300;

// 5611201 -> 5611-2/01
export const formatCnae = (code: string) =>
  `${code.slice(0, 4)}-${code.slice(4, 5)}/${code.slice(5)}`;

// The IBGE list is asked only once the typing settles
export const useSettled = (text: string) => {
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = setTimeout(
      () => setSettled(text.trim()),
      SUGGEST_DEBOUNCE_MS
    );
    return () => clearTimeout(timer);
  }, [text]);
  return settled.length >= SUGGEST_MIN_CHARS ? settled : '';
};

// Chosen activities as chips, with a search box over IBGE's CNAE list
export const CnaePicker: FC<{
  id: string;
  value: SalesIbgeCnae[];
  onChange: (value: SalesIbgeCnae[]) => void;
}> = ({ id, value, onChange }) => {
  const t = useT();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const { data } = useIbgeCnaes(useSettled(text));
  const full = value.length >= CNAE_MAX;
  const options = (data || []).filter(
    (item) => !value.some((chosen) => chosen.code === item.code)
  );

  const add = (item: SalesIbgeCnae) => {
    onChange([...value, item]);
    setText('');
    setOpen(false);
  };

  return (
    <div className="relative flex flex-col gap-[4px]">
      <label htmlFor={id} className="text-[13px] font-[500]">
        {t('sales_cnae_label', 'Activities (CNAE)')}
      </label>
      <div className="flex min-h-[42px] flex-wrap items-center gap-[6px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[6px] text-[13px]">
        {value.map((item) => (
          <span
            key={item.code}
            className="inline-flex h-[28px] items-center gap-[6px] rounded-full bg-btnSimple px-[10px] text-[12px]"
          >
            <b className="font-[600]">{formatCnae(item.code)}</b>
            {item.label}
            <button
              type="button"
              aria-label={t('sales_remove_cnae', 'Remove {{name}}', {
                name: `${formatCnae(item.code)} ${item.label}`.trim(),
              })}
              onClick={() =>
                onChange(value.filter((chosen) => chosen.code !== item.code))
              }
              className="text-textItemBlur"
            >
              ×
            </button>
          </span>
        ))}
        <input
          id={id}
          role="combobox"
          aria-expanded={open && !full && options.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          autoComplete="off"
          maxLength={120}
          className="min-w-[120px] flex-1 border-0 bg-transparent outline-none"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
          }}
          onBlur={() => setOpen(false)}
        />
      </div>
      {open && !full && options.length > 0 && (
        <ul
          id={`${id}-list`}
          role="listbox"
          className="absolute left-0 right-0 top-full z-10 mt-[4px] max-h-[220px] overflow-auto rounded-[8px] border border-newTableBorder bg-newBgColorInner"
        >
          {options.map((item) => (
            <li
              key={item.code}
              role="option"
              aria-selected={false}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => add(item)}
              className="flex cursor-pointer gap-[10px] px-[12px] py-[9px] text-[13px] hover:bg-newBgColor"
            >
              <b className="w-[76px] flex-none font-[600]">
                {formatCnae(item.code)}
              </b>
              {item.label}
            </li>
          ))}
        </ul>
      )}
      <span className="text-[12px] text-textItemBlur">
        {t('sales_cnae_max', 'Up to {{max}} activities', { max: CNAE_MAX })}
      </span>
    </div>
  );
};
