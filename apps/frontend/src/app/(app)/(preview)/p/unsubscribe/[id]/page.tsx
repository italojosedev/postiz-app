import { UnsubscribePage } from '@gitroom/frontend/components/sales/unsubscribe.page';

export const dynamic = 'force-dynamic';

export default async function Unsubscribe(props: {
  params: Promise<{
    id: string;
  }>;
}) {
  const { id } = await props.params;

  return <UnsubscribePage id={id} />;
}
