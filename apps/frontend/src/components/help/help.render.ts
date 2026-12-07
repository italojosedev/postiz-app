import { Marked } from 'marked';
import DOMPurify from 'isomorphic-dompurify';

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const calloutLabels: Record<string, string> = {
  note: 'Nota',
  tip: 'Dica',
  warning: 'Atenção',
};

const slugify = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

// Raw HTML typed in the docs is shown as text, never rendered
const helpMarked = new Marked({
  gfm: true,
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
    heading({ tokens, depth }) {
      const text = this.parser.parseInline(tokens);
      const id = slugify(tokens.map((token) => token.raw).join(''));
      return `<h${depth} id="${id}">${text}</h${depth}>\n`;
    },
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      const external = /^https?:\/\//i.test(href);
      const targetAttr = external
        ? ' target="_blank" rel="noopener noreferrer"'
        : '';
      return `<a href="${escapeHtml(href)}"${titleAttr}${targetAttr}>${text}</a>`;
    },
    blockquote({ tokens }) {
      const body = this.parser.parse(tokens);
      const match = body.match(/^<p>\[!(NOTE|TIP|WARNING)\]\s*/);
      if (!match) {
        return `<blockquote>\n${body}</blockquote>\n`;
      }
      const kind = match[1].toLowerCase();
      return `<div data-callout="${kind}"><strong>${
        calloutLabels[kind]
      }</strong>\n<p>${body.slice(match[0].length)}</div>\n`;
    },
  },
});

export const renderHelpMarkdown = (
  markdown: string,
  vars: Record<string, string>
) =>
  DOMPurify.sanitize(
    helpMarked.parse(
      markdown.replace(/\{\{([A-Z_]+)\}\}/g, (all, name) => vars[name] ?? all),
      { async: false }
    ) as string,
    { ADD_ATTR: ['target', 'data-callout'] }
  );
