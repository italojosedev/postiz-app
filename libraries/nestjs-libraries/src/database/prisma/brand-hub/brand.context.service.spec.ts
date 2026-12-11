import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { HttpException, ValidationPipe } from '@nestjs/common';
import { Organization, User } from '@prisma/client';
import { BrandHubController } from '@gitroom/backend/api/routes/brand-hub.controller';
import {
  AGENT_BRAND_BUDGET,
  AGENT_BRAND_TRUNCATION_MARKER,
  BrandContextService,
  EXPORT_CAP,
  exportBodySize,
  truncateForAgent,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import { BrandSnapshot } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.snapshot';
import { countWords } from '@gitroom/helpers/utils/count.length';
import { elementKey } from '@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

const now = new Date('2026-11-29T23:58:12.345Z');

const snapshot = (change: Partial<BrandSnapshot> = {}): BrandSnapshot => ({
  organizationName: 'Postiz',
  brandVoiceMd: null,
  positioningMd: null,
  visualIdentity: null,
  logos: {},
  elements: [],
  products: [],
  ...change,
});

// render never touches the repository
const pure = new BrandContextService(null as any);
const render = (change: Partial<BrandSnapshot> = {}, at = now) =>
  pure.render(snapshot(change), at);

const withoutGenerated = (markdown: string) =>
  markdown.replace(/^Generated .*$/m, 'Generated');

// "## Brand Voice\n\n" before and the trailing newline after the text of a
// Brand Voice-only export
const VOICE_OVERHEAD = 17;

describe('BrandContextService.render', () => {
  it('gives only the title and Generated for an empty brand', () => {
    expect(render()).toBe(
      '# Postiz: brand context\n\nGenerated 2026-11-29T23:58:12Z\n'
    );
  });

  it('gives only the Brand Voice section when the Positioning is null', () => {
    const markdown = render({ brandVoiceMd: 'We speak plainly.' });

    expect(markdown).toBe(
      '# Postiz: brand context\n\nGenerated 2026-11-29T23:58:12Z\n\n## Brand Voice\n\nWe speak plainly.\n'
    );
    expect(markdown.match(/^## /gm)).toEqual(['## ']);
  });

  it('puts the Brand Voice before the Positioning', () => {
    const markdown = render({ brandVoiceMd: 'V', positioningMd: 'P' });

    expect(markdown).toBe(
      '# Postiz: brand context\n\nGenerated 2026-11-29T23:58:12Z\n\n## Brand Voice\n\nV\n\n## Positioning\n\nP\n'
    );
  });

  it('demotes headings two levels, caps them at ###### and turns Setext into ATX', () => {
    const markdown = render({
      brandVoiceMd:
        '# A\n\n## B\n\n##### E\n\n###### F\n\n####### -\n\nT\n===\n\nU\n---\n\n# Closed #\n',
    });

    expect(markdown).toContain(
      '## Brand Voice\n\n### A\n\n#### B\n\n###### E\n\n###### F\n\n####### -\n\n### T\n\n#### U\n\n### Closed\n'
    );
  });

  it('renders an empty heading without a trailing space', () => {
    expect(render({ brandVoiceMd: '#\n\ntext' })).toContain(
      '## Brand Voice\n\n###\n\ntext\n'
    );
  });

  for (const [label, text, closed] of [
    [
      'a backtick fence',
      'Voice\n\n```js\n# inside',
      'Voice\n\n```js\n# inside\n```',
    ],
    [
      'a tilde fence',
      'Voice\n\n~~~~\ncode\n~~~\n',
      'Voice\n\n~~~~\ncode\n~~~\n~~~~',
    ],
    [
      'a fence indented by three spaces',
      'Voice\n\n   ```\ncode',
      'Voice\n\n   ```\ncode\n```',
    ],
    [
      'a backtick fence followed by a tilde line',
      'Voice\n\n```\ncode\n~~~',
      'Voice\n\n```\ncode\n~~~\n```',
    ],
    [
      'an HTML comment',
      'Voice\n\n<!-- note\n\nmore',
      'Voice\n\n<!-- note\n\nmore -->',
    ],
    ['a pre block', 'Voice\n\n<pre>\ncode', 'Voice\n\n<pre>\ncode\n</pre>'],
    [
      'a script block',
      'Voice\n\n<SCRIPT src=x>\ncode',
      'Voice\n\n<SCRIPT src=x>\ncode\n</script>',
    ],
    [
      'a style block',
      'Voice\n\n<style>\na {}',
      'Voice\n\n<style>\na {}\n</style>',
    ],
    [
      'a textarea block',
      'Voice\n\n<textarea>\ntext',
      'Voice\n\n<textarea>\ntext\n</textarea>',
    ],
    [
      'a processing instruction',
      'Voice\n\n<?php\necho',
      'Voice\n\n<?php\necho ?>',
    ],
    ['a declaration', 'Voice\n\n<!DOCTYPE html', 'Voice\n\n<!DOCTYPE html>'],
    ['a CDATA block', 'Voice\n\n<![CDATA[\nx', 'Voice\n\n<![CDATA[\nx]]>'],
  ]) {
    it(`closes ${label} left open at the end of a part`, () => {
      const markdown = render({ brandVoiceMd: text, positioningMd: 'P' });

      expect(markdown).toContain(
        `## Brand Voice\n\n${closed}\n\n## Positioning\n\nP\n`
      );
    });
  }

  it('closes a block left open at the end of the Positioning', () => {
    expect(render({ brandVoiceMd: 'V', positioningMd: 'P\n\n~~~\ncode' })).toBe(
      '# Postiz: brand context\n\nGenerated 2026-11-29T23:58:12Z\n\n## Brand Voice\n\nV\n\n## Positioning\n\nP\n\n~~~\ncode\n~~~\n'
    );
  });

  it('leaves closed fences and blocks as typed', () => {
    const text =
      '```\n# a\n```\n\n````\n```\n````\n\n```\ncode\n`````\n\n<!-- ok -->\n\n<pre>x</pre>\n\n<?php x ?>\n\n<![CDATA[ x ]]>\n\n<!DOCTYPE html>';

    expect(render({ brandVoiceMd: text })).toContain(
      `## Brand Voice\n\n${text}\n`
    );
  });

  it('copies code, tables, block quotes and lists byte for byte', () => {
    const text =
      '```md\n# comment\n## another\n```\n\n    # indented code\n\n| a | b |\n|---|---|\n| # 1 | 2 |\n\n> quoted line\n\n- one\n- two';
    const markdown = render({ positioningMd: text });

    expect(markdown).toContain(`## Positioning\n\n${text}\n`);

    // Outside code, no line of user text is a # or ## heading
    const outsideCode = markdown
      .replace(/```[\s\S]*?```/g, '')
      .replace(/^ {4}.*$/gm, '');
    expect(outsideCode.match(/^##? /gm)).toEqual(['# ', '## ']);
  });

  it('turns CRLF into LF and drops trailing whitespace at the end of user text', () => {
    const markdown = render({
      brandVoiceMd:
        '\r\n\r\n# Voice\r\n\r\nLine one  \r\nLine two \t\r\n\r\n\r\n',
    });

    expect(markdown).not.toContain('\r');
    expect(markdown).toBe(
      '# Postiz: brand context\n\nGenerated 2026-11-29T23:58:12Z\n\n## Brand Voice\n\n### Voice\n\nLine one  \nLine two\n'
    );
  });

  it('differs only in the Generated line for the same data', () => {
    const change = { brandVoiceMd: '# A\n\ntext', positioningMd: 'p' };
    const first = render(change, now);
    const second = render(change, new Date('2027-01-02T03:04:05.000Z'));

    expect(first).not.toBe(second);
    expect(second).toContain('Generated 2027-01-02T03:04:05Z\n');
    expect(withoutGenerated(first)).toBe(withoutGenerated(second));
  });

  it('keeps the first 100 code points of a long name', () => {
    const name = '🚀'.repeat(50) + 'a'.repeat(100);
    const markdown = render({ organizationName: name });

    expect(markdown.split('\n')[0]).toBe(
      `# ${'🚀'.repeat(50)}${'a'.repeat(50)}: brand context`
    );
  });

  it('matches the Brand Voice and Positioning sections of the addendum example', () => {
    const markdown = render({
      brandVoiceMd:
        '# Brand Voice\n\n## Persona\n\nA senior marketer who also ships code: direct, practical, a little playful.\n\n## Tone\n\n- Plain words, short sentences.\n- Confident, never hype.\n\n## Never\n\n- "Revolutionary", "game-changing", "unleash".\n',
      positioningMd:
        '# Where we compete\n\n## Category\n\nSocial media scheduling for teams and AI agents.\n\n## Direct competitors\n\n| Competitor | Their angle | Where we win |\n|---|---|---|\n| Buffer | Simple scheduling | Open source, self-hosted |\n',
    });

    expect(markdown).toBe(
      [
        '# Postiz: brand context',
        '',
        'Generated 2026-11-29T23:58:12Z',
        '',
        '## Brand Voice',
        '',
        '### Brand Voice',
        '',
        '#### Persona',
        '',
        'A senior marketer who also ships code: direct, practical, a little playful.',
        '',
        '#### Tone',
        '',
        '- Plain words, short sentences.',
        '- Confident, never hype.',
        '',
        '#### Never',
        '',
        '- "Revolutionary", "game-changing", "unleash".',
        '',
        '## Positioning',
        '',
        '### Where we compete',
        '',
        '#### Category',
        '',
        'Social media scheduling for teams and AI agents.',
        '',
        '#### Direct competitors',
        '',
        '| Competitor | Their angle | Where we win |',
        '|---|---|---|',
        '| Buffer | Simple scheduling | Open source, self-hosted |',
        '',
      ].join('\n')
    );
  });
});

describe('BrandContextService.render Visual Identity', () => {
  const token = (label: string) => label.padEnd(43, 'x');
  const url = (label: string) =>
    `https://api.example.com/public/brand-files/${token(label)}.svg`;
  const file = (id: string, name: string) => ({
    id,
    name,
    svgToken: token(id),
  });

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_BACKEND_URL', 'https://api.example.com');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const fullKit = (): Partial<BrandSnapshot> => ({
    visualIdentity: {
      colors: {
        primary: '#612BD3',
        secondary: '#FC69FF',
        accent: '#D82D7E',
        background: '#0E0E0E',
        surface: '#1A1919',
        text: '#FFFFFF',
      },
      fonts: {
        headings: { family: 'Plus Jakarta Sans', weight: 600 },
        body: { family: 'Inter', weight: 400 },
      },
    },
    // given out of order: the section has a fixed order
    logos: {
      monochrome: file('mono', 'm.svg'),
      primary: file('primary', 'p.svg'),
      lightBackground: file('light', 'l.svg'),
      icon: file('icon', 'i.svg'),
    },
    elements: [file('el1', 'Card Stack'), file('el2', 'Sparkle')],
  });

  it('gives the addendum lines in their order, after the Positioning', () => {
    expect(render({ positioningMd: 'P', ...fullKit() })).toBe(
      '# Postiz: brand context\n\nGenerated 2026-11-29T23:58:12Z\n\n## Positioning\n\nP\n\n## Visual Identity\n\n' +
        [
          '- colors.primary: #612BD3',
          '- colors.secondary: #FC69FF',
          '- colors.accent: #D82D7E',
          '- colors.background: #0E0E0E',
          '- colors.surface: #1A1919',
          '- colors.text: #FFFFFF',
          '- fonts.headings: Plus Jakarta Sans 600',
          '- fonts.body: Inter 400',
          `- logos.primary: ${url('primary')}`,
          `- logos.icon: ${url('icon')}`,
          `- logos.lightBackground: ${url('light')}`,
          `- logos.monochrome: ${url('mono')}`,
          `- elements.card-stack: ${url('el1')}`,
          `- elements.sparkle: ${url('el2')}`,
        ].join('\n') +
        '\n'
    );
  });

  it('lists only the filled values', () => {
    const markdown = render({
      visualIdentity: {
        colors: {
          primary: null,
          secondary: null,
          accent: '#D82D7E',
          background: null,
          surface: null,
          text: null,
        },
        fonts: { headings: null, body: { family: 'Inter', weight: 400 } },
      },
      logos: { icon: file('icon', 'i.svg') },
    });

    expect(markdown).toContain(
      `## Visual Identity\n\n- colors.accent: #D82D7E\n- fonts.body: Inter 400\n- logos.icon: ${url(
        'icon'
      )}\n`
    );
  });

  it('has no Visual Identity heading for an empty kit', () => {
    const markdown = render({
      brandVoiceMd: 'V',
      visualIdentity: {
        colors: {
          primary: null,
          secondary: null,
          accent: null,
          background: null,
          surface: null,
          text: null,
        },
        fonts: { headings: null, body: null },
      },
    });

    expect(markdown).not.toContain('Visual Identity');
    expect(markdown).toBe(render({ brandVoiceMd: 'V' }));
  });

  it('turns every run of non a-z0-9 of an element name into one dash', () => {
    const markdown = render({
      elements: [file('e', 'Café  & Co. — Logo!')],
    });

    expect(markdown).toContain(`- elements.caf-co-logo-: ${url('e')}\n`);
    expect(elementKey('Card Stack')).toBe('card-stack');
    expect(elementKey('card-stack')).toBe('card-stack');
  });
});

describe('size helpers', () => {
  it('counts the body in code points, without the title and Generated lines', () => {
    expect(exportBodySize(render())).toBe(0);
    expect(exportBodySize(render({ organizationName: 'x'.repeat(90) }))).toBe(
      0
    );
    expect(exportBodySize(render({ brandVoiceMd: '🚀é' }))).toBe(
      VOICE_OVERHEAD + 2
    );
  });

  it('counts words separated by any whitespace', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('  one\ttwo\n\nthree  ')).toBe(3);
  });
});

describe('truncateForAgent', () => {
  const HEAD = '# Postiz: brand context\n\nGenerated 2026-11-29T23:58:12Z';
  const voice = 'v'.repeat(100);
  const positioning = 'p'.repeat(1000);
  const full = render({ brandVoiceMd: voice, positioningMd: positioning });
  const withVoice = `${HEAD}\n\n## Brand Voice\n\n${voice}`;

  it('has a fixed budget and marker', () => {
    expect(AGENT_BRAND_BUDGET).toBe(32000);
    expect(AGENT_BRAND_TRUNCATION_MARKER).toBe(
      "[Brand context truncated: the sections after this point are over the Agent's size budget and were left out.]"
    );
  });

  it('keeps an export that fits unchanged', () => {
    expect(truncateForAgent(full, exportBodySize(full))).toBe(full);
    expect(truncateForAgent(full, AGENT_BRAND_BUDGET)).toBe(full);
  });

  it('cuts at the last ## section that fits with the marker', () => {
    const cut = `${withVoice}\n\n${AGENT_BRAND_TRUNCATION_MARKER}\n`;
    expect(truncateForAgent(full, exportBodySize(full) - 1)).toBe(cut);
    expect(truncateForAgent(full, exportBodySize(cut))).toBe(cut);
    expect(exportBodySize(cut)).toBeLessThan(exportBodySize(full));
  });

  it('keeps only the title, Generated and the marker when the first section is over the budget', () => {
    const cut = `${HEAD}\n\n${AGENT_BRAND_TRUNCATION_MARKER}\n`;
    expect(truncateForAgent(full, exportBodySize(withVoice))).toBe(cut);
    expect(exportBodySize(cut)).toBe(
      [...AGENT_BRAND_TRUNCATION_MARKER].length + 1
    );
  });

  it('cuts at the right place after a repeated link reference definition', () => {
    // the lexer drops the second [x]: definition from its tokens
    const kept =
      `${HEAD}\n\n## Brand Voice\n\n[x]: http://a\n\n` +
      `## Positioning\n\n[x]: http://b\n\n${'b'.repeat(100)}`;
    const markdown = `${kept}\n\n## Products\n\n${'c'.repeat(1000)}\n`;

    expect(truncateForAgent(markdown, exportBodySize(markdown) - 1)).toBe(
      `${kept}\n\n${AGENT_BRAND_TRUNCATION_MARKER}\n`
    );
  });

  it('never cuts at a ## inside a code block', () => {
    const fenced = '```\n## not a section\n' + 'c'.repeat(100) + '\n```';
    const markdown = render({ brandVoiceMd: fenced, positioningMd: 'p'.repeat(1000) });
    const budget = exportBodySize(markdown) - 1;

    const cut = truncateForAgent(markdown, budget);
    expect(cut).toContain('## not a section');
    expect(cut).toContain('c'.repeat(100));
    expect(cut).not.toContain('## Positioning');
    expect(cut.endsWith(`\n\n${AGENT_BRAND_TRUNCATION_MARKER}\n`)).toBe(true);
    expect(exportBodySize(cut)).toBeLessThanOrEqual(budget);
  });
});

describe('BrandContextService with the database', () => {
  let ctx: TwoOrgs;

  const rows = (organizationId: string) =>
    ctx.prisma.brandDna.findMany({ where: { organizationId } });

  const voiceOfSize = (size: number) => 'x'.repeat(size - VOICE_OVERHEAD);

  beforeAll(async () => {
    ctx = await createTwoOrgs();
  });

  afterAll(async () => {
    await ctx?.cleanup();
  });

  beforeEach(async () => {
    await ctx.prisma.brandDna.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('builds an empty export for an organization without Brand DNA', async () => {
    const { name } = await ctx.prisma.organization.findUniqueOrThrow({
      where: { id: ctx.a.id },
      select: { name: true },
    });

    expect(await ctx.context.build(ctx.a.id)).toMatch(
      new RegExp(
        `^# ${name}: brand context\\n\\nGenerated \\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z\\n$`
      )
    );
  });

  it('accepts a save that makes the body exactly the cap', async () => {
    await ctx.service.saveBrandVoice(
      ctx.a.id,
      ctx.a.admin,
      voiceOfSize(EXPORT_CAP)
    );

    expect(exportBodySize(await ctx.context.build(ctx.a.id))).toBe(EXPORT_CAP);
  });

  it('refuses a save that makes the body go over the cap and stores nothing', async () => {
    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'small');
    const [before] = await rows(ctx.a.id);

    const err = await ctx.service
      .saveBrandVoice(ctx.a.id, ctx.a.admin, voiceOfSize(EXPORT_CAP + 1))
      .catch((e) => e);

    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(400);
    expect((err as HttpException).message).toBe(
      'The context export would have 60,001 characters. The limit is 60,000.'
    );

    const [after] = await rows(ctx.a.id);
    expect(after.brandVoiceMd).toBe('small');
    expect(after.brandVoiceUpdatedAt).toEqual(before.brandVoiceUpdatedAt);
    expect(after.revision).toBe(before.revision);
  });

  it('counts the other part when checking the cap', async () => {
    await ctx.service.saveBrandVoice(
      ctx.a.id,
      ctx.a.admin,
      voiceOfSize(EXPORT_CAP - 20)
    );

    const err = await ctx.service
      .savePositioning(ctx.a.id, ctx.a.admin, 'x'.repeat(10))
      .catch((e) => e);

    expect((err as HttpException).getStatus()).toBe(400);
    expect((await rows(ctx.a.id))[0].positioningMd).toBeNull();
  });

  it('refuses, through the controller and its DTO, parts that pass the DTO but grow past the cap when demoted', async () => {
    const controller = new BrandHubController(ctx.service, ctx.context);
    const pipeFor = (method: 'saveBrandVoice' | 'savePositioning') => {
      const metatype = Reflect.getMetadata(
        'design:paramtypes',
        BrandHubController.prototype,
        method
      )[2];
      const pipe = new ValidationPipe({ transform: true });
      return (value: unknown) =>
        pipe.transform(value, { type: 'body', metatype });
    };
    const markdown = '#\n'.repeat(10000);

    await controller.saveBrandVoice(
      { id: ctx.a.id } as Organization,
      { id: ctx.a.admin } as User,
      await pipeFor('saveBrandVoice')({ markdown })
    );
    const [before] = await rows(ctx.a.id);

    const err = await pipeFor('savePositioning')({ markdown })
      .then((body) =>
        controller.savePositioning(
          { id: ctx.a.id } as Organization,
          { id: ctx.a.admin } as User,
          body
        )
      )
      .catch((e) => e);

    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(400);
    expect((err as HttpException).message).toMatch(
      /^The context export would have [\d,]+ characters\. The limit is 60,000\.$/
    );
    expect(await rows(ctx.a.id)).toEqual([before]);
  });

  it('refuses one of two concurrent saves that together exceed the cap', async () => {
    const markdown = '#\n'.repeat(10000);

    const results = await Promise.allSettled([
      ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, markdown),
      ctx.service.savePositioning(ctx.a.id, ctx.a.admin, markdown),
    ]);
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected'
    );

    expect(rejected).toHaveLength(1);
    expect((rejected[0].reason as HttpException).getStatus()).toBe(400);
    expect(
      exportBodySize(await ctx.context.build(ctx.a.id))
    ).toBeLessThanOrEqual(EXPORT_CAP);
  });

  it('keeps an unclosed block as typed in storage', async () => {
    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'V\n\n```\ncode');
    await ctx.service.savePositioning(ctx.a.id, ctx.a.admin, 'P');

    expect((await rows(ctx.a.id))[0].brandVoiceMd).toBe('V\n\n```\ncode');
    expect(await ctx.context.build(ctx.a.id)).toContain(
      '```\ncode\n```\n\n## Positioning\n\nP\n'
    );
  });

  it('accepts a save that shrinks a body already over the cap', async () => {
    await ctx.prisma.brandDna.create({
      data: {
        organizationId: ctx.a.id,
        brandVoiceMd: voiceOfSize(EXPORT_CAP + 500),
      },
    });

    await ctx.service.saveBrandVoice(
      ctx.a.id,
      ctx.a.admin,
      voiceOfSize(EXPORT_CAP + 100)
    );

    expect(exportBodySize(await ctx.context.build(ctx.a.id))).toBe(
      EXPORT_CAP + 100
    );

    // Clearing a part always succeeds too
    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, '   ');
    expect((await rows(ctx.a.id))[0].brandVoiceMd).toBeNull();
  });

  it('returns the export payload to any member', async () => {
    await ctx.service.saveBrandVoice(
      ctx.a.id,
      ctx.a.admin,
      '# Voice\n\nWe speak plainly.'
    );
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);

    const controller = new BrandHubController(ctx.service, ctx.context);
    const payload = await controller.getExport({
      id: ctx.a.id,
    } as Organization);

    expect(payload.markdown).toBe(await ctx.context.build(ctx.a.id));
    expect(payload.markdown).toContain('Generated 2026-11-29T23:58:12Z\n');
    expect(payload).toEqual({
      markdown: payload.markdown,
      chars: exportBodySize(payload.markdown),
      cap: 60000,
      tokensApprox: Math.ceil(exportBodySize(payload.markdown) / 4),
      included: {
        brandVoice: { words: 5, chars: 26 },
        positioning: null,
        visualIdentity: null,
        products: null,
        commentReplies: false,
      },
    });
  });

  it('never puts the text of one organization in the export of another', async () => {
    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'Voice of org A');
    await ctx.service.savePositioning(ctx.a.id, ctx.a.admin, 'Position of A');
    await ctx.service.saveBrandVoice(ctx.b.id, ctx.b.admin, 'Voice of org B');
    await ctx.service.savePositioning(ctx.b.id, ctx.b.admin, 'Position of B');

    const exportA = await ctx.context.build(ctx.a.id);
    const exportB = await ctx.context.build(ctx.b.id);

    expect(exportA).toContain('Voice of org A');
    expect(exportA).not.toContain('Voice of org B');
    expect(exportA).not.toContain('Position of B');
    expect(exportA).not.toContain(ctx.b.id);
    expect(exportB).not.toContain('Voice of org A');
    expect(exportB).not.toContain('Position of A');
  });
});
