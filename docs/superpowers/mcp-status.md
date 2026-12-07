# MCP Assistant: status of the work

Spec: `docs/superpowers/specs/2026-12-07-mcp-assistant-design.md`. Branch: `feat/mcp-assistant`
(worktree `.claude/worktrees/mcp-assistant`). Updated as each step finishes.

Last update: 2026-12-07

## Overview

| Stage | What | Status |
|---|---|---|
| 1 | In-app documentation (`/help`, pt-BR) and the MCP guide | Done on `feat/mcp-assistant`: 6 tasks, final review fixes applied and re-reviewed clean (help specs 18/18). Waiting for the merge decision and the in-browser QA. Plan: `docs/superpowers/plans/2026-12-07-mcp-stage-1-docs.md` |
| 2 | Setup status and onboarding (brand, channels, ad accounts); pass the OAuth user to tools | Not started |
| 3 | Posts with approval (two-step confirmation; awaiting in the queue); gate `integrationSchedulePostTool` on MCP | Not started |
| 4 | Art: design examples and rules in the Brand Hub, `renderArtTool` (SVG → PNG), upload-widget way | Not started |
| 5 | Ads through the MCP: list, draft, pause; metrics after C2 merge; improve after C5 | Not started; metrics wait for `feat/ads-c2-metrics` merge, improve waits for C5 |

## Waiting on the user

- Stage 1: in-browser QA of `/help` and the merge decision for `feat/mcp-assistant`.
- Merge `feat/sales-group-b` code into `dev` if group B is done (only its plan doc was merged); the help marks it Em breve.

- Merge `feat/ads-c2-metrics` into `dev` (needed for ad metrics in stage 5).

## Stage 1 tasks (branch `feat/mcp-assistant`)

| # | Task | Status | Commits |
|---|---|---|---|
| 0 | Workspace (`pnpm install`) and this status file | Done | `799fd543` |
| 1 | Help infrastructure: renderer, registry, page, routes, menu | Done, review clean | `df8c414b` |
| 2 | MCP pages (intro, connect, actions, examples) and the tools sync check | Done, 1 fix round | `b93a9ab2`, `925b18aa` |
| 3 | Content: Usar o Postiz | Done, review clean | `15ba6fc6` |
| 4 | Content: Marca, agente e aprovações | Done, review clean | `2d89467f` |
| 5 | Content: Ads e Vendas | Done, review clean | `7880506a` |
| 6 | Content: Automações e configurações; final index | Done, review clean | `dcc44ccc` |

## Decisions taken during the work (changes to the approved spec)

- Stage 1: pages are markdown strings in TS modules (Next 16 has no markdown loader configured; avoids a
  build config change). Spec said "markdown files"; the content is still plain markdown.
- Stage 1: Claude Desktop is documented through Configurações > Conectores (custom connector), not `claude_desktop_config.json` (that file only takes local stdio servers).
- Stage 1: the connection URLs in the MCP guide have no copy button (spec §6 asked for one); the copyable config stays in Configurações > MCP, which the guide links to.
- Stage 1: no separate "Public API" page; the public API is covered inside Configurações.
- Final review: the one-click Claude directory connector is documented as going through Postiz Cloud with the API key (API-key limits), not as an equivalent of OAuth.
- Stage 1: per-task browser checks replaced by specs + tsc (no DB/env for subagents); browser checks move to the QA steps.

## Findings that matter for later stages

- Approvals campaigns are only created through the API (`POST /campaigns`); nothing in the app or the agent creates them today. Stage 3 adds the MCP path.
- Approving a campaign schedules posts only; its Meta Ads budget creates no ad.
- Sales group B is not in `dev`: merge `5dbf8a2f` brought only its plan doc. The help documents it as Em breve.
- Ads and Sales screens have no pt translation keys (they show in English); ad spend is 0 on `dev` until C2, so the hard stop is not active yet.
- Clipping has no screen; it runs through the Agent, the MCP or the public API on installs with the video services.

## Small items for the final review

- Help renderer: `escapeHtml` duplicated from the Brand Hub editor; literal combining-mark range in the slug regex; links can be double-escaped (`&`); callout built by slicing `<p>`.
- MCP sync test: does not assert code tools are `Disponível`; reads only the first `name = '…'` per file; parse pipeline duplicated. McpSection help link spacing; Desktop step 3 wording.
- Usar o Postiz pages: search placeholder quoted in pt but shown in English; English-only UI strings not flagged; role names line unverified.
- Help link interception accepts protocol-relative `//host` links and ignores `target`/`download` on internal links (no such links today).
- In-browser checks of `/help` (menu for ADMIN and USER, redirect, 404, mobile select) go to the PR QA steps.
