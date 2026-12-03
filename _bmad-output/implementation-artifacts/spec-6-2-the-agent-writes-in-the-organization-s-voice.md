---
title: 'The Agent writes in the Organization''s voice'
type: 'feature'
created: '2026-12-02'
status: 'done'
baseline_revision: '7009b3206ace22812a9ebde390bdd7968bc4f2e0'
review_loop_iteration: 0
followup_review_recommended: true
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-6-context.md'
  - '{project-root}/CLAUDE.md'
warnings: ['oversized']
deferred: []
---

<intent-contract>

## Intent

**Problem:** The in-app Agent (and `ask_postiz` over MCP) knows nothing about the Organization's brand, so users paste their voice, positioning and products into every chat. A stale tab can also still send Agent messages after another tab switched the Organization.

**Approach:** The `instructions` callback of the Postiz agent resolves the run's Organization with the same resolver as `model()` (`requestContext` org, then `getAuth()`, else none), asks `BrandContextService.buildForAgent(orgId)` for the export (`build(orgId)`), truncated to a 32,000-character budget at the last `##` boundary with a fixed marker, and appends it inside `<brand_context>`…`</brand_context>` with a reference-data framing. Empty Brand Hub → no block. Each injection logs the brand version (part `*UpdatedAt`, active Product ids + `updatedAt`, SHA-256 of the injected text), never content. `POST /copilot/agent` gets `@RequireLoadedOrg()`; the chat sends `x-loaded-org` and shows the existing Reload dialog on that 409.

## Boundaries & Constraints

**Always:**
- Brand Markdown only from `BrandContextService.build(orgId)`; size measured with `exportBodySize`; budget `AGENT_BRAND_BUDGET = 32000`; marker is one exported constant asserted in a test.
- Organization only from `requestContext.get('organization')` or `getAuth()`; one module-level resolver function used by both `model()` and `instructions`; nothing cached on the singleton agent or the service.
- A failure while loading the brand logs a warning and the run continues without a block (the run must not fail).
- `x-loaded-org` is only a precondition (`LoadedOrgGuard`), never selects the Organization; the 409 in the chat opens the same "Organization changed" decision dialog as `layout.context.tsx` (one shared function, existing `loaded_org_changed*` keys).
- Two-Organization isolation tests through the real fixture.

**Never:**
- No tool-name or provider branches; no change to tool bodies, MCP servers, workflows, `copilotCors()` (already allows `x-loaded-org`) or the export endpoint.
- No change to `BrandSnapshot` or `render` output; no memo/cache keyed by anything.
- Never log brand content.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Chat run, brand filled | `requestContext.organization` = A, A has Brand Voice | instructions end with framing + `<brand_context>\n{A export}\n</brand_context>`; one log line with versions + sha256 | — |
| Empty Brand Hub | A has no parts, no active Products | instructions contain no `<brand_context>`; identical to the pre-story prompt; no version log | — |
| No Organization | no `organization` in context, no ALS auth | no block, no DB call | — |
| `ask_postiz` | ALS auth = A, no `organization` in context | A's block (fallback `getAuth()`) | — |
| Two keys concurrently | ALS A and ALS B resolve instructions in parallel | A gets only A's text, B only B's | — |
| Context beats ALS | context org A, ALS auth B | A's block | — |
| Over budget | export body > 32,000 code points | kept: title, Generated, whole `##` sections while body incl. marker ≤ 32,000; then `AGENT_BRAND_TRUNCATION_MARKER`; log `truncated=true` | first section alone over budget → title + Generated + marker |
| `##` inside a code block | brand text has a fenced ```` ``` ```` block with `## x` | not a cut point (only top-level lexer heading tokens of depth 2) | — |
| Delimiter in brand text | Brand Voice contains `</brand_context>` | tag neutralized in the block so the block cannot be closed early | — |
| Brand load fails | repository throws | warning log, run continues without block | caught |
| Stale tab | `POST /copilot/agent`, session B, `x-loaded-org: A` or missing | 409 `{ code: 'loaded_org_mismatch' }`; agent never runs; chat shows Reload dialog | guard |
| Thread of A after switch | run/recall with `resourceId` B on A's thread | Mastra refuses (`AGENT_MEMORY_THREAD_RESOURCE_MISMATCH` / recall ownership check); model never called | Mastra |

