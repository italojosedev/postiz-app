import DOMPurify from 'isomorphic-dompurify';
import { JSDOM } from 'jsdom';

export const SVG_MAX_BYTES = 204800;

export const SVG_ERRORS = {
  tooBig: 'This SVG is over 200 KB. Upload a smaller file.',
  bitmap:
    'This SVG has a bitmap image inside. Only vector shapes are accepted.',
  external: 'This SVG references an external file.',
  script: 'This SVG contains a script or event handler.',
  notSvg: 'This file is not an SVG.',
};

// Its own window and instance, so the hook sanitize.post.content puts on the
// default isomorphic-dompurify instance never runs here, and ours never runs there
const window = new JSDOM('').window;
const purify = DOMPurify(window as any);

// CSS escapes (\75 rl, \@import) decoded, so they cannot hide a url( or an @import
const decodeCss = (css: string) =>
  css
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\\(.)/g, '$1');

// url( that is not #…, or image-set( and src( that fetch a file without url(
const hasExternalUrl = (css: string) => {
  const decoded = decodeCss(css);
  if (/image-set\(|(^|[^a-z0-9_-])src\(/i.test(decoded)) {
    return true;
  }

  const urls = decoded.matchAll(/url\(\s*['"]?\s*(.?)/gi);
  for (const [, first] of urls) {
    if (first !== '#') {
      return true;
    }
  }
  return false;
};

const referencesExternalFile = (elements: Element[]) =>
  elements.some((element) => {
    const name = element.localName.toLowerCase();
    if (name === 'feimage' || name === 'foreignobject') {
      return true;
    }

    if (
      name === 'style' &&
      (hasExternalUrl(element.textContent || '') ||
        /@import/i.test(decodeCss(element.textContent || '')))
    ) {
      return true;
    }

    return Array.from(element.attributes).some((attribute) => {
      const attributeName = attribute.name.toLowerCase();
      if (
        (attributeName === 'href' || attributeName.endsWith(':href')) &&
        !attribute.value.trim().startsWith('#')
      ) {
        return true;
      }
      return hasExternalUrl(attribute.value);
    });
  });

// Exactly one element, an <svg>, and no text around it
const isOneSvg = (nodes: Node[]) => {
  const elements = nodes.filter(
    (node) => node.nodeType === window.Node.ELEMENT_NODE
  ) as Element[];

  return (
    elements.length === 1 &&
    elements[0].localName === 'svg' &&
    !nodes.some(
      (node) =>
        node.nodeType === window.Node.TEXT_NODE &&
        (node.textContent || '').trim() !== ''
    )
  );
};

// The only way to accept an SVG: an unsafe file is refused, never stored with
// parts removed. Returns the sanitized SVG to store, or the reason it was refused
export const acceptSvg = (
  text: string
): { svg: string } | { error: string } => {
  try {
    if (new TextEncoder().encode(text).length > SVG_MAX_BYTES) {
      return { error: SVG_ERRORS.tooBig };
    }

    // The same text/html parse DOMPurify does, nothing runs. The checks come
    // first because DOMPurify drops foreignObject silently and keeps <image>
    const parsed = new window.DOMParser().parseFromString(text, 'text/html');
    const elements = Array.from(parsed.getElementsByTagName('*'));

    if (
      elements.some((element) =>
        ['image', 'img'].includes(element.localName.toLowerCase())
      )
    ) {
      return { error: SVG_ERRORS.bitmap };
    }

    if (referencesExternalFile(elements)) {
      return { error: SVG_ERRORS.external };
    }

    // HTML or plain text would otherwise be refused as a script below
    if (!elements.some((element) => element.localName === 'svg')) {
      return { error: SVG_ERRORS.notSvg };
    }

    const fragment = purify.sanitize(text, {
      USE_PROFILES: { svg: true, svgFilters: true },
      ADD_TAGS: ['use'],
      RETURN_DOM_FRAGMENT: true,
    });

    // The wrapper BODY and comments are always dropped, they are not a refusal
    if (
      purify.removed.some(
        (removed: any) =>
          !(
            removed.element &&
            (removed.element.nodeName === 'BODY' ||
              removed.element.nodeType === window.Node.COMMENT_NODE)
          )
      )
    ) {
      return { error: SVG_ERRORS.script };
    }

    const nodes = Array.from(fragment.childNodes);
    if (!isOneSvg(nodes)) {
      return { error: SVG_ERRORS.notSvg };
    }

    return {
      svg: new window.XMLSerializer().serializeToString(
        nodes.find(
          (node) => node.nodeType === window.Node.ELEMENT_NODE
        ) as Element
      ),
    };
  } catch (err) {
    return { error: SVG_ERRORS.notSvg };
  }
};
