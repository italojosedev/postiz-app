'use client';

import React, { FC, useCallback, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

const inputClass =
  'w-full rounded-[8px] border border-newBorder bg-newBgColorInner px-[12px] py-[8px] text-[14px] text-newTextColor outline-none';

// A text input that turns what is typed into chips, with Enter (and the comma
// when asked) adding one
export const BrandChipsInput: FC<{
  id: string;
  values: string[];
  onChange: (values: string[]) => void;
  editable: boolean;
  max: number;
  maxLength?: number;
  hint?: string;
  commaAdds?: boolean;
  normalize?: (value: string) => string;
}> = ({
  id,
  values,
  onChange,
  editable,
  max,
  maxLength,
  hint,
  commaAdds,
  normalize,
}) => {
  const t = useT();
  const [draft, setDraft] = useState('');

  const add = useCallback(() => {
    const label = (normalize ? normalize(draft) : draft.trim()).slice(
      0,
      maxLength
    );
    if (
      label &&
      values.length < max &&
      !values.some((value) => value.toLowerCase() === label.toLowerCase())
    ) {
      onChange([...values, label]);
    }
    setDraft('');
  }, [draft, values, max, maxLength, normalize, onChange]);

  return (
    <div className="flex flex-col gap-[8px]">
      <div className="flex gap-[8px]">
        <input
          id={id}
          className={inputClass}
          value={draft}
          readOnly={!editable}
          maxLength={maxLength}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || (commaAdds && e.key === ',')) {
              e.preventDefault();
              add();
            }
          }}
        />
        {editable && (
          <button
            type="button"
            onClick={add}
            className="rounded-[8px] bg-btnSimple px-[14px] text-[13px]"
          >
            {t('brand_audience_add', 'Add')}
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-[6px]">
        {values.map((value) => (
          <span
            key={value}
            className="flex items-center gap-[6px] rounded-full bg-btnSimple px-[10px] py-[3px] text-[13px]"
          >
            {value}
            {editable && (
              <button
                type="button"
                aria-label={t('brand_audience_remove', 'Remove')}
                onClick={() => onChange(values.filter((i) => i !== value))}
              >
                ×
              </button>
            )}
          </span>
        ))}
      </div>
      {hint && <div className="text-[12px] text-textItemBlur">{hint}</div>}
    </div>
  );
};