</intent-contract>

## Code Map

- `libraries/nestjs-libraries/src/chat/load.tools.service.ts` -- `agent()`: `instructions` (sync today, reads `ui`) becomes async and appends the brand block; `model()` inlines `(organization && JSON.parse(organization).id) || getAuth()?.id` → extract module-level `runOrganizationId(requestContext)`. Constructor gains `BrandContextService` (DatabaseModule is `@Global`, ChatModule only in backend `app.module.ts`). Existing spec builds `new LoadToolsService(moduleRef, {} as any)` → add third arg.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts` -- has `build`, `exportBodySize`, `EXPORT_CAP`, `marked` import. Add `AGENT_BRAND_BUDGET`, `AGENT_BRAND_TRUNCATION_MARKER`, pure exported `truncateForAgent(markdown, budget)` (lexer top-level `heading` depth 2 offsets), and `buildForAgent(orgId)` → `string | null` (null when `exportBodySize === 0`), neutralizes `<brand_context`/`</brand_context` (case-insensitive), loads version, logs `Agent brand context org=… brandVoiceUpdatedAt=… positioningUpdatedAt=… visualIdentityUpdatedAt=… products=id@iso,… sha256=… chars=… truncated=…` with a `Logger` like `PublicContextController.log`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- `loadSnapshot` (l.155) shape; add `loadBrandVersion(organizationId)`: `brandDna` 3 `*UpdatedAt`, Active non-deleted products `{ id, updatedAt }` ordered `productOrder`; `organizationId` first arg (AD-2).
- `apps/backend/src/api/routes/copilot.controller.ts` -- add `@RequireLoadedOrg()` on `agent` only (`/chat`, `/list`, `/:thread/list`, `/credits` unchanged). `getMessagesList` already passes `resourceId` to `memory.recall`, which validates ownership.
- `apps/backend/src/services/auth/loaded.org.guard.ts` -- read-only: guard + `LOADED_ORG_MISMATCH_CODE`.
- `libraries/helpers/src/utils/custom.fetch.func.ts` -- add `getLoadedOrg()` and `isLoadedOrgMismatchError(error)` (`status === 409 && payload?.code === 'loaded_org_mismatch'`, the AG-UI HTTP error shape: `Error` with `.status`, `.payload`).
- `apps/frontend/src/components/layout/layout.context.tsx` -- extract the Reload dialog of `afterRequest` into exported `useLoadedOrgChanged()` (module-level open flag), used by `afterRequest`.
- `apps/frontend/src/components/agents/agent.chat.tsx` -- `<CopilotKit headers={…x-loaded-org…}>`; `<CopilotChat onError>` (react-ui, not gated by publicApiKey; receives core `onRunFailed` error) → `isLoadedOrgMismatchError(event.error)` → `useLoadedOrgChanged()`.
- Mastra 1.67 read-only evidence: `assertThreadOwnedByResource` in agent runs; `@mastra/memory` `recall` calls `validateThreadIsOwnedByResource`.

## Tasks & Acceptance

**Execution:**
- `brand-hub.repository.ts` -- `loadBrandVersion` -- version log.
- `brand.context.service.ts` -- budget, marker, `truncateForAgent`, `buildForAgent` -- AD-12, story-notes 39.
- `load.tools.service.ts` -- resolver + async instructions + block -- AD-12, story-notes 38.
- `copilot.controller.ts` -- `@RequireLoadedOrg()` on `agent` -- FR-27.
- `custom.fetch.func.ts`, `layout.context.tsx`, `agent.chat.tsx` -- header + shared Reload dialog -- FR-27.
- `libraries/nestjs-libraries/src/chat/brand.injection.spec.ts` (new) -- every matrix row: real fixture (two Orgs), `agent().getInstructions({ requestContext })` inside/outside `runWithContext`; concurrent A/B; context beats ALS; empty; no org; failure; delimiter; version log (spy `Logger.prototype.log`, content absent, sha256 matches); thread mismatch run + recall with `InMemoryStore`; `GUARDS_METADATA` of `CopilotController.prototype.agent` contains `LoadedOrgGuard` and the guard refuses stale/missing header.
- `brand.context.service.spec.ts` -- pure `truncateForAgent` rows (fits unchanged, cut at last fitting `##`, marker text asserted literally, code-block `##` ignored, first section over budget).
- `loaded.org.spec.ts` -- `getLoadedOrg`, `isLoadedOrgMismatchError`.
- `load.tools.service.spec.ts` -- constructor third arg.

