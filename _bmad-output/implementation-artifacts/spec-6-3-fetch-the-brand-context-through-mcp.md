---
title: 'Fetch the brand context through MCP'
type: 'feature'
created: '2026-12-02'
status: 'done'
baseline_revision: '2b52327c46aeb1d35875c17a76bb134027dcf333'
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-6-context.md'
  - '{project-root}/CLAUDE.md'
warnings: ['oversized']
deferred: []
---

<intent-contract>

## Intent

**Problem:** MCP clients (Claude, ChatGPT, Cursor…) connected to Postiz cannot load the Organization's brand before they write; only the public Export Endpoint returns it.

**Approach:** A new no-argument `brandContextTool` (`tools/brand.context.tool.ts`, registered in `toolList`) returns `BrandContextService.build(orgId)` as plain Markdown text, for the Organization of the MCP credential only. It shares the Export Endpoint's per-Organization 60/min throttle bucket and writes the AD-8 log line with `channel=mcp`. It is `optionalOnSelfHosted`, so older self-hosted instances still connect through the relay, and relayed calls run on the instance.

## Boundaries & Constraints

**Always:**
- `execute` calls `checkAuth(inputData, context)` first, then reads `JSON.parse(requestContext.get('organization')).id`; no id (or unparsable) → throws, no DB call, no fallback (`getAuth()` is only reached through `checkAuth`).
- Markdown only from `BrandContextService.build`; the tool has no `outputSchema`, so the MCP text content is the exact `build` string (Mastra `MCPServer` passes strings through unchanged).
- Throttle: one bucket per Organization shared by the endpoint and the tool. `ThrottlerOrgGuard.generateKey` becomes route-independent through an exported `orgThrottleKey(tracker, name)`; an exported `ORG_THROTTLE = { limit: 60, ttl: 60000 }` is used by the endpoint's `@Throttle` and by the tool (`ThrottlerStorage.increment(orgThrottleKey('org_' + id, 'default'), ttl, limit, ttl, 'default')`). Blocked → error, the build never runs.
- Log `Brand context export org=<id> channel=mcp status=<200|401|429|500> bytes=<n>`, never content.
- A soft-deleted Organization (an OAuth token can still point to one) is refused like the endpoint's 401, no content.
- Annotations: read-only, not destructive, idempotent, closed world. Not `destructive`, not `mcpOnly`.
- Two-Organization isolation test through the real fixture.

**Never:**
- No Organization argument; no tool-name branches in generic files (`load.tools.service.ts`, `start.mcp.ts`, `mcp.relay.service.ts` stay unchanged).
- No change to `render`/`build` output, the endpoint's response, or the Agent brand block.
- Never log brand content or the credential.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| API key / OAuth call | authInfo = Org A, A has a brand | text content = `build(A)`; equals the endpoint body for A except the `Generated` line; log status=200 bytes=utf8 length | — |
| Empty Brand Hub | A has nothing | the empty export `build` returns (same as endpoint) | — |
| Two Organizations | client for A | never contains B's text | — |
| No Organization | no authInfo, no ALS auth | error result, no DB call, no log content | throw |
| Deleted Organization | authInfo.deletedAt set | error "Organization not found", log status=401 bytes=0 | throw |
| 61st call in 60 s | 60 prior calls of A (tool and/or endpoint) | error "Too many requests…", log status=429 bytes=0; B unaffected | throw |
| Build fails | repository throws | log status=500 bytes=0, error result | rethrow |
| Older self-hosted instance | instance `listTools` lacks `brandContextTool` | `McpRelayService.connect` succeeds | — |
| Relayed call (`psh_`) | relay instance in ALS | `callTool(instance, 'brandContextTool', {})`; returns the instance's text; local build never called | relay errors as today |

</intent-contract>

## Code Map

