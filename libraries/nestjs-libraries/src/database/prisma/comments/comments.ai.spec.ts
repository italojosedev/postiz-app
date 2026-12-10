import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const openAiConstructor = vi.hoisted(() => vi.fn());
vi.mock('openai', () => ({ default: openAiConstructor }));

import { CommentsAiService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.ai.service';
import { DEFAULT_COMMENT_REPLY_RULES } from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';
import { AGENT_BRAND_TRUNCATION_MARKER } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';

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
  });

  it('a sibling or a longer path of the landing page is refused', () => {
    const page = ['https://shop.com/p'];
    expect(service.validReply('https://shop.com/p', page)).toBe(true);
    expect(service.validReply('https://shop.com/pxyz', page)).toBe(false);
    expect(service.validReply('https://shop.com/p/a', page)).toBe(false);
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
  });

  it('an e-mail on another domain is refused', () => {
    expect(service.validReply('Write to sac@evil.io', shop)).toBe(false);
    expect(service.validReply('contact sac@evil.io', shop)).toBe(false);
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
    const pages = ['https://shop.com', 'https://shop.com/landing'];
    expect(service.validReply('https://shop.com/landing🎉', pages)).toBe(true);
    expect(service.validReply('**https://shop.com**', pages)).toBe(true);
  });

  it('a landing saved in NFD matches the same text written in NFC', () => {
    const page = 'https://shop.com/promoção';
    expect(
      service.validReply(`Veja ${page.normalize('NFC')}`, [
        page.normalize('NFD'),
      ])
    ).toBe(true);
  });

  it('a landing with a query allows no extra parameter', () => {
    expect(
      service.validReply('https://shop.com/sale?ref=ig&next=x', [
        'https://shop.com/sale?ref=ig',
      ])
    ).toBe(false);
  });

  it.each([
    'Visit evil.io,thanks',
    'Visite nossa loja:evil.com.br',
    'Hey!evil.io',
    'evil.io_x',
    'https://shop.com/,evil.io',
    'evilé.com/deal',
    'пример.com',
    'www.пример.com',
    'Visit www.пример.com/x',
    'https://shop.com/https://evil.io',
    'https://shop.com@evil.io',
    'https://shop.com:8080/x',
    'https://shop.com/landing-evil',
    'https://shop.com/landing/%2e%2e/x',
    'Visit EVIL.IO/x',
    'Visit evil.io/deal or bit.ly/abc',
    'ftp://evil.io/x',
    'https://1.2.3.4/x',
    'https://3232235777/x',
    'https://[::1]/x',
    'https://evil.xn--p1ai/x',
    'https://evil。io/x',
    'https://evil．io/x',
    'https://evil\u200b.io/x',
    'https://evil.c\u2060om/x',
    'https://evile\u0301.com/deal',
    'https://%65vil%2eio/x',
    'evil。io/x',
    'evile\u0301.com/deal',
    'xn--e1afmkfd.xn--p1ai',
    'contact sac@evil.io',
    'end.Thanks',
    'Node.js',
    'evil｡io/x',
    'пример｡com/x',
    '[https://evil.io](https://shop.com/landing)',
    'https://evil.io/](https://shop.com/landing)',
    'https:\\\\1572395042/x',
    'https:1572395042/x',
    'https://shop.com/land\u200bing',
    'Visite evil.\u0915\u0949\u092e/x',
    'evil.\u092d\u093e\u0930\u0924',
  ])('validReply refuses every link that is not a landing page: %s', (text) => {
    expect(service.validReply(text, ['https://shop.com/landing'])).toBe(false);
  });

  it.each([
    'Veja https://linktr.ee/brand_',
    'Siga https://www.instagram.com/brand_',
    'https://www.youtube.com/@brand_',
    'https://linktr.ee/brand__',
    'https://linktr.ee/brand._',
    'https://brand.co\u24c2',
    'https://brand.co\u24c2\ufe0f',
    'https://brand.co\u24c2!',
    'https://brand.ca\u24c2',
    'https://brand.mo\u2139',
  ])('validReply refuses a landing glued to what changes it: %s', (text) => {
    const landing = [
      'https://linktr.ee/brand',
      'https://www.instagram.com/brand',
      'https://www.youtube.com/@brand',
      'https://brand.co',
      'https://brand.ca',
      'https://brand.mo',
    ];
    expect(service.validReply(text, landing)).toBe(false);
  });

  it.each(
    ['https://shop.com', 'https://shop.com/'].flatMap((landing) =>
      [
        'https://shop.com!@1572395042/x',
        'https://shop.com:@1572395042/x',
        'https://shop.com.@1572395042/x',
        'https://shop.com,@0x5db8d822/x',
        'https://shop.com;@93.12114978/x',
        'https://shop.com$@[::ffff:5db8:d822]/x',
        'https://shop.com!@evil.ⓘⓞ/x',
      ].map((text) => [landing, text])
    )
  )(
    'validReply refuses another host glued to the landing %s: %s',
    (landing, text) => {
      expect(service.validReply(text, [landing])).toBe(false);
    }
  );

  it.each([
    'https://linktr.ee./attacker',
    'https://linktr.ee\\attacker',
    'https://linktr.ee/brand/extra',
    'https://linktr.ee/brandx',
    'https://linktr.ee/brand/../attacker',
    ...[';', '.', ',', '!', ')', '*', '=', "'"].map(
      (glue) => `https://linktr.ee/brand${glue}/../attacker`
    ),
    'https://linktr.ee/brand\\..\\attacker',
    'https://linktr.ee/brand/\\..\\attacker',
    'https://linktr.ee/brand/.%2e/attacker',
  ])('validReply refuses a look-alike of a landing page: %s', (text) => {
    expect(service.validReply(text, ['https://linktr.ee/brand'])).toBe(false);
  });

  it.each([
    'Visit https://shop.com.',
    '(see https://shop.com/landing).',
    '[shop](https://shop.com/landing)',
    'https://shop.com/landing🎉',
    '**https://shop.com**',
    'https://shop.com/promoção',
    'https://shop.com/landing/',
    'https://shop.com/landing',
    'https://shop.com/sale?ref=ig&x=1',
    'Custa R$ 1.500,90 e abre às 10.30',
    '[minha loja](https://shop.com/landing)',
    '谢谢你的支持。欢迎再来！',
    'ありがとうございます。またお待ちしております！',
    'Awww. Obrigada!',
    '[Loja Oficial 🛍️](https://shop.com/landing).',
  ])('validReply allows the landing pages in every wrapping: %s', (text) => {
    const landing = [
      'https://shop.com/landing',
      'https://shop.com/promoção',
      'https://shop.com/sale?ref=ig&x=1',
      'https://shop.com',
    ];
    expect(service.validReply(text, landing)).toBe(true);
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
      expect(system()).not.toMatch(
        /reply"? to null[^.]*\b(positive|neutral|question|complaint|offensive|spam|sarcasm|sensitive)\b/i
      );
    });

    it('the reply instructions stay in the rules block when the brand context is cut', async () => {
      const instructions = 'Always sign the reply as Ana from the shop.';
      getOpenAi.mockResolvedValue({
        apiKey: 'sk-own',
        model: 'm',
        custom: true,
      });
      // a large brand: the cut left out the Comment replies section
      buildForAgent.mockResolvedValue(
        `# Shop: brand context\n\n## Brand Voice\n\nWarm.\n\n${AGENT_BRAND_TRUNCATION_MARKER}\n`
      );
      openAiConstructor.mockImplementation(function () {
        return { chat: { completions: { parse } } };
      });

      await service.answer('org', {
        postText: null,
        comment: 'hi',
        rules: { ...DEFAULT_COMMENT_REPLY_RULES, instructionsMd: instructions },
        mode: 'auto',
      });

      const rulesBlock = system().slice(
        system().indexOf('# Reply rules'),
        system().indexOf('# Brand context')
      );
      expect(rulesBlock).toContain(instructions);
    });

    it('a refusal ends as no_reply', async () => {
      answerOf({ parsed: null, refusal: 'I cannot help with that' });
      expect(await ask('auto')).toMatchObject({ tone: null, reply: null });
    });
  });
});
