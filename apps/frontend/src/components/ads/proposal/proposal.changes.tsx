'use client';

import { FC, ReactNode } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AdCampaignView,
  AdProposalView,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { formatAdMoney } from '@gitroom/frontend/components/ads/ads.format';
import { AdAssetThumb } from '@gitroom/frontend/components/ads/ads.asset.thumb';
import {
  ChangePill,
  ChangeTone,
  ProposalCard,
} from '@gitroom/frontend/components/ads/proposal/proposal.parts';

const Thumb: FC<{
  asset: { path: string; thumbnail: string | null };
  kind: AdProposalView['assets'][number]['kind'];
}> = ({ asset, kind }) => (
  <span className="h-[36px] w-[36px] shrink-0 overflow-hidden rounded-[6px] bg-btnSimple">
    <AdAssetThumb asset={{ ...asset, kind }} />
  </span>
);

interface ChangeRow {
  key: string;
  part: string;
  tone: ChangeTone;
  change: string;
  from: ReactNode;
  to: ReactNode;
}

// "What changes in V2" of #6 (C5-12): each part of V2 against V1, with the
// counts of its summary
export const ProposalChanges: FC<{
  campaign: AdCampaignView;
  proposal: AdProposalView;
}> = ({ campaign, proposal }) => {
  const t = useT();
  const { cut } = proposal;
  const v = proposal.fromVersion;
  const next = proposal.version;
  const money = (cents: number, whole = false) =>
    formatAdMoney(cents, campaign.currency, { whole });
  const none = t('ads_none', '—');

  const copyChange = {
    KEPT: ['grey', t('ads_proposal_kept', 'Kept')],
    REWRITTEN: ['warning', t('ads_proposal_rewritten', 'Rewritten')],
    REPLACED: ['danger', t('ads_proposal_replaced', 'Replaced')],
    NEW: ['success', t('ads_proposal_new', 'New')],
  } as const;
  const named = (name: string, text: ReactNode) => (
    <span>
      <b className="font-semibold">{`${name}.`}</b> {text}
    </span>
  );
  const rows: ChangeRow[] = [
    ...proposal.copies.map((copy): ChangeRow => {
      const [tone, change] = copyChange[copy.change];
      return {
        key: copy.id,
        part: t('ads_proposal_part_copy', 'Copy · {{name}}', {
          name: copy.from?.name ?? copy.name,
        }),
        tone,
        change,
        from: !copy.from ? (
          none
        ) : copy.change === 'REPLACED' ? (
          <s>{copy.from.text}</s>
        ) : (
          copy.from.text
        ),
        to:
          copy.change === 'KEPT'
            ? t('ads_proposal_same_text', 'Same text.')
            : copy.change === 'REWRITTEN'
            ? copy.text
            : named(copy.name, copy.text),
      };
    }),
    ...proposal.assets.map((asset): ChangeRow => {
      const [tone, change] = copyChange[asset.change];
      return {
        key: asset.id,
        part: t('ads_proposal_part_asset', 'Asset · {{label}}', {
          label: asset.from?.label ?? asset.label,
        }),
        tone,
        change,
        from: asset.from ? (
          <span className="flex items-center gap-[10px]">
            {/* the V1 row is still in the campaign, with its kind */}
            <Thumb
              asset={asset.from}
              kind={
                campaign.assets.find(
                  ({ id: rowId }) => rowId === asset.from?.id
                )?.kind ?? asset.kind
              }
            />
            {asset.change === 'REPLACED' ? (
              <s>{asset.from.name}</s>
            ) : (
              asset.from.name
            )}
          </span>
        ) : (
          none
        ),
        to:
          asset.change === 'KEPT' ? (
            t('ads_proposal_same_file', 'Same file.')
          ) : (
            <span className="flex items-center gap-[10px]">
              <Thumb asset={asset} kind={asset.kind} />
              {named(
                asset.label,
                // only a cut that was made: a ready proposal finished by hand
                // after a failed cut has no Video C
                asset.cutSeconds !== null && cut?.state === 'DONE' ? (
                  <span>
                    {t(
                      'ads_proposal_cut_of',
                      'A {{seconds}} second cut of {{from}}, rendered locally.',
                      { seconds: asset.cutSeconds, from: cut.fromLabel }
                    )}
                  </span>
                ) : (
                  asset.name
                )
              )}
            </span>
          ),
      };
    }),
    ...proposal.removed.map(
      (row): ChangeRow => ({
        key: row.id,
        part:
          row.kind === 'COPY'
            ? t('ads_proposal_part_copy', 'Copy · {{name}}', { name: row.name })
            : t('ads_proposal_part_asset', 'Asset · {{label}}', {
                label: row.name,
              }),
        tone: 'danger',
        change: t('ads_proposal_removed', 'Removed'),
        from: <s>{row.name}</s>,
        to: none,
      })
    ),
    {
      key: 'budget',
      part: t('ads_summary_daily', 'Daily budget'),
      tone: proposal.budgetChange === 'KEPT' ? 'grey' : 'warning',
      change:
        proposal.budgetChange === 'LOWERED'
          ? t('ads_proposal_lowered', 'Lowered')
          : proposal.budgetChange === 'RAISED'
          ? t('ads_proposal_raised', 'Raised')
          : t('ads_proposal_kept', 'Kept'),
      from: t('ads_budget_all', '{{amount}}, all platforms', {
        amount: money(proposal.fromDailyBudgetCents, true),
      }),
      to:
        proposal.budgetChange === 'KEPT'
          ? t('ads_proposal_same_budget', 'Same budget.')
          : t('ads_budget_all', '{{amount}}, all platforms', {
              amount: money(proposal.dailyBudgetCents, true),
            }),
    },
  ];
  const parts = [...proposal.copies, ...proposal.assets];
  const count = (change: string) =>
    parts.filter((part) => part.change === change).length;
  const summary = [
    [
      count('KEPT'),
      t('ads_proposal_sum_kept', '{{n}} kept', { n: count('KEPT') }),
    ],
    [
      count('REWRITTEN'),
      t('ads_proposal_sum_rewritten', '{{n}} rewritten', {
        n: count('REWRITTEN'),
      }),
    ],
    [
      count('REPLACED'),
      t('ads_proposal_sum_replaced', '{{n}} replaced', {
        n: count('REPLACED'),
      }),
    ],
    [count('NEW'), t('ads_proposal_sum_new', '{{n}} new', { n: count('NEW') })],
    [
      proposal.removed.length,
      t('ads_proposal_sum_removed', '{{n}} removed', {
        n: proposal.removed.length,
      }),
    ],
    [
      proposal.budgetChange === 'LOWERED' ? 1 : 0,
      t('ads_proposal_sum_lowered', '1 lowered'),
    ],
    [
      proposal.budgetChange === 'RAISED' ? 1 : 0,
      t('ads_proposal_sum_raised', '1 raised'),
    ],
  ]
    .filter(([n]) => n)
    .map(([, text]) => text)
    .join(' · ');

  return (
    <ProposalCard
      title={t('ads_proposal_changes_title', 'What changes in V{{next}}', {
        next,
      })}
      note={t(
        'ads_proposal_changes_note',
        'Everything not listed here stays as it was in V{{v}}.',
        { v }
      )}
      side={summary}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-start text-[14px]">
          <thead>
            <tr className="border-t border-newTableBorder text-[13px] text-textItemBlur">
              <th className="px-[20px] py-[10px] text-start font-normal">
                {t('ads_proposal_part', 'Part')}
              </th>
              <th className="py-[10px] text-start font-normal">
                {t('ads_proposal_change', 'Change')}
              </th>
              <th className="py-[10px] pe-[20px] text-start font-normal">
                {`V${v}`}
              </th>
              <th className="py-[10px] pe-[20px] text-start font-normal">
                {`V${next}`}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.key}
                className="border-t border-newTableBorder align-top"
              >
                <td className="px-[20px] py-[14px]">
                  <b className="whitespace-nowrap font-semibold">{row.part}</b>
                </td>
                <td className="py-[14px] pe-[16px]">
                  <ChangePill tone={row.tone} label={row.change} />
                </td>
                <td className="w-[38%] py-[14px] pe-[20px] text-textItemBlur">
                  {row.from}
                </td>
                <td className="w-[38%] py-[14px] pe-[20px]">{row.to}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ProposalCard>
  );
};
