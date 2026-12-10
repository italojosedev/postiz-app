import { beforeEach, describe, expect, it, vi } from 'vitest';
import dayjs from 'dayjs';

const threadsList = vi.fn();
const commentsInsert = vi.fn();

vi.mock('googleapis', () => ({
  google: {
    auth: {
      OAuth2: class {
        setCredentials() {}
      },
    },
    youtube: () => ({
      commentThreads: { list: threadsList },
      comments: { insert: commentsInsert },
    }),
    youtubeAnalytics: () => ({}),
    oauth2: () => ({}),
  },
}));

import { YoutubeProvider } from '@gitroom/nestjs-libraries/integrations/social/youtube.provider';
import { RefreshToken } from '@gitroom/nestjs-libraries/integrations/social.abstract';

const integration = { internalId: 'UC1' } as any;

const thread = (
  id: string,
  publishedAt: string,
  over: Record<string, unknown> = {}
) => ({
  id,
  snippet: {
    videoId: 'vid1',
    topLevelComment: {
      id,
      snippet: {
        authorDisplayName: '@Ana',
        authorChannelId: { value: 'UCana' },
        textOriginal: `text ${id}`,
        publishedAt,
        ...over,
      },
    },
  },
});

describe('YouTube comments', () => {
  beforeEach(() => {
    threadsList.mockReset();
    commentsInsert.mockReset();
  });

  const since = dayjs().subtract(1, 'day').toDate();
  const now = dayjs();
  const fresh = (minutes: number) =>
    now.subtract(minutes, 'minute').toISOString();

  it('youtube skips seen and old threads but keeps scanning the page', async () => {
    threadsList.mockResolvedValue({
      data: {
        items: [
          thread('a', fresh(5)),
          thread('b', fresh(10)),
          thread('old', dayjs().subtract(2, 'day').toISOString()),
          thread('c', fresh(20)),
        ],
      },
    });

    const page = await new YoutubeProvider().listComments(
      integration,
      'token',
      since,
      { seen: ['b'] }
    );

    expect(threadsList).toHaveBeenCalledTimes(1);
    expect(threadsList).toHaveBeenCalledWith({
      part: ['snippet'],
      allThreadsRelatedToChannelId: 'UC1',
      order: 'time',
      maxResults: 50,
      pageToken: undefined,
    });
    expect(page.comments).toEqual([
      {
        externalId: 'a',
        externalPostId: 'vid1',
        postUrl: 'https://www.youtube.com/watch?v=vid1&lc=a',
        postText: null,
        authorExternalId: 'UCana',
        authorHandle: 'Ana',
        authorName: '@Ana',
        text: 'text a',
        commentedAt: new Date(fresh(5)),
      },
      expect.objectContaining({ externalId: 'c', text: 'text c' }),
    ]);
    expect(page.calls).toBe(1);
  });

  it('youtube stops paging after a page with nothing fresh', async () => {
    threadsList
      .mockResolvedValueOnce({
        data: { items: [thread('a', fresh(5))], nextPageToken: 'p2' },
      })
      .mockResolvedValueOnce({
        data: {
          items: [
            thread('b', fresh(10)),
            thread('old', dayjs().subtract(2, 'day').toISOString()),
          ],
          nextPageToken: 'p3',
        },
      });

    const page = await new YoutubeProvider().listComments(
      integration,
      'token',
      since,
      { seen: ['b'] }
    );

    expect(threadsList).toHaveBeenCalledTimes(2);
    expect(page.comments.map((c) => c.externalId)).toEqual(['a']);
    expect(page.calls).toBe(2);
  });

  it('youtube reads at most 4 pages', async () => {
    let n = 0;
    threadsList.mockImplementation(async () => {
      n++;
      return {
        data: {
          items: [thread(`t${n}`, fresh(n))],
          nextPageToken: `p${n + 1}`,
        },
      };
    });

    const page = await new YoutubeProvider().listComments(
      integration,
      'token',
      since
    );

    expect(threadsList).toHaveBeenCalledTimes(4);
    expect(page.comments).toHaveLength(4);
    expect(page.calls).toBe(4);
  });

  it('youtube falls back to textDisplay when textOriginal is missing', async () => {
    threadsList.mockResolvedValue({
      data: {
        items: [
          thread('a', fresh(5), {
            textOriginal: undefined,
            textDisplay: 'shown text',
          }),
          thread('b', fresh(6), { textOriginal: undefined }),
        ],
      },
    });

    const page = await new YoutubeProvider().listComments(
      integration,
      'token',
      since
    );

    expect(page.comments.map((c) => c.text)).toEqual(['shown text', '']);
  });

  it('a missing or bad YOUTUBE_COMMENTS_DAILY_UNITS keeps 6000', () => {
    const saved = process.env.YOUTUBE_COMMENTS_DAILY_UNITS;
    try {
      for (const value of [undefined, '', 'abc', '0', '-5']) {
        if (value === undefined) {
          delete process.env.YOUTUBE_COMMENTS_DAILY_UNITS;
        } else {
          process.env.YOUTUBE_COMMENTS_DAILY_UNITS = value;
        }
        expect(new YoutubeProvider().commentsQuota.dailyUnits).toBe(6000);
      }
      process.env.YOUTUBE_COMMENTS_DAILY_UNITS = '9000';
      expect(new YoutubeProvider().commentsQuota.dailyUnits).toBe(9000);
    } finally {
      if (saved === undefined) {
        delete process.env.YOUTUBE_COMMENTS_DAILY_UNITS;
      } else {
        process.env.YOUTUBE_COMMENTS_DAILY_UNITS = saved;
      }
    }
  });

  it('youtube counts one call per page', async () => {
    threadsList
      .mockResolvedValueOnce({
        data: { items: [thread('a', fresh(5))], nextPageToken: 'p2' },
      })
      .mockResolvedValueOnce({
        data: { items: [thread('b', fresh(10))] },
      });

    const page = await new YoutubeProvider().listComments(
      integration,
      'token',
      since
    );

    expect(threadsList).toHaveBeenCalledTimes(2);
    expect(threadsList.mock.calls[1][0].pageToken).toBe('p2');
    expect(page.comments.map((c) => c.externalId)).toEqual(['a', 'b']);
    expect(page.calls).toBe(2);
  });

  it('youtube replies with the top-level comment as parentId', async () => {
    commentsInsert.mockResolvedValue({ data: { id: 'reply1' } });

    const result = await new YoutubeProvider().replyToComment(
      integration,
      'token',
      'a',
      'Thanks!'
    );

    expect(result).toEqual({ replyExternalId: 'reply1' });
    expect(commentsInsert).toHaveBeenCalledWith({
      part: ['snippet'],
      requestBody: { snippet: { parentId: 'a', textOriginal: 'Thanks!' } },
    });
  });

  it('youtube 401 throws RefreshToken', async () => {
    threadsList.mockRejectedValue({ response: { status: 401, data: {} } });
    commentsInsert.mockRejectedValue({ response: { status: 401, data: {} } });
    const provider = new YoutubeProvider();

    await expect(
      provider.listComments(integration, 'token', since)
    ).rejects.toBeInstanceOf(RefreshToken);
    await expect(
      provider.replyToComment(integration, 'token', 'a', 'Hi')
    ).rejects.toBeInstanceOf(RefreshToken);
  });
});
