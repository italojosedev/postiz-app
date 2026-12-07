# MCP Assistant: status of the work

Spec: `docs/superpowers/specs/2026-12-07-mcp-assistant-design.md`. Branch: `feat/mcp-assistant`
(worktree `.claude/worktrees/mcp-assistant`). Updated as each step finishes.

Last update: 2026-12-07

## Overview

| Stage | What | Status |
|---|---|---|
| 1 | In-app documentation (`/help`, pt-BR) and the MCP guide | Plan written: `docs/superpowers/plans/2026-12-07-mcp-stage-1-docs.md`. Waiting for plan review |
| 2 | Setup status and onboarding (brand, channels, ad accounts); pass the OAuth user to tools | Not started |
| 3 | Posts with approval (two-step confirmation; awaiting in the queue); gate `integrationSchedulePostTool` on MCP | Not started |
| 4 | Art: design examples and rules in the Brand Hub, `renderArtTool` (SVG → PNG), upload-widget way | Not started |
| 5 | Ads through the MCP: list, draft, pause; metrics after C2 merge; improve after C5 | Not started; metrics wait for `feat/ads-c2-metrics` merge, improve waits for C5 |

## Waiting on the user

- Review the stage 1 plan and choose the execution method.
- Merge `feat/ads-c2-metrics` into `dev` (needed for ad metrics in stage 5).

## Stage 1 tasks (branch `feat/mcp-assistant`)

| # | Task | Status | Commits |
|---|---|---|---|
| 0 | Workspace (`pnpm install`) and this status file | Status file done | — |
| 1 | Help infrastructure: renderer, registry, page, routes, menu | Not started | — |
| 2 | MCP pages (intro, connect, actions, examples) and the tools sync check | Not started | — |
| 3 | Content: Usar o Postiz | Not started | — |
| 4 | Content: Marca, agente e aprovações | Not started | — |
| 5 | Content: Ads e Vendas | Not started | — |
| 6 | Content: Automações e configurações; final index | Not started | — |

## Decisions taken during the work (changes to the approved spec)

- Stage 1: pages are markdown strings in TS modules (Next 16 has no markdown loader configured; avoids a
  build config change). Spec said "markdown files"; the content is still plain markdown.

## Small items for the final review

- (none yet)
