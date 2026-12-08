# MCP Stage 3 — Posts with approval Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Through the MCP, a post is scheduled or published only after a server-enforced second confirmation by someone who may approve; otherwise it waits in the Approvals queue, where it can be approved later in the app or in another conversation.

**Architecture:** A small confirmation service issues single-use, short-lived tokens bound to the organization, the user, the action and a hash of the exact payload (Redis, like the upload ticket). `integrationSchedulePostTool` on MCP endpoints returns a preview + token for `schedule`/`now` and executes only on the second call with the token, for an approver (same rule as `/approvals`). New tools send a one-text-one-image post to the queue (`CampaignsService.create`), list awaiting campaigns, and approve one (`CampaignsService.approve`) with the same two-step token. The in-app chat keeps its approval card instead of tokens.

**Tech Stack:** NestJS, Mastra tools, `@mastra/mcp`, Prisma, ioredis, class-validator, vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-mcp-assistant-design.md` (§3, §4.3, §4.4, §8, §11 tokens, §12 decisions 1, 2, 4, §13).

## Global Constraints

- Tools implement `AgentToolInterface`, one class per file in `libraries/nestjs-libraries/src/chat/tools/`, registered in `tools/tool.list.ts`; they call services, never repositories or Prisma. New tools set `optionalOnSelfHosted = true`; tools that create, publish or approve set `destructive: true`.
- Use `toolSession(context)` (`chat/auth.context.ts`) for organization and user. In-app chat = `requestContext.get('ui') === 'true'`.
- Approver rule (spec §4.4, §12.2): only a user who is an active ADMIN/SUPERADMIN of the connected organization (`CampaignsRepository.deciderOrgIds` through `CampaignsService.organizations(userId)`) approves in the conversation or approves an awaiting post. API-key connections and other members never approve: the post goes to the queue.
- Two-step token (spec §8, §11): issued by a call without a token, ≈10 minutes (`600` s), single use, bound to organization + user (or none) + action + SHA-256 of the canonical JSON of the exact payload; a changed payload needs a new token. Stored in Redis like `MediaService.createUploadTicket` (`ioRedis.set(key, value, 'EX', 600)`), redeemed atomically (`GETDEL` or a `MULTI` get+del) so it cannot be used twice.
- `draft` in `integrationSchedulePostTool` stays free on every endpoint; in the in-app chat the tool keeps today's behavior (spec §12.1).
- An awaiting post holds one text and one image for all its channels (spec §12.4). Channels whose required settings are missing are refused for the queue with a clear message (approve now instead).
- Approving a campaign reuses `CampaignsService.approve` unchanged; no workflow/activity change.
- Schema changes are additive only (Task 2 adds one nullable column).
- Never return raw `Integration`/`User` rows. Messages to Claude in English; docs pt-BR (help sync spec `apps/frontend/src/components/help/mcp.actions.spec.ts` must stay green).
- Commit messages end with a blank line then `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A token issued for one payload (or one organization, or one user, or one action) must never execute a different one — including the same token used twice and an expired token.
2. An API-key MCP connection that used to schedule/publish directly now gets a clear refusal naming the queue tool, never a silent publish and never a crash.
3. A post with several texts, several media, a thread or required per-channel settings sent to the queue is refused with what to do instead (approve now, or simplify), and nothing is created.
4. Approving an awaiting campaign through the MCP behaves exactly like the app (same failures for disconnected channels, same double-approve refusal).
5. The in-app agent chat keeps scheduling with its approval card, without tokens.

---

### Task 1: Confirmation tokens

**Files:**
- Create: `libraries/nestjs-libraries/src/chat/mcp.confirmation.service.ts` (Injectable, next to `mcp.relay.service.ts`)
- Modify: the module that provides the chat services (where `McpRelayService` is provided)
- Test: `libraries/nestjs-libraries/src/chat/mcp.confirmation.service.spec.ts`

**Interfaces:**
- `McpConfirmationService.issue(scope: { organizationId: string; userId?: string; action: string }, payload: unknown): Promise<{ token: string; expiresInSeconds: 600 }>` — `token` = 32 random bytes hex; Redis key `mcpConfirm:${token}`, value `{ organizationId, userId: userId ?? null, action, hash }`, `EX 600`.
- `McpConfirmationService.redeem(scope, payload, token: string): Promise<boolean>` — atomically reads and deletes the key; `true` only when organization, user, action and `hash` all match.
- `hash` = SHA-256 hex of a canonical JSON (object keys sorted recursively, arrays in order, `undefined` keys dropped).

