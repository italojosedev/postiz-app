# MCP Assistant — Stage 1: in-app documentation and MCP guide — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `/help` area inside Postiz with pt-BR documentation of every feature on `dev`, including an
MCP guide (what the MCP can do, what is coming, how to connect Claude).

**Architecture:** Pages are markdown strings in TypeScript modules under
`apps/frontend/src/components/help/content/`, listed in one registry (`help.pages.ts`). A client
component renders the index and the current page with `marked` + `isomorphic-dompurify` (same stack as
the Brand Hub preview), replacing `{{MCP_URL}}` / `{{APP_URL}}` with the instance's URLs. Two Next routes:
`/help` redirects to the first page, `/help/[slug]` renders one page. A vitest spec keeps the MCP actions
page in sync with the tools registered in code.

**Tech Stack:** Next 16 app router, React, Tailwind 3 (`new*` tokens), `marked`, `isomorphic-dompurify`,
vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-mcp-assistant-design.md` (§6 Stage 1, §4.4 permissions,
§11–12 decisions).

## Global Constraints

- Documentation text in **Portuguese (pt-BR) only**; tool names, commands, URLs and code stay as they are.
- Describe what is on `dev` at the time of writing. Anything not merged (Ads C2 metrics on
  `feat/ads-c2-metrics`, Ads C3–C6, MCP stages 2–5) is described as **"Em breve"**, never as available.
- Page shape (docs.postiz.com style): `# Título`, one-line summary paragraph, `##` sections, numbered steps,
  tables, fenced code blocks, callouts `> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`.
