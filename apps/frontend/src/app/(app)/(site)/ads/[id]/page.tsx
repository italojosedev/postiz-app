import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';
import { AdsDetailRoute } from '@gitroom/frontend/components/ads/detail/ads.detail';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Ads`,
  description: '',
};

export default async function Page() {
  return <AdsDetailRoute />;
}
