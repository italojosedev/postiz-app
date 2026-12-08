'use client';

import { FC, useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  AdCampaignView,
  useAdCampaign,
  useAdProposal,
} from '@gitroom/frontend/components/ads/ads.hooks';
import { AdNotFound } from '@gitroom/frontend/components/ads/detail/ads.detail';
import { ProposalSteps } from '@gitroom/frontend/components/ads/proposal/proposal.steps';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';

// The proposal in one line, with the way back to its campaign: none is open,
// or it is ready to review
const ProposalNotice: FC<{ campaign: AdCampaignView; text: string }> = ({
  campaign,
  text,
}) => {
  const t = useT();
  return (
    <div className="flex flex-col items-start gap-[12px] p-[20px] text-newTextColor">
      <b className="text-[16px] font-semibold">{text}</b>
      <Link
        href={`/ads/${campaign.id}`}
        className="text-[14px] text-textItemBlur"
      >
        {t('ads_back_to_campaign', '‹ {{name}}', { name: campaign.name })}
      </Link>
    </div>
  );
};

// The campaign and its open proposal; undefined while either loads, null
// when either is not found
const useProposalRoute = () => {
  const { id } = useParams<{ id: string }>();
  const campaign = useAdCampaign(id);
  const proposal = useAdProposal(id);
  const notFound =
    !!campaign.error ||
    !!proposal.error ||
    (!!campaign.data && !campaign.data.id);
  const loading = !campaign.data || proposal.data === undefined;

  return {
    id,
    campaign: campaign.data,
    proposal: proposal.data,
    notFound,
    loading,
  };
};

// /ads/[id]/proposal (C5-12): the screen follows the status of the proposal
export const ProposalRoute: FC = () => {
  const t = useT();
  const { campaign, proposal, notFound, loading } = useProposalRoute();

  if (notFound) {
    return <AdNotFound />;
  }
  if (loading || !campaign || proposal === undefined) {
    return <LoadingComponent />;
  }
  if (!proposal) {
    return (
      <ProposalNotice
        campaign={campaign}
        text={t('ads_proposal_none', 'This campaign has no open proposal.')}
      />
    );
  }
  if (proposal.status === 'READY') {
    return (
      <ProposalNotice
        campaign={campaign}
        text={t(
          'ads_proposal_open_ready',
          'V{{next}} proposal: ready to review',
          { next: proposal.version }
        )}
      />
    );
  }
  return <ProposalSteps campaign={campaign} proposal={proposal} />;
};

// /ads/[id]/proposal/edit (C5-12 #9): only a ready proposal is edited; any
// other goes back to the proposal
export const ProposalEditRoute: FC = () => {
  const t = useT();
  const router = useRouter();
  const { id, campaign, proposal, notFound, loading } = useProposalRoute();
  const ready = proposal?.status === 'READY';

  useEffect(() => {
    if (!loading && !notFound && !ready) {
      router.replace(`/ads/${id}/proposal`);
    }
  }, [loading, notFound, ready, id]);

  if (notFound) {
    return <AdNotFound />;
  }
  if (!campaign || !proposal || !ready) {
    return <LoadingComponent />;
  }
  return (
    <ProposalNotice
      campaign={campaign}
      text={t(
        'ads_proposal_open_ready',
        'V{{next}} proposal: ready to review',
        {
          next: proposal.version,
        }
      )}
    />
  );
};
