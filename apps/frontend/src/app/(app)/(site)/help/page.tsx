import { redirect } from 'next/navigation';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';
import { firstHelpSlug } from '@gitroom/frontend/components/help/help.pages';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Help`,
  description: '',
};

export default async function Page() {
  redirect(`/help/${firstHelpSlug}`);
}
