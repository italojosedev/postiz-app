import { Mailboxes } from '@gitroom/frontend/components/sales/settings/mailboxes';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Sales`,
  description: '',
};

export default async function Page() {
  return <Mailboxes />;
}