- `libraries/nestjs-libraries/src/chat/tools/post.analytics.tool.ts` -- pattern: `@Injectable`, `name`, `optionalOnSelfHosted = true`, `run()` → `createTool({ id, mcp.annotations, description, inputSchema, execute })`, `checkAuth` then `JSON.parse(requestContext.get('organization')).id`.
- `libraries/nestjs-libraries/src/chat/tools/tool.list.ts` -- register `BrandContextTool` (ChatModule provides `...toolList`; `startMcp` builds every server from `agent.listTools()`, so `/mcp`, `/mcp/:id`, `/sse/:id`, `/mcp-oauth-chatgpt`, `/mcp-oauth-dynamic` (Claude, filtered by `claudeHiddenTools` only), and the self-hosted relay servers all expose it; the in-app Agent too).
- `libraries/nestjs-libraries/src/chat/auth.context.ts` -- `checkAuth` sets `organization` from `context.mcp.extra.authInfo` or `getAuth()`.
- `libraries/nestjs-libraries/src/chat/load.tools.service.ts` -- read-only: `coreToolNames()` excludes `optionalOnSelfHosted`.
- `libraries/nestjs-libraries/src/chat/mcp.relay.service.ts` -- read-only: `connect` (missing core tools → 400), `tools(source)` relays `execute` via `callTool` when `getRelay()` is set; no-outputSchema tools return the trimmed text.
- `libraries/nestjs-libraries/src/throttler/throttler.provider.ts` -- `ThrottlerOrgGuard` (tracker `org_<id>`); add `ORG_THROTTLE`, `orgThrottleKey`, `generateKey` override. Default key is `sha256(Class-handler-name-tracker)` (`@nestjs/throttler` 6.5 `throttler.guard.js`); `ThrottlerStorage` is global via `ThrottlerModule.forRoot` (Redis) in backend `app.module.ts`.
- `apps/backend/src/public-api/routes/v1/public.context.controller.ts` -- `@Throttle({ default: ORG_THROTTLE })`; its `log()` line is the AD-8 format to copy.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts` -- `build(orgId)`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/public.context.spec.ts` -- `FakeResponse`, guard/throttle test setup, endpoint call chain to reuse.
- `libraries/nestjs-libraries/src/chat/load.tools.service.spec.ts` -- `instancesFor` builds every tool with stub args (new tool must construct with stubs).

## Tasks & Acceptance

**Execution:**
- `libraries/nestjs-libraries/src/throttler/throttler.provider.ts` -- `ORG_THROTTLE`, `orgThrottleKey`, `ThrottlerOrgGuard.generateKey` -- one shared bucket per Organization.
- `apps/backend/src/public-api/routes/v1/public.context.controller.ts` -- use `ORG_THROTTLE` (same values).
- `libraries/nestjs-libraries/src/chat/tools/brand.context.tool.ts` (new) -- the tool (injects `BrandContextService`, `@InjectThrottlerStorage() ThrottlerStorage`), private `log(orgId, status, bytes)` like the controller.
- `libraries/nestjs-libraries/src/chat/tools/tool.list.ts` -- register.
- `libraries/nestjs-libraries/src/chat/brand.context.tool.spec.ts` (new) -- every matrix row: real two-Org fixture; execute through a real `MCPServer` call path where practical (or `tool.execute` with `mcp.extra.authInfo`); equality with the endpoint body (`PublicContextController.exportContext` + `FakeResponse`) minus the `Generated` line; shared bucket with `ThrottlerOrgGuard` on one `ThrottlerStorageService`; log spy (no content); relay `connect` with an instance lacking the tool (spy `withClient`, mock `isSafePublicHttpsUrl`); relayed `execute` under `runWithContext({ relay })` calls `callTool` and not `build`; tool flags (`optionalOnSelfHosted`, not `destructive`/`mcpOnly`, empty input schema, not in `coreToolNames()`).