- [ ] **Step 1: Failing tests** (real Redis from the env, like other ioredis specs; if none exists, mock `ioRedis` with an in-memory map that implements `set`/`getdel` and say so): redeem with the same scope+payload → `true`; second redeem → `false`; changed payload (one character of a text) → `false`; same payload with keys in another order → `true`; other organization / other user / user vs no user / other action → `false`; unknown token → `false`; `issue` sets TTL 600.
- [ ] **Step 2: Run** `pnpm exec vitest run libraries/nestjs-libraries/src/chat/mcp.confirmation.service.spec.ts` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add single-use confirmation tokens for MCP actions`.

### Task 2: `integrationSchedulePostTool` asks for the second confirmation on the MCP

**Files:**
- Modify: `libraries/nestjs-libraries/src/chat/tools/integration.schedule.post.ts`
- Modify: `libraries/nestjs-libraries/src/database/prisma/schema.prisma` (model `Post`: `approvedById String?` + relation to `User` with `onDelete: SetNull`, and the back-relation on `User`), `posts.service.ts` / `posts.repository.ts` (`createPost` accepts an optional `approvedById` and writes it on create only)
- Test: `libraries/nestjs-libraries/src/chat/integration.schedule.post.confirm.spec.ts`

**Interfaces:**
- Consumes: `McpConfirmationService` (Task 1), `toolSession`, `CampaignsService.organizations(userId)`.
- Input gains `confirmationToken?: string`. Output gains a variant `{ output: { confirmation: { token, expiresInSeconds, preview } } }` where `preview` = per post: channel name + platform, type, date (UTC), the text of each item, media paths, settings keys.
- Flow when **not** in the in-app chat and any item is `schedule`/`now`:
  1. no user, or the user is not an approver of the organization → `{ output: { errors: 'Only an admin of this organization connected with OAuth can approve a post in the conversation. Send it to the Approvals queue with postToApprovalQueueTool, or save it as a draft.' } }` (wording may be refined; must name the queue tool), nothing created;
  2. run today's validation first (unchanged);
  3. no `confirmationToken` → issue a token (action `schedulePost`, payload = `socialPost` input) and return the confirmation output, nothing created;
  4. with a token → `redeem`; false → `errors` telling Claude to call again without a token to get a new preview; true → create exactly as today, passing `approvedById = userId`.
- All-`draft` input on the MCP, and any input in the in-app chat: today's behavior, no token, `approvedById` unset.
- The description states the rule: call once to get the preview, show it, ask the client to confirm again explicitly ("Confirm this post is approved and can be scheduled?") even if they said it was already approved, then call again with the token; drafts need no confirmation; who can approve; and that this changed for MCP connections.
- `approvedById` is never added to existing shared `select`s (no new exposure).

- [ ] **Step 1: Failing tests** (services mocked like `chat/setup.status.tool.spec.ts`, `McpConfirmationService` real with the Task 1 Redis setup): API key + schedule → refusal naming the queue tool, `createPost` not called; non-admin user → same; admin, no token → confirmation output, `createPost` not called; admin, second call with token → `createPost` called once with `approvedById`; reused token → errors; payload changed between calls → errors; draft on MCP without user → created, no token; in-app chat (`ui` 'true') schedule → created on first call without token.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (schema field, `pnpm exec prisma generate --schema libraries/nestjs-libraries/src/database/prisma/schema.prisma`; the column is applied to the dev DB with the project's `prisma-db-push` script). **Step 4: Run** the spec, `libraries/nestjs-libraries/src/database/prisma/posts` specs and the chat specs → PASS.
- [ ] **Step 5: Commit** `feat: schedule or publish through the MCP only after a second confirmation by an approver`.

### Task 3: `postToApprovalQueueTool`

**Files:**
- Create: `libraries/nestjs-libraries/src/chat/tools/post.to.approval.queue.tool.ts`
- Modify: `tools/tool.list.ts`; `apps/frontend/src/components/help/content/mcp.ts` (row "Enviar um post para a fila de Aprovações" → tool name, `Disponível`)
- Test: `libraries/nestjs-libraries/src/chat/post.to.approval.queue.tool.spec.ts` (DB-backed like the campaigns specs; reuse their fixtures in `database/prisma/campaigns/test/`)

**Interfaces:**
- Input: `{ name: string (≤120), text: string (plain text, ≤5000, paragraphs separated by a blank line), imageUrl?: string (an uploaded media URL), date: string (ISO UTC), channels: { integrationId: string }[] (1..20, unique) }`.
- Builds `CreateCampaignDto` = `{ name, publishDate: date, version: { copy: text, imageUrl, budgetCents: 0, channels: channels.map(c => ({ integrationId, kind: 'POST', time: <HH:mm of date in UTC> })) } }`, validated with class-validator (same `plainToInstance` + `validate` approach as `chat/brand.write.ts`), then `CampaignsService.create(organizationId, dto)`.
- Before creating: every channel belongs to the organization, is not deleted/disabled/refreshNeeded (through `IntegrationService`), and passes `PostsService.validatePosts` with the post approval would build (content = the text as approval renders it, image = imageUrl, settings `{}`); a channel that fails → `{ errors }` naming the channel and saying to approve now with `integrationSchedulePostTool` (admins) or fix the channel; nothing created.
- Output: `{ campaign: { id, name, publishDate, status: 'AWAITING', channels: { integrationId, name, platform }[] }, approvalsUrl: `${FRONTEND_URL}/approvals` }`.
- Open to every connection (no user needed). The description says it holds one text and one image for all channels; richer posts must be approved now or simplified.

- [ ] **Step 1: Failing tests:** creates an AWAITING campaign with budget 0 and one `POST` channel per integration at the UTC time of `date`; API-key session works; a channel of another organization → errors, nothing created; a disabled channel → errors; a channel whose provider requires settings (pick one from the providers whose settings DTO has required fields, e.g. Pinterest board) → errors naming it; two images impossible by schema (only `imageUrl`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**, register, docs row. **Step 4: Run** the spec, chat and help specs → PASS.
- [ ] **Step 5: Commit** `feat: send a post to the Approvals queue through the MCP`.

### Task 4: List and approve awaiting posts

**Files:**
- Create: `libraries/nestjs-libraries/src/chat/tools/approvals.list.tool.ts`, `libraries/nestjs-libraries/src/chat/tools/approval.approve.tool.ts`
- Modify: `tools/tool.list.ts`; `content/mcp.ts` (row "Aprovar depois um post que está em espera" → both tool names, `Disponível`)
- Test: `libraries/nestjs-libraries/src/chat/approval.tools.spec.ts` (DB-backed, campaigns fixtures)

**Interfaces:**
- `approvalsListTool` (read-only): no user or not an approver → `{ state: 'needs_admin', message }`; else `CampaignsService.list(userId, [AWAITING], [organizationId])` mapped to `{ id, name, publishDate, copy, imageUrl, channels: { integrationId, name, platform, time }[] }` (only these fields).
- `approvalApproveTool` (destructive): input `{ campaignId, excludeIntegrationIds?: string[], confirmationToken?: string }`. Not in the in-app chat: no user / not approver → refusal; no token → preview (the list item of that campaign + excluded channels) + token (action `approveCampaign`, payload = `{ campaignId, excludeIntegrationIds }`); with a valid token → `CampaignsService.approve(userId, campaignId, { excludeIntegrationIds }, false)`, return status (APPROVED or FAILED with its failure channels) and `${FRONTEND_URL}/approvals`. In the in-app chat: approve directly (the chat card already asked). `HttpException` from the service → `{ errors: message }`.

- [ ] **Step 1: Failing tests:** list as admin shows only AWAITING of this organization; list as USER / API key → needs_admin; approve without token → preview, campaign still AWAITING; with token → APPROVED and posts scheduled (same assertions as `campaigns.approve.spec.ts` uses); second approve → errors "already APPROVED"; token of another campaign → errors; in-app chat approves on the first call.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**, register, docs rows. **Step 4: Run** spec, chat and help specs → PASS.
- [ ] **Step 5: Commit** `feat: list and approve awaiting posts through the MCP`.

### Task 5: Instructions, documentation and status

**Files:**
- Modify: `libraries/nestjs-libraries/src/chat/start.mcp.ts` (`MCP_INSTRUCTIONS`: posting flow — preview, explicit second confirmation even if "already approved", queue when the person cannot approve or does not confirm, drafts free) and its spec
- Modify: help `content/mcp.ts` (pages mcp, mcp-conectar, mcp-acoes, mcp-exemplos: approval rows and examples 4 and 5 lose "Em breve"; the permissions table; a WARNING that MCP connections no longer schedule/publish on the first call and API-key connections send to the queue), `content/marca.ts` (page `aprovacoes`: posts sent by Claude appear in the queue; approving in another conversation), `docs/superpowers/mcp-status.md`
- Test: the instructions spec and the help specs

- [ ] **Step 1:** extend the instructions spec (mentions `postToApprovalQueueTool` and the second confirmation) → FAIL. **Step 2: Implement** + docs. **Step 3: Run** chat and help specs → PASS.
- [ ] **Step 4:** update `mcp-status.md` (stage 3 table, decisions) and **commit** `feat: tell Claude how posts are approved and document it`.
