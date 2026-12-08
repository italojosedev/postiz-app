import { describe, expect, it } from 'vitest';
import { RequestContext } from '@mastra/core/request-context';
import { runWithContext } from '@gitroom/nestjs-libraries/chat/async.storage';
import {
  checkAuth,
  toolSession,
} from '@gitroom/nestjs-libraries/chat/auth.context';

describe('checkAuth', () => {
  it('sets the user from the async store', () => {
    const requestContext = new RequestContext();
    runWithContext(
      { requestId: 'r', auth: { id: 'org1' }, userId: 'u1' },
      () => checkAuth({}, { requestContext })
    );
    expect(requestContext.get('user')).toBe('u1');
    expect(JSON.parse(requestContext.get('organization') as string).id).toBe(
      'org1'
    );
  });

  it('leaves user unset for an API-key session', () => {
    const requestContext = new RequestContext();
    runWithContext({ requestId: 'r', auth: { id: 'org1' } }, () =>
      checkAuth({}, { requestContext })
    );
    expect(requestContext.get('user')).toBeUndefined();
  });

  it('keeps a user the in-app chat already set when the store has none', () => {
    const requestContext = new RequestContext();
    requestContext.set('user', 'u9');
    runWithContext({ requestId: 'r', auth: { id: 'org1' } }, () =>
      checkAuth({}, { requestContext })
    );
    expect(requestContext.get('user')).toBe('u9');
  });

  it('the user of the async store overrides any user already set', () => {
    const requestContext = new RequestContext();
    requestContext.set('user', 'u9');
    runWithContext(
      { requestId: 'r', auth: { id: 'org1' }, userId: 'u1' },
      () => checkAuth({}, { requestContext })
    );
    expect(requestContext.get('user')).toBe('u1');
  });
});

describe('toolSession', () => {
  it('returns organization and user', () => {
    const requestContext = new RequestContext();
    requestContext.set('organization', JSON.stringify({ id: 'org1' }));
    requestContext.set('user', 'u1');
    expect(toolSession({ requestContext })).toEqual({
      organizationId: 'org1',
      userId: 'u1',
    });
  });

  it('throws without an organization', () => {
    expect(() => toolSession({ requestContext: new RequestContext() })).toThrow(
      'No organization is connected to this MCP session'
    );
  });

  it('throws the same error for an organization that is not JSON', () => {
    const requestContext = new RequestContext();
    requestContext.set('organization', '{not json');
    expect(() => toolSession({ requestContext })).toThrow(
      'No organization is connected to this MCP session'
    );
  });
});
