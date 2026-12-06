'use client';

import { Dispatch, SetStateAction } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AdAudience,
  AdCampaignView,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdMoney } from '@gitroom/frontend/components/ads/ads.format';
import type {
  AdFormAsset,
  AdFormCopy,
} from '@gitroom/frontend/components/ads/form/variants.card';

// One line of "What happens when you save": undo puts the original value back
// in the form, nothing is sent until Save
export interface RunningChange {
  key: string;
  when: 'now' | 'later';
  title: string;
  note?: string;
  error?: string;
  undo: () => void;
}

// What the budget field starts with: a raise that still waits, else the budget
export const initialRunningBudget = (campaign: AdCampaignView) =>
  campaign.pendingDailyBudgetCents ?? campaign.dailyBudgetCents;

export const toBudgetText = (cents: number, currency: string) =>
  (cents / 100).toFixed(2).replace('.', currency === 'BRL' ? ',' : '.');

const sameAudience = (a: AdAudience, b: AdAudience) =>
  a.ageMin === b.ageMin &&
  a.ageMax === b.ageMax &&
  a.interests.map(({ label }) => label).join('\n') ===
    b.interests.map(({ label }) => label).join('\n');

// The diff between the loaded campaign and the form, for "What happens when you
// save", and the sentences for the keys the server answers with
export const useRunningChanges = (state: {
  campaign: AdCampaignView;
  copies: AdFormCopy[];
  assets: AdFormAsset[];
  cents: number | null;
  audience: AdAudience;
  overLimitText?: string;
  setCopies: Dispatch<SetStateAction<AdFormCopy[]>>;
  setAssets: Dispatch<SetStateAction<AdFormAsset[]>>;
  setBudget: (text: string) => void;
  setAudience: (audience: AdAudience) => void;
}) => {
  const t = useT();
  const { campaign, copies, assets, cents, audience } = state;
  const { setCopies, setAssets } = state;
  const { currency } = campaign;
  const money = (value: number) => formatAdMoney(value, currency);
  const initialBudget = initialRunningBudget(campaign);

  const copyName = (copy: AdFormCopy, index: number) =>
    copy.name.trim() ||
    t('ads_copy_default_name', 'Copy {{n}}', { n: index + 1 });

  const toggled = (name: string, enabled: boolean) => ({
    title: enabled
      ? t('ads_running_on', '{{name}} is turned on', { name })
      : t('ads_running_off', '{{name}} is paused', { name }),
    note: enabled
      ? t('ads_running_on_note', 'Its variants run again.')
      : t('ads_running_off_note', 'Its variants stop when you save.'),
  });
  const added = (name: string) => ({
    title: t('ads_running_added', '{{name}} is added', { name }),
    note: t('ads_running_added_note', 'It waits for approval before it runs.'),
  });
  const removed = (name: string) =>
    t('ads_running_removed', '{{name}} is removed', { name });

  const changes: RunningChange[] = [];
  campaign.copies.forEach((original) => {
    const row = copies.find(({ id }) => id === original.id);
    if (!row) {
      changes.push({
        key: `copy-removed-${original.id}`,
        when: 'later',
        title: removed(original.name),
        undo: () => setCopies((list) => [...list, original]),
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
        ...toggled(row.name, !!row.enabled),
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
        key: `copy-new-${index}`,
        when: 'later',
        ...added(copyName(copy, index)),
        undo: () => setCopies((list) => list.filter((c) => c !== copy)),
      });
    }
  });
  campaign.assets.forEach((original) => {
    const row = assets.find(({ id }) => id === original.id);
    if (!row) {
      changes.push({
        key: `asset-removed-${original.id}`,
        when: 'later',
        title: removed(original.name),
        undo: () => setAssets((list) => [...list, original]),
      });
    } else if (!original.pending && row.enabled !== original.enabled) {
      changes.push({
        key: `asset-toggle-${original.id}`,
        when: 'now',
        ...toggled(row.name, !!row.enabled),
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
  assets.forEach((asset, index) => {
    if (!asset.id) {
      changes.push({
        key: `asset-new-${index}`,
        when: 'later',
        ...added(asset.name),
        undo: () => setAssets((list) => list.filter((a) => a !== asset)),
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
      error: state.overLimitText,
      undo: () => state.setBudget(toBudgetText(initialBudget, currency)),
    });
  }
  if (!sameAudience(audience, campaign.audience)) {
    changes.push({
      key: 'audience',
      when: 'now',
      title: t('ads_running_audience', 'The audience changes'),
      undo: () => state.setAudience(campaign.audience),
    });
  }

  // Names of everything the answer can mention, including what was removed
  const sentences = (keys: string[], saved: AdCampaignView) => {
    const names = new Map(
      [
        ...campaign.copies,
        ...campaign.assets,
        ...saved.copies,
        ...saved.assets,
      ].map((row) => [row.id, row.name])
    );
    return keys
      .map((key) => {
        const [kind, rowId] = key.split(':');
        const name = names.get(rowId) || '';
        const known: Record<string, string> = {
          copy_off: toggled(name, false).title,
          asset_off: toggled(name, false).title,
          copy_on: toggled(name, true).title,
          asset_on: toggled(name, true).title,
          copy_edit: t('ads_running_edited', '{{name}} is edited', { name }),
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

  return { changes, sentences, copyName };
};