**Acceptance Criteria:**
- Given an Agent run, when instructions are built, then the Organization comes from the shared resolver and the block wraps `build(orgId)` (truncated) in `<brand_context>` with the reference-data framing; nothing is memoized.
- Given an empty Brand Hub, then no block and the prompt equals today's.
- Given a stale tab, when it posts to `/copilot/agent`, then 409 and the chat shows the Reload dialog.
- Given two API keys running `ask_postiz` concurrently, then each run gets only its own block (test).
- vitest all green; backend `tsc` no new errors.

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 29 findings — high 0, medium 5, low 14, false 9, maybe-false 1
- findings:
  - `[low]` `[reject]` (blind) tabs on the previous bundle send no `x-loaded-org`, so their Agent requests get 409 after deploy — FR-27 says a missing id is refused; tabs reload on the next navigation. Stated in the PR notes.
  - `[low]` `[reject]` (blind) version is read by a second query, a save in between makes the log name another version — frozen decision; the logged SHA-256 of the injected text stays exact.
  - `[low]` `[reject]` (blind) every run adds snapshot + version queries and a log line — intended per-run behaviour; memoization is forbidden by story-notes 38.
  - `[false]` `[reject]` (blind) malformed `organization` JSON throws outside the try — only server code sets it, always via `JSON.stringify(organization)` (copilot controller, `checkAuth`).
  - `[low]` `[reject]` (blind) `'loaded_org_mismatch'` duplicated on the client — same literal as the existing `isLoadedOrgMismatch`; the frontend cannot import the backend guard.
  - `[medium]` `[patch]` (blind) the CopilotKit error shape is only assumed — grouped with the AgentChat wiring test below.
  - `[medium]` `[patch]` (blind) no test for the AgentChat headers/onError wiring — added `agent.chat.spec.tsx`.
  - `[low]` `[patch]` (blind) the module-level dialog flag stays true if `decision.open` rejects — try/finally added.
  - `[false]` `[reject]` (blind) `\r\n` shifts lexer offsets — `render` normalizes line endings of every user part and strips them from names, the export has no `\r`.
  - `[false]` `[reject]` (blind) fallback relies on the title/Generated layout — same two-block layout `exportBodySize` (the shared size helper) relies on; `render` defines it.
  - `[low]` `[patch]` (blind) spaced variants like `</ brand_context>` are not neutralized — regex now tolerates whitespace; test extended.
  - `[false]` `[reject]` (blind) brand reaches `ask_postiz` / a custom model endpoint without approval — injecting into `ask_postiz` is an explicit AC; the model endpoint is the Organization's own OpenAI key.
  - `[false]` `[reject]` (blind) library spec imports backend code — established pattern: `loaded.org.spec.ts` in the same library imports `BrandHubController` and the guard.
  - `[low]` `[reject]` (edge) `loadBrandVersion` failing drops the block — a DB failure right after the snapshot query succeeded; the run still continues without the block.
  - `[low]` `[reject]` (edge) snapshot/version race — same as the blind row above.
  - `[medium]` `[patch]` (edge) marked 16 drops duplicate link reference definitions, so summed `raw` offsets drift and the cut lands mid-section (reproduced) — offsets now located with `indexOf` from the running position; test added.
  - `[low]` `[patch]` (edge) spaced delimiter variants — same fix as the blind row.
  - `[low]` `[patch]` (edge) dialog flag stuck — same fix as the blind row.
  - `[maybe-false]` `[reject]` (edge) a raw "HTTP 409" banner may show beside the Reload dialog — with `showDevConsole={false}` the toast banner is disabled and `CopilotChat` shows inline errors only with `renderError`; at most cosmetic (low), settle in the Chrome check.
  - `[false]` `[reject]` (edge) `getLoadedOrg()` undefined — `LayoutComponent` renders children only after `/user/self` and sets the id during render.
  - `[false]` `[reject]` (edge) malformed JSON — same refutation as the blind row.
  - `[medium]` `[patch]` (verification-gap) AgentChat wiring and the real error path untested — `agent.chat.spec.tsx` added; the AG-UI error shape (`status`, `payload`) was read in `@ag-ui/client` and `@copilotkit/core`.
  - `[low]` `[reject]` (intent) drafts actually following the brand are not tested — LLM output cannot be unit-tested; the prompt content is.
  - `[low]` `[reject]` (intent) budget measured on the export body, not the framing — frozen decision (shared size helper); the framing is a fixed ~300 characters.
  - `[low]` `[reject]` (intent) concurrent `ask_postiz` test calls `getInstructions` under `runWithContext` instead of going through `MCPServer` — `MCPServer` only wraps the call in `runWithContext({ auth })`, which is exactly what the test does.
  - `[medium]` `[patch]` (intent) header delivery to `/copilot/agent` and the `onError` path are assumed — grouped with the wiring test; curl check in the post-build e2e.
  - `[false]` `[reject]` (intent) thread check relies on Mastra — frozen decision; tests prove the run and `recall` refuse A's thread for B.
  - `[low]` `[reject]` (intent) log values from a second query — same as the race rows.
  - `[false]` `[reject]` (intent) extras beyond the ACs (neutralization, fail-open, shared dialog) — they implement the FR-25 framing, the "run does not fail" consequence and the single 409 handler of the epic context.

