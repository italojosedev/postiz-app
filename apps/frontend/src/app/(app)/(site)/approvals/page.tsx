import { ApprovalsComponent } from '@gitroom/frontend/components/approvals/approvals.component';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Approvals`,
  description: '',
};

export default async function Page() {
  return <ApprovalsComponent />;
}
