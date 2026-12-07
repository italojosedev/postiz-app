'use client';

import { FC, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import {
  AdAudience,
  AdCampaignView,
  useAdActions,
  useAdLimits,
  useIsMobile,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  formatAdMoney,
  parseAdMoney,
  serverMessage,
  toBudgetText,
} from '@gitroom/frontend/components/ads/ads.format';
import { AdStatus } from '@gitroom/frontend/components/ads/ads.status';
import {
  limitRoom,
  SpendLimit,
} from '@gitroom/frontend/components/ads/spend.limit';
import {
  CampaignMadeBy,
  useObjectiveLabels,
} from '@gitroom/frontend/components/ads/list/ads.table';
import {
  checkFieldMessage,
  MIN_DAILY_PER_PLATFORM_CENTS,
} from '@gitroom/frontend/components/ads/form/form.aside';
import { useAudienceChips } from '@gitroom/frontend/components/ads/form/strategy.card';
import {
  AdFormAsset,
  AdFormCopy,
  MAX_ASSETS,
  VariantsCard,
} from '@gitroom/frontend/components/ads/form/variants.card';
import { AudienceModal } from '@gitroom/frontend/components/ads/form/audience.modal';
import { AdsMediaPicker } from '@gitroom/frontend/components/ads/form/ads.media.picker';
import { MobileRunningEdit } from '@gitroom/frontend/components/ads/running/mobile.running.edit';
import {
  initialRunningBudget,
  RunningChange,
  useRunningChanges,
} from '@gitroom/frontend/components/ads/running/running.changes';

const inputClass =
  'w-full rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[14px] text-newTextColor outline-none';

const Locked: FC<{ label: string; value: string; note: string }> = ({
  label,
  value,
  note,
}) => (
  <div className="flex flex-col gap-[6px]">
    <span className="text-[14px]">{label}</span>
    <div className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[10px] text-[14px] text-textItemBlur">
      {value}
    </div>
    <span className="text-[12px] text-textItemBlur">{note}</span>
  </div>
);

export const RunningEdit: FC<{ campaign: AdCampaignView }> = ({ campaign }) => {
  const t = useT();
  const router = useRouter();
  const toaster = useToaster();
  const modals = useModals();
  const mobile = useIsMobile();
  const { mutate } = useSWRConfig();
  const actions = useAdActions();
  const objectives = useObjectiveLabels();
  const { data: limits } = useAdLimits([campaign.organization.id]);

  const { id, currency, status } = campaign;
  const money = (cents: number) => formatAdMoney(cents, currency);
  const initialBudget = initialRunningBudget(campaign);

  const [copies, setCopies] = useState<AdFormCopy[]>(campaign.copies);
  const [assets, setAssets] = useState<AdFormAsset[]>(campaign.assets);
  const [budget, setBudget] = useState(toBudgetText(initialBudget, currency));
  const [audience, setAudience] = useState<AdAudience>(campaign.audience);
  const [busy, setBusy] = useState(false);
  const chips = useAudienceChips(audience);

  const cents = parseAdMoney(budget, currency);
  const minimum =
    MIN_DAILY_PER_PLATFORM_CENTS * Math.max(campaign.platforms.length, 1);
  // A PAUSED or OFF_LIMIT campaign is not in the committed amount, an
  // APPROVED or ACTIVE one is
  const excludeDailyCents =
    status === 'APPROVED' || status === 'ACTIVE'
      ? campaign.dailyBudgetCents
      : 0;
  const limit = limits?.[0];
  const room = limit && limitRoom(limit, excludeDailyCents);
  // Only a budget changed in this edit is checked: a raise that was already
  // waiting must not block unrelated edits
  const overLimit =
    !!room &&
    cents !== null &&
    cents !== initialBudget &&
    cents > campaign.dailyBudgetCents &&
    !room.fits(cents);
  const overLimitText =
    overLimit && room
      ? t(
          'ads_running_over_limit',
          'Was {{old}}. Over the spending limit: the most that fits this month is {{max}} a day.',
          { old: money(campaign.dailyBudgetCents), max: money(room.maxDaily) }
        )
      : undefined;
  const budgetError =
    cents === null
      ? t('ads_field_budget_format', 'Enter an amount, like 25.00.')
      : cents < minimum
      ? checkFieldMessage(
          t,
          {
            key: 'budget',
            ok: false,
            blocking: true,
            params: {
              min: minimum,
              platforms: campaign.platforms.length,
              currency,
            },
          },
          true
        )
      : overLimitText;

  const { changes, sentences, copyName } = useRunningChanges({
    campaign,
    copies,
    assets,
    cents,
    audience,
    overLimitText,
    setCopies,
    setAssets,
    setBudget,
    setAudience,
  });
  const waiting = changes.some(({ when }) => when === 'later');
  const blocked = cents === null || !!budgetError;

  const save = async () => {
    if (cents === null) {
      return;
    }
    if (copies.some(({ id: rowId, text }) => !rowId && !text.trim())) {
      toaster.show(
        t('ads_copy_text_required', 'Write the text or remove this copy.'),
        'warning'
      );
      return;
    }
    setBusy(true);
    try {
      const result = await actions.saveRunning(id, {
        dailyBudgetCents: cents,
        copies: copies.map((copy, index) => ({
          id: copy.id,
          name: copyName(copy, index),
          text: copy.text,
          enabled: copy.enabled !== false,
        })),
        assets: assets.map(({ id: rowId, mediaId, enabled }) => ({
          id: rowId,
          mediaId,
          enabled: enabled !== false,
        })),
        audience,
      });
      if (!result.ok) {
        const conflict = 'status' in result && result.status === 409;
        const reason =
          'status' in result && result.status === 400
            ? serverMessage(result.body)
            : '';
        toaster.show(
          conflict
            ? t('ads_changed', 'The campaign changed, open it again.')
            : reason || t('ads_running_failed', 'Could not save the changes.'),
          'warning'
        );
        if (conflict) {
          mutate((key) => typeof key === 'string' && key.startsWith('ads-'));
        }
        return;
      }
      const { applied, pending, campaign: saved } = result.data;
      const done = sentences(applied, saved);
      const later = sentences(pending, saved);
      if (done) {
        toaster.show(
          t('ads_running_applied', 'Applied: {{list}}', { list: done }),
          'success'
        );
      }
      if (later) {
        toaster.show(
          t('ads_running_waiting', 'Waiting for approval: {{list}}', {
            list: later,
          }),
          'success'
        );
      }
      if (!done && !later) {
        toaster.show(t('ads_running_saved', 'Saved'), 'success');
      }
      await mutate((key) => typeof key === 'string' && key.startsWith('ads-'));
      router.push(`/ads/${id}`);
    } catch {
      toaster.show(
        t('ads_running_failed', 'Could not save the changes.'),
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const editAudience = () =>
    modals.openModal({
      title: t('ads_edit_audience', 'Edit audience'),
      withCloseButton: true,
      children: (close) => (
        <AudienceModal value={audience} onSave={setAudience} close={close} />
      ),
    });

  const pickAssets = () =>
    modals.openModal({
      title: t('ads_add_from_media', 'Add from Media'),
      withCloseButton: true,
      children: (close) => (
        <AdsMediaPicker
          orgId={campaign.organization.id}
          picked={assets.map(({ mediaId }) => mediaId)}
          room={MAX_ASSETS - assets.length}
          onAdd={(added) =>
            setAssets((list) => [
              ...list,
              ...added.map((asset) => ({
                ...asset,
                enabled: true,
                pending: true,
              })),
            ])
          }
          close={close}
        />
      ),
    });

  const header = (
    <div className="flex flex-col gap-[4px]">
      <button
        type="button"
        onClick={() => router.push(`/ads/${id}`)}
        className="self-start text-[13px] text-textItemBlur"
      >
        {t('ads_back_to_campaign', '‹ {{name}}', { name: campaign.name })}
      </button>
      <div className="flex flex-wrap items-center gap-[10px]">
        <h1 className="text-[22px] font-medium">{campaign.name}</h1>
        <span className="text-[14px] text-textItemBlur">
          {campaign.organization.name}
        </span>
        <CampaignMadeBy campaign={campaign} />
        <AdStatus
          status={status}
          hasPendingChanges={campaign.hasPendingChanges}
        />
      </div>
    </div>
  );

  const actionButtons = (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => router.push(`/ads/${id}`)}
        className="h-[44px] rounded-[8px] bg-btnSimple px-[20px] text-[14px] font-medium text-newTextColor disabled:opacity-50"
      >
        {t('ads_cancel', 'Cancel')}
      </button>
      <button
        type="button"
        disabled={busy || blocked}
        onClick={save}
        className="h-[44px] rounded-[8px] bg-btnPrimary px-[20px] text-[14px] font-medium text-white disabled:opacity-50"
      >
        {waiting
          ? t('ads_running_save_send', 'Save and send for approval')
          : t('ads_running_save', 'Save')}
      </button>
    </>
  );

  const banner = (
    <div className="flex flex-col gap-[2px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[20px] py-[14px]">
      <b className="text-[15px] font-semibold">
        {status === 'PAUSED'
          ? t('ads_running_banner_paused', 'This campaign is paused')
          : status === 'OFF_LIMIT'
          ? t(
              'ads_running_banner_off_limit',
              'This campaign was turned off by the spending limit'
            )
          : t('ads_running_banner_approved', 'This campaign is approved')}
      </b>
      <span className="text-[13px] text-textItemBlur">
        {status === 'PAUSED'
          ? t(
              'ads_running_banner_paused_note',
              'It stays paused while you edit. Anything that adds spend or new text waits for approval first.'
            )
          : status === 'OFF_LIMIT'
          ? t(
              'ads_running_banner_off_limit_note',
              'It stays off while you edit. It comes back when its daily budget fits the monthly limit.'
            )
          : t(
              'ads_running_banner_approved_note',
              'It stays approved while you edit. Pausing takes effect when you save; anything that adds spend or new text waits for approval first.'
            )}
      </span>
    </div>
  );

  const variants = (
    <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
      <VariantsCard
        running
        copies={copies.map((copy) => ({
          ...copy,
          codes: campaign.variants
            .filter(({ copyId }) => copyId === copy.id)
            .map(({ code }) => code)
            .join(', '),
        }))}
        assets={assets}
        note={t(
          'ads_running_variants_note',
          'Switch a copy or asset off to pause its variants. Text that already ran cannot be rewritten; add a new copy instead.'
        )}
        counter={t(
          'ads_variants_counter',
          '{{copies}} copies × {{assets}} assets = {{variants}} variants',
          {
            copies: copies.length,
            assets: assets.length,
            variants: copies.length * assets.length,
          }
        )}
        failed={false}
        onCopies={setCopies}
        onAssets={setAssets}
        onPickAssets={pickAssets}
      />
    </fieldset>
  );

  const strategy = (
    <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
      <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner">
        <div className="border-b border-newTableBorder px-[20px] py-[14px]">
          <b className="text-[15px] font-semibold">
            {t('ads_strategy', 'Strategy')}
          </b>
          <div className="text-[12px] text-textItemBlur">
            {t(
              'ads_running_strategy_note',
              'Budget and audience can change while it runs. Objective and landing page cannot.'
            )}
          </div>
        </div>
        <div className="grid gap-[20px] p-[20px] md:grid-cols-2">
          <div className="flex flex-col gap-[6px]">
            <label htmlFor="ads-running-budget" className="text-[14px]">
              {t('ads_budget', 'Daily budget, all platforms')}
            </label>
            <input
              id="ads-running-budget"
              inputMode="decimal"
              className={`${inputClass} ${
                budgetError ? 'border-[#f97066]' : ''
              }`}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
            />
            {budgetError && (
              <span className="text-[12px] text-[#f97066]">{budgetError}</span>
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
                type="button"
                onClick={editAudience}
                className="self-start text-[13px] underline"
              >
                {t('ads_edit_audience', 'Edit audience')}
              </button>
            </div>
          </div>
          <Locked
            label={t('ads_objective', 'Objective')}
            value={campaign.objective ? objectives[campaign.objective] : ''}
            note={t(
              'ads_running_locked_objective',
              'Locked while the campaign runs.'
            )}
          />
          <Locked
            label={t('ads_landing', 'Landing page')}
            value={campaign.landingUrl}
            note={t(
              'ads_running_locked_landing',
              'Locked: changing it would break the tracking of past results.'
            )}
          />
        </div>
      </section>
    </fieldset>
  );

  const list = (when: RunningChange['when'], title: string) => {
    const items = changes.filter((change) => change.when === when);
    return (
      !!items.length && (
        <div className="flex flex-col gap-[10px] border-b border-newTableBorder px-[20px] py-[14px] last:border-b-0">
          <span className="text-[12px] font-medium text-textItemBlur">
            {title}
          </span>
          {items.map(({ key, title: item, note, error, undo }) => (
            <div key={key} className="flex flex-col gap-[2px] text-[13px]">
              <div className="flex items-start justify-between gap-[8px]">
                <b className="text-[14px] font-semibold">{item}</b>
                <button
                  type="button"
                  disabled={busy}
                  onClick={undo}
                  className="text-textItemBlur underline"
                >
                  {t('ads_undo', 'Undo')}
                </button>
              </div>
              {note && <span className="text-textItemBlur">{note}</span>}
              {error && <span className="text-[#f97066]">{error}</span>}
            </div>
          ))}
        </div>
      )
    );
  };

  const aside = (
    <div className="flex flex-col gap-[16px]">
      {limit && (
        <SpendLimit
          limit={limit}
          addDailyCents={cents ?? campaign.dailyBudgetCents}
          excludeDailyCents={excludeDailyCents}
        />
      )}
      <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner">
        <div className="border-b border-newTableBorder px-[20px] py-[14px]">
          <b className="text-[15px] font-semibold">
            {t('ads_running_happens', 'What happens when you save')}
          </b>
          <div className="text-[12px] text-textItemBlur">
            {changes.length
              ? t('ads_running_changes', '{{n}} changes', { n: changes.length })
              : t('ads_running_no_changes', 'No changes yet')}
          </div>
        </div>
        {list('now', t('ads_running_now', 'Right away'))}
        {list('later', t('ads_running_later', 'After approval'))}
      </section>
    </div>
  );

  if (mobile) {
    return (
      <MobileRunningEdit
        header={header}
        banner={banner}
        variants={variants}
        strategy={strategy}
        aside={aside}
        actions={actionButtons}
      />
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-[16px] p-[20px] text-newTextColor">
      <div className="flex items-start justify-between gap-[16px]">
        {header}
        <div className="flex gap-[8px]">{actionButtons}</div>
      </div>
      {banner}
      <div className="grid items-start gap-[16px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-[16px]">
          {variants}
          {strategy}
        </div>
        {aside}
      </div>
    </div>
  );
};
