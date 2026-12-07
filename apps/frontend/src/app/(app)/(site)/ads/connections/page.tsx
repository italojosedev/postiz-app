import { AdsConnections } from '@gitroom/frontend/components/ads/connections/connections';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Ads`,
  description: '',
};

export default async function Page() {
  return <AdsConnections />;
}
