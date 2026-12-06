import { SalesLayout } from '@gitroom/frontend/components/sales/sales.layout';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Sales`,
  description: '',
};

export default async function Page() {
  return (
    <SalesLayout active="find">
      <h3 className="text-[18px]">Find businesses</h3>
    </SalesLayout>
  );
}
