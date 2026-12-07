import { AdsConnectCallback } from '@gitroom/frontend/components/ads/connections/connect.callback';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Ads`,
  description: '',
};

export const dynamic = 'force-dynamic';

// The OAuth redirect of an ad platform lands here with code and state
export default async function Page(props: {
  params: Promise<{ platform: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { platform } = await props.params;
  const { code, state } = await props.searchParams;

  return (
    <AdsConnectCallback
      slug={platform}
      code={typeof code === 'string' ? code : undefined}
      state={typeof state === 'string' ? state : undefined}
    />
  );
}
