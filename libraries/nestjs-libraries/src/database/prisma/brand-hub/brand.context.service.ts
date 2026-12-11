import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { marked, Token } from 'marked';
import { BrandHubRepository } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.repository';
import { BrandSnapshot } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.snapshot';
import { countWords } from '@gitroom/helpers/utils/count.length';
import {
  COLOR_ROLES,
  elementKey,
  FONT_ROLES,
  LOGO_KEYS,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto';

export const EXPORT_CAP = 60000;

const TITLE_MAX = 100;

// What the Agent's system prompt gets of the export (about 8,000 tokens)
export const AGENT_BRAND_BUDGET = 32000;

export const AGENT_BRAND_TRUNCATION_MARKER =
  "[Brand context truncated: the sections after this point are over the Agent's size budget and were left out.]";

// A context export without its title and Generated lines
export const exportBody = (markdown: string) =>
  markdown.split('\n\n').slice(2).join('\n\n');

// The size of a context export: code points of its body
export const exportBodySize = (markdown: string) =>
  [...exportBody(markdown)].length;

// The public URL of a brand file. Never NEXT_PUBLIC_OVERRIDE_BACKEND_URL, so
// the endpoint and the MCP tool give the same bytes
export const brandFileUrl = (svgToken: string) =>
  `${process.env.NEXT_PUBLIC_BACKEND_URL}/public/brand-files/${svgToken}.svg`;

// The public URL of a Product asset: the SVG route or the provider URL
export const assetUrl = (file: {
  svgToken: string | null;
  publicUrl: string | null;
}) => (file.svgToken ? brandFileUrl(file.svgToken) : file.publicUrl);

// The `- key: value` lines of the Visual Identity section, filled values only
const visualIdentityLines = (snapshot: BrandSnapshot) => {
  const lines: string[] = [];
  const kit = snapshot.visualIdentity;

  for (const role of COLOR_ROLES) {
    if (kit?.colors[role]) {
      lines.push(`- colors.${role}: ${kit.colors[role]}`);
    }
  }

  for (const role of FONT_ROLES) {
    const font = kit?.fonts[role];
    if (font) {
      lines.push(`- fonts.${role}: ${font.family} ${font.weight}`);
    }
  }

  for (const key of LOGO_KEYS) {
    const logo = snapshot.logos[key];
    if (logo) {
      lines.push(`- logos.${key}: ${brandFileUrl(logo.svgToken)}`);
    }
  }

  for (const element of snapshot.elements) {
    lines.push(
      `- elements.${elementKey(element.name)}: ${brandFileUrl(
        element.svgToken
      )}`
    );
  }

  return lines;
};

const partSize = (markdown: string | null) =>
  markdown === null
    ? null
    : { words: countWords(markdown), chars: [...markdown].length };

// CommonMark HTML blocks of types 1 to 5 run until an end marker, not a blank
// line: the closer to append when the marker is missing, or ''
const htmlBlockCloser = (raw: string) => {
  const start = raw.match(
    /^ {0,3}<(?:(pre|script|style|textarea)(?=[\s>]|$)|(!--)|(\?)|(!\[CDATA\[)|(![a-z]))/i
  );

  if (!start) {
    return '';
  }

  const [, tag, comment, instruction, cdata] = start;

  if (tag) {
    return /<\/(?:pre|script|style|textarea)>/i.test(raw)
      ? ''
      : `\n</${tag.toLowerCase()}>`;
  }

  if (comment) {
    return raw.includes('-->') ? '' : ' -->';
  }

  if (instruction) {
    return raw.includes('?>') ? '' : ' ?>';
  }

  if (cdata) {
    return raw.includes(']]>') ? '' : ']]>';
  }

  return raw.includes('>') ? '' : '>';
};

// A part that ends inside an unclosed fenced code block or HTML comment would
// swallow the sections after it, so the export (never the stored text) closes it
const closeOpenBlock = (token?: Token) => {
  if (token?.type === 'code' && token.codeBlockStyle !== 'indented') {
    const fence = token.raw.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    const lines = token.raw.replace(/\n+$/, '').split('\n');
    const last = lines[lines.length - 1].match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
    const closed =
      lines.length > 1 &&
      !!last &&
      last[1][0] === fence?.[0] &&
      last[1].length >= fence.length;

    return fence && !closed ? '\n' + fence : '';
  }

  if (token?.type === 'html') {
    return htmlBlockCloser(token.raw);
  }

  return '';
};

// User headings go levels down (at most ######), so no user text can yield a
// heading as high as the fixed ones around it. Everything else is copied from
// the lexer raw, as typed
const demote = (markdown: string, levels: number) => {
  const tokens = marked.lexer(markdown.replace(/\r\n?/g, '\n'));
  const body = tokens
    .map((token) => {
      if (token.type !== 'heading') {
        return token.raw;
      }

      const text = token.text.replace(/\n/g, ' ');
      return (
        '#'.repeat(Math.min(token.depth + levels, 6)) +
        (text ? ' ' + text : '') +
        (token.raw.match(/\n*$/)?.[0] || '')
      );
    })
    .join('')
    .replace(/^(?:[ \t]*\n)+/, '')
    .trimEnd();

  return (
    body +
    closeOpenBlock(tokens.filter((token) => token.type !== 'space').pop())
  );
};

// The comment reply rules as the Agent reads them. The block lists are never
// rendered: they are applied by the code, not by the model
const commentRepliesBlock = (snapshot: BrandSnapshot) => {
  const rules = snapshot.commentReplies!;
  const lines = [
    `- Automatic replies: ${rules.autoReply ? 'on' : 'off'}`,
    `- Answer: ${
      rules.scope === 'questions'
        ? 'only questions and requests'
        : 'every comment'
    }`,
  ];

  if (rules.skipTones.length) {
    lines.push(
      `- Do not answer comments whose tone is: ${rules.skipTones.join(', ')}`
    );
  }

  return [
    lines.join('\n'),
    ...(rules.instructionsMd.trim() ? [demote(rules.instructionsMd, 2)] : []),
  ].join('\n\n');
};

// The ### block of each Active Product: its name on one line, the description
// that cannot start a heading, the Value Proposition under it, then its assets
// in upload order
const productBlocks = (snapshot: BrandSnapshot) =>
  snapshot.products.flatMap((product) => [
    // a trailing run of # would be read as the closing sequence and dropped
    `### ${product.name
      .replace(/\r\n|[\r\n\u2028\u2029]/g, ' ')
      .replace(/(^|[ \t])(#+)[ \t]*$/, '$1\\$2')}`,
    ...(product.description
      ? [demote(product.description.replace(/^([ \t]*)#/, '$1\\#'), 3)]
      : []),
    demote(product.valuePropositionMd, 3),
    ...(product.assets.length
      ? [
          [
            'Assets:',
            ...product.assets.map(
              (asset) => `- ${asset.kind}: ${assetUrl(asset)}`
            ),
          ].join('\n'),
        ]
      : []),
  ]);

// An export over the budget keeps the title, the Generated line and the whole
// ## sections that fit with the marker after them. Only the fixed headings are
// ## at the top level (user headings are demoted), so a ## inside a code block
// is never a cut point
export const truncateForAgent = (markdown: string, budget: number) => {
  if (exportBodySize(markdown) <= budget) {
    return markdown;
  }

  const cuts: number[] = [];
  let offset = 0;
  // each token is found in the source: the lexer drops some, like a repeated
  // link reference definition, so a running sum of raw lengths would drift
  for (const token of marked.lexer(markdown)) {
    const found = markdown.indexOf(token.raw, offset);
    const at = found === -1 ? offset : found;
    if (token.type === 'heading' && token.depth === 2) {
      cuts.push(at);
    }
    offset = at + token.raw.length;
  }

  const cutAt = (at: number) =>
    markdown.slice(0, at).trimEnd() +
    '\n\n' +
    AGENT_BRAND_TRUNCATION_MARKER +
    '\n';

  for (const at of cuts.reverse()) {
    const kept = cutAt(at);
    if (exportBodySize(kept) <= budget) {
      return kept;
    }
  }

  // the first section alone is over the budget: the title and Generated lines
  return cutAt(markdown.split('\n\n').slice(0, 2).join('\n\n').length);
};

// The Agent block is closed by </brand_context>, so brand text can never open
// or close one
const neutralizeDelimiter = (markdown: string) =>
  markdown.replace(/<(\s*\/?\s*brand_context)/gi, '&lt;$1');

@Injectable()
export class BrandContextService {
  private readonly _logger = new Logger(BrandContextService.name);

  constructor(private _brandHubRepository: BrandHubRepository) {}

  // Pure: the same snapshot gives the same file, apart from the Generated line
  render(snapshot: BrandSnapshot, now: Date) {
    const name = [...snapshot.organizationName.replace(/[\r\n]+/g, ' ')]
      .slice(0, TITLE_MAX)
      .join('');

    const blocks = [
      `# ${name}: brand context`,
      `Generated ${now.toISOString().replace(/\.\d{3}Z$/, 'Z')}`,
    ];

    if (snapshot.brandVoiceMd !== null) {
      blocks.push('## Brand Voice', demote(snapshot.brandVoiceMd, 2));
    }

    if (snapshot.positioningMd !== null) {
      blocks.push('## Positioning', demote(snapshot.positioningMd, 2));
    }

    const visualIdentity = visualIdentityLines(snapshot);
    if (visualIdentity.length) {
      blocks.push('## Visual Identity', visualIdentity.join('\n'));
    }

    if (snapshot.products.length) {
      blocks.push('## Products', ...productBlocks(snapshot));
    }

    if (snapshot.commentReplies) {
      blocks.push('## Comment replies', commentRepliesBlock(snapshot));
    }

    return blocks.join('\n\n') + '\n';
  }

  async build(organizationId: string) {
    return this.render(
      await this._brandHubRepository.loadSnapshot(organizationId),
      new Date()
    );
  }

  async getExportPayload(organizationId: string) {
    const snapshot = await this._brandHubRepository.loadSnapshot(
      organizationId
    );
    const markdown = this.render(snapshot, new Date());
    const chars = exportBodySize(markdown);
    const visualIdentity = visualIdentityLines(snapshot).length;

    return {
      markdown,
      chars,
      cap: EXPORT_CAP,
      tokensApprox: Math.ceil(chars / 4),
      included: {
        brandVoice: partSize(snapshot.brandVoiceMd),
        positioning: partSize(snapshot.positioningMd),
        visualIdentity: visualIdentity ? { lines: visualIdentity } : null,
        products: snapshot.products.length
          ? { count: snapshot.products.length }
          : null,
        commentReplies: !!snapshot.commentReplies,
      },
    };
  }

  // The export the Agent gets in its system prompt, or null for an empty Brand
  // Hub. Logs which brand version was injected, never the content
  async buildForAgent(organizationId: string) {
    const markdown = neutralizeDelimiter(await this.build(organizationId));
    if (exportBodySize(markdown) === 0) {
      return null;
    }

    const text = truncateForAgent(markdown, AGENT_BRAND_BUDGET);
    const version = await this._brandHubRepository.loadBrandVersion(
      organizationId
    );
    const iso = (date: Date | null) => (date ? date.toISOString() : 'none');

    this._logger.log(
      `Agent brand context org=${organizationId} brandVoiceUpdatedAt=${iso(
        version.brandVoiceUpdatedAt
      )} positioningUpdatedAt=${iso(
        version.positioningUpdatedAt
      )} visualIdentityUpdatedAt=${iso(
        version.visualIdentityUpdatedAt
      )} products=${
        version.products
          .map((product) => `${product.id}@${iso(product.updatedAt)}`)
          .join(',') || 'none'
      } sha256=${createHash('sha256')
        .update(exportBody(text))
        .digest('hex')} chars=${exportBodySize(text)} truncated=${
        text !== markdown
      }`
    );

    return text;
  }
}
