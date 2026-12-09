'use client';

import { FC, useState } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import {
  AdCampaignView,
  AdPlatform,
  AdProposalView,
  useAdActions,
  useAdLimits,
  useIsMobile,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  formatAdMoney,
  formatAdRoas,
} from '@gitroom/frontend/components/ads/ads.format';
import { MadeBy } from '@gitroom/frontend/components/ads/made.by';
import {
  SpendLimit,
  useLimitWhen,
} from '@gitroom/frontend/components/ads/spend.limit';
import { platformName } from '@gitroom/frontend/components/ads/form/form.aside';
import { usePlatformList } from '@gitroom/frontend/components/ads/detail/telemetry.tab';
import { buttons } from '@gitroom/frontend/components/ads/proposal/proposal.steps';
import { MobileProposal } from '@gitroom/frontend/components/ads/proposal/mobile.proposal';
import {
  IfYouApprove,
  ProposalCard,
  ProposalHeader,
  useProposalDecision,
} from '@gitroom/frontend/components/ads/proposal/proposal.parts';
import { ProposalChanges } from '@gitroom/frontend/components/ads/proposal/proposal.changes';

const PowerIcon: FC = () => (
  <svg width="20" height="20" viewBox="0 0 16 16" fill="none">
    <path
      d="M8 1.8v5.4M4.6 3.9a5 5 0 1 0 6.8 0"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

// #6 (C5-12): the V2 the agent proposes, against the V1 it replaces
export const ProposalReady: FC<{
  campaign: AdCampaignView;
  proposal: AdProposalView;
}> = ({ campaign, proposal }) => {
  const t = useT();
  const router = useRouter();
  const toaster = useToaster();
  const mobile = useIsMobile();
  const user = useUser();
  const { mutate } = useSWRConfig();
  const actions = useAdActions();
  const platformList = usePlatformList();
  const when = useLimitWhen();
  const { data: limits } = useAdLimits([campaign.organization.id]);
  const decide = useProposalDecision(campaign, proposal.version);
  const [busy, setBusy] = useState(false);

  const { id, currency } = campaign;
  const { results } = proposal;
  const v = proposal.fromVersion;
  const next = proposal.version;
  const money = (cents: number, whole = false) =>
    formatAdMoney(cents, currency, { whole });
  const none = t('ads_none', '—');

  const discard = async () => {
    if (
      !(await deleteDialog(
        t(
          'ads_proposal_discard_confirm',
          'What the agent wrote for V{{next}} is discarded. V{{v}} stays off; turn it back on from the campaign page.',
          { v, next }
        ),
        t('ads_proposal_discard_yes', 'Yes, discard it'),
        t('ads_proposal_discard_title', 'Discard the V{{next}} proposal?', {
          next,
        }),
        t('ads_proposal_cancel_no', 'No, keep it'),
        true
      ))
    ) {
      return;
    }
    setBusy(true);
    try {
      const result = await actions.discardProposal(id);
      if (!result.ok) {
        const conflict = 'status' in result && result.status === 409;
        toaster.show(
          conflict
            ? t('ads_proposal_changed', 'The proposal changed, open it again.')
            : t('ads_action_failed', 'Could not update the campaign.'),
          'warning'
        );
        if (conflict) {
          mutate((key) => typeof key === 'string' && key.startsWith('ads-'));
        }
        return;
      }
      toaster.show(
        t('ads_proposal_discarded', 'Proposal discarded'),
        'success'
      );
      await mutate((key) => typeof key === 'string' && key.startsWith('ads-'));
      router.push(`/ads/${id}`);
    } catch {
      toaster.show(
        t('ads_action_failed', 'Could not update the campaign.'),
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    setBusy(true);
    try {
      await decide(await actions.approveProposal(id, proposal.updatedAt));
    } catch {
      toaster.show(
        t('ads_action_failed', 'Could not update the campaign.'),
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <ProposalHeader
      campaign={campaign}
      back={{
        href: `/ads/${id}`,
        label: t('ads_back_to_campaign', '‹ {{name}}', {
          name: campaign.name,
        }),
      }}
      chip={t('ads_proposal_chip', 'V{{next}} proposal', { next })}
      pills={
        <MadeBy
          by="ai"
          name={t('ads_proposal_proposed_by_ai', 'Proposed by AI agent')}
        />
      }
    />
  );

  const actionButtons = (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={discard}
        className={buttons.simple}
      >
        {t('ads_proposal_discard', 'Discard proposal')}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => router.push(`/ads/${id}/proposal/edit`)}
        className={buttons.simple}
      >
        {t('ads_proposal_edit', 'Edit V{{next}}', { next })}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={approve}
        className={buttons.primary}
      >
        {t('ads_proposal_approve', 'Approve and launch V{{next}}', { next })}
      </button>
    </>
  );

  // Every OFF step is done on a ready proposal
  const offPlatforms = proposal.steps
    .filter(({ key, platform }) => key === 'OFF' && platform)
    .map(({ platform }) => platform as AdPlatform);
  const offText = [
    proposal.turnedOffAt
      ? proposal.turnedOffBy
        ? t('ads_proposal_off_by', 'Turned off by {{name}} on {{date}}.', {
            name: proposal.turnedOffBy.name,
            date: when(proposal.turnedOffAt),
          })
        : t('ads_proposal_off_on', 'Turned off on {{date}}.', {
            date: when(proposal.turnedOffAt),
          })
      : '',
    results
      ? t(
          'ads_proposal_final',
          'Final result: {{spent}} spent, {{back}} back, ROAS {{roas}}.',
          {
            spent: money(results.spentCents),
            back: money(results.revenueCents),
            roas:
              results.roas === null ? none : formatAdRoas(results.roas).text,
          }
        )
      : '',
    t(
      'ads_proposal_off_nothing',
      'Nothing is being spent, and V{{next}} does not start until someone approves it.',
      { next }
    ),
  ]
    .filter(Boolean)
    .join(' ');

  const offBox = (
    <div
      className={clsx(
        'flex gap-[16px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[20px] py-[16px]',
        mobile ? 'flex-col' : 'items-center'
      )}
    >
      <span className="flex flex-1 items-center gap-[16px]">
        <span className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-btnSimple text-textItemBlur">
          <PowerIcon />
        </span>
        <span className="flex flex-col gap-[2px]">
          <b className="text-[16px] font-semibold">
            {t('ads_proposal_off_title', 'V{{v}} is off on {{platforms}}', {
              v,
              platforms: platformList(
                offPlatforms.length ? offPlatforms : campaign.platforms
              ),
            })}
          </b>
          <span className="text-[14px] leading-[1.5] text-textItemBlur">
            {offText}
          </span>
        </span>
      </span>
      <Link
        href={`/ads/${id}?tab=telemetry`}
        className="shrink-0 text-[14px] underline"
      >
        {t('ads_proposal_telemetry', 'Open V{{v}} telemetry', { v })}
      </Link>
    </div>
  );

  const findings = (!!proposal.findings.length || !!results) && (
    <ProposalCard
      title={t('ads_proposal_read_title', 'What the agent read in V{{v}}', {
        v,
      })}
      note={
        results
          ? t(
              'ads_proposal_read_note',
              'From the hourly results of the {{n}} variants, {{from}} to {{to}}. Purchases are the ones the store confirmed, not what the ad platforms reported.',
              {
                n: results.variants,
                from: dayjs(results.from).format('MMM D'),
                to: dayjs(results.to).format('MMM D'),
              }
            )
          : undefined
      }
    >
      {!!proposal.findings.length && (
        <div className="grid md:grid-cols-3">
          {proposal.findings.map((finding, index) => (
            <div
              key={index}
              className="flex flex-col gap-[6px] border-t border-newTableBorder px-[20px] py-[16px] md:border-s md:[&:nth-child(3n+1)]:border-s-0"
            >
              <b className="text-[14px] font-semibold">{finding.title}</b>
              <span className="text-[13px] leading-[1.5] text-textItemBlur">
                {finding.body}
              </span>
              {finding.evidence && (
                <code className="font-mono text-[12px] text-textItemBlur">
                  {finding.evidence}
                </code>
              )}
            </div>
          ))}
        </div>
      )}
    </ProposalCard>
  );

  const changes = <ProposalChanges campaign={campaign} proposal={proposal} />;

  const carried = proposal.variants.filter((variant) => variant.carried);
  const columns = {
    gridTemplateColumns: `minmax(0,0.8fr) repeat(${
      proposal.assets.length || 1
    }, minmax(0,1fr))`,
  };
  const variants = (
    <ProposalCard
      title={t('ads_proposal_variants', 'V{{next}} variants', { next })}
      note={t(
        'ads_variants_counter',
        '{{copies}} copies × {{assets}} assets = {{variants}} variants',
        {
          copies: proposal.copies.length,
          assets: proposal.assets.length,
          variants: proposal.variants.length,
        }
      )}
    >
      <div className="flex flex-col gap-[8px] border-t border-newTableBorder px-[20px] py-[16px]">
        <div
          className="grid gap-[8px] text-[13px] text-textItemBlur"
          style={columns}
        >
          <span />
          {proposal.assets.map((asset) => (
            <span key={asset.id} className="truncate">
              {asset.label}
            </span>
          ))}
        </div>
        {proposal.copies.map((copy) => (
          <div
            key={copy.id}
            className="grid items-center gap-[8px]"
            style={columns}
          >
            <span className="truncate text-[13px] text-textItemBlur">
              {copy.name}
            </span>
            {proposal.assets.map((asset) => {
              const variant = proposal.variants.find(
                (item) => item.copyId === copy.id && item.assetId === asset.id
              );
              return (
                <div
                  key={asset.id}
                  className={clsx(
                    'flex flex-col rounded-[10px] border px-[10px] py-[8px]',
                    variant?.carried
                      ? 'border-[#32d583]'
                      : 'border-newTableBorder'
                  )}
                >
                  <code className="font-mono text-[11px] text-textItemBlur">
                    {variant?.code}
                  </code>
                  <b className="text-[13px] font-semibold">
                    {variant?.carried
                      ? t('ads_proposal_carried', 'Carried over')
                      : t('ads_proposal_new', 'New')}
                  </b>
                </div>
              );
            })}
          </div>
        ))}
        {!!carried.length && (
          <span className="pt-[4px] text-[12px] leading-[1.5] text-textItemBlur">
            {t(
              'ads_proposal_carried_note',
              '{{codes}} carried over from V{{v}}. Results start again from zero.',
              { codes: carried.map(({ code }) => code).join(', '), v }
            )}
          </span>
        )}
      </div>
    </ProposalCard>
  );

  const limit = limits?.[0];
  const aside = (
    <div className="flex flex-col gap-[16px]">
      {!!limit && (
        <SpendLimit limit={limit} addDailyCents={proposal.dailyBudgetCents} />
      )}
      {variants}
      <IfYouApprove
        rows={[
          [
            t('ads_proposal_starts_on', 'Starts on'),
            campaign.platforms.map(platformName).join(', '),
          ],
          [
            t('ads_summary_daily', 'Daily budget'),
            money(proposal.dailyBudgetCents),
          ],
          [
            t('ads_proposal_objective_audience', 'Objective and audience'),
            t('ads_proposal_same_as', 'Same as V{{v}}', { v }),
          ],
          [
            t('ads_proposal_proposed_by', 'Proposed by'),
            t('ads_ai_agent', 'AI agent'),
          ],
          [
            t('ads_proposal_approved_by', 'Approved by'),
            t('ads_proposal_you', 'You, {{name}}', { name: user?.name || '' }),
          ],
        ]}
      />
      <div className="flex gap-[10px] rounded-[12px] border border-newTableBorder bg-newBgColorInner px-[16px] py-[14px] text-[13px] leading-[1.5] text-textItemBlur">
        <span>
          <b className="font-semibold text-newTextColor">
            {t('ads_proposal_no_forecast', 'No forecast.')}
          </b>{' '}
          {t(
            'ads_proposal_no_forecast_text',
            'The agent does not predict the ROAS of V{{next}}. The same rule watches it: below 1.0 for 48 hours raises the alert again.',
            { next }
          )}
        </span>
      </div>
      <span className="text-[12px] leading-[1.5] text-textItemBlur">
        {t(
          'ads_proposal_approvals_card',
          'This proposal is also waiting as a card in Approvals. Approving it in either place launches V{{next}}.',
          { next }
        )}
      </span>
    </div>
  );

  if (mobile) {
    return (
      <MobileProposal header={header} banner={offBox} actions={actionButtons}>
        {findings}
        {changes}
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
      {offBox}
      <div className="grid items-start gap-[16px] xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-[16px]">
          {findings}
          {changes}
        </div>
        {aside}
      </div>
    </div>
  );
};