**Acceptance Criteria:**
- Given an MCP client authenticated for A, when it calls `brandContextTool`, then it gets A's export as text, equal to the endpoint's body except the timestamp line, and never B's.
- Given 60 brand-context calls of A in a minute across the endpoint and the tool, then the next one is refused with 429 / an error result.
- Given an older self-hosted instance without the tool, when it connects through the relay, then the connection succeeds; a relayed call returns the instance's own brand.
- vitest all green (22 files / 477 tests before + new); backend `tsc` no new errors.

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 21 findings — high 0, medium 1, low 13, false 6, maybe-false 1
- findings:
  - `[medium]` `[patch]` (blind) in-app Agent calls are logged `channel=mcp` and spend the shared budget — log now says `channel=agent` when `requestContext ui === 'true'` (app chat), `mcp` otherwise; test added. Budget sharing stays: the AC puts every call through the same throttle, and `mcpOnly` must stay false (AC).
  - `[low]` `[reject]` (blind) the Agent already has the brand in its prompt, so the tool is redundant there — the AC requires "not `mcpOnly`"; a call only happens when the model chooses it.
  - `[low]` `[reject]` (blind) `ThrottlerOrgGuard` now shares one bucket across every route it guards — frozen shared-bucket decision; it guards only the export route; the guard comment already says every key and token of one Organization shares it.
  - `[low]` `[reject]` (blind) `ORG_THROTTLE` name is generic — the name is fixed by the intent contract.
  - `[low]` `[reject]` (blind) the tool calls the throttler storage directly, key/ttl/limit could drift — both use `orgThrottleKey` and `ORG_THROTTLE`; the shared-bucket test drives the real guard with the route metadata and fails on drift.
  - `[low]` `[reject]` (blind) 429 message lacks the remaining seconds — the window is 60 s; MCP has no Retry-After channel; cosmetic.
  - `[low]` `[reject]` (blind) plain `Error`s with no code — same as every other tool and `mcp.relay.service.ts`; MCP returns `isError` text.
  - `[low]` `[reject]` (blind) no test of calling the tool on an older instance that lacks it — pre-existing relay behaviour (`Unknown tool:` → update message) in `callTool`, unchanged by this story.
  - `[false]` `[reject]` (blind) the constant/key assertions prove nothing — they are not the evidence; the shared-bucket test runs `ThrottlerOrgGuard.canActivate` (real `getTracker`) and the tool on one storage, so the `org_` tracker equality is proven.
  - `[low]` `[patch]` (blind) deleted-Organization calls counting against the budget untested — test added (60 refusals then 429).
  - `[false]` `[reject]` (blind) a deleted Organization passes when `authInfo` lacks `deletedAt` — every real auth object is a full Organization row (`getOrgByApiKey` filters deleted ones; `findByAccessToken` returns the row with `deletedAt`; the copilot controller passes the session org); only test doubles carry `{ id }`.
  - `[false]` `[reject]` (edge) unrelated routes share the bucket — same refutation as the blind row: no other route uses the guard.
  - `[low]` `[reject]` (edge) counters reset once at deploy — accepted in Design Notes; old Redis keys expire within 60 s.
  - `[low]` `[patch]` (edge) chat calls logged `channel=mcp` — same fix as the blind row.
  - `[false]` `[reject]` (edge) deleted check relies on serialized `deletedAt` — same refutation as the blind row.
  - `[low]` `[patch]` (edge, claim) chat traffic counted as MCP — same fix as the blind row.
  - `[low]` `[patch]` (verification-gap) throttle-before-deleted order not pinned — same test as the blind row.
  - `[low]` `[patch]` (verification-gap) a rejected `increment` (Redis down) leaves no log line — increment failures now log status 500 and rethrow; test added.
  - `[false]` `[reject]` (verification-gap) in-app Agent channel — same as the patched row; budget sharing per AC.
  - `[maybe-false]` `[reject]` (intent) auth, server exposure, relay and output equality are tested below the MCP wire (`start.mcp.ts`) — the servers are all built from `agent.listTools()` (read), Mastra passes string results through unchanged (read); the post-build curl e2e on `/mcp` settles it; if only a test-surface gap, it is low.
  - `[false]` `[reject]` (intent) the PR server list is missing — there is no PR in this run; the list is in the Code Map and goes into the commit message and report.

## Design Notes

Frozen decisions:
- **Shared bucket, not just the same rate:** "the same `org_<id>` throttle" read as the same budget, which is the conservative reading (it bounds export load per Organization whatever the channel). The default key includes the controller/handler names, so `ThrottlerOrgGuard` keys by tracker only; it guards just the export route today, and its doc comment already says every key and token of one Organization shares it. Keys change once at deploy (counters restart), harmless.
- **Plain text, no `outputSchema`:** the only way the MCP text equals the endpoint body byte for byte. Through the relay the cloud returns the instance text trimmed (existing relay behaviour for schema-less tools), so the final newline can be lost there; accepted.
- **Errors as thrown `Error`s** (MCP `isError` result), like `mcp.relay.service.ts`; messages: `No organization is connected to this MCP session`, `Organization not found`, `Too many requests, try again in a minute`.
- **Deleted Organization → refused**, mirroring the endpoint.

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all pass.
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: same error count as HEAD.

