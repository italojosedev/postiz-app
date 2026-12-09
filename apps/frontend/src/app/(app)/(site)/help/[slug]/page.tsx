import { notFound } from 'next/navigation';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';
import { HelpComponent } from '@gitroom/frontend/components/help/help.component';
import { findHelpPage } from '@gitroom/frontend/components/help/help.pages';

export async function generateMetadata(props: {
  params: Promise<{
    slug: string;
  }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  const page = findHelpPage(slug);

  return {
    title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Help${
      page ? ` · ${page.title}` : ''
    }`,
    description: '',
  };
}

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
