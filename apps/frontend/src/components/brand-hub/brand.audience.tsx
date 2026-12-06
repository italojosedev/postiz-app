'use client';

import React, { FC, useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  useBrandDna,
  useBrandPermissions,
} from '@gitroom/frontend/components/brand-hub/brand-hub.hooks';

// the limits of BrandAudienceDto
const AD_AGE_MIN = 13;
const AD_AGE_MAX = 65;
const MAX_AUDIENCE_INTERESTS = 20;
const MAX_AUDIENCE_INTEREST_LENGTH = 40;

const inputClass =
  'w-full rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[14px] text-newTextColor outline-none';

interface AudienceForm {
  ageMin: string;
  ageMax: string;
  interests: string[];
}

const toAge = (value: string) => (value ? Number(value) : null);
const outOfRange = (age: number | null) =>
  age !== null && (age < AD_AGE_MIN || age > AD_AGE_MAX);

export const BrandAudience: FC<{
  onDirtyChange: (dirty: boolean) => void;
}> = ({ onDirtyChange }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const { data, mutate } = useBrandDna();
  const { data: permissions } = useBrandPermissions();
  const [edited, setEdited] = useState<AudienceForm | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const audience = data?.audience;
  const saved: AudienceForm = {
    ageMin: audience?.ageMin?.toString() ?? '',
    ageMax: audience?.ageMax?.toString() ?? '',
    interests: audience?.interests ?? [],
  };
  const form = edited ?? saved;
  const dirty =
    edited !== null &&
    (edited.ageMin !== saved.ageMin ||
      edited.ageMax !== saved.ageMax ||
      edited.interests.join('\n') !== saved.interests.join('\n'));
  const canEdit = !!permissions?.canEdit;

  const min = toAge(form.ageMin);
  const max = toAge(form.ageMax);
  const invalidAges =
    outOfRange(min) ||
    outOfRange(max) ||
    (min === null) !== (max === null) ||
    (min !== null && max !== null && max < min);

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty]);

  const add = useCallback(() => {
    const label = draft.trim().slice(0, MAX_AUDIENCE_INTEREST_LENGTH);
    if (
      label &&
      form.interests.length < MAX_AUDIENCE_INTERESTS &&
      !form.interests.some((i) => i.toLowerCase() === label.toLowerCase())
    ) {
      setEdited({ ...form, interests: [...form.interests, label] });
    }
    setDraft('');
  }, [draft, form]);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const response = await fetch('/brand-hub/audience', {
        method: 'PUT',
        body: JSON.stringify({
          ageMin: min,
          ageMax: max,
          interests: form.interests,
        }),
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

      await mutate(
        { ...data!, audience: (await response.json()).audience },
        { revalidate: false }
      );
      setEdited(null);
    } catch (err) {
      toaster.show(
        t('brand_save_failed', 'The changes could not be saved.'),
        'warning'
      );
    } finally {
      setSaving(false);
    }
  }, [min, max, form.interests, data, mutate]);

  const discard = useCallback(() => {
    setEdited(null);
    setDraft('');
  }, []);

  // an error body is cached as data too, editing it would overwrite the
  // stored audience on Save
  if (!data || !audience || !permissions) {
    return null;
  }

  const editable = canEdit && !saving;

  return (
    <div className="flex flex-col gap-[16px] flex-1 min-h-0">
      <div className="flex items-center gap-[12px]">
        <div className="flex-1">
          <h3 className="text-[20px]">{t('brand_audience', 'Audience')}</h3>
          <div className="text-textItemBlur mt-[4px]">
            {t(
              'brand_audience_subtitle',
              'Who you want to reach. The ads agent starts from these ages and interests.'
            )}
          </div>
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
              disabled={!dirty || invalidAges}
              loading={saving}
            >
              {t('brand_save_changes', 'Save changes')}
            </Button>
          </>
        )}
      </div>
      <div className="flex flex-col gap-[16px] max-w-[560px] border border-newBorder rounded-[8px] p-[20px]">
        <div className="grid grid-cols-2 gap-[12px]">
          <label className="flex flex-col gap-[6px] text-[14px]">
            {t('brand_audience_age_from', 'Age from')}
            <input
              inputMode="numeric"
              className={inputClass}
              value={form.ageMin}
              readOnly={!editable}
              aria-label={t('brand_audience_age_from', 'Age from')}
              onChange={(e) =>
                setEdited({
                  ...form,
                  ageMin: e.target.value.replace(/\D/g, ''),
                })
              }
            />
          </label>
          <label className="flex flex-col gap-[6px] text-[14px]">
            {t('brand_audience_age_to', 'Age to')}
            <input
              inputMode="numeric"
              className={inputClass}
              value={form.ageMax}
              readOnly={!editable}
              aria-label={t('brand_audience_age_to', 'Age to')}
              onChange={(e) =>
                setEdited({
                  ...form,
                  ageMax: e.target.value.replace(/\D/g, ''),
                })
              }
            />
          </label>
        </div>
        {invalidAges && (
          <span className="text-[12px] text-[#f97066]">
            {t(
              'brand_audience_age_error',
              'Use ages from {{min}} to {{max}}, both filled or both empty, with the first not above the second.',
              { min: AD_AGE_MIN, max: AD_AGE_MAX }
            )}
          </span>
        )}
        <div className="flex flex-col gap-[8px]">
          <label htmlFor="brand-audience-interest" className="text-[14px]">
            {t('brand_audience_interests', 'Interests')}
          </label>
          <div className="flex gap-[8px]">
            <input
              id="brand-audience-interest"
              className={inputClass}
              value={draft}
              readOnly={!editable}
              maxLength={MAX_AUDIENCE_INTEREST_LENGTH}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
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
            {form.interests.map((interest) => (
              <span
                key={interest}
                className="flex items-center gap-[6px] rounded-full bg-btnSimple px-[10px] py-[3px] text-[13px]"
              >
                {interest}
                {editable && (
                  <button
                    type="button"
                    aria-label={t('brand_audience_remove', 'Remove')}
                    onClick={() =>
                      setEdited({
                        ...form,
                        interests: form.interests.filter((i) => i !== interest),
                      })
                    }
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
          <div className={clsx('text-[12px] text-textItemBlur')}>
            {t(
              'brand_audience_interests_hint',
              'Up to {{count}} interests. Press Enter to add one.',
              { count: MAX_AUDIENCE_INTERESTS }
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
