import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const openAiConstructor = vi.hoisted(() => vi.fn());
vi.mock('openai', () => ({ default: openAiConstructor }));

import { CommentsAiService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.ai.service';
import { DEFAULT_COMMENT_REPLY_RULES } from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';

describe('comments ai service', () => {
  const getOpenAi = vi.fn();
  const buildForAgent = vi.fn();
  const service = new CommentsAiService(
    { getOpenAi } as any,
    { buildForAgent } as any
  );
  const shop = ['https://shop.com'];

  beforeEach(() => {
    openAiConstructor.mockReset();
    getOpenAi.mockReset();
    buildForAgent.mockReset();
  });

  it('the AI never runs on the instance key', async () => {
    getOpenAi.mockResolvedValue({
      apiKey: 'sk-instance',
      model: 'm',
      custom: false,
    });

    const answer = await service.answer('org', {
      postText: null,
      comment: 'hi',
      rules: DEFAULT_COMMENT_REPLY_RULES,
    });

    expect(answer).toBe('no_key');
    expect(openAiConstructor).not.toHaveBeenCalled();
  });

  it('a URL that only shares the landing prefix is refused', () => {
    expect(service.validReply('See https://shop.com.evil.io/x', shop)).toBe(
      false
    );
  });

  it('a www link to another site is refused', () => {
    expect(service.validReply('Try www.evil.io/deal', shop)).toBe(false);
    expect(
      service.validReply('Try www.shop.com/deal', ['https://www.shop.com'])
    ).toBe(true);
  });

  it('a path under the landing page is allowed, a sibling is not', () => {
    const page = ['https://shop.com/p'];
    expect(service.validReply('https://shop.com/p/a.', page)).toBe(true);
    expect(service.validReply('https://shop.com/pxyz', page)).toBe(false);
  });

  it('empty and long replies are refused', () => {
    expect(service.validReply('   ', shop)).toBe(false);
    expect(service.validReply('a'.repeat(501), shop)).toBe(false);
    expect(service.validReply('a'.repeat(500), shop)).toBe(true);
  });
});
