import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import dayjs from 'dayjs';
import { InstagramProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.provider';
import { InstagramStandaloneProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.standalone.provider';

const json = (body: unknown, status = 200) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  });

const integration = { internalId: 'ig-1' } as any;

describe('Instagram comments', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const since = dayjs().subtract(1, 'day').toDate();
  const recent = dayjs().subtract(1, 'hour').toISOString();

  const mockMedia = (timestamp: string) =>
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/ig-1/media')) {
        return json({
          data: [
            {
              id: 'm1',
              caption: 'Launch day',
              permalink: 'https://instagram.com/p/m1',
              timestamp,
            },
          ],
        });
      }
      return json({
        data: [
          {
            id: 'c1',
            text: 'Love it',
            timestamp: recent,
            username: 'Ana',
            from: { id: 'u1' },
          },
          {
            id: 'c2',
            text: 'Old one',
            timestamp: dayjs().subtract(3, 'day').toISOString(),
            username: 'Bob',
            from: { id: 'u2' },
          },
        ],
      });
    });

  it('instagram lists comments of recent media newer than since', async () => {
    mockMedia(recent);
    const page = await new InstagramProvider().listComments(
      integration,
      'page-token___user-token',
      since
    );

    expect(page.comments).toEqual([
      {
        externalId: 'c1',
        externalPostId: 'm1',
        postUrl: 'https://instagram.com/p/m1',
        postText: 'Launch day',
        authorExternalId: 'u1',
        authorHandle: 'Ana',
        authorName: 'Ana',
        text: 'Love it',
        commentedAt: new Date(recent),
      },
    ]);
    expect(page.calls).toBe(2);
    expect(page.cursor.seen).toEqual(['c1']);
    const urls = fetchMock.mock.calls.map((c) => c[0] as string);
    expect(urls[0]).toContain('https://graph.facebook.com/');
    expect(urls[0]).toContain(
      '/ig-1/media?fields=id,caption,permalink,timestamp&limit=25'
    );
    expect(urls[1]).toContain(
      '/m1/comments?fields=id,text,timestamp,username,from'
    );
  });

  it('instagram skips media older than 14 days', async () => {
    mockMedia(dayjs().subtract(15, 'day').toISOString());
    const page = await new InstagramProvider().listComments(
      integration,
      'page-token',
      since
    );

    expect(page.comments).toEqual([]);
    expect(page.calls).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('instagram does not return a comment already in the cursor', async () => {
    mockMedia(recent);
    const page = await new InstagramProvider().listComments(
      integration,
      'page-token',
      since,
      { seen: ['c1'] }
    );

    expect(page.comments).toEqual([]);
    expect(page.cursor.seen).toEqual(['c1']);
  });

  it('instagram replies through /replies', async () => {
    fetchMock.mockImplementation(() => json({ id: 'r1' }));
    const result = await new InstagramProvider().replyToComment(
      integration,
      'page-token___user-token',
      'c1',
      'Thanks & welcome'
    );

    expect(result).toEqual({ replyExternalId: 'r1' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('https://graph.facebook.com/');
    expect(url).toContain('/c1/replies?message=Thanks%20%26%20welcome');
    expect(url).toContain('access_token=page-token');
    expect(init.method).toBe('POST');
  });

  it('the standalone provider uses graph.instagram.com', async () => {
    mockMedia(recent);
    const provider = new InstagramStandaloneProvider();
    await provider.listComments(integration, 'token', since);
    fetchMock.mockImplementation(() => json({ id: 'r1' }));
    await provider.replyToComment(integration, 'token', 'c1', 'Hi');

    for (const [url] of fetchMock.mock.calls) {
      expect(url).toContain('https://graph.instagram.com/');
    }
    expect(provider.commentsQuota).toBeUndefined();
  });
});
