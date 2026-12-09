# Epic 6 Context: Brand-aware Agent and MCP

<!-- Generated from planning artifacts. Regenerate with compile-epic-context if planning docs change. -->

## Goal

Make the Organization's brand reach the AI surfaces safely. The in-app Postiz Agent (Mastra, through CopilotKit) gets the active Organization's Context Export in its system prompt on every run, so drafts follow the brand's voice, positioning and products without pasting them in. MCP clients get a no-argument tool that returns the same Markdown file. Brand text can be written by delegated Brand Editors and then runs inside ADMIN Agent sessions, which is a trust boundary. So before any brand text is injected, every destructive Agent tool must need the human's explicit approval in the chat.

## Stories

- Story 6.1: Approve destructive Agent actions in the chat
- Story 6.2: The Agent writes in the Organization's voice
- Story 6.3: Fetch the brand context through MCP

## Requirements & Constraints

- **Agent injection:** every Agent run adds the active Organization's export inside a clearly delimited block. The block says it is reference data about the brand and does not override the Agent's tool and safety rules. An empty Brand Hub adds no block, and the Agent behaves as it does today. After an Organization switch, a new run uses only the new Organization's export.
- **Oversized export:** if the export is over the Agent's budget, it is truncated at a section boundary and followed by a fixed truncation marker, so the run does not fail. The budget number is still an open question; the 60,000-character export cap (about 15,000 tokens) is the upper bound.
- **Version logging:** each run logs which brand version it injected (the `*UpdatedAt` of each part, plus the active Product ids with their `updatedAt`, or a SHA-256 of the export). It never logs the content.
- **Destructive tools:** any Agent tool that deletes or changes existing data needs explicit human confirmation in the chat. No text in the conversation or the system prompt, including brand text, can give that confirmation. Direct MCP tool calls keep working without approval, as they do today.
- **MCP tool:** it takes no Organization argument and accepts the same credentials as the Export Endpoint (API key or an authorized OAuth `pos_` token). Its output matches the endpoint's byte for byte, apart from the timestamp line.
- **Self-hosted:** the MCP tool is optional on self-hosted instances. An older instance without it must still connect through the relay, and through the relay the tool returns that instance's own brand, never the cloud Organization's.
- **Stale tab:** Agent requests carry the id of the Organization the page loaded. A missing or different id returns 409, and the chat shows "Your active organization changed. Reload to continue."
- **Tenant isolation (critical):** Organization A never receives B's data, through the Agent prompt or the MCP tool. Tests use two Organizations, including two API keys calling `ask_postiz` at the same time. No cache key spans Organizations.
- **Observability:** each MCP Brand Context call logs the Organization id, the channel `mcp`, the status and the byte size, never the content.
- **Backward compatibility:** the MCP tools and public API routes already shipped must keep working.

## Technical Decisions

- **Code location:** everything lives in `libraries/nestjs-libraries/src/chat/`: `load.tools.service.ts`, `agent.tool.interface.ts` and the new `tools/brand.context.tool.ts`.
- **One renderer:** brand Markdown comes only from `BrandContextService.build(orgId)`, which is `render(loadSnapshot(orgId))`. The Agent and the MCP tool never format brand text themselves. The size measure is the shared helper: code points of the body, without the title and `Generated` lines.
- **Organization resolution:** the Organization comes only from `requestContext.get('organization')` (Agent and MCP) or `getAuth()`. It never comes from tool arguments.
- **Destructive flag:**
  - `AgentToolInterface` gains `destructive?: boolean`.
  - `deletePostTool`, `postAttachmentsTool`, `postSettingsTool`, `integrationSchedulePostTool` and `triggerTool` set it. So must every future tool that deletes or changes data.
  - The loader maps it generically to Mastra `requireApproval` as the per-call function `(_, ctx) => ctx?.requestContext?.ui === 'true'`. It is per call because the tool instances are shared with MCP. No tool name is hard-coded in the loader.
- **Bridge upgrade first:** upgrade `@ag-ui/mastra` from 1.1.4 to ≥ 1.1.6 (compatible with `@copilotkit/runtime` 1.72.0 and `@mastra/core` 1.67.0). Version 1.1.4 ignores Mastra's approval event, so runs would stop silently. Until this ships, no tool sets `destructive` and no brand block is injected.
- **Injection point:** the injection goes in the `instructions` callback in `load.tools.service.ts`. One Organization resolver serves both `model()` and the brand block: `requestContext` first, then `getAuth()`, and otherwise no block. Nothing is memoized on the singleton agent. The block is wrapped in `<brand_context>`…`</brand_context>`.
- **Thread isolation:** thread reads check `thread.resourceId === activeOrg.id`, so a run after a switch never reuses A's thread or working memory.
- **Stale guard:**
  - `LoadedOrgGuard` (`@RequireLoadedOrg()`) guards `POST /copilot/agent`.
  - `<CopilotKit headers>` sends the `x-loaded-org` value frozen at bootstrap.
  - `x-loaded-org` must be allowed in `copilotCors()`.
  - The header is a precondition only. It never selects the Organization.
  - One 409 handler covers the Agent chat; screens do not handle 409 one by one.
- **MCP tool:**
  - It implements `AgentToolInterface` with `optionalOnSelfHosted = true` (as `post.analytics.tool.ts` does), is not `mcpOnly`, and takes no arguments.
  - It calls `checkAuth` first, reads `JSON.parse(requestContext.get('organization')).id`, and fails closed when there is no id, with no fallback.
  - It uses the same `org_<id>` throttle (60/min) as the Export Endpoint.
  - `LoadToolsService.coreToolNames()` feeds `McpRelayService`, which refuses self-hosted instances that lack a core tool. That is why the flag is required.
- **Tests:** tests use the Vitest harness (root pnpm script, real Postgres via `DATABASE_URL`). The truncation marker text is fixed and asserted in a test.

## UX & Interaction Patterns

- The Agent chat shows an approval prompt that names the action, with Approve and Decline.
- Approve runs the tool. Decline cancels it, and the Agent says so.
- No Doop frame exists for this prompt, so it follows the existing chat components: Tailwind tokens, never `--color-custom*`, and no components installed from npm.
- All strings go through `useT`, with entries in en and pt.

## Cross-Story Dependencies

- **Epic 2 must be done first.** It provides `BrandContextService.build`, `BrandSnapshot`, the empty-Brand-Hub helper, the Export Endpoint, the `org_<id>` throttler, the AD-8 log line, the `x-loaded-org` frontend bootstrap and `LoadedOrgGuard`.
- **Epics 3 and 4** extend the export content that gets injected. Epic 5 adds delegated editors, which is the trust boundary that makes 6.1 necessary.
- **6.1 must land before 6.2:** the bridge upgrade and the approval UI come before any brand injection.
- **6.3** depends only on Epic 2's `build` and throttler. It does not depend on 6.1 or 6.2.
- **The PR for 6.3** must list which MCP servers expose the tool: `/mcp`, `/mcp/:id`, `/sse/:id`, and the OAuth directory servers.
