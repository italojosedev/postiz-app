'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type { AdAudience } from '@gitroom/frontend/components/ads/ads.hooks';

const MAX_INTERESTS = 20;
const inputClass =
  'w-full rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[14px] text-newTextColor outline-none';

const toAge = (value: string) => (value ? Number(value) : null);
const outOfRange = (age: number | null) =>
  age !== null && (age < 13 || age > 65);

// Age range and interests as labels, the platforms map them to their own ids later
export const AudienceModal: FC<{
  value: AdAudience;
  onSave: (value: AdAudience) => void;
  close: () => void;
}> = ({ value, onSave, close }) => {
  const t = useT();
  const [ageMin, setAgeMin] = useState(value.ageMin?.toString() || '');
  const [ageMax, setAgeMax] = useState(value.ageMax?.toString() || '');
  const [interests, setInterests] = useState(value.interests);
  const [draft, setDraft] = useState('');

  const min = toAge(ageMin);
  const max = toAge(ageMax);
  const invalid =
    outOfRange(min) ||
    outOfRange(max) ||
    (min !== null && max !== null && max < min);

  const add = () => {
    const label = draft.trim().slice(0, 60);
    if (
      label &&
      interests.length < MAX_INTERESTS &&
      !interests.some((interest) => interest.label === label)
    ) {
      setInterests([...interests, { label }]);
    }
    setDraft('');
  };

  return (
    <div className="flex flex-col gap-[16px] text-newTextColor">
      <div className="grid grid-cols-2 gap-[12px]">
        <label className="flex flex-col gap-[6px] text-[14px]">
          {t('ads_age_from', 'Age from')}
          <input
            inputMode="numeric"
            className={inputClass}
            value={ageMin}
            onChange={(e) => setAgeMin(e.target.value.replace(/\D/g, ''))}
          />
        </label>
        <label className="flex flex-col gap-[6px] text-[14px]">
          {t('ads_age_to', 'Age to')}
          <input
            inputMode="numeric"
            className={inputClass}
            value={ageMax}
            onChange={(e) => setAgeMax(e.target.value.replace(/\D/g, ''))}
          />
        </label>
      </div>
      {invalid && (
        <span className="text-[12px] text-[#f97066]">
          {t(
            'ads_age_error',
            'Use ages from 13 to 65, with the first not above the second.'
          )}
        </span>
      )}
      <div className="flex flex-col gap-[8px]">
        <label htmlFor="ads-interest" className="text-[14px]">
          {t('ads_interests', 'Interests')}
        </label>
        <div className="flex gap-[8px]">
          <input
            id="ads-interest"
            className={inputClass}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
          />
          <button
            type="button"
            onClick={add}
            className="rounded-[8px] bg-btnSimple px-[14px] text-[13px]"
          >
            {t('ads_add', 'Add')}
          </button>
        </div>
        <div className="flex flex-wrap gap-[6px]">
          {interests.map((interest) => (
            <span
              key={interest.label}
              className="flex items-center gap-[6px] rounded-full bg-btnSimple px-[10px] py-[3px] text-[13px]"
            >
              {interest.label}
              <button
                type="button"
                aria-label={t('ads_remove', 'Remove')}
                onClick={() =>
                  setInterests(interests.filter((i) => i !== interest))
                }
              >
                ×
              </button>
            </span>
          ))}
        </div>
      </div>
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
          disabled={invalid}
          onClick={() => {
            onSave({ ageMin: min, ageMax: max, interests });
            close();
          }}
          className="h-[40px] rounded-[8px] bg-btnPrimary px-[16px] text-[14px] text-white disabled:opacity-50"
        >
          {t('ads_save', 'Save')}
        </button>
      </div>
    </div>
  );
};
