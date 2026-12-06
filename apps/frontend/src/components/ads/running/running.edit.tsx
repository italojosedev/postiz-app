'use client';

import { FC, ReactNode, useRef, useState } from 'react';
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
} from '@gitroom/frontend/components/ads/ads.format';
import { AdStatus } from '@gitroom/frontend/components/ads/ads.status';
import { MadeBy } from '@gitroom/frontend/components/ads/made.by';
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
  COPY_NAME_MAX,
  COPY_TEXT_MAX,
  MAX_ASSETS,
  MAX_COPIES,
} from '@gitroom/frontend/components/ads/form/variants.card';
import { AudienceModal } from '@gitroom/frontend/components/ads/form/audience.modal';
import { AdsMediaPicker } from '@gitroom/frontend/components/ads/form/ads.media.picker';
import { MobileRunningEdit } from '@gitroom/frontend/components/ads/running/mobile.running.edit';
import { PlusIcon } from '@gitroom/frontend/components/ui/icons';

type CopyRow = AdCampaignView['copies'][number] & { key: string };
type AssetRow = AdCampaignView['assets'][number] & { key: string };

// One line of "What happens when you save": undo puts the original value back
// in the form, nothing is sent until Save
interface Change {
  key: string;
  when: 'now' | 'later';
  title: string;
  note?: string;
  error?: string;
  undo: () => void;
}

const inputClass =
  'w-full rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[8px] text-[14px] text-newTextColor outline-none';

const toBudgetText = (cents: number, currency: string) =>
  (cents / 100).toFixed(2).replace('.', currency === 'BRL' ? ',' : '.');

const sameAudience = (a: AdAudience, b: AdAudience) =>
  a.ageMin === b.ageMin &&
  a.ageMax === b.ageMax &&
  a.interests.map(({ label }) => label).join('\n') ===
    b.interests.map(({ label }) => label).join('\n');

// The server answers a 400 with the reason in `message`
const serverMessage = (body: unknown) => {
  const message = (body as { message?: unknown } | undefined)?.message;
  return Array.isArray(message)
    ? message.join(' ')
    : typeof message === 'string'
    ? message
    : '';
};

