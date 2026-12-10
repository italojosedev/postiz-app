import { CommentsComponent } from '@gitroom/frontend/components/comments/comments.component';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';

export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Comments`,
  description: '',
};

export default async function Page() {
  return <CommentsComponent />;
}
