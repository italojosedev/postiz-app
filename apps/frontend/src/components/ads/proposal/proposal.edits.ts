'use client';

import { Dispatch, SetStateAction } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import type {
  AdCurrency,
  AdProposalView,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  formatAdMoney,
  toBudgetText,
} from '@gitroom/frontend/components/ads/ads.format';
import type {
  AdFormAsset,
  AdFormCopy,
} from '@gitroom/frontend/components/ads/form/variants.card';

// One line of "Your edits" (#9): undo puts the loaded value back in the
// editor, nothing is sent until Save
export interface ProposalEditLine {
  key: string;
  title: string;
  note: string;
  undo: () => void;
}

// The editor starts from the rows of the proposal as loaded
export const proposalCopy = (
  copy: AdProposalView['copies'][number]
): AdFormCopy => ({
  id: copy.id,
  name: copy.name,
  text: copy.text,
  author: copy.author,
  authorName: copy.authorName,
  originalAiText: copy.originalAiText ?? undefined,
});

export const proposalAsset = (
  asset: AdProposalView['assets'][number]
): AdFormAsset => ({
  id: asset.id,
  mediaId: asset.mediaId,
  name: asset.name,
  path: asset.path,
  thumbnail: asset.thumbnail,
  kind: asset.kind,
});

// The unsaved changes of the editor against the loaded proposal, the way the
// running edit lists its own (running.changes.ts)
export const useProposalEdits = (state: {
  proposal: AdProposalView;
  currency: AdCurrency;
  copies: AdFormCopy[];
  assets: AdFormAsset[];
  cents: number | null;
  setCopies: Dispatch<SetStateAction<AdFormCopy[]>>;
  setAssets: Dispatch<SetStateAction<AdFormAsset[]>>;
  setBudget: (text: string) => void;
}) => {
  const t = useT();
  const { proposal, currency, copies, assets, cents } = state;
  const { setCopies, setAssets } = state;
  const money = (value: number) => formatAdMoney(value, currency);
  const copyTitle = (name: string) =>
    t('ads_proposal_part_copy', 'Copy · {{name}}', { name });
  const assetTitle = (label: string) =>
    t('ads_proposal_part_asset', 'Asset · {{label}}', { label });
  const removed = t('ads_proposal_removed', 'Removed');
  const added = t('ads_proposal_edit_added', 'Added');

  const edits: ProposalEditLine[] = [];
  proposal.copies.forEach((original) => {
    const row = copies.find(({ id }) => id === original.id);
    if (!row) {
      edits.push({
        key: `copy-removed-${original.id}`,
        title: copyTitle(original.name),
        note: removed,
        undo: () => setCopies((list) => [...list, proposalCopy(original)]),
      });
      return;
    }
    if (row.text === original.text && row.name === original.name) {
      return;
    }
    edits.push({
      key: `copy-edit-${original.id}`,
      title: copyTitle(original.name),
      note:
        row.text !== original.text
          ? t('ads_proposal_edit_became', '“{{from}}” became “{{to}}”', {
              from: original.text,
              to: row.text,
            })
          : t('ads_proposal_edit_renamed', 'Renamed to {{name}}', {
              name: row.name,
            }),
      undo: () =>
        setCopies((list) =>
          list.map((copy) =>
            copy.id === original.id ? proposalCopy(original) : copy
          )
        ),
    });
  });
  copies.forEach((copy, index) => {
    if (!copy.id) {
      edits.push({
        key: `copy-new-${index}`,
        title: copyTitle(
          copy.name.trim() ||
            t('ads_copy_default_name', 'Copy {{n}}', { n: index + 1 })
        ),
        note: added,
        undo: () => setCopies((list) => list.filter((c) => c !== copy)),
      });
    }
  });
  proposal.assets.forEach((original) => {
    const row = assets.find(({ id }) => id === original.id);
    if (!row) {
      edits.push({
        key: `asset-removed-${original.id}`,
        title: assetTitle(original.label),
        note: removed,
        undo: () => setAssets((list) => [...list, proposalAsset(original)]),
      });
    } else if (row.mediaId !== original.mediaId) {
      edits.push({
        key: `asset-replaced-${original.id}`,
        title: assetTitle(original.label),
        note: t('ads_proposal_edit_replaced', '{{from}} replaced by {{to}}', {
          from: original.name,
          to: row.name,
        }),
        undo: () =>
          setAssets((list) =>
            list.map((asset) =>
              asset.id === original.id ? proposalAsset(original) : asset
            )
          ),
      });
    }
  });
  assets.forEach((asset, index) => {
    if (!asset.id) {
      edits.push({
        key: `asset-new-${index}`,
        title: assetTitle(asset.name),
        note: added,
        undo: () => setAssets((list) => list.filter((a) => a !== asset)),
      });
    }
  });
  if (cents !== null && cents !== proposal.dailyBudgetCents) {
    edits.push({
      key: 'budget',
      title: t('ads_summary_daily', 'Daily budget'),
      note: t('ads_proposal_edit_budget', '{{from}} became {{to}}.', {
        from: money(proposal.dailyBudgetCents),
        to: money(cents),
      }),
      undo: () =>
        state.setBudget(toBudgetText(proposal.dailyBudgetCents, currency)),
    });
  }

  return edits;
};