- Content is TS modules, not `.md` files (no loader config in Next 16). Inside the template literal escape
  every backtick as `` \` `` and every `${` as `\${`.
- Frontend rules: Tailwind 3 with `new*` colors (never `--color-custom*`), no new npm packages, menu
  labels through `useT` with an `en` translation key.
- No backend change in this stage.
- Keep `docs/superpowers/mcp-status.md` updated after each task (task table: status, commits).

## Review Focus

1. A page slug that does not exist (`/help/nao-existe`) → Next `notFound()`, not a crash. Test in Task 1.
2. Markdown with raw HTML or `javascript:` links (a writer pastes HTML) → shown as text / link removed.
   Test in Task 1.
3. `MCP_URL` not set on a self-hosted install → `{{MCP_URL}}` becomes the backend URL (`mcpUrl ||
   backendUrl`, as `public.component.tsx` does). Test in Task 1 (renderer receives the resolved value) and
   wiring in Task 1 component.
4. A tool added to `tools/` later without updating the MCP actions page → spec fails. Test in Task 2.
5. A `USER` role member (not admin) opens Help → the menu entry and pages are visible to every role.
   Checked in Task 1 menu step.

---

### Task 0: Workspace and status file

**Files:**
- Create: `docs/superpowers/mcp-status.md` (already created with this plan; keep it current)

- [ ] **Step 1:** In the worktree run `pnpm install --frozen-lockfile` (postinstall generates Prisma).
  Expected: finishes without errors.
- [ ] **Step 2:** Run `pnpm exec vitest run --config vitest.config.ts apps/frontend/src/components/brand-hub/brand.preview.spec.ts`.
  Expected: PASS (proves the vitest setup works in this worktree).

### Task 1: Help infrastructure (renderer, registry, page, routes, menu)

**Files:**
- Create: `apps/frontend/src/components/help/help.render.ts`
- Create: `apps/frontend/src/components/help/help.pages.ts`
- Create: `apps/frontend/src/components/help/content/introducao.ts`
- Create: `apps/frontend/src/components/help/help.component.tsx`
- Create: `apps/frontend/src/app/(app)/(site)/help/page.tsx`
- Create: `apps/frontend/src/app/(app)/(site)/help/[slug]/page.tsx`
- Modify: `apps/frontend/src/components/layout/top.menu.tsx` (add Help to `secondMenu`)
- Modify: `libraries/react-shared-libraries/src/translation/locales/en/translation.json` (`"help": "Help"`),
  and `pt/translation.json` (`"help": "Ajuda"`)
- Modify: `vitest.config.ts` (include `apps/frontend/src/components/help/**/*.spec.ts`)
- Test: `apps/frontend/src/components/help/help.render.spec.ts`, `apps/frontend/src/components/help/help.pages.spec.ts`

**Interfaces:**
- Produces:
  - `renderHelpMarkdown(markdown: string, vars: Record<string, string>): string` (sanitized HTML)
  - `interface HelpPage { slug: string; title: string; body: string }`
  - `interface HelpSection { title: string; pages: HelpPage[] }`
  - `helpSections: HelpSection[]`, `findHelpPage(slug: string): HelpPage | undefined`,
    `firstHelpSlug: string`
  - `HelpComponent: FC<{ slug: string }>` (client component)
  - Content module shape: `export const <name>Page: HelpPage = { slug, title, body }`

- [ ] **Step 1: Write the failing renderer tests** (`help.render.spec.ts`)

```ts
describe('renderHelpMarkdown', () => {
  it('replaces known variables and leaves unknown ones', () => {
    const html = renderHelpMarkdown('`{{MCP_URL}}/mcp` {{OTHER}}', { MCP_URL: 'https://api.example.com' });
    expect(html).toContain('<code>https://api.example.com/mcp</code>');
    expect(html).toContain('{{OTHER}}');
  });
  it('shows raw HTML as text and removes javascript links', () => {
    const html = renderHelpMarkdown('<script>alert(1)</script>\n\n[x](javascript:alert(1))', {});
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('javascript:');
  });
  it('gives headings an id from their text', () => {
    expect(renderHelpMarkdown('## Conectar ao Claude', {})).toContain('<h2 id="conectar-ao-claude">');
  });
  it('opens external links in a new tab and keeps internal ones', () => {
    const html = renderHelpMarkdown('[a](https://docs.postiz.com) [b](/help/mcp)', {});
    expect(html).toMatch(/<a href="https:\/\/docs\.postiz\.com"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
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
    expect(renderHelpMarkdown('| A | B |\n| --- | --- |\n| 1 | 2 |', {})).toContain('<table>');
  });
});
```

Callout labels: NOTE → `Nota`, TIP → `Dica`, WARNING → `Atenção`. Heading ids: lowercase, accents
removed (`normalize('NFD')`), non-alphanumerics → `-`, trimmed.

- [ ] **Step 2:** Run `pnpm exec vitest run --config vitest.config.ts apps/frontend/src/components/help`.
  Expected: FAIL (module not found). (Add the include glob to `vitest.config.ts` first.)
- [ ] **Step 3: Implement `renderHelpMarkdown` in `help.render.ts`.** A dedicated `Marked` instance (gfm)
  whose `html` renderer escapes raw HTML (same as `brandMarked` in
  `components/brand-hub/brand.document.editor.tsx`), plus `heading`, `link` and `blockquote` renderers for
  ids, external links and callouts; variables replaced with `/\{\{([A-Z_]+)\}\}/g` before parsing; output
  through `DOMPurify.sanitize(html, { ADD_ATTR: ['target', 'data-callout'] })`.
- [ ] **Step 4:** Run the renderer tests. Expected: PASS.
- [ ] **Step 5: Write the failing registry tests** (`help.pages.spec.ts`)

```ts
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
      [...p.body.matchAll(/\]\(\/help\/([a-z0-9-]+)/g)].forEach(([, s]) => expect(slugs.has(s)).toBe(true))
    );
  });
  it('finds pages by slug and starts at the first one', () => {
    expect(firstHelpSlug).toBe('introducao');
    expect(findHelpPage('introducao')?.title).toBe('Introdução');
    expect(findHelpPage('nao-existe')).toBeUndefined();
  });
});
```

- [ ] **Step 6:** Run; expected FAIL. Then implement `help.pages.ts` with one section
  `{ title: 'Primeiros passos', pages: [introducaoPage] }` and `content/introducao.ts` (title
  `Introdução`): what Postiz is, the main areas (Calendário, Agente, Análises, Mídia, Ads, Vendas,
  Aprovações, Marca, Configurações) with one line each, and "Use o Postiz com o Claude" pointing to the MCP
  pages (link added in Task 2; for now no `/help/` links to missing pages). Run; expected PASS.
- [ ] **Step 7: `HelpComponent`.** `'use client'`. Layout like other `(site)` pages: left column (≈240px,
  `bg-newBgColorInner`, `border-newBorder`) with section titles and page links (`next/link`, active page
  highlighted like the settings tab list with `bg-boxHover`); right column the article, rendered with
  `dangerouslySetInnerHTML` and the same `[&_h1]…[&_td]` utility classes as the Brand Hub preview
  (`brand.document.editor.tsx:471`), plus `[&_pre]` with `bg-newBgColorInnerInner` padding and rounded
  corners and `[&_[data-callout]]` styles (border-s colored per kind). Variables: `MCP_URL = mcpUrl ||
  backendUrl`, `APP_URL = frontEndUrl` from `useVariables()`. On mobile (`mobile:`), the index becomes a
  `<select>` above the article.
- [ ] **Step 8: Routes.** `help/page.tsx`: `redirect(\`/help/${firstHelpSlug}\`)`. `help/[slug]/page.tsx`:
  `params: Promise<{ slug: string }>` (Next 16, see `integrations/social/[provider]/page.tsx`); if
  `!findHelpPage(slug)` call `notFound()`; else `<HelpComponent slug={slug} />`. `metadata` title
  `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Help` like `brand/page.tsx`.
- [ ] **Step 9: Menu.** Add to `secondMenu` in `top.menu.tsx`, before Settings:
  `{ name: t('help', 'Help'), icon: <22×22 question-mark-in-circle svg, stroke currentColor 1.5>, path: '/help', role: ['ADMIN', 'USER', 'SUPERADMIN'] }`.
  Add `"help"` to `en` (`Help`) and `pt` (`Ajuda`) translation files.
- [ ] **Step 10: Verify.** `pnpm exec vitest run --config vitest.config.ts apps/frontend/src/components/help`
  → PASS. `pnpm exec tsc -p apps/frontend/tsconfig.json --noEmit 2>&1 | grep components/help` → no
  output. Run the app (`pnpm run dev-backend`), open `/help` as an ADMIN and as a USER member: redirects
  to `/help/introducao`, menu shows Ajuda/Help; `/help/nao-existe` shows the 404 page.
- [ ] **Step 11: Commit** (`feat: add the in-app help area`), with `docs/superpowers/mcp-status.md` updated.

### Task 2: MCP pages and the tools sync check

**Files:**
- Create: `apps/frontend/src/components/help/content/mcp.ts` (exports `mcpIntroPage`, `mcpConnectPage`,
  `mcpActionsPage`, `mcpExamplesPage`)
- Modify: `apps/frontend/src/components/help/help.pages.ts` (section `MCP e Claude`)
- Modify: `apps/frontend/src/components/help/content/introducao.ts` (link to `/help/mcp`)
- Modify: `apps/frontend/src/components/public-api/public.component.tsx` (link in `McpSection` header)
- Test: `apps/frontend/src/components/help/mcp.actions.spec.ts`

**Interfaces:**
- Consumes: `HelpPage`, `helpSections`, `renderHelpMarkdown` (Task 1).

- [ ] **Step 1: Write the failing sync test** (`mcp.actions.spec.ts`). It reads every
  `libraries/nestjs-libraries/src/chat/tools/*.ts` with `fs`, collects names with
  `/\bname = '([A-Za-z]+)'/`, and parses the rows of `mcpActionsPage.body` (`| … | \`tool\` | Disponível | … |`).

```ts
const INTERNAL = ['uploadWidgetTicketTool', 'clippingWidgetTicketTool']; // used by widgets, not by Claude
it('lists every tool registered in code', () => {
  codeTools.filter((n) => !INTERNAL.includes(n)).forEach((n) => expect(rowsByTool.has(n)).toBe(true));
});
it('marks as Disponível only tools that exist in code', () => {
  rows.filter((r) => r.status === 'Disponível').forEach((r) => expect(codeTools).toContain(r.tool));
});
it('marks tools that are not in code as Em breve', () => {
  rows.filter((r) => r.tool && !codeTools.includes(r.tool)).forEach((r) => expect(r.status).toBe('Em breve'));
});
```

- [ ] **Step 2:** Run; expected FAIL (no `mcp.ts`).
- [ ] **Step 3: Write the four pages** (pt-BR), slugs and content:
  - `mcp` — **MCP e Claude**: what the MCP is; what Claude can do with Postiz today and what is coming
    (the onboarding brand → canais → contas de ads; arte; posts com aprovação; ads); one organization per
    connection; permissions table from spec §4.4 marked "Em breve" where it depends on stages 2–5.
  - `mcp-conectar` — **Conectar ao Claude**: (1) claude.ai — Configurações > Conectores > Adicionar
    conector personalizado, URL `{{MCP_URL}}/mcp-oauth-dynamic`, sign in to Postiz and pick the
    organization; (2) Claude Desktop — `claude_desktop_config.json` (macOS/Windows paths) with the OAuth URL;
    (3) Claude Code — `claude mcp add postiz --transport http "{{MCP_URL}}/mcp-oauth-dynamic"`;
    (4) API key — `{{MCP_URL}}/mcp/SUA_API_KEY` or header `Authorization: Bearer SUA_API_KEY`, key in
    Configurações (link `{{APP_URL}}/settings`), with a WARNING that API-key connections will not approve,
    edit the brand or touch ads (spec §4.4) and that OAuth is recommended; first message to try: "Meu Postiz
    está configurado?". Copy the exact command shapes from `getMcpConfig` in `public.component.tsx`.
  - `mcp-acoes` — **O que o MCP pode fazer**: one `##` per area — Configuração, Marca, Canais, Mídia e
    arte, Posts e aprovações, Análises, Ads, Vídeo e clipping. Each a table
    `| Ação | Exemplo de pedido | Ferramenta | Status | Confirmação |`. Every tool in code gets a row
    (`Disponível`); spec tools get `Em breve` rows: `setupStatusTool`, `renderArtTool`,
    `adCampaignListTool`, `adCampaignDraftTool`, `adCampaignPauseTool`; brand writing, ad-account
    connection and post-approval actions get `Em breve` rows with Ferramenta `—`. Confirmação column:
    "dupla, na conversa" for post approval and ad pause, "admin no app" for ad approval, "—" otherwise. A
    NOTE that `generateImageTool`, `generateVideoTool`, `videoStatusTool`, `generateVideoOptions`,
    `videoFunctionTool`, `clippingTool`, `clippingStatusTool` do not appear on the Claude directory
    connector (`claudeHiddenTools` in `start.mcp.ts`) but do on the direct URLs.
  - `mcp-exemplos` — **Exemplos de conversa**: 6–8 short dialogues (setup check, write a week of posts,
    create an art, approve a post with the double confirmation, send a post to the queue, check metrics,
    pause an ad — the last ones marked Em breve).
- [ ] **Step 4:** Run the help specs. Expected: PASS (sync test and registry tests).
- [ ] **Step 5:** In `McpSection` (`public.component.tsx`), under the header subtitle, add a link
  `t('mcp_help_link', 'See everything the MCP can do')` → `/help/mcp-acoes` (`next/link`,
  `text-[13px] underline`). Add the key to `en` and `pt` (`Veja tudo o que o MCP pode fazer`).
- [ ] **Step 6:** Open `/help/mcp-conectar` in the running app: the URLs show the instance's MCP base;
  open Settings → the MCP section shows the new link.
- [ ] **Step 7: Commit** (`docs: add the MCP guide to the help area`), status file updated.

### Tasks 3–6: Feature documentation (content only)

Each content task: read the listed code (components, controllers, services, specs in
`docs/superpowers/specs/`) and docs.postiz.com equivalents (`https://docs.postiz.com/llms.txt` index) to
write accurate pt-BR pages; register them in `help.pages.ts` in the section given; run the help specs
(registry checks links and H1); open each page in the app; commit (`docs: …`) with the status file.
A page describes screens by the labels the app actually shows (check the pt translation file), roles that
can use it, and step-by-step tasks. No screenshots in this stage.

**Task 3 — Usar o Postiz** (section `Usar o Postiz`): `conceitos` (Conceitos: organização, canais,
clientes/grupos, posts, funções ADMIN/USER), `canais` (Canais: conectar, preferências, horários,
clientes, reconectar), `posts` (Criar posts: editor, global vs. por canal, mídia, IA, agendar, rascunho,
threads/comentários), `calendario` (Calendário), `midia` (Biblioteca de mídia), `analises` (Análises).
Code: `components/launches`, `components/new-launch`, `components/media`, `components/analytics`,
`components/platform-analytics`.

**Task 4 — Marca, agente e aprovações** (section `Marca e conteúdo`): `marca` (Central da Marca: voz,
posicionamento, identidade visual, público, produtos, editores, exportação), `agente` (Agente de IA),
`aprovacoes` (Aprovações: aprovar, Boost ×2, passar, refazer, erros; quem aprova), `clipping`
(Clipping). Code: `components/brand-hub`, `components/agents`, `components/approvals`, clipping
components; specs `2026-12-04-campaign-approvals-design.md`.

**Task 5 — Ads e Vendas** (section `Ads e Vendas`): `ads` (Ads: campanhas, rascunho com o agente,
validação, limite de gasto, aprovar/pausar/encerrar), `ads-conexoes` (Conexões Meta e Google, aba
Plataformas, desconectar), `vendas` (Vendas: prospecção, planos, pipeline, negócios, fontes, opt-out).
Metrics, ROAS, Telegram alerts and V2 proposals: one "Em breve" section in `ads`. Code:
`components/ads`, `components/sales`; specs `2026-12-04-ads-design.md`, `2026-12-05-sales-design.md`;
status `git show feat/ads-c2-metrics:docs/superpowers/ads-status.md` (only what is in `dev` is available).

**Task 6 — Automações e configurações** (section `Automações e configurações`): `automacoes` (plugs,
auto-post RSS, webhooks, integrações de terceiros, sets, assinaturas), `configuracoes` (equipe e
funções, API pública, notificações, cobrança quando ativa). Code: `components/plugs`, `components/autopost`,
`components/webhooks`, `components/third-parties`, `components/sets`, `components/signature`,
`components/layout/settings.component.tsx`.

Task 6 also updates `introducao` so each area line links to its page, and sets the final section order:
Primeiros passos, Usar o Postiz, Marca e conteúdo, Ads e Vendas, Automações e configurações, MCP e Claude.
