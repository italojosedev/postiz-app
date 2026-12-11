import { introducaoPage } from '@gitroom/frontend/components/help/content/introducao';
import {
  analisesPage,
  calendarioPage,
  canaisPage,
  conceitosPage,
  midiaPage,
  postsPage,
} from '@gitroom/frontend/components/help/content/usar';
import {
  agentePage,
  aprovacoesPage,
  clippingPage,
  comentariosPage,
  marcaPage,
} from '@gitroom/frontend/components/help/content/marca';
import {
  adsConexoesPage,
  adsPage,
  vendasPage,
} from '@gitroom/frontend/components/help/content/ads';
import {
  automacoesPage,
  configuracoesPage,
} from '@gitroom/frontend/components/help/content/automacoes';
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
    title: 'Usar o Postiz',
    pages: [
      conceitosPage,
      canaisPage,
      postsPage,
      calendarioPage,
      midiaPage,
      analisesPage,
    ],
  },
  {
    title: 'Marca e conteúdo',
    pages: [
      marcaPage,
      agentePage,
      aprovacoesPage,
      clippingPage,
      comentariosPage,
    ],
  },
  {
    title: 'Ads e Vendas',
    pages: [adsPage, adsConexoesPage, vendasPage],
  },
  {
    title: 'Automações e configurações',
    pages: [automacoesPage, configuracoesPage],
  },
  {
    title: 'MCP e Claude',
    pages: [mcpIntroPage, mcpConnectPage, mcpActionsPage, mcpExamplesPage],
  },
];

export const findHelpPage = (slug: string): HelpPage | undefined =>
  helpSections.flatMap((section) => section.pages).find((p) => p.slug === slug);

export const firstHelpSlug = helpSections[0].pages[0].slug;
