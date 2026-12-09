import { AdsLimits } from '@gitroom/frontend/components/ads/limits/ads.limits';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Ads`,
  description: '',
};

export default async function Page() {
  return <AdsLimits />;
}
