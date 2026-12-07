import { introducaoPage } from '@gitroom/frontend/components/help/content/introducao';

export interface HelpPage {
  slug: string;
  title: string;
  body: string;
}

export interface HelpSection {
  title: string;
  pages: HelpPage[];
}

export const helpSections: HelpSection[] = [
  { title: 'Primeiros passos', pages: [introducaoPage] },
];

export const findHelpPage = (slug: string): HelpPage | undefined =>
  helpSections.flatMap((section) => section.pages).find((p) => p.slug === slug);

export const firstHelpSlug = helpSections[0].pages[0].slug;
