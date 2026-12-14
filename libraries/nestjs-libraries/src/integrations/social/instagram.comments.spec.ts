import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import dayjs from 'dayjs';
import { InstagramProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.provider';
import {
  CommentNotFound,
  RefreshToken,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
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
  const lastTick = dayjs().subtract(10, 'minute').toISOString();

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
      '/ig-1/media?fields=id,caption,permalink,timestamp,comments_count&limit=25'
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

  it('instagram lists a comment with no text or author as empty strings', async () => {
    fetchMock.mockImplementation((url: string) =>
      url.includes('/ig-1/media')
        ? json({ data: [{ id: 'm1', timestamp: recent }] })
        : json({ data: [{ id: 'gif', timestamp: recent }] })
    );

    const page = await new InstagramProvider().listComments(
      integration,
      'page-token',
      since
    );

    expect(page.comments).toEqual([
      expect.objectContaining({
        externalId: 'gif',
        authorExternalId: '',
        authorHandle: '',
        authorName: '',
        text: '',
      }),
    ]);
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

  it('instagram follows comment pages while they are all new', async () => {
    const comment = (id: string, timestamp: string) => ({
      id,
      text: id,
      timestamp,
      username: 'Ana',
      from: { id: 'u1' },
    });
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/ig-1/media')) {
        return json({ data: [{ id: 'm1', timestamp: recent }] });
      }
      if (url.includes('after=p2')) {
        return json({
          data: [
            comment('c3', recent),
            comment('c4', dayjs().subtract(3, 'day').toISOString()),
          ],
          paging: { next: 'https://graph.facebook.com/next?after=p3' },
        });
      }
      return json({
        data: [comment('c1', recent), comment('c2', recent)],
        paging: { next: 'https://graph.facebook.com/next?after=p2' },
      });
    });

    const page = await new InstagramProvider().listComments(
      integration,
      'page-token',
      since
    );

    expect(page.comments.map((c) => c.externalId)).toEqual(['c1', 'c2', 'c3']);
    expect(page.calls).toBe(3);
    expect(fetchMock.mock.calls[1][0]).toContain('limit=50');
  });

  it('instagram makes no comments call for a media whose count did not change', async () => {
    fetchMock.mockImplementation((url: string) =>
      url.includes('/ig-1/media')
        ? json({
            data: [
              { id: 'm1', timestamp: recent, comments_count: 2 },
              { id: 'm2', timestamp: recent, comments_count: 0 },
            ],
          })
        : json({ data: [] })
    );

    const page = await new InstagramProvider().listComments(
      integration,
      'page-token',
      since,
      { seen: ['c1'], counts: { m1: 2 }, fullReadAt: lastTick }
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(page.calls).toBe(1);
    expect(page.cursor).toEqual({
      seen: ['c1'],
      counts: { m1: 2, m2: 0 },
      fullReadAt: lastTick,
    });
  });

  it('instagram reads every media with comments again after an hour', async () => {
    // a deleted comment and a new one leave the count where it was
    fetchMock.mockImplementation((url: string) =>
      url.includes('/ig-1/media')
        ? json({
            data: [
              { id: 'm1', timestamp: recent, comments_count: 2 },
              { id: 'm2', timestamp: recent, comments_count: 0 },
            ],
          })
        : json({
            data: [
              {
                id: 'c7',
                text: 'Posted again',
                timestamp: recent,
                username: 'Ana',
                from: { id: 'u1' },
              },
              {
                id: 'c1',
                text: 'Seen',
                timestamp: recent,
                username: 'Bia',
                from: { id: 'u2' },
              },
            ],
          })
    );

    const page = await new InstagramProvider().listComments(
      integration,
      'page-token',
      since,
      {
        seen: ['c1'],
        counts: { m1: 2 },
        fullReadAt: dayjs().subtract(61, 'minute').toISOString(),
      }
    );

    // a media with no comments is still not read
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain('/m1/comments');
    expect(page.comments.map((c) => c.externalId)).toEqual(['c7']);
    expect(page.cursor.counts).toEqual({ m1: 2, m2: 0 });
    expect(dayjs().diff(page.cursor.fullReadAt, 'second')).toBeLessThan(5);
  });

  it('a cursor saved before the hourly read reads every media with comments', async () => {
    fetchMock.mockImplementation((url: string) =>
      url.includes('/ig-1/media')
        ? json({ data: [{ id: 'm1', timestamp: recent, comments_count: 2 }] })
        : json({ data: [] })
    );

    const page = await new InstagramProvider().listComments(
      integration,
      'page-token',
      since,
      { seen: ['c1'], counts: { m1: 2 } }
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(page.cursor.fullReadAt).toBeDefined();

    fetchMock.mockClear();
    const broken = await new InstagramProvider().listComments(
      integration,
      'page-token',
      since,
      { seen: ['c1'], counts: { m1: 2 }, fullReadAt: 'not a date' }
    );

    // a date that can not be read never stops the hourly read
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(dayjs(broken.cursor.fullReadAt).isValid()).toBe(true);
  });

  it('instagram reads the comments of a media whose count changed', async () => {
    fetchMock.mockImplementation((url: string) =>
      url.includes('/ig-1/media')
        ? json({ data: [{ id: 'm1', timestamp: recent, comments_count: 3 }] })
        : json({
            data: [
              {
                id: 'c5',
                text: 'New',
                timestamp: recent,
                username: 'Ana',
                from: { id: 'u1' },
              },
            ],
          })
    );

    const page = await new InstagramProvider().listComments(
      integration,
      'page-token',
      since,
      { seen: ['c1'], counts: { m1: 2, gone: 5 } }
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain('/m1/comments');
    expect(page.comments.map((c) => c.externalId)).toEqual(['c5']);
    expect(page.calls).toBe(2);
    // only the media of this list are kept
    expect(page.cursor.counts).toEqual({ m1: 3 });
  });

  it('one failing media is skipped and the others are still listed', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/ig-1/media')) {
        return json({
          data: [
            { id: 'm1', timestamp: recent, comments_count: 1 },
            { id: 'm2', timestamp: recent, comments_count: 1 },
          ],
        });
      }
      if (url.includes('/m1/comments')) {
        return json({ error: { message: 'gone' } }, 400);
      }
      return json({
        data: [
          {
            id: 'c9',
            text: 'Hi',
            timestamp: recent,
            username: 'Ana',
            from: { id: 'u1' },
          },
        ],
      });
    });

    const page = await new InstagramProvider().listComments(
      integration,
      'page-token',
      since
    );

    expect(page.comments.map((c) => c.externalId)).toEqual(['c9']);
    expect(page.calls).toBe(3);
    // the failing media is read again on the next poll
    expect(page.cursor.counts).toEqual({ m2: 1 });
  });

  it('a reply to a deleted comment fails without asking to reconnect', async () => {
    fetchMock.mockImplementation(() =>
      json(
        {
          error: {
            message: "Unsupported post request. Object with ID 'c1' does not exist",
            type: 'GraphMethodException',
            code: 100,
            error_subcode: 33,
          },
        },
        400
      )
    );

    const reply = new InstagramProvider()
      .replyToComment(integration, 'page-token', 'c1', 'Thanks')
      .catch((err) => err);

    const err = await reply;
    expect(err).toBeInstanceOf(CommentNotFound);
    expect(err).not.toBeInstanceOf(RefreshToken);
    expect(err.message).toBe(
      'This comment was deleted on Instagram or can not be answered'
    );
  });

  it('a reply with an expired token still asks to reconnect', async () => {
    fetchMock.mockImplementation(() =>
      json({ error: { message: 'expired' } }, 401)
    );

    await expect(
      new InstagramProvider().replyToComment(
        integration,
        'page-token',
        'c1',
        'Thanks'
      )
    ).rejects.toBeInstanceOf(RefreshToken);
  });

  it('an auth error on a media still throws', async () => {
    fetchMock.mockImplementation((url: string) =>
      url.includes('/ig-1/media')
        ? json({ data: [{ id: 'm1', timestamp: recent }] })
        : json({ error: { message: 'expired' } }, 401)
    );

    await expect(
      new InstagramProvider().listComments(integration, 'page-token', since)
    ).rejects.toBeInstanceOf(RefreshToken);
  });

  it('the standalone provider polls every 10 minutes', () => {
    expect(new InstagramStandaloneProvider().commentsPollMinutes).toBe(10);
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
