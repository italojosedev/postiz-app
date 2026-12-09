import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';
import { AdsEditRoute } from '@gitroom/frontend/components/ads/form/ads.form';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Ads`,
  description: '',
};

export default async function Page() {
  return <AdsEditRoute />;
}