**Manual checks (if no CLI):**
- curl `tools/list` and `tools/call brandContextTool` on a 3100 backend `/mcp` with an API key (if one can be created for a throwaway user).

## Auto Run Result

Status: done

- **Summary:** New no-argument MCP tool `brandContextTool` returns `BrandContextService.build(orgId)` as plain Markdown text for the Organization of the MCP credential (`checkAuth` → `requestContext.organization`, fail closed without one). It shares one 60/min bucket per Organization with `GET /public/v1/context/export` (`ThrottlerOrgGuard.generateKey` → `orgThrottleKey`, `ORG_THROTTLE`), refuses a soft-deleted Organization, and writes the AD-8 line `Brand context export org=… channel=mcp|agent status=… bytes=…` (`agent` when the in-app chat calls it). `optionalOnSelfHosted`, so older self-hosted instances still connect through the relay, where the call runs on the instance. Exposed on `/mcp`, `/mcp/:id`, `/sse/:id`, `/mcp-oauth-chatgpt`, `/mcp-oauth-dynamic` (Claude directory), the self-hosted relay servers, and the in-app Agent.
- **Files:**
  - `libraries/nestjs-libraries/src/chat/tools/brand.context.tool.ts` -- the tool (new).
  - `libraries/nestjs-libraries/src/chat/tools/tool.list.ts` -- registers it.
  - `libraries/nestjs-libraries/src/throttler/throttler.provider.ts` -- `ORG_THROTTLE`, `orgThrottleKey`, route-independent `ThrottlerOrgGuard.generateKey`.
  - `apps/backend/src/public-api/routes/v1/public.context.controller.ts` -- `@Throttle({ default: ORG_THROTTLE })` (same values).
  - `libraries/nestjs-libraries/src/chat/brand.context.tool.spec.ts` -- 20 tests, two-Organization fixture (new).
- **Review:** 21 findings; patched: 1 medium (Agent-chat calls logged as `mcp` → `channel=agent`), lows: increment failure now logs 500, deleted-Organization budget test. Deferred: none. Rejected: see triage log (frozen shared bucket, `ORG_THROTTLE` name fixed by the contract, plain `Error`s like the other tools, older-instance call path pre-existing, `deletedAt` always present on real auth rows, PR list goes into the commit/report).
- **Follow-up review recommended:** false (patched: high 0, medium 1, low 2).
- **Verification:** vitest 23 files / 497 tests pass; backend `tsc` 7 errors, all pre-existing in untouched files (same as HEAD).
- **Residual risks:** throttle counters of the export route restart once at deploy (key format change); through the relay the final newline is trimmed; any future route that uses `ThrottlerOrgGuard` shares the per-Organization budget.
- **Post-build (code-review, pattern check, e2e):**
  - code-review: the in-app Agent could spend the shared budget re-fetching a brand it already has in its prompt → the tool description now tells a model that already has a `<brand_context>` block not to call it (no change to `load.tools.service.ts`); `orgTracker(id)` is now the one source of the `org_<id>` tracker for the guard and the tool. Rejected: route-scoped key (frozen shared bucket); data-exposure sign-off (the MCP tool is the approved FR-26 scope of the PRD/epics).
  - Pattern check: no blocking mismatches; the defensive JSON parse stays (fail-closed requirement).
  - e2e on a 3100 backend with a throwaway user's own API key: `/mcp/:key` `tools/list` lists `brandContextTool`; `tools/call` returns the export as text, equal to `GET /public/v1/context/export` except the `Generated` line (118 bytes each); `/mcp` with `Bearer <key>` works; a bad key gets 401; after 60 tool calls the endpoint answers 429 and the tool returns the "Too many requests" error (shared bucket); log lines `channel=mcp status=200|429` and `channel=endpoint status=200`. The throwaway user and Organization were deleted afterwards.