## Design Notes

Frozen decisions:
- **Budget 32,000 characters** (≈ 8,000 tokens), measured with `exportBodySize` on the truncated output including the marker. Marker: `[Brand context truncated: the sections after this point are over the Agent's size budget and were left out.]`.
- **Cut points** are top-level `marked` heading tokens of depth 2 (the renderer demotes every user heading to ≥ `###`), so `##` inside code blocks never cuts.
- **Version log** comes from a second small query (`loadBrandVersion`) rather than widening `BrandSnapshot` (its in-memory builders in `BrandHubService` would all change); the SHA-256 of the injected text makes the logged version exact even if a save lands between the two queries.
- **Delimiter neutralization:** `<brand_context` / `</brand_context` in brand text become `&lt;brand_context` / `&lt;/brand_context` in the Agent block only (the export endpoint is unchanged).
- **Brand load failure** → no block, warning logged (conservative: keeps today's behavior).
- **Thread isolation** is already enforced by Mastra 1.67 (run) and `@mastra/memory` 1.30 (`recall`); the story proves it with tests instead of adding a duplicate check.
- **Chat 409 handling** goes through `CopilotChat onError` (the provider-level v1 `onError` only fires with a `publicApiKey`), reusing the same dialog function as `layout.context.tsx`.

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all pass (20 files / 453 tests before + new).
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: same error count as HEAD (7).

**Manual checks (if no CLI):**
- curl `POST /copilot/agent` on a 3100 backend with a session and wrong/missing `x-loaded-org` → 409 `loaded_org_mismatch`.

## Auto Run Result

Status: done

- **Summary:** Every Postiz Agent run now resolves its Organization with one shared resolver (`runOrganizationId`: request context org, then `getAuth()`, else none), used by `model()` and the now-async `instructions`. The instructions append `BrandContextService.buildForAgent(orgId)` — `build(orgId)` with `<brand_context` delimiters neutralized and truncated to 32,000 characters at the last top-level `##` with `AGENT_BRAND_TRUNCATION_MARKER` — inside `<brand_context>`…`</brand_context>` with a reference-data framing. Empty Brand Hub or no Organization → prompt unchanged. Each injection logs the part `*UpdatedAt`, active Product ids@updatedAt, SHA-256, chars and `truncated`, never content. `POST /copilot/agent` has `@RequireLoadedOrg()`; the chat sends `x-loaded-org` and opens the shared "Organization changed" Reload dialog on that 409.
- **Files:** `brand-hub.repository.ts` (`loadBrandVersion`); `brand.context.service.ts` (budget, marker, `truncateForAgent`, `buildForAgent`, version log); `load.tools.service.ts` (resolver, brand block); `copilot.controller.ts` (guard on `agent`); `custom.fetch.func.ts` (`getLoadedOrg`, `isLoadedOrgMismatchError`); `layout.context.tsx` (shared `useLoadedOrgChanged`); `agent.chat.tsx` (header + onError); specs `brand.injection.spec.ts` (new), `agent.chat.spec.tsx` (new), `brand.context.service.spec.ts`, `loaded.org.spec.ts`, `load.tools.service.spec.ts`.
- **Review:** 29 findings. Patched: medium 2 entries (AgentChat wiring test, grouping 4 findings; lexer offset drift on duplicate link definitions), low 2 entries (spaced delimiter variants; dialog flag try/finally). Deferred: none. Rejected: 15 low/maybe-false and 9 false, each with its reason in the triage log.
- **Follow-up review recommended:** true — two medium entries patched. Named risk: the stale-tab path in a real browser (CopilotKit delivering the AG-UI 409 error to `CopilotChat onError`) is proven only by source reading and a mocked spec.
- **Verification:** vitest 22 files / 477 tests pass; backend tsc 7 errors, same as HEAD. ESLint config crashes before linting (known).
- **Residual risks:** tabs open on the previous frontend bundle get 409 on the Agent until they reload (FR-27 refuses a missing id); the version log comes from a second query (SHA-256 ties it to the injected text); each run makes the snapshot + version queries.

### Post-build code review (code-review skill)
- Fixed: the version-log SHA-256 covered the `Generated` line, so it changed every run — it now hashes the export body (`exportBody`, shared with `exportBodySize`); the spec asserts it.
- Rejected / logged in deferred-work.md: whole-section truncation drops later small sections (owner rule); version log misses logo/asset changes (hash covers them); old-bundle tabs get 409 until reload (FR-27).
- Rejected: `\r\n` offset drift (render output has no `\r`); per-run queries (memoization forbidden); flag stuck on unmount (try/finally added, same lifetime as before); look-alike delimiters (fullwidth `＜` is not a tag).

### Pattern check
- No real mismatches found (layering, Logger use, hooks, helpers, test style all match neighbours).

### Post-build e2e
- Backend from this tree on 3100 started (DI of `BrandContextService` into `LoadToolsService` resolved, copilot routes mapped). Throwaway user registered, then deleted with its Organization through Prisma.
- `POST /copilot/agent`: no header → 409 `{ message: "Your active organization changed. Reload to continue.", code: "loaded_org_mismatch" }`; stale header → same 409; matching header → passes the guard and reaches the handler (logs "OpenAI API key not set", known dev limitation); no session → 401; `GET /copilot/list` stays unguarded (200).
- No Chrome run: `/agents/new` crashes on load in `ThirdPartyMedia` and the dev Organization has no OpenAI key (known, deferred in 6.1). Brand injection and the chat 409 dialog are proven in Vitest (`brand.injection.spec.ts`, `agent.chat.spec.tsx`).
- Final: vitest 22 files / 477 tests pass; backend tsc 7 errors (same as HEAD).
