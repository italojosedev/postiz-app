import { describe, expect, it } from 'vitest';
import { renderBrandPreview } from '@gitroom/frontend/components/brand-hub/brand.document.editor';
import { countWords } from '@gitroom/helpers/utils/count.length';

describe('renderBrandPreview', () => {
  it('shows raw HTML as text and never keeps a script or an event handler', () => {
    const html = renderBrandPreview(
      '<script>alert(1)</script>\n\n<img src=x onerror="alert(2)">\n\nInline <b onclick="alert(3)">bold</b>'
    );

    // the only real element is the paragraph marked wraps the inline text
    expect(html.match(/<\/?[a-z][a-z0-9]*/gi)).toEqual(['<p', '</p']);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=');
    expect(html).toContain('&lt;b onclick=');
  });

  it('removes javascript links', () => {
    const html = renderBrandPreview('[click](javascript:alert(1))');
    expect(html).not.toContain('javascript:');
  });

  it('renders GFM headings, emphasis, lists and tables', () => {
    const html = renderBrandPreview(
      '# Title\n\n## Tone\n\n**bold** and _italic_\n\n- one\n- two\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n'
    );

    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<h2>Tone</h2>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<em>italic</em>');
    expect(html).toMatch(/<ul>\s*<li>one<\/li>\s*<li>two<\/li>\s*<\/ul>/);
    expect(html).toContain('<table>');
    expect(html).toContain('<th>A</th>');
    expect(html).toContain('<td>2</td>');
  });

  it('renders an empty document as nothing', () => {
    expect(renderBrandPreview('')).toBe('');
  });
});

describe('countWords', () => {
  it('is the shared helper the export uses', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('  one\ttwo\n\nthree  ')).toBe(3);
  });
});
