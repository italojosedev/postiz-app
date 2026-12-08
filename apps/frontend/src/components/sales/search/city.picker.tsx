'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { inputClass } from '@gitroom/frontend/components/ads/limits/limit.sheet';
import {
  SalesIbgeMunicipality,
  useIbgeMunicipalities,
} from '@gitroom/frontend/components/sales/sales.hooks';
import { useSettled } from '@gitroom/frontend/components/sales/search/cnae.picker';

const cityName = (city: SalesIbgeMunicipality) =>
  `${city.name} · ${city.state}`;

// One city, chosen from IBGE's list of municipalities
export const CityPicker: FC<{
  id: string;
  value: SalesIbgeMunicipality | null;
  onChange: (value: SalesIbgeMunicipality | null) => void;
}> = ({ id, value, onChange }) => {
  const t = useT();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const { data } = useIbgeMunicipalities(useSettled(value ? '' : text));

  return (
    <div className="relative flex flex-col gap-[4px]">
      <label htmlFor={id} className="text-[13px] font-[500]">
        {t('sales_city', 'City')}
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={open && !value && !!data?.length}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        autoComplete="off"
        maxLength={120}
        className={inputClass}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
          if (value) {
            onChange(null);
          }
        }}
        onBlur={() => setOpen(false)}
      />
      {open && !value && !!data?.length && (
        <ul
          id={`${id}-list`}
          role="listbox"
          className="absolute left-0 right-0 top-full z-10 mt-[4px] max-h-[220px] overflow-auto rounded-[8px] border border-newTableBorder bg-newBgColorInner"
        >
          {data.map((city) => (
            <li
              key={city.code}
              role="option"
              aria-selected={false}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setText(cityName(city));
                setOpen(false);
                onChange(city);
              }}
              className="cursor-pointer px-[12px] py-[9px] text-[13px] hover:bg-newBgColor"
            >
              {cityName(city)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
