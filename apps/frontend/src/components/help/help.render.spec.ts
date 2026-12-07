import { describe, expect, it } from 'vitest';
import { renderHelpMarkdown } from '@gitroom/frontend/components/help/help.render';

describe('renderHelpMarkdown', () => {
  it('replaces known variables and leaves unknown ones', () => {
    const html = renderHelpMarkdown('`{{MCP_URL}}/mcp` {{OTHER}}', {
      MCP_URL: 'https://api.example.com',
    });
    expect(html).toContain('<code>https://api.example.com/mcp</code>');
    expect(html).toContain('{{OTHER}}');
  });
  it('shows raw HTML as text and removes javascript links', () => {
    const html = renderHelpMarkdown(
      '<script>alert(1)</script>\n\n[x](javascript:alert(1))',
      {}
    );
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('javascript:');
  });
  it('gives headings an id from their text', () => {
    expect(renderHelpMarkdown('## Conectar ao Claude', {})).toContain(
      '<h2 id="conectar-ao-claude">'
    );
  });
  it('opens external links in a new tab and keeps internal ones', () => {
    const html = renderHelpMarkdown(
      '[a](https://docs.postiz.com) [b](/help/mcp)',
      {}
    );
    expect(html).toMatch(
      /<a href="https:\/\/docs\.postiz\.com"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/
    );
    expect(html).toMatch(/<a href="\/help\/mcp">b<\/a>/);
  });
  it('turns NOTE, TIP and WARNING blockquotes into labelled callouts', () => {
    const html = renderHelpMarkdown('> [!WARNING]\n> Cuidado com o limite.', {});
    expect(html).toContain('data-callout="warning"');
    expect(html).toContain('Atenção');
    expect(html).toContain('Cuidado com o limite.');
    expect(html).not.toContain('[!WARNING]');
  });
  it('renders GFM tables', () => {
    expect(
      renderHelpMarkdown('| A | B |\n| --- | --- |\n| 1 | 2 |', {})
    ).toContain('<table>');
  });
});
