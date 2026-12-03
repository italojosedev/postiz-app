import { BrandHubComponent } from '@gitroom/frontend/components/brand-hub/brand-hub.component';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Brand Hub`,
  description: '',
};

export default async function Page() {
  return <BrandHubComponent />;
}