const Toggle: FC<{
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}> = ({ checked, label, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative h-[20px] w-[36px] shrink-0 rounded-full transition-colors ${
      checked ? 'bg-btnPrimary' : 'bg-btnSimple'
    }`}
  >
    <span
      className={`absolute top-1/2 h-[14px] w-[14px] -translate-y-1/2 rounded-full bg-white transition-all ${
        checked ? 'start-[19px]' : 'start-[2px]'
      }`}
    />
  </button>
);

const Card: FC<{
  title: string;
  note: string;
  aside?: string;
  children: ReactNode;
}> = ({ title, note, aside, children }) => (
  <section className="rounded-[12px] border border-newTableBorder bg-newBgColorInner">
    <div className="flex items-start justify-between gap-[12px] border-b border-newTableBorder px-[20px] py-[14px]">
      <div>
        <b className="text-[15px] font-semibold">{title}</b>
        <div className="text-[12px] text-textItemBlur">{note}</div>
      </div>
      {aside && <span className="text-[13px] text-textItemBlur">{aside}</span>}
    </div>
    {children}
  </section>
);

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
  const created = useRef(0);

  const { id, currency, status } = campaign;
  const money = (cents: number) => formatAdMoney(cents, currency);
  const initialBudget =
    campaign.pendingDailyBudgetCents ?? campaign.dailyBudgetCents;
  const initialBudgetText = toBudgetText(initialBudget, currency);

  const [copies, setCopies] = useState<CopyRow[]>(
    campaign.copies.map((copy) => ({ ...copy, key: copy.id }))
  );
  const [assets, setAssets] = useState<AssetRow[]>(
    campaign.assets.map((asset) => ({ ...asset, key: asset.id }))
  );
  const [budget, setBudget] = useState(initialBudgetText);
  const [audience, setAudience] = useState<AdAudience>(campaign.audience);
  const [busy, setBusy] = useState(false);
  const chips = useAudienceChips(audience);

  const cents = parseAdMoney(budget, currency);
  const minimum =
    MIN_DAILY_PER_PLATFORM_CENTS * Math.max(campaign.platforms.length, 1);
  // A PAUSED campaign is not in the committed amount, an APPROVED one is
  const excludeDailyCents =
    status === 'APPROVED' ? campaign.dailyBudgetCents : 0;
  const limit = limits?.[0];
  const room = limit && limitRoom(limit, excludeDailyCents);
  const overLimit =
    !!room &&
    cents !== null &&
    cents > campaign.dailyBudgetCents &&
    !room.fits(cents);
  const overLimitText = room
    ? t(
        'ads_running_over_limit',
        'Was {{old}}. Over the spending limit: the most that fits this month is {{max}} a day.',
        {
          old: money(campaign.dailyBudgetCents),
          max: money(room.maxDaily),
        }
      )
    : '';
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
      : overLimit
      ? overLimitText
      : undefined;

  const copyName = (copy: CopyRow, index: number) =>
    copy.name.trim() ||
    t('ads_copy_default_name', 'Copy {{n}}', { n: index + 1 });

  const changes: Change[] = [];
  campaign.copies.forEach((original) => {
    const row = copies.find(({ id: rowId }) => rowId === original.id);
    if (!row) {
      changes.push({
        key: `copy-removed-${original.id}`,
        when: 'later',
        title: t('ads_running_removed', '{{name}} is removed', {
          name: original.name,
        }),
        undo: () =>
          setCopies((list) => [...list, { ...original, key: original.id }]),
      });
      return;
    }
    if (original.pending) {
      return;
    }
    if (row.enabled !== original.enabled) {
      changes.push({
        key: `copy-toggle-${original.id}`,
        when: 'now',
        title: row.enabled
          ? t('ads_running_on', '{{name}} is turned on', { name: row.name })
          : t('ads_running_off', '{{name}} is paused', { name: row.name }),
        note: row.enabled
          ? t('ads_running_on_note', 'Its variants run again.')
          : t('ads_running_off_note', 'Its variants stop when you save.'),
        undo: () =>
          setCopies((list) =>
            list.map((copy) =>
              copy.id === original.id
                ? { ...copy, enabled: original.enabled }
                : copy
            )
          ),
      });
    }
    if (row.name !== original.name || row.text !== original.text) {
      changes.push({
        key: `copy-edit-${original.id}`,
        when: 'now',
        title: t('ads_running_edited', '{{name}} is edited', {
          name: row.name,
        }),
        undo: () =>
          setCopies((list) =>
            list.map((copy) =>
              copy.id === original.id
                ? { ...copy, name: original.name, text: original.text }
                : copy
            )
          ),
      });
    }
  });
  copies.forEach((copy, index) => {
    if (!copy.id) {
      changes.push({
        key: copy.key,
        when: 'later',
        title: t('ads_running_added', '{{name}} is added', {
          name: copyName(copy, index),
        }),
        note: t(
          'ads_running_added_note',
          'It waits for approval before it runs.'
        ),
        undo: () => setCopies((list) => list.filter((c) => c.key !== copy.key)),
      });
    }
  });
  campaign.assets.forEach((original) => {
    const row = assets.find(({ id: rowId }) => rowId === original.id);
    if (!row) {
      changes.push({
        key: `asset-removed-${original.id}`,
        when: 'later',
        title: t('ads_running_removed', '{{name}} is removed', {
          name: original.name,
        }),
        undo: () =>
          setAssets((list) => [...list, { ...original, key: original.id }]),
      });
    } else if (!original.pending && row.enabled !== original.enabled) {
      changes.push({
        key: `asset-toggle-${original.id}`,
        when: 'now',
        title: row.enabled
          ? t('ads_running_on', '{{name}} is turned on', { name: row.name })
          : t('ads_running_off', '{{name}} is paused', { name: row.name }),
        note: row.enabled
          ? t('ads_running_on_note', 'Its variants run again.')
          : t('ads_running_off_note', 'Its variants stop when you save.'),
        undo: () =>
          setAssets((list) =>
            list.map((asset) =>
              asset.id === original.id
                ? { ...asset, enabled: original.enabled }
                : asset
            )
          ),
      });
    }
  });
  assets.forEach((asset) => {
    if (!asset.id) {
      changes.push({
        key: asset.key,
        when: 'later',
        title: t('ads_running_added', '{{name}} is added', {
          name: asset.name,
        }),
        note: t(
          'ads_running_added_note',
          'It waits for approval before it runs.'
        ),
        undo: () =>
          setAssets((list) => list.filter((a) => a.key !== asset.key)),
      });
    }
  });
  if (cents !== null && cents !== initialBudget) {
    const raised = cents > campaign.dailyBudgetCents;
    changes.push({
      key: 'budget',
      when: raised ? 'later' : 'now',
      title:
        cents === campaign.dailyBudgetCents
          ? t(
              'ads_running_budget_cancel',
              'The pending budget increase is cancelled'
            )
          : t('ads_running_budget', 'Daily budget, {{from}} to {{to}}', {
              from: money(campaign.dailyBudgetCents),
              to: money(cents),
            }),
      note: raised
        ? t(
            'ads_running_budget_more',
            '{{amount}} more a day across all platforms.',
            { amount: money(cents - campaign.dailyBudgetCents) }
          )
        : undefined,
      error: overLimit ? overLimitText : undefined,
      undo: () => setBudget(initialBudgetText),
    });
  }
  if (!sameAudience(audience, campaign.audience)) {
    changes.push({
      key: 'audience',
      when: 'now',
      title: t('ads_running_audience', 'The audience changes'),
      undo: () => setAudience(campaign.audience),
    });
  }

  const waiting = changes.some(({ when }) => when === 'later');
  const blocked = cents === null || !!budgetError;

  // Names of everything the answer can mention, including what was removed
  const sentences = (keys: string[], result: AdCampaignView) => {
    const names = new Map(
      [
        ...campaign.copies,
        ...campaign.assets,
        ...result.copies,
        ...result.assets,
      ].map((row) => [row.id, row.name])
    );
    return keys
      .map((key) => {
        const [kind, rowId] = key.split(':');
        const name = names.get(rowId) || '';
        const known: Record<string, string> = {
          copy_off: t('ads_running_off', '{{name}} is paused', { name }),
          copy_on: t('ads_running_on', '{{name}} is turned on', { name }),
          copy_edit: t('ads_running_edited', '{{name}} is edited', { name }),
          asset_off: t('ads_running_off', '{{name}} is paused', { name }),
          asset_on: t('ads_running_on', '{{name}} is turned on', { name }),
          audience: t('ads_running_audience', 'The audience changes'),
          budget_down: t('ads_running_done_down', 'the lower daily budget'),
          budget_up: t('ads_running_done_up', 'the higher daily budget'),
          copy_new: t('ads_running_done_copy', 'the new copy {{name}}', {
            name,
          }),
          asset_new: t('ads_running_done_asset', 'the new asset {{name}}', {
            name,
          }),
          copy_removed: t('ads_running_done_removed', 'removing {{name}}', {
            name,
          }),
          asset_removed: t('ads_running_done_removed', 'removing {{name}}', {
            name,
          }),
        };
        return known[kind];
      })
      .filter(Boolean)
      .join(', ');
  };

  const save = async () => {
    if (cents === null) {
      return;
    }
    const blank = copies.findIndex(
      ({ id: rowId, text }) => !rowId && !text.trim()
    );
    if (blank !== -1) {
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
          id: copy.id || undefined,
          name: copyName(copy, index),
          text: copy.text,
          enabled: copy.enabled,
        })),
        assets: assets.map(({ id: rowId, mediaId, enabled }) => ({
          id: rowId || undefined,
          mediaId,
          enabled,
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
                id: '',
                label: asset.name,
                enabled: true,
                pending: true,
                key: `new-${created.current++}`,
              })),
            ])
          }
          close={close}
        />
      ),
    });

  const changeCopy = (key: string, value: Partial<CopyRow>) =>
    setCopies((list) =>
      list.map((copy) => (copy.key === key ? { ...copy, ...value } : copy))
    );

  const pendingMarker = (
    <span className="rounded-full bg-[#ffac30]/15 px-[8px] py-[2px] text-[11px] text-[#ffac30]">
      {t('ads_pending_marker', 'Waiting for approval')}
    </span>
  );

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
          : t('ads_running_banner_approved', 'This campaign is approved')}
      </b>
      <span className="text-[13px] text-textItemBlur">
        {status === 'PAUSED'
          ? t(
              'ads_running_banner_paused_note',
              'It stays paused while you edit. Pausing takes effect when you save; anything that adds spend or new text waits for approval first.'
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
      <Card
        title={t('ads_variants', 'Variants')}
        note={t(
          'ads_running_variants_note',
          'Switch a copy or asset off to pause its variants. Text that already ran cannot be rewritten; add a new copy instead.'
        )}
        aside={t(
          'ads_variants_counter',
          '{{copies}} copies × {{assets}} assets = {{variants}} variants',
          {
            copies: copies.length,
            assets: assets.length,
            variants: copies.length * assets.length,
          }
        )}
      >
        <div className="grid gap-[20px] p-[20px] md:grid-cols-2">
          <div className="flex flex-col gap-[10px]">
            <span className="text-[14px]">{t('ads_copies', 'Copies')}</span>
            {copies.map((copy, index) => {
              const codes = campaign.variants
                .filter(({ copyId }) => copyId === copy.id)
                .map(({ code }) => code)
                .join(', ');
              return (
                <div
                  key={copy.key}
                  className={`flex flex-col gap-[8px] rounded-[10px] border border-newTableBorder p-[12px] ${
                    copy.enabled ? '' : 'opacity-60'
                  }`}
                >
                  <div className="flex items-center gap-[8px]">
                    <input
                      aria-label={t('ads_copy_name', 'Copy name')}
                      className={inputClass}
                      maxLength={COPY_NAME_MAX}
                      value={copy.name}
                      placeholder={t('ads_copy_name_ph', 'Name, like Short')}
                      onChange={(e) =>
                        changeCopy(copy.key, { name: e.target.value })
                      }
                    />
                    {copy.id && (
                      <MadeBy
                        by={copy.author === 'AI' ? 'ai' : 'human'}
                        name={
                          copy.author === 'AI'
                            ? t('ads_ai_agent', 'AI agent')
                            : copy.authorName || ''
                        }
                      />
                    )}
                    <Toggle
                      checked={copy.enabled}
                      label={copyName(copy, index)}
                      onChange={(enabled) => changeCopy(copy.key, { enabled })}
                    />
                  </div>
                  <textarea
                    aria-label={t('ads_copy_text', 'Copy text')}
                    className={`${inputClass} min-h-[72px] ${
                      copy.locked ? 'text-textItemBlur' : ''
                    }`}
                    maxLength={COPY_TEXT_MAX}
                    readOnly={copy.locked}
                    value={copy.text}
                    onChange={(e) =>
                      changeCopy(copy.key, { text: e.target.value })
                    }
                  />
                  <div className="flex items-center justify-between gap-[8px] text-[12px] text-textItemBlur">
                    <span className="flex items-center gap-[8px]">
                      {codes}
                      {copy.pending && pendingMarker}
                    </span>
                    {(copy.pending || !copy.id) && (
                      <button
                        type="button"
                        onClick={() =>
                          setCopies((list) =>
                            list.filter(({ key }) => key !== copy.key)
                          )
                        }
                      >
                        {t('ads_remove', 'Remove')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {copies.length < MAX_COPIES && (
              <button
                type="button"
                onClick={() =>
                  setCopies((list) => [
                    ...list,
                    {
                      id: '',
                      key: `new-${created.current++}`,
                      name: '',
                      text: '',
                      author: 'HUMAN',
                      authorName: null,
                      originalAiText: null,
                      enabled: true,
                      pending: true,
                      locked: false,
                    },
                  ])
                }
                className="flex items-center justify-center gap-[6px] rounded-[10px] border border-dashed border-newTableBorder py-[10px] text-[13px] text-textItemBlur"
              >
                <PlusIcon size={14} />
                {t('ads_add_copy', 'Add a copy')}
              </button>
            )}
          </div>
          <div className="flex flex-col gap-[10px]">
            <span className="text-[14px]">{t('ads_assets', 'Assets')}</span>
            {assets.map((asset) => (
              <div
                key={asset.key}
                className={`flex items-center gap-[12px] rounded-[10px] border border-newTableBorder p-[8px] ${
                  asset.enabled ? '' : 'opacity-60'
                }`}
              >
                <div className="h-[44px] w-[44px] shrink-0 overflow-hidden rounded-[6px] bg-btnSimple">
                  {(asset.thumbnail || asset.kind === 'IMAGE') && (
                    <img
                      alt=""
                      src={asset.thumbnail || asset.path}
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-[2px] text-[13px]">
                  <b className="truncate">{asset.name}</b>
                  {asset.pending && <span>{pendingMarker}</span>}
                </div>
                {(asset.pending || !asset.id) && (
                  <button
                    type="button"
                    className="text-[12px] text-textItemBlur"
                    onClick={() =>
                      setAssets((list) =>
                        list.filter(({ key }) => key !== asset.key)
                      )
                    }
                  >
                    {t('ads_remove', 'Remove')}
                  </button>
                )}
                <Toggle
                  checked={asset.enabled}
                  label={asset.name}
                  onChange={(enabled) =>
                    setAssets((list) =>
                      list.map((a) =>
                        a.key === asset.key ? { ...a, enabled } : a
                      )
                    )
                  }
                />
              </div>
            ))}
            {assets.length < MAX_ASSETS && (
              <button
                type="button"
                onClick={pickAssets}
                className="flex items-center justify-center gap-[6px] rounded-[10px] border border-dashed border-newTableBorder py-[10px] text-[13px] text-textItemBlur"
              >
                <PlusIcon size={14} />
                {t('ads_add_from_media', 'Add from Media')}
              </button>
            )}
          </div>
        </div>
      </Card>
    </fieldset>
  );

  const strategy = (
    <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
      <Card
        title={t('ads_strategy', 'Strategy')}
        note={t(
          'ads_running_strategy_note',
          'Budget and audience can change while it runs. Objective and landing page cannot.'
        )}
      >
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
      </Card>
    </fieldset>
  );

  const list = (when: Change['when'], title: string) => {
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
