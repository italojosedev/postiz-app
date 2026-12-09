import { describe, expect, it } from 'vitest';
import {
  findHelpPage,
  firstHelpSlug,
  helpSections,
} from '@gitroom/frontend/components/help/help.pages';

describe('helpSections', () => {
  const pages = helpSections.flatMap((s) => s.pages);
  it('has unique, url-safe slugs', () => {
    expect(new Set(pages.map((p) => p.slug)).size).toBe(pages.length);
    pages.forEach((p) => expect(p.slug).toMatch(/^[a-z0-9-]+$/));
  });
  it('starts every body with its title as H1 and a summary line', () => {
    pages.forEach((p) => {
      const [h1, blank, summary] = p.body.trimStart().split('\n');
      expect(h1).toBe(`# ${p.title}`);
      expect(blank).toBe('');
      expect(summary.trim().length).toBeGreaterThan(0);
    });
  });
  it('links only to pages that exist', () => {
    const slugs = new Set(pages.map((p) => p.slug));
    pages.forEach((p) =>
      [...p.body.matchAll(/\]\(\/help\/([a-z0-9-]+)/g)].forEach(([, s]) =>
        expect(slugs.has(s)).toBe(true)
      )
    );
  });
  it('finds pages by slug and starts at the first one', () => {
    expect(firstHelpSlug).toBe('introducao');
    expect(findHelpPage('introducao')?.title).toBe('Introdução');
    expect(findHelpPage('nao-existe')).toBeUndefined();
  });
});
