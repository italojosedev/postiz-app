import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';
import { ProposalEditRoute } from '@gitroom/frontend/components/ads/proposal/proposal.route';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Ads`,
  description: '',
};

export default async function Page() {
  return <ProposalEditRoute />;
}
