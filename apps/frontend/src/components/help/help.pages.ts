import { introducaoPage } from '@gitroom/frontend/components/help/content/introducao';
import {
  mcpActionsPage,
  mcpConnectPage,
  mcpExamplesPage,
  mcpIntroPage,
} from '@gitroom/frontend/components/help/content/mcp';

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
  {
    title: 'MCP e Claude',
    pages: [mcpIntroPage, mcpConnectPage, mcpActionsPage, mcpExamplesPage],
  },
];

export const findHelpPage = (slug: string): HelpPage | undefined =>
  helpSections.flatMap((section) => section.pages).find((p) => p.slug === slug);

export const firstHelpSlug = helpSections[0].pages[0].slug;
