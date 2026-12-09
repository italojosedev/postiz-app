'use client';

import { FC, ReactNode } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdAudience,
  AdObjective,
  AdOrganization,
  AdPlatform,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';

const inputClass =
  'w-full rounded-[8px] border bg-newBgColor px-[12px] py-[10px] text-[14px] text-newTextColor outline-none';

const Field: FC<{
  label: string;
  htmlFor: string;
  error?: string;
  children: ReactNode;
}> = ({ label, htmlFor, error, children }) => (
  <div className="flex flex-col gap-[6px]">
    <label htmlFor={htmlFor} className="text-[14px]">
      {label}
    </label>
    {children}
    {error && <span className="text-[12px] text-[#f97066]">{error}</span>}
  </div>
);

const border = (error?: string) =>
  error ? 'border-[#f97066]' : 'border-newTableBorder';

export const useAudienceChips = (audience: AdAudience) => {
  const t = useT();
  const ages =
    audience.ageMin !== null || audience.ageMax !== null
      ? [
          t('ads_audience_ages', 'Ages {{from}} to {{to}}', {
            from: audience.ageMin ?? 13,
            to: audience.ageMax ?? 65,
          }),
        ]
      : [];
  return [...ages, ...audience.interests.map(({ label }) => label)];
};

export const StrategyCard: FC<{
  organizations: AdOrganization[];
  organizationId: string;
  name: string;
  objective: AdObjective | null;
  budget: string;
  landingUrl: string;
  platforms: AdPlatform[];
  audience: AdAudience;
  errors: Partial<
    Record<'name' | 'objective' | 'platforms' | 'budget' | 'landing', string>
  >;
  onOrganization: (id: string) => void;
  onName: (value: string) => void;
  onObjective: (value: AdObjective) => void;
  onBudget: (value: string) => void;
  onLanding: (value: string) => void;
  onPlatforms: (value: AdPlatform[]) => void;
  onEditAudience: () => void;
}> = (props) => {
  const t = useT();
  const { errors } = props;
  const chips = useAudienceChips(props.audience);
  const objectives: { value: AdObjective; title: string; note: string }[] = [
    {
      value: 'LEAD_GENERATION',
      title: t('ads_objective_leads', 'Lead generation'),
      note: t(
        'ads_objective_leads_note',
        'Collect sign-ups. Measured by cost per lead.'
      ),
    },
    {
      value: 'SALES',
      title: t('ads_objective_sales', 'Sales'),
      note: t(
        'ads_objective_sales_note',
        'Sell on your site. Measured by ROAS.'
      ),
    },
    {
      value: 'AWARENESS',
      title: t('ads_objective_awareness', 'Awareness'),
      note: t(
        'ads_objective_awareness_note',
        'Reach new people. Measured by cost per 1,000 views.'
      ),
    },
  ];

  return (
    <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner">
      <div className="px-[20px] py-[14px] border-b border-newTableBorder">
        <b className="text-[15px] font-semibold">
          {t('ads_strategy', 'Strategy')}
        </b>
        <div className="text-[12px] text-textItemBlur">
          {t(
            'ads_strategy_note',
            'Written once. Each platform gets its own translation of it.'
          )}
        </div>
      </div>
      <div className="grid gap-[20px] p-[20px] md:grid-cols-2">
        <Field label={t('ads_organization', 'Organization')} htmlFor="ads-org">
          <select
            id="ads-org"
            className={`${inputClass} ${border()}`}
            value={props.organizationId}
            onChange={(e) => props.onOrganization(e.target.value)}
          >
            {props.organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label={t('ads_campaign_name', 'Campaign name')}
          htmlFor="ads-field-name"
          error={errors.name}
        >
          <input
            id="ads-field-name"
            maxLength={120}
            className={`${inputClass} ${border(errors.name)}`}
            placeholder={t(
              'ads_campaign_name_ph',
              'For example, Spring launch'
            )}
            value={props.name}
            onChange={(e) => props.onName(e.target.value)}
          />
        </Field>
        <div className="flex flex-col gap-[6px] md:col-span-2">
          <span className="text-[14px]">{t('ads_objective', 'Objective')}</span>
          <div
            id="ads-field-objective"
            tabIndex={-1}
            role="radiogroup"
            className="grid gap-[12px] outline-none md:grid-cols-3"
          >
            {objectives.map(({ value, title, note }) => (
              <label
                key={value}
                className={`flex cursor-pointer gap-[10px] rounded-[10px] border p-[12px] ${
                  props.objective === value
                    ? 'border-btnPrimary'
                    : border(errors.objective)
                }`}
              >
                <input
                  type="radio"
                  name="ads-objective"
                  checked={props.objective === value}
                  onChange={() => props.onObjective(value)}
                />
                <span className="text-[13px]">
                  <b className="block text-[14px]">{title}</b>
                  <span className="text-textItemBlur">{note}</span>
                </span>
              </label>
            ))}
          </div>
          {errors.objective && (
            <span className="text-[12px] text-[#f97066]">
              {errors.objective}
            </span>
          )}
        </div>
        <Field
          label={t('ads_budget', 'Daily budget, all platforms')}
          htmlFor="ads-field-dailyBudget"
          error={errors.budget}
        >
          <input
            id="ads-field-dailyBudget"
            inputMode="decimal"
            className={`${inputClass} ${border(errors.budget)}`}
            value={props.budget}
            onChange={(e) => props.onBudget(e.target.value)}
          />
        </Field>
        <Field
          label={t('ads_landing', 'Landing page')}
          htmlFor="ads-field-landingUrl"
          error={errors.landing}
        >
          <input
            id="ads-field-landingUrl"
            maxLength={2000}
            className={`${inputClass} ${border(errors.landing)}`}
            placeholder="https://"
            value={props.landingUrl}
            onChange={(e) => props.onLanding(e.target.value)}
          />
        </Field>
        <div
          id="ads-field-platforms"
          tabIndex={-1}
          className="flex flex-col gap-[6px] outline-none"
        >
          <span className="text-[14px]">{t('ads_platforms', 'Platforms')}</span>
          {(['META', 'GOOGLE_ADS'] as AdPlatform[]).map((platform) => (
            <label
              key={platform}
              className={`flex items-center gap-[10px] rounded-[8px] border px-[12px] py-[10px] text-[14px] ${border(
                errors.platforms
              )}`}
            >
              <input
                type="checkbox"
                checked={props.platforms.includes(platform)}
                onChange={(e) =>
                  props.onPlatforms(
                    e.target.checked
                      ? [...props.platforms, platform]
                      : props.platforms.filter((p) => p !== platform)
                  )
                }
              />
              <span className="flex-1">{platformName(platform)}</span>
              <span className="text-[12px] text-textItemBlur">
                {t('ads_not_connected', 'Not connected')}
              </span>
            </label>
          ))}
          {errors.platforms && (
            <span className="text-[12px] text-[#f97066]">
              {errors.platforms}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-[6px]">
          <span className="text-[14px]">{t('ads_audience', 'Audience')}</span>
          <div className="flex flex-1 flex-col gap-[10px] rounded-[8px] border border-newTableBorder p-[12px]">
            <div className="flex flex-wrap gap-[6px]">
              {chips.length ? (
                chips.map((chip) => (
                  <span
                    key={chip}
                    className="rounded-full bg-btnSimple px-[10px] py-[3px] text-[13px]"
                  >
                    {chip}
                  </span>
                ))
              ) : (
                <span className="text-[13px] text-textItemBlur">
                  {t('ads_audience_empty', 'Everyone the platform reaches.')}
                </span>
              )}
            </div>
            <button
              id="ads-field-audience"
              type="button"
              onClick={props.onEditAudience}
              className="self-start text-[13px] underline"
            >
              {t('ads_edit_audience', 'Edit audience')}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
