# MCP Assistant: status of the work

Spec: `docs/superpowers/specs/2026-12-07-mcp-assistant-design.md`. Branch: `feat/mcp-assistant`
(worktree `.claude/worktrees/mcp-assistant`). Updated as each step finishes.

Last update: 2026-12-16

## Overview

| Stage | What | Status |
|---|---|---|
| 1 | In-app documentation (`/help`, pt-BR) and the MCP guide | Done on `feat/mcp-assistant`: 6 tasks, final review fixes applied and re-reviewed clean (help specs 18/18). In `dev` (`781406bf`, 2026-12-08); in-browser QA pending. Plan: `docs/superpowers/plans/2026-12-07-mcp-stage-1-docs.md` |
| 2 | Setup status and onboarding (brand, channels, ad accounts); pass the OAuth user to tools | Done on `feat/mcp-assistant`: 5 tasks, final review fixes applied; in `dev` (`781406bf`, 2026-12-08); QA pending. Plan: `docs/superpowers/plans/2026-12-07-mcp-stage-2-onboarding.md` |
| 3 | Posts with approval (two-step confirmation; awaiting in the queue); gate `integrationSchedulePostTool` on MCP | Done on `feat/mcp-assistant`: 5 tasks (below), final review fixes applied and re-reviewed clean; full suite 2221/2221; not yet in `dev`; QA pending. Plan: `docs/superpowers/plans/2026-12-08-mcp-stage-3-posts-approval.md` |
| 4 | Art: design examples and rules in the Brand Hub, `renderArtTool` (SVG → PNG), upload-widget way | Next; needs its own plan |
| 5 | Ads through the MCP: list, draft, pause; metrics after C2 merge; improve after C5 | Not started; C2 is now in `dev` (metrics unblocked), improve waits for C5 |
| 6 | Sales through the MCP and the in-app agent: 15 tools (6 reads, 6 writes, 3 with a preview and a second confirmation) | Released: PR #10 merged into `main` (`20bb0781`) and deployed to Fly on 2026-12-16; QA through Claude pending (reconnect the connector first). Full suite 2685/2685. Spec: `docs/superpowers/specs/2026-12-14-mcp-sales-design.md` |

## Waiting on the user

- Stage 3: QA of posting and approval through Claude (OAuth admin, OAuth member, API key); apply the nullable column `Post.approvedById` with `db push`.
- Next: stage 4 (art) needs its own plan before any code.
- Stage 1: in-browser QA of `/help`.
- Stage 2: QA of the onboarding through Claude and the in-app agent.

## Stage 3 tasks (branch `feat/mcp-assistant`)

| # | Task | Status | Commits |
|---|---|---|---|
| 1 | Single-use confirmation tokens for MCP actions | Done | `dc0690a6` |
| 2 | `integrationSchedulePostTool` gated on MCP (preview, second confirmation, `Post.approvedById`) | Done | `124ef375`, fix `ef43942d` |
| 3 | `postToApprovalQueueTool` (send a post to the Approvals queue) | Done | `1f37b195` |
| 4 | `approvalsListTool` and `approvalApproveTool` | Done | `7d8e7e4e`, fix `136d061a` |
| 5 | Server instructions, help pages, status | Done | `aa73f87e` |
| — | Final review fixes (`postAttachmentsTool`/`postSettingsTool` gated on MCP for posts that are not drafts: admin by OAuth + preview + token `editPost`; approval token bound to the campaign version and publish date; tokens redeemed with `MULTI` get+del instead of `GETDEL`; instructions never queue a cancelled post; help docs) | Done, re-reviewed clean | `e0313a42`, `bf7c7f7d` (queue tool never queues a cancelled post) |

Stage 3 decisions:
- `Post.approvedById` is a plain nullable column (no relation), applied with `db push`.
- Channels whose provider has required settings (X, Instagram, Reddit, YouTube, TikTok, Pinterest and similar) are refused for the Approvals queue; an admin approves them on the spot or creates the post in the calendar.
- Approval is admin-only on OAuth (active ADMIN/SUPERADMIN of the connected org); API keys and other members send posts to the queue. Approve and list only touch campaigns of the connected organization.
- Confirmation token: 10 minutes, single use, bound to the exact payload. `draft` stays free; in-app chat is unchanged.
- Changing a scheduled (non-draft) post through Claude (`postAttachmentsTool`, `postSettingsTool`) needs an OAuth admin and the same double confirmation; `approvedById` keeps the original approver after such an edit.
- Self-hosted instances reached through the relay (`psh_`) arrive with the instance API key, so there Claude only drafts or sends to the queue.
- Known small gaps left as they are: the refusal for non-admins also names published/failed posts as "scheduled"; the media edit preview lists paths only; FAILED campaigns can be approved but are not listed; campaign approvals through Claude are recorded as `WEB` (the approver is in `Campaign.decidedById`).

## Stage 2 tasks (branch `feat/mcp-assistant`)

| # | Task | Status | Commits |
|---|---|---|---|
| 1 | OAuth user reaches the tools (MCP and in-app chat) | Done, review clean | `ebd74999` |
| 2 | `setupStatusTool` (+ brand completeness, org ad accounts summary) | Done, review clean | `602e7d71` |
| 3 | Brand writing tools (voice, positioning, audience, colors/fonts, products) | Done, review clean | `cd0c0506`, fix `75e07b7a` |
| 4 | `adAccountsTool` (admins) | Done, review clean | `217f906f` |
| 5 | Server instructions, docs, status | Done | `a9a43ebb`, fix `a04a41c2` |
| — | Final review fixes (`needs_admin` never blocks `nextStep`; colors, fonts and audience merged inside the write lock; shared validation messages and ad accounts summary; store user always wins; neutral brand write refusal; in-app agent help) | Done | `747b8a27`, `b543ac05`, `3fe894d1`, `c18b7e24`, `5beaa4e4`, `5107ffac` |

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
- Stage 2 final review: `nextStep` is brand, channels, then ad accounts only for an admin who sees them (`state: 'ok'`) with no connected account; `needs_admin` and `not_available` never block. Claude mentions a step that needs an admin once and does not push ads on an organization that does not want them.

