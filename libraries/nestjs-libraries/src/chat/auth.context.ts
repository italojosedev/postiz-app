import { getAuth, getUserId } from '@gitroom/nestjs-libraries/chat/async.storage';

export const checkAuth = (
  inputData: any,
  context: any
) => {
  const auth = getAuth();
  const authInfo = context?.mcp?.extra?.authInfo || auth;
  if (authInfo && context?.requestContext) {
    (context.requestContext as any).set(
      'organization',
      JSON.stringify(authInfo)
    );
    (context.requestContext as any).set('ui', 'false');
    // the user only ever comes from the async store, never from authInfo
    const userId = getUserId();
    if (userId && !(context.requestContext as any).get('user')) {
      (context.requestContext as any).set('user', userId);
    }
  }
};

export const toolSession = (
  context: any
): { organizationId: string; userId?: string } => {
  const organization = context?.requestContext?.get('organization');
  const organizationId = organization ? JSON.parse(organization)?.id : undefined;
  if (!organizationId) {
    throw new Error('No organization is connected to this MCP session');
  }
  const userId = context?.requestContext?.get('user');
  return { organizationId, userId: userId || undefined };
};
