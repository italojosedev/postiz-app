import { notFound } from 'next/navigation';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';
import { HelpComponent } from '@gitroom/frontend/components/help/help.component';
import { findHelpPage } from '@gitroom/frontend/components/help/help.pages';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Help`,
  description: '',
};

export default async function Page(props: {
  params: Promise<{
    slug: string;
  }>;
}) {
  const { slug } = await props.params;

  if (!findHelpPage(slug)) {
    notFound();
  }

  return <HelpComponent slug={slug} />;
}