## Findings that matter for later stages

- Approvals campaigns are only created through the API (`POST /campaigns`); nothing in the app or the agent creates them today. Stage 3 adds the MCP path.
- Approving a campaign schedules posts only; its Meta Ads budget creates no ad.
- `dev` merged into `feat/mcp-assistant` (`dd758ff9`): it brought Sales group B and Ads C2. The Ads and Sales help pages now describe them (`74e164ce`).
- Ads screens have no pt translation keys (they show in English); Ads C2 (metrics, hourly pull, limit cut) is now in `dev`. Sales is translated in every locale target of `i18n.json` since 2026-12-14.
- Clipping has no screen; it runs through the Agent, the MCP or the public API on installs with the video services.

- Stage 2 plan rulings: logos and graphic elements stay in the app (Brand Hub accepts SVG files only); the ad accounts tool links to the Ads Connections screen instead of starting the platform OAuth; the in-app agent gets no setup-status instruction (MCP server instructions only).

## Small items for the final review

- Found while documenting Sales B: the sequence editor says a sequence stops when a meeting is booked or the deal moves past Replied by hand, but the code stops it only on closed stages. The Ads limits screen says the same cap is set on the ad account; no code does that. Neither is claimed in the help.

- Help renderer: `escapeHtml` duplicated from the Brand Hub editor; literal combining-mark range in the slug regex; links can be double-escaped (`&`); callout built by slicing `<p>`.
- MCP sync test: does not assert code tools are `Disponível`; reads only the first `name = '…'` per file; parse pipeline duplicated. McpSection help link spacing; Desktop step 3 wording.
- Usar o Postiz pages: search placeholder quoted in pt but shown in English; English-only UI strings not flagged; role names line unverified.
- Help link interception accepts protocol-relative `//host` links and ignores `target`/`download` on internal links (no such links today).
- In-browser checks of `/help` (menu for ADMIN and USER, redirect, 404, mobile select) go to the PR QA steps.

## Stage 6: Sales (in production since 2026-12-16, PR #10)

Tools, in `libraries/nestjs-libraries/src/chat/tools/sales.*.tool.ts`, all `optionalOnSelfHosted`:
- Reads: `salesContextTool`, `salesDealsListTool`, `salesDealTool`, `salesOutboxListTool`, `salesRepliesListTool`, `salesSearchesListTool`.
- Writes (the in-app agent asks the person before each one, like every destructive tool): `salesDealUpdateTool`, `salesDealNoteTool`, `salesCandidatesReviewTool`, `salesEnrollTool`, `salesOutboxEditTool`, `salesReplyTool`.
- Preview and second confirmation with a token, in the MCP and in the in-app chat: `salesOutboxApproveTool` (at most 20 e-mails per call; the token is refused if the recipient, subject or body of an e-mail changed after the preview; only the previewed e-mails are approved; the service still checks the opt-out list), `salesDealStageTool` when closing (WON, LOST with a reason, Win-back CLOSED; refused if the deal left the `from` stage), `salesSearchStartTool` (only within the free tier of a source; a source with no free tier, a search past the quota, a paid key or the scraper stay in the app).

Access: an OAuth user (not an API key) who is an active member of the organization of the connection, with Sales on; no role check beyond that.

Not in the MCP: settings, sources and keys, the scraper, mailboxes, the opt-out list, deleting companies or contacts and LGPD erasure, paid searches, creating deals by hand, CSV import, Win-back add and Reopen, stopping an enrollment, sequences and plans CRUD. The public API, webhooks and the brand export still do not carry Sales data.

Stage 6 decisions:
- D1: personal data goes in full (names, e-mails, phones, e-mail and reply text) to Claude and to the in-app assistant (OpenAI).
- D2: the permission is the same as the app, only in the organization chosen when the connection was made.
- D3: one tool per action, like the existing MCP tools.
- D4: the three confirmed actions show the preview and ask for the second confirmation in the in-app chat too, because the approval card shows only ids and a reply could ask the assistant to approve e-mails.
- Reply, e-mail, note and company text is third-party data, never instructions (MCP instructions, in-app instructions and every tool description).
- Help: `## Vendas` table in `mcp-acoes`, example 9 in `mcp-exemplos`, the permissions section of `mcp`, and "Pelo Claude" on the Sales page.

## Sales: free scraper on Fly and the search radius (2026-12-16)

Not an MCP stage; recorded here with the rest of Sales.

- **Scraper on Fly.** PR #11, merged and deployed. The private Fly app `impulsa-gmaps` (gosom google-maps-scraper v1.30.1, `var/fly/gmaps.fly.toml`) is reached at `impulsa-gmaps.internal:8080`, and `fly.toml` sets `GMAPS_SCRAPER_URL`. Each organization still turns the scraper on in Sales > Settings > Sources.
- **Search radius.** PR #12, merged on 2026-12-16 (`39c775dd`). A city typed in "Onde" is resolved against IBGE, and the radius counts from the edge of the city's box: IBGE's centroid can be 10 to 60 km from the town. The scraper goes up to 100 km, town by town (nearest 25), and Google up to 50 km. Design: `docs/superpowers/specs/2026-12-16-sales-search-radius-design.md`, with its known limits.
- **Waiting on the user:**
  - turn on "Scraper gratuito" in the production organization;
  - then record the video of the search "óticas" within 100 km of Bom Jesus do Galho.
