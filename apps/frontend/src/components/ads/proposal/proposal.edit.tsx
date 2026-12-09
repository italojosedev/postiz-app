'use client';

import { FC, ReactNode, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import {
  AdCampaignView,
  AdProposalView,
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
import { MadeBy } from '@gitroom/frontend/components/ads/made.by';
import { SpendLimit } from '@gitroom/frontend/components/ads/spend.limit';
import { useObjectiveLabels } from '@gitroom/frontend/components/ads/list/ads.table';
import {
  checkFieldMessage,
  MIN_DAILY_PER_PLATFORM_CENTS,
  platformName,
} from '@gitroom/frontend/components/ads/form/form.aside';
import { useAudienceChips } from '@gitroom/frontend/components/ads/form/strategy.card';
import {
  AdFormAsset,
  AdFormCopy,
  MAX_ASSETS,
  VariantsCard,
} from '@gitroom/frontend/components/ads/form/variants.card';
import { AdsMediaPicker } from '@gitroom/frontend/components/ads/form/ads.media.picker';
import { buttons } from '@gitroom/frontend/components/ads/proposal/proposal.steps';
import {
  ChangePill,
  IfYouApprove,
  ProposalCard,
  ProposalHeader,
  useProposalDecision,
} from '@gitroom/frontend/components/ads/proposal/proposal.parts';
import {
  proposalAsset,
  proposalCopy,
  useProposalEdits,
} from '@gitroom/frontend/components/ads/proposal/proposal.edits';
import { MobileProposal } from '@gitroom/frontend/components/ads/proposal/mobile.proposal';

// The longest note for the agent (AD_PROPOSAL_NOTE_MAX of the backend)
const PROPOSAL_NOTE_MAX = 2000;

const inputClass =
  'w-full rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[10px] text-[14px] text-newTextColor outline-none';

const Locked: FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex flex-col gap-[6px]">
    <span className="flex h-[22px] items-center text-[14px]">{label}</span>
    <div className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[12px] py-[10px] text-[14px] text-textItemBlur">
      {value}
    </div>
  </div>
);

// #9 (C5-12): a person changes the ready proposal by hand, or asks the agent
// to rewrite it. Provenance follows Group B: a copy back at the agent's text
// is the agent's again. The editor works on the proposal as it opened it, then
// as its own saves answer: a newer one read in the background is not mixed in
// (a save against it answers 409, "open it again")
export const ProposalEdit: FC<{
  campaign: AdCampaignView;
  proposal: AdProposalView;
}> = ({ campaign, proposal: opened }) => {
  const t = useT();
  const router = useRouter();
  const toaster = useToaster();
  const modals = useModals();
  const mobile = useIsMobile();
  const user = useUser();
  const { mutate } = useSWRConfig();
  const actions = useAdActions();
  const objectives = useObjectiveLabels();
  const audience = useAudienceChips(campaign.audience);
  const { data: limits } = useAdLimits([campaign.organization.id]);
  const decide = useProposalDecision(campaign, opened.version);

  const { id, currency } = campaign;
  const v = opened.fromVersion;
  const next = opened.version;
  const userName = user?.name || '';
  const money = (cents: number) => formatAdMoney(cents, currency);

  const [proposal, setProposal] = useState(opened);
  const [copies, setCopies] = useState(() => proposal.copies.map(proposalCopy));
  const [assets, setAssets] = useState(() =>
    proposal.assets.map(proposalAsset)
  );
  const [budget, setBudget] = useState(
    toBudgetText(proposal.dailyBudgetCents, currency)
  );
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const cents = parseAdMoney(budget, currency);
  const minimum =
    MIN_DAILY_PER_PLATFORM_CENTS * Math.max(campaign.platforms.length, 1);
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
      : undefined;
  const blocked = !!budgetError || !copies.length || !assets.length;

  const edits = useProposalEdits({
    proposal,
    currency,
    copies,
    assets,
    cents,
    setCopies,
    setAssets,
    setBudget,
  });

  // Who a copy is by: the agent's text is the agent's, the loaded text keeps
  // its author, anything else is this person's
  const authored = (copy: AdFormCopy): AdFormCopy => {
    const loaded = proposal.copies.find((row) => row.id === copy.id);
    if (
      copy.originalAiText !== undefined &&
      copy.text === copy.originalAiText
    ) {
      return { ...copy, author: 'AI', authorName: null };
    }
    if (loaded && copy.text === loaded.text) {
      return { ...copy, author: loaded.author, authorName: loaded.authorName };
    }
    return { ...copy, author: 'HUMAN', authorName: userName };
  };

  const refresh = () =>
    mutate((key) => typeof key === 'string' && key.startsWith('ads-'));

  // The rows as they are now; a stale save answers 409. The saved proposal,
  // null when nothing was saved
  const save = async (): Promise<AdProposalView | null> => {
    if (cents === null) {
      return null;
    }
    if (copies.some(({ text }) => !text.trim())) {
      toaster.show(
        t('ads_copy_text_required', 'Write the text or remove this copy.'),
        'warning'
      );
      return null;
    }
    const result = await actions.editProposal(id, {
      expectedUpdatedAt: proposal.updatedAt,
      dailyBudgetCents: cents,
      copies: copies.map((copy, index) => ({
        id: copy.id,
        name:
          copy.name.trim() ||
          t('ads_copy_default_name', 'Copy {{n}}', { n: index + 1 }),
        text: copy.text,
      })),
      assets: assets.map(({ id: rowId, mediaId }) => ({ id: rowId, mediaId })),
    });
    if (!result.ok) {
      const conflict = 'status' in result && result.status === 409;
      toaster.show(
        conflict
          ? t('ads_proposal_changed', 'The proposal changed, open it again.')
          : ('status' in result &&
              result.status === 400 &&
              serverMessage(result.body)) ||
              t('ads_proposal_save_failed', 'Could not save the proposal.'),
        'warning'
      );
      if (conflict) {
        refresh();
      }
      return null;
    }
    // the saved rows, with the ids the server gave new and replaced ones, so
    // the next save and "Your edits" start from them
    const saved = result.data;
    setProposal(saved);
    setCopies(saved.copies.map(proposalCopy));
    setAssets(saved.assets.map(proposalAsset));
    setBudget(toBudgetText(saved.dailyBudgetCents, currency));
    await refresh();
    return saved;
  };

  // Each action saves the unsaved edits first, so nothing typed is lost. It
  // gets the proposal as it is now: the saved one after a save
  const run = async (action: (current: AdProposalView) => Promise<void>) => {
    setBusy(true);
    try {
      const current = edits.length ? await save() : proposal;
      if (!current) {
        return;
      }
      await action(current);
    } catch {
      toaster.show(
        t('ads_action_failed', 'Could not update the campaign.'),
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const saveChanges = () =>
    run(async () => {
      toaster.show(t('ads_proposal_saved', 'Changes saved'), 'success');
      router.push(`/ads/${id}/proposal`);
    });

  const approve = () =>
    run(async (current) =>
      decide(await actions.approveProposal(id, current.updatedAt))
    );

  const rewrite = () =>
    run(async () => {
      const result = await actions.rewriteProposal(id, note.trim());
      if (!result.ok) {
        const conflict = 'status' in result && result.status === 409;
        toaster.show(
          conflict
            ? t('ads_proposal_changed', 'The proposal changed, open it again.')
            : t('ads_action_failed', 'Could not update the campaign.'),
          'warning'
        );
        if (conflict) {
          refresh();
        }
        return;
      }
      toaster.show(
        t('ads_proposal_rewriting', 'The agent is rewriting V{{next}}', {
          next,
        }),
        'success'
      );
      await refresh();
      router.push(`/ads/${id}/proposal`);
    });

  const pickMedia = (
    title: string,
    room: number,
    onAdd: (added: AdFormAsset[]) => void
  ) =>
    modals.openModal({
      title,
      withCloseButton: true,
      children: (close) => (
        <AdsMediaPicker
          orgId={campaign.organization.id}
          picked={assets.map(({ mediaId }) => mediaId)}
          room={room}
          onAdd={onAdd}
          close={close}
        />
      ),
    });

  // A new media on the same row is a Replace (C5-10)
  const replace = (index: number) =>
    pickMedia(
      t('ads_proposal_replace_title', 'Replace {{name}}', {
        name: assets[index].name,
      }),
      1,
      ([media]) =>
        setAssets((list) =>
          list.map((asset, at) =>
            at === index && media ? { ...asset, ...media, id: asset.id } : asset
          )
        )
    );

  const editors = [
    ...proposal.editedBy.map(({ name }) => name),
    ...(edits.length ? [userName] : []),
  ].filter((name, index, list) => name && list.indexOf(name) === index);
  const editorPills = editors.map((name) => (
    <MadeBy
      key={name}
      by="human"
      name={t('ads_edited_by_pill', 'Edited by {{name}}', { name })}
    />
  ));

  const header = (
    <ProposalHeader
      campaign={campaign}
      back={{
        href: `/ads/${id}/proposal`,
        label: t('ads_proposal_back', '‹ V{{next}} proposal', { next }),
      }}
      chip={t('ads_proposal_editing', 'Editing V{{next}}', { next })}
      pills={
        <>
          <MadeBy
            by="ai"
            name={t('ads_proposal_proposed_by_ai', 'Proposed by AI agent')}
          />
          {editorPills}
        </>
      }
      note={t(
        'ads_proposal_edit_note',
        'Change the proposal by hand, or tell the agent what to change. V{{v}} stays off and nothing is spent while you edit.',
        { v }
      )}
    />
  );

  const actionButtons = (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => router.push(`/ads/${id}/proposal`)}
        className={buttons.simple}
      >
        {t('ads_cancel', 'Cancel')}
      </button>
      <button
        type="button"
        disabled={busy || blocked || !edits.length}
        onClick={saveChanges}
        className={buttons.simple}
      >
        {t('ads_proposal_save', 'Save changes')}
      </button>
      <button
        type="button"
        disabled={busy || blocked}
        onClick={approve}
        className={buttons.primary}
      >
        {t('ads_proposal_approve', 'Approve and launch V{{next}}', { next })}
      </button>
    </>
  );

  const small = (children: ReactNode) => (
    <small className="block text-[12px] text-textItemBlur">{children}</small>
  );
  const restoreButton = (onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className="text-newTextColor underline"
    >
      {t('ads_draft_restore', 'Restore')}
    </button>
  );
  const kept = t('ads_proposal_kept_from', 'Kept from V{{v}}', { v });
  const fresh = t('ads_proposal_new_in', 'New in V{{next}}', { next });

  const variants = (
    <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
      <VariantsCard
        copies={copies}
        assets={assets}
        counter={t(
          'ads_variants_counter',
          '{{copies}} copies × {{assets}} assets = {{variants}} variants',
          {
            copies: copies.length,
            assets: assets.length,
            variants: copies.length * assets.length,
          }
        )}
        failed={!copies.length || !assets.length}
        copiesError={
          copies.length
            ? undefined
            : t('ads_proposal_one_copy', 'Keep at least one copy.')
        }
        assetsError={
          assets.length
            ? undefined
            : t('ads_proposal_one_asset', 'Keep at least one asset.')
        }
        note={t(
          'ads_proposal_variants_note',
          'Every copy is paired with every asset.'
        )}
        copyExtra={(copy, index) => {
          const change = proposal.copies.find(
            (row) => row.id === copy.id
          )?.change;
          return {
            tag:
              change === 'KEPT' ? (
                <ChangePill tone="grey" label={kept} />
              ) : change === 'REWRITTEN' ? (
                <ChangePill
                  tone="warning"
                  label={t(
                    'ads_proposal_rewritten_for',
                    'Rewritten for V{{next}}',
                    {
                      next,
                    }
                  )}
                />
              ) : (
                <ChangePill tone="success" label={fresh} />
              ),
            note:
              copy.originalAiText !== undefined &&
              copy.text !== copy.originalAiText &&
              small(
                <>
                  {t('ads_draft_agent_wrote', 'The agent wrote: “{{text}}”', {
                    text: copy.originalAiText,
                  })}{' '}
                  {restoreButton(() =>
                    setCopies((list) =>
                      list.map((row, at) =>
                        at === index
                          ? authored({ ...row, text: row.originalAiText || '' })
                          : row
                      )
                    )
                  )}
                </>
              ),
          };
        }}
        assetExtra={(asset, index) => {
          const loaded = proposal.assets.find((row) => row.id === asset.id);
          const same = loaded?.mediaId === asset.mediaId;
          return {
            note: small(
              [
                loaded?.label,
                same && loaded?.change === 'KEPT' ? kept : fresh,
                // only a cut that was made (a failed one is no Video C)
                same &&
                typeof loaded?.cutSeconds === 'number' &&
                proposal.cut?.state === 'DONE'
                  ? t('ads_proposal_cut_by_agent', 'cut by the agent')
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')
            ),
            action: (
              <button
                type="button"
                onClick={() => replace(index)}
                className="text-[12px] text-textItemBlur"
              >
                {t('ads_proposal_replace', 'Replace')}
              </button>
            ),
          };
        }}
        onCopies={(list) => setCopies(list.map(authored))}
        onAssets={setAssets}
        onPickAssets={() =>
          pickMedia(
            t('ads_add_from_media', 'Add from Media'),
            MAX_ASSETS - assets.length,
            (added) => setAssets((list) => [...list, ...added])
          )
        }
      />
    </fieldset>
  );

  const agentBudget = proposal.agentDailyBudgetCents;
  const budgetEdited = agentBudget !== null && cents !== agentBudget;
  const strategy = (
    <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
      <ProposalCard
        title={t('ads_strategy', 'Strategy')}
        note={t(
          'ads_proposal_strategy_note',
          'Objective, audience and platforms are the same as in V{{v}}.',
          { v }
        )}
      >
        <div className="grid gap-[16px] border-t border-newTableBorder p-[20px] md:grid-cols-3">
          <div className="flex flex-col gap-[6px]">
            <span className="flex h-[22px] items-center justify-between gap-[8px]">
              <label htmlFor="ads-proposal-budget" className="text-[14px]">
                {t('ads_summary_daily', 'Daily budget')}
              </label>
              {budgetEdited && (
                <MadeBy
                  by="human"
                  name={t('ads_edited_by_pill', 'Edited by {{name}}', {
                    name:
                      cents !== proposal.dailyBudgetCents
                        ? userName
                        : proposal.editedBy[0]?.name ||
                          t('ads_made_by_people', 'People'),
                  })}
                />
              )}
            </span>
            <input
              id="ads-proposal-budget"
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
            {small(
              <>
                {agentBudget !== null &&
                  t('ads_proposal_agent_budget', 'The agent proposed {{x}}.', {
                    x: money(agentBudget),
                  })}{' '}
                {t('ads_proposal_ran_at', 'V{{v}} ran at {{y}}.', {
                  v,
                  y: money(proposal.fromDailyBudgetCents),
                })}{' '}
                {budgetEdited &&
                  restoreButton(() =>
                    setBudget(toBudgetText(agentBudget, currency))
                  )}
              </>
            )}
          </div>
          <Locked
            label={t('ads_objective', 'Objective')}
            value={
              campaign.objective
                ? objectives[campaign.objective]
                : t('ads_none', '—')
            }
          />
          <Locked
            label={t('ads_audience', 'Audience')}
            value={
              audience.join(' · ') ||
              t('ads_audience_empty', 'Everyone the platform reaches.')
            }
          />
        </div>
      </ProposalCard>
    </fieldset>
  );

  const rewriteTitle = t(
    'ads_proposal_rewrite_title',
    'Or tell the agent what to change'
  );
  const rewriteCard = (
    <ProposalCard
      title={rewriteTitle}
      note={t(
        'ads_proposal_rewrite_note',
        'It rewrites the proposal and keeps the lines you edited by hand.'
      )}
    >
      <div className="flex flex-col gap-[12px] border-t border-newTableBorder p-[20px] md:flex-row md:items-end">
        <textarea
          aria-label={rewriteTitle}
          className={`${inputClass} min-h-[72px] flex-1`}
          maxLength={PROPOSAL_NOTE_MAX}
          disabled={busy}
          value={note}
          placeholder={t(
            'ads_proposal_rewrite_ph',
            'For example: make the Long copy talk about build times instead of lighting.'
          )}
          onChange={(e) => setNote(e.target.value)}
        />
        <button
          type="button"
          disabled={busy || blocked || !note.trim()}
          onClick={rewrite}
          className={buttons.ai}
        >
          {t('ads_proposal_rewrite', 'Rewrite proposal')}
        </button>
      </div>
    </ProposalCard>
  );

  // The lines this person changed: their copies, and the budget once it is
  // not the agent's
  const mine =
    copies.filter(
      ({ author, authorName }) => author === 'HUMAN' && authorName === userName
    ).length +
    (budgetEdited &&
    (cents !== proposal.dailyBudgetCents ||
      proposal.editedBy.some((editor) => editor.id === user?.id))
      ? 1
      : 0);
  const variantCount = copies.length * assets.length;
  const code = (n: number) => `v${next}-${String(n).padStart(2, '0')}`;

  const limit = limits?.[0];
  const aside = (
    <div className="flex flex-col gap-[16px]">
      {!!limit && (
        <SpendLimit
          limit={limit}
          addDailyCents={cents ?? proposal.dailyBudgetCents}
        />
      )}
      <div data-testid="ads-proposal-edits">
        <ProposalCard
          title={t('ads_proposal_your_edits', 'Your edits')}
          note={
            edits.length
              ? t(
                  'ads_proposal_edits_count',
                  "{{n}} changes to the agent's proposal, not saved yet",
                  { n: edits.length }
                )
              : t('ads_running_no_changes', 'No changes yet')
          }
        >
          {edits.map(({ key, title, note: text, undo }) => (
            <div
              key={key}
              className="flex items-start justify-between gap-[12px] border-t border-newTableBorder px-[20px] py-[12px] text-[13px]"
            >
              <span className="flex min-w-0 flex-col gap-[2px]">
                <b className="font-semibold">{title}</b>
                <span className="break-words text-textItemBlur">{text}</span>
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={undo}
                className="shrink-0 underline"
              >
                {t('ads_undo', 'Undo')}
              </button>
            </div>
          ))}
        </ProposalCard>
      </div>
      <ProposalCard
        title={t('ads_proposal_marked_title', 'How it will be marked')}
      >
        <div className="flex flex-col gap-[10px] border-t border-newTableBorder px-[20px] py-[14px]">
          <span className="flex flex-wrap gap-[8px]">
            <MadeBy
              by="ai"
              name={t('ads_made_by_ai_pill', 'Made by AI agent')}
            />
            {editorPills}
          </span>
          <span className="text-[13px] leading-[1.5] text-textItemBlur">
            {[
              t(
                'ads_proposal_marked',
                'V{{next}} keeps the AI mark because the agent proposed it.',
                { next }
              ),
              mine
                ? t(
                    'ads_proposal_marked_you',
                    'Your name is added because you changed {{n}} lines, and each of those lines shows it.',
                    { n: mine }
                  )
                : '',
            ]
              .filter(Boolean)
              .join(' ')}
          </span>
        </div>
      </ProposalCard>
      <IfYouApprove
        rows={[
          [
            t('ads_proposal_starts_on', 'Starts on'),
            campaign.platforms.map(platformName).join(', '),
          ],
          [
            t('ads_summary_daily', 'Daily budget'),
            cents === null ? t('ads_none', '—') : money(cents),
          ],
          [
            t('ads_variants', 'Variants'),
            variantCount
              ? t(
                  'ads_proposal_variant_range',
                  '{{n}}, {{first}} to {{last}}',
                  {
                    n: variantCount,
                    first: code(1),
                    last: code(variantCount),
                  }
                )
              : t('ads_none', '—'),
          ],
          [
            t('ads_proposal_proposed_by', 'Proposed by'),
            t('ads_ai_agent', 'AI agent'),
          ],
          [
            t('ads_proposal_approved_by', 'Approved by'),
            t('ads_proposal_you', 'You, {{name}}', { name: userName }),
          ],
        ]}
      />
      <span className="text-[12px] leading-[1.5] text-textItemBlur">
        {t(
          'ads_proposal_edit_approvals_card',
          'The card in Approvals is updated when you save, so anyone reviewing it there sees the same version.'
        )}
      </span>
    </div>
  );

  if (mobile) {
    return (
      <MobileProposal header={header} actions={actionButtons}>
        {variants}
        {strategy}
        {rewriteCard}
        {aside}
      </MobileProposal>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-[16px] p-[20px] text-newTextColor">
      <div className="flex items-start justify-between gap-[16px]">
        {header}
        <div className="flex shrink-0 gap-[8px]">{actionButtons}</div>
      </div>
      <div className="grid items-start gap-[16px] xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-[16px]">
          {variants}
          {strategy}
          {rewriteCard}
        </div>
        {aside}
      </div>
    </div>
  );
};
