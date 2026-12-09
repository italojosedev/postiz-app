import { describe, expect, it } from 'vitest';
import {
  acceptSvg,
  SVG_ERRORS,
  SVG_MAX_BYTES,
} from '@gitroom/helpers/utils/accept.svg';
import { sanitizePostContent } from '@gitroom/helpers/utils/sanitize.post.content';

const wrap = (inner: string, attrs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"${attrs}>${inner}</svg>`;

const refusedWith = (text: string) => {
  const result = acceptSvg(text);
  expect(result).not.toHaveProperty('svg');
  return (result as { error: string }).error;
};

const accepted = (text: string) => {
  const result = acceptSvg(text);
  expect(result).not.toHaveProperty('error');
  return (result as { svg: string }).svg;
};

const ILLUSTRATOR_LOGO = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generator: Adobe Illustrator 27.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg version="1.1" id="Layer_1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" x="0px" y="0px"
	 viewBox="0 0 120 40" style="enable-background:new 0 0 120 40;" xml:space="preserve">
<style type="text/css">
	.st0{fill:url(#g);}
	.st1{fill:#D82D7E;}
</style>
<defs>
	<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="40" y2="40">
		<stop offset="0" style="stop-color:#D82D7E"/>
		<stop offset="1" style="stop-color:#612BD3"/>
	</linearGradient>
	<path id="p" d="M0 0h40v40H0z"/>
	<clipPath id="c"><rect width="120" height="40"/></clipPath>
</defs>
<g clip-path="url(#c)">
	<use xlink:href="#p" class="st0"/>
	<path class="st1" d="M50 10h60v20H50z"/>
	<circle cx="20" cy="20" r="8" fill="url(#g)" />
	<text x="60" y="25" font-family="Inter" font-size="12">Brand&nbsp;Co</text>
</g>
</svg>
`;

const FIGMA_LOGO = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
<path fill-rule="evenodd" clip-rule="evenodd" d="M12 2L2 22h20L12 2z" fill="#612BD3"/>
<use href="#x"/>
<defs><filter id="f"><feGaussianBlur stdDeviation="2"/><feOffset dx="1"/></filter></defs>
</svg>`;

describe('acceptSvg', () => {
  describe('real logos', () => {
    it('accepts an Illustrator export with <?xml?>, a comment, a DOCTYPE, defs, a gradient and <use>', () => {
      const svg = accepted(ILLUSTRATOR_LOGO);

      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg).not.toContain('<?xml');
      expect(svg).not.toContain('DOCTYPE');
      expect(svg).not.toContain('Generator');
      expect(svg).toContain('<linearGradient');
      expect(svg).toContain('fill="url(#g)"');
      expect(svg).toContain('<use xlink:href="#p"');
      expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(svg).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"');
      // &nbsp; is written as the character, so the file parses as XML
      expect(svg).not.toContain('&nbsp;');
      expect(svg).toContain('Brand Co');
    });

    it('accepts a Figma export with self-closing tags, filters and an href <use>', () => {
      const svg = accepted(FIGMA_LOGO);

      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg).toContain('<path');
      expect(svg).toContain('<feGaussianBlur');
      expect(svg).toContain('<use href="#x"/>');
    });

    it('accepts a Sketch export with a comment inside <svg>, <title>, <desc> and nested <g>', () => {
      const svg = accepted(`<?xml version="1.0" encoding="UTF-8"?>
<svg width="64px" height="64px" viewBox="0 0 64 64" version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
    <!-- Generator: Sketch 64 (93537) - https://sketch.com -->
    <title>Logo</title>
    <desc>Created with Sketch.</desc>
    <g id="Page-1" stroke="none" stroke-width="1" fill="none" fill-rule="evenodd">
        <g id="Logo" fill="#612BD3">
            <circle id="Oval" cx="32" cy="32" r="30"></circle>
        </g>
    </g>
</svg>`);

      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg).not.toContain('Generator');
      expect(svg).toContain('<title>Logo</title>');
      expect(svg).toContain('<desc>Created with Sketch.</desc>');
      expect(svg).toContain('<circle');
    });

    it('returns well-formed XML', async () => {
      const { JSDOM } = await import('jsdom');
      const { window } = new JSDOM('');
      const doc = new window.DOMParser().parseFromString(
        accepted(ILLUSTRATOR_LOGO),
        'image/svg+xml'
      );

      expect(doc.getElementsByTagName('parsererror').length).toBe(0);
      expect(doc.documentElement.localName).toBe('svg');
    });
  });

  describe('script and event handlers', () => {
    it.each([
      ['<script>', wrap('<script>alert(1)</script>')],
      ['mixed-case <ScRiPt>', wrap('<ScRiPt>alert(1)</ScRiPt>')],
      ['CDATA script', wrap('<script><![CDATA[alert(1)]]></script>')],
      ['onload on the root', wrap('<path d="M0 0"/>', ' onload="alert(1)"')],
      ['mixed-case OnLoad', wrap('<path d="M0 0"/>', ' OnLoad="alert(1)"')],
      [
        'onclick on a shape',
        wrap('<rect width="1" height="1" onclick="alert(1)"/>'),
      ],
      [
        'onmouseover on a group',
        wrap('<g onmouseover="alert(1)"><path d="M0 0"/></g>'),
      ],
      [
        '<animate> with onbegin',
        wrap('<animate attributeName="x" onbegin="alert(1)"/>'),
      ],
      [
        '<set> with onbegin',
        wrap('<set attributeName="x" to="1" onbegin="alert(1)"/>'),
      ],
      [
        '<set> writing an on* attribute',
        wrap('<set attributeName="onmouseover" to="alert(1)"/>'),
      ],
      [
        '<animate> writing an href',
        wrap(
          '<a><animate attributeName="href" values="javascript:alert(1)"/><text>x</text></a>'
        ),
      ],
      ['<iframe>', wrap('<iframe src="#x"></iframe>')],
      ['<embed>', wrap('<embed src="#x"/>')],
      ['<object>', wrap('<object data="#x"></object>')],
      [
        '<handler>',
        wrap('<handler type="application/ecmascript">alert(1)</handler>'),
      ],
    ])('refuses %s', (_, text) => {
      expect(refusedWith(text)).toBe(SVG_ERRORS.script);
    });

    it.each([
      [
        '<a href="javascript:…">',
        wrap('<a href="javascript:alert(1)"><text>x</text></a>'),
      ],
      [
        '<a xlink:href="javascript:…">',
        wrap('<a xlink:href="javascript:alert(1)"><text>x</text></a>'),
      ],
      [
        'entity-encoded javascript:',
        wrap('<a href="&#106;avascript:alert(1)"><text>x</text></a>'),
      ],
      [
        'hex-entity javascript: with spaces',
        wrap('<a href=" &#x6A;&#x61;vascript:alert(1)"><text>x</text></a>'),
      ],
      [
        'data:text/html link',
        wrap(
          '<a href="data:text/html,<script>alert(1)</script>"><text>x</text></a>'
        ),
      ],
    ])('refuses %s, the external-file check firing first', (_, text) => {
      const error = refusedWith(text);
      expect([SVG_ERRORS.external, SVG_ERRORS.script]).toContain(error);
    });
  });

  describe('bitmap', () => {
    it.each([
      [
        '<image href="data:…">',
        wrap('<image href="data:image/png;base64,iVBORw0KGgo="/>'),
      ],
      [
        '<image xlink:href="https://…">',
        wrap('<image xlink:href="https://example.com/a.png"/>'),
      ],
      ['mixed-case <IMAGE>', wrap('<IMAGE href="#a"/>')],
    ])('refuses %s', (_, text) => {
      expect(refusedWith(text)).toBe(SVG_ERRORS.bitmap);
    });
  });

  describe('external file', () => {
    it.each([
      [
        'foreignObject with HTML',
        wrap(
          '<foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml"><b>hi</b></div></foreignObject>'
        ),
      ],
      [
        'foreignObject with a script',
        wrap(
          '<foreignObject><body><script>alert(1)</script></body></foreignObject>'
        ),
      ],
      ['mixed-case FOREIGNOBJECT', wrap('<FOREIGNOBJECT></FOREIGNOBJECT>')],
      ['feImage', wrap('<filter id="f"><feImage href="#p"/></filter>')],
      [
        '<use href="https://…">',
        wrap('<use href="https://example.com/sprite.svg#a"/>'),
      ],
      [
        '<use xlink:href="//…">',
        wrap('<use xlink:href="//example.com/sprite.svg#a"/>'),
      ],
      ['<use href="sprite.svg#a">', wrap('<use href="sprite.svg#a"/>')],
      [
        'fill="url(http://…)"',
        wrap(
          '<rect width="1" height="1" fill="url(http://example.com/x.svg#g)"/>'
        ),
      ],
      [
        'quoted style url',
        wrap(
          '<rect width="1" height="1" style="fill: url(\'https://example.com/g\')"/>'
        ),
      ],
      [
        '<style> url',
        wrap('<style>.a{fill:url(https://example.com/g)}</style>'),
      ],
      [
        '<style> CSS-escaped url',
        wrap('<style>.a{fill:\\75 rl(https://example.com/g)}</style>'),
      ],
      [
        '<style> image-set',
        wrap(
          '<style>.a{fill:image-set("https://example.com/g.png" 1x)}</style>'
        ),
      ],
      [
        '<style> -webkit-image-set',
        wrap(
          '<style>.a{fill:-webkit-image-set("https://example.com/g.png" 1x)}</style>'
        ),
      ],
      [
        '<style> src(',
        wrap('<style>.a{fill:src("https://example.com/g")}</style>'),
      ],
      [
        'style attribute image-set',
        wrap(
          '<rect width="1" height="1" style="fill:image-set(\'https://example.com/g.png\' 1x)"/>'
        ),
      ],
      [
        'style attribute -webkit-image-set',
        wrap(
          '<rect width="1" height="1" style="fill:-webkit-image-set(\'https://example.com/g.png\' 1x)"/>'
        ),
      ],
      [
        'style attribute src(',
        wrap(
          '<rect width="1" height="1" style="fill:src(\'https://example.com/g\')"/>'
        ),
      ],
      ['<style> @import', wrap('<style>@import url(#x); .a{fill:red}</style>')],
      [
        '<style> @IMPORT string',
        wrap('<style>@IMPORT "https://example.com/x.css";</style>'),
      ],
      [
        '<style> escaped @import',
        wrap('<style>@\\69mport "https://example.com/x.css";</style>'),
      ],
    ])('refuses %s', (_, text) => {
      expect(refusedWith(text)).toBe(SVG_ERRORS.external);
    });
  });

  describe('size', () => {
    const padded = (bytes: number) => {
      const shell = wrap('<path d="M0 0"/><text></text>');
      const filler = 'a'.repeat(bytes - Buffer.byteLength(shell, 'utf8'));
      return shell.replace('<text></text>', `<text>${filler}</text>`);
    };

    it('accepts exactly 200 KB', () => {
      const text = padded(SVG_MAX_BYTES);
      expect(Buffer.byteLength(text, 'utf8')).toBe(204800);
      accepted(text);
    });

    it('refuses 204,801 bytes', () => {
      const text = padded(SVG_MAX_BYTES + 1);
      expect(Buffer.byteLength(text, 'utf8')).toBe(204801);
      expect(refusedWith(text)).toBe(SVG_ERRORS.tooBig);
    });

    it('counts UTF-8 bytes, not characters', () => {
      const shell = wrap('<text></text>');
      const room = SVG_MAX_BYTES - Buffer.byteLength(shell, 'utf8');
      const text = shell.replace(
        '<text></text>',
        `<text>${'é'.repeat(Math.floor(room / 2) + 1)}</text>`
      );
      expect(text.length).toBeLessThan(SVG_MAX_BYTES);
      expect(refusedWith(text)).toBe(SVG_ERRORS.tooBig);
    });
  });

  describe('not an SVG', () => {
    it.each([
      ['an HTML paragraph', '<p>hi</p>'],
      ['plain text', 'just some words'],
      ['an empty string', ''],
      [
        'PNG bytes read as text',
        '\u0089PNG\r\n\u001a\n\u0000\u0000\u0000\rIHDR\u0000\u0000',
      ],
      ['two SVGs', `${wrap('<path d="M0 0"/>')}${wrap('<path d="M0 0"/>')}`],
      ['text around the SVG', `hello ${wrap('<path d="M0 0"/>')}`],
    ])('refuses %s', (_, text) => {
      expect(refusedWith(text)).toBe(SVG_ERRORS.notSvg);
    });
  });

  it('never throws', () => {
    expect(() => acceptSvg(undefined as any)).not.toThrow();
    expect(acceptSvg(undefined as any)).toHaveProperty('error');
  });

  it('leaves the default instance hook of sanitizePostContent untouched', () => {
    const before = sanitizePostContent(
      '<p><img src="data:image/png;base64,AAA"><img src="https://example.com/a.png"></p>'
    );
    accepted(ILLUSTRATOR_LOGO);
    refusedWith(wrap('<script>alert(1)</script>'));
    const after = sanitizePostContent(
      '<p><img src="data:image/png;base64,AAA"><img src="https://example.com/a.png"></p>'
    );

    expect(after).toBe(before);
    expect(after).not.toContain('data:image');
    expect(after).toContain('https://example.com/a.png');
  });
});
