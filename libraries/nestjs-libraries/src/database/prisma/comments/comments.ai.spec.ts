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

  it('a bare domain link is refused', () => {
    expect(service.validReply('Visit evil.io/deal or bit.ly/abc', shop)).toBe(
      false
    );
    expect(service.validReply('Visit shop.com/deal', shop)).toBe(true);
  });

  it('an e-mail on another domain is refused', () => {
    expect(service.validReply('Write to sac@evil.io', shop)).toBe(false);
    expect(service.validReply('Write to sac@shop.com', shop)).toBe(true);
  });

  it('a second URL hidden in the path is refused', () => {
    expect(service.validReply('https://shop.com/https://evil.io', shop)).toBe(
      false
    );
    expect(service.validReply('https://shop.com/,https://evil.io', shop)).toBe(
      false
    );
  });

  it('a landing link glued to an emoji is allowed', () => {
    expect(service.validReply('https://shop.com/landing🎉', shop)).toBe(true);
    expect(service.validReply('**https://shop.com**', shop)).toBe(true);
  });

  describe('the AI call', () => {
    const parse = vi.fn();
    const ask = (mode: 'auto' | 'suggest') => {
      getOpenAi.mockResolvedValue({
        apiKey: 'sk-own',
        model: 'm',
        custom: true,
      });
      buildForAgent.mockResolvedValue(
        'Do not answer comments whose tone is: spam'
      );
      openAiConstructor.mockImplementation(function () {
        return { chat: { completions: { parse } } };
      });
      return service.answer('org', {
        postText: null,
        comment: 'hi',
        rules: DEFAULT_COMMENT_REPLY_RULES,
        mode,
      });
    };
    const system = () => parse.mock.calls[0][0].messages[0].content as string;
    const answerOf = (message: Record<string, unknown>) =>
      parse.mockResolvedValue({ choices: [{ message }] });

    beforeEach(() => {
      parse.mockReset();
      answerOf({
        parsed: { tone: 'positive', isQuestionOrRequest: false, reply: 'ok' },
      });
    });

    it('suggest mode asks for a draft even for a skipped tone', async () => {
      await ask('suggest');
      expect(system()).toContain('always write one');
    });

    it('auto mode does not hard-code skipped tones', async () => {
      await ask('auto');
      expect(system()).not.toContain('always write one');
      expect(system()).not.toMatch(/null when[^.]*(offensive|spam|sensitive)/);
    });

    it('a refusal ends as no_reply', async () => {
      answerOf({ parsed: null, refusal: 'I cannot help with that' });
      expect(await ask('auto')).toMatchObject({ reply: null });
    });
  });
});
