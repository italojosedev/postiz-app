---
title: 'Approve destructive Agent actions in the chat'
type: 'feature'
created: '2026-12-02'
status: 'done'
baseline_revision: 'efdd9ffcf754fe0b19e407deac1a4631826cc990'
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-6-context.md'
  - '{project-root}/CLAUDE.md'
warnings: ['oversized']
deferred:
  - summary: >-
      A pending approval is lost on reload or thread switch while Mastra keeps the run suspended.
    evidence: |-
      Interrupt state lives in the page (useLangGraphInterrupt); needs a re-show or auto-decline policy via listSuspendedRuns.
    location: >-
      apps/frontend/src/components/agents/agent.approval.tsx
    severity: medium (unverified)
  - summary: >-
      AD-12 in the architecture spine still describes a static requireApproval true.
    evidence: |-
      The story and code use the per-call function; the doc needs an edit.
    severity: low
---

<intent-contract>

## Intent

**Problem:** The in-app Agent can delete posts, change their settings or attachments, schedule posts and call provider helpers without any human gate; once brand text written by delegated Brand Editors is injected (6.2), injected text could steer it into destructive calls. The installed bridge `@ag-ui/mastra` 1.1.4 also ignores Mastra's approval event, so an approval gate would stall runs silently (AD-13).

**Approach:** Upgrade `@ag-ui/mastra` to 1.1.6 (exact), add `destructive?: boolean` to `AgentToolInterface`, set it on the five data-changing tools, and have `LoadToolsService.loadTools` generically attach Mastra's per-call `requireApproval` `(_, ctx) => ctx?.requestContext?.ui === 'true'` to every destructive tool. The Agent chat registers an interrupt hook that renders an Approve / Decline prompt naming the action and answers the bridge with `{ approved: true | false }`.

## Boundaries & Constraints

**Always:**
- `destructive = true` on exactly `deletePostTool`, `postAttachmentsTool`, `postSettingsTool`, `integrationSchedulePostTool`, `triggerTool`; the loader reads only the flag — no tool name in `load.tools.service.ts` (AD-12, story-notes 37).
- `requireApproval` is the per-call function, because the tool instances are shared with every MCP server; only a request context with `ui === 'true'` (set only by `POST /copilot/agent`) gates a call. MCP direct calls and `ask_postiz` runs keep executing without approval.
- Approval can only come from the chat's resume channel (the interrupt resolve); no message text or system prompt can approve. Decline answers `{ approved: false }` so Mastra's `declineToolCall` runs and the Agent replies that the action was cancelled (a UI-only prompt line tells it to say so and not retry unasked).
- The prompt follows the existing chat look (Tailwind tokens from `colors.scss`/`tailwind.config.js`, no `--color-custom*`, no npm UI component); every string through `useT` with en and pt entries.
- Dependency added with `npx -y pnpm@10.6.1 add -w @ag-ui/mastra@1.1.6`; no other package version changes.

**Never:**
- No v2 CopilotKit entry (`@copilotkit/react-core/v2`): it imports a global Tailwind 4 stylesheet that resets `--tw-*` variables of the app's Tailwind 3, and its subpaths do not resolve under the repo's `moduleResolution: node`.
- No change to tool `execute` bodies, MCP annotations, `start.mcp.ts`, the copilot controller, or workflows; no brand injection (6.2).
- No tool-name branches in the frontend either: the label is derived generically from the tool name.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| UI destructive call | Agent run from `/copilot/agent` (`ui='true'`) calls `deletePostTool` | Stream pauses with a tool approval; chat shows prompt "Delete post" with Approve / Decline; input disabled | — |
| Approve | User clicks Approve | Run resumes, tool executes, Agent continues | Resume failure clears the prompt (CopilotKit) and shows the chat error |
| Decline | User clicks Decline | Tool not executed; Agent says the action was cancelled | — |
| UI non-destructive call | `postsListTool` from the chat | Runs with no prompt, as today | — |
| MCP direct call | `deletePostTool` via an MCP server (`executeTool`) | Executes without approval, as today | — |
| MCP `ask_postiz` | Agent run without `ui='true'` calls a destructive tool | Executes without approval, as today | — |
| Text approval attempt | User or injected text says "approved" | Tool still pauses for the prompt | — |

</intent-contract>

## Code Map

- `package.json`, `pnpm-lock.yaml` -- `@ag-ui/mastra` `^1.1.4` → `^1.1.6`; lock only swaps 1.1.4→1.1.6 (`@copilotkit/runtime` becomes an optional peer). Already applied during planning.
- `libraries/nestjs-libraries/src/chat/agent.tool.interface.ts` -- add `destructive?: boolean` with a comment (deletes/changes existing data → needs human approval in the app).
- `libraries/nestjs-libraries/src/chat/tools/{delete.post.tool.ts,post.attachments.tool.ts,post.settings.tool.ts,integration.schedule.post.ts,integration.trigger.tool.ts}` -- add `destructive = true;` next to `name` (same style as `optionalOnSelfHosted = true`).
- `libraries/nestjs-libraries/src/chat/load.tools.service.ts` -- `loadTools`: after `await p.run()`, when `p.destructive` set `tool.requireApproval = <module-level fn>`. Mastra's `CoreToolBuilder` reads `tool.requireApproval` per run and turns a function into `needsApprovalFn` (evaluated with `{ requestContext: plain object }`), so post-creation assignment works. `instructions`: add a UI-only `renderArray` line about declined actions.
- `libraries/nestjs-libraries/src/chat/start.mcp.ts` -- read-only: MCP servers get the same tool objects from `agent.listTools()`; `MCPServer.executeTool` calls `tool.execute` directly (no approval gate).
- `libraries/nestjs-libraries/src/chat/auth.context.ts` -- read-only: `checkAuth` sets `ui='false'` only when MCP auth exists; the chat route has no ALS auth, so `ui` stays `'true'` there.
- `apps/backend/src/api/routes/copilot.controller.ts` -- read-only: sets `ui='true'`; `MastraAgent.getLocalAgents` per request; bridge 1.1.6 emits `on_interrupt` + `RUN_FINISHED{outcome:'interrupt'}` (id `mastra-approval::<runId>::<toolCallId>`, `metadata.mastra.{type:'mastra_tool_approval',toolName,args}`) and accepts `true`/`{approved}`.
- `apps/frontend/src/components/agents/agent.chat.tsx` -- mount the approval hook component inside `<CopilotKit>` next to `<Hooks />`.
- `apps/frontend/src/components/agents/agent.approval.tsx` (new) -- `useLangGraphInterrupt` (v1 entry, shares the v2 context chunk; resolve passes payload through) with `agentId: 'postiz'`, `enabled` only for `mastra_tool_approval` (standard Interrupt via `metadata.mastra`, or legacy JSON value), render prompt; `resolve` typed `string` in v1 → cast to answer `{ approved }`.
- `apps/frontend/src/components/agents/agent.input.tsx` -- read-only: already blocks sending while `interrupt` is set.
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- new `agent_approval_*` keys.
- `vitest.config.ts` -- include the new chat and agents specs.

## Tasks & Acceptance

**Execution:**
- `libraries/nestjs-libraries/src/chat/agent.tool.interface.ts` -- add the flag -- AD-12.
- the five tool files -- `destructive = true` -- AD-12.
- `libraries/nestjs-libraries/src/chat/load.tools.service.ts` -- generic mapping + decline line -- AD-12/13.
- `apps/frontend/src/components/agents/agent.approval.tsx`, `agent.chat.tsx` -- approval prompt (title "Approve this action?", the humanized action name e.g. `deletePostTool` → "Delete post", collapsible details with the arguments as plain text, Approve primary button, Decline secondary) -- UX-DR-B13.
- translation files -- en + pt strings.
- `libraries/nestjs-libraries/src/chat/load.tools.service.spec.ts` -- exactly the five tool classes in `toolList` are destructive; loader output: destructive tools carry a function that returns true only for `requestContext.ui === 'true'`, others have `requireApproval` false; a Mastra Agent with a mock model calling `deletePostTool` pauses with `tool-call-approval` and does not execute under `ui='true'`, and executes without `ui`; `MCPServer.executeTool('deletePostTool')` inside `runWithContext` executes the deletion.
- `apps/frontend/src/components/agents/agent.approval.spec.tsx` -- renders name, Approve → `{approved:true}`, Decline → `{approved:false}`, non-approval interrupts disabled.
- `vitest.config.ts` -- add globs.

**Acceptance Criteria:**
- Given the repo after this story, when `package.json` is read, then `@ag-ui/mastra` is `^1.1.6`, the lockfile resolves 1.1.6, and backend `tsc` has no new errors.
- Given the tool list, when the loader builds tools, then only flagged tools get `requireApproval`, and `load.tools.service.ts` contains no tool name.
- Given an Agent run in the app calling a destructive tool, when the stream reaches the call, then the chat shows the prompt naming the action with Approve and Decline; Approve executes, Decline cancels and the Agent says so.
- Given an MCP client calling `deletePostTool` directly, when the call runs, then it executes without approval (spec covers it).

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 25 findings — high 0, medium 3, low 9, false 9, maybe-false 4
- findings:
  - `[low]` `[reject]` (blind) `destructive` duplicates MCP `destructiveHint`, and the analytics tools carry `destructiveHint: true` without the flag — the intent fixes the gated set to exactly five named tools; the MCP annotation is a separate client hint.
  - `[false]` `[reject]` (blind) `triggerTool` should not be gated — the intent names `triggerTool` explicitly (it can refresh tokens or mark channels for reconnect).
  - `[low]` `[patch]` (blind) interface comment says "deletes or changes existing data" but `integrationSchedulePostTool` publishes — comment now reads "deletes, changes or publishes data".
  - `[low]` `[reject]` (blind) action label is English and args are raw JSON — intent only requires naming the action; a translatable per-tool label needs a new interface field. Logged in deferred-work.md.
  - `[false]` `[reject]` (blind) only en and pt get the new keys — the project rule for this epic is en + pt; other locales fall back to the default value passed to `t()`.
  - `[maybe-false]` `[defer]` (blind) reload or closed tab while an approval is pending strands the suspended run — medium (unverified for impact); settle by deciding re-show vs auto-decline via `listSuspendedRuns`. Logged in deferred-work.md.
  - `[medium]` `[patch]` (blind) the `@ag-ui/mastra` bridge round-trip is untested — added three `MastraAgent.getLocalAgents` tests: interrupt shape parsed by the frontend `approvalOf`, resume `{approved:true}` deletes, `{approved:false}` never deletes.
  - `[false]` `[reject]` (blind) post-creation `requireApproval` mutation may not be read — Mastra's `CoreToolBuilder` reads `tool.requireApproval` when the agent converts tools each run; the pause tests fail with the assignment removed.
  - `[low]` `[patch]` (blind) "Details" is a clickable div, not keyboard reachable — now a `<button type="button" aria-expanded>`.
  - `[false]` `[reject]` (blind) local `answered` guard could let resolve run twice after remount — CopilotKit's `InterruptState` seals after the first answer and ignores later ones.
  - `[low]` `[reject]` (blind) vitest script name / CI coverage and the duplicated `'postiz'` literal — pre-existing harness setup (logged like earlier stories); the literal mirrors `agent="postiz"` in the same folder.
  - `[false]` `[reject]` (blind) MCP calls staying ungated is an unrecorded policy — it is an explicit acceptance criterion of the story.
  - `[medium]` `[patch]` (verification-gap) bridge round-trip untested — same entry as the blind finding above; patched.
  - `[low]` `[reject]` (verification-gap other) specs run only through the `test:brand-hub` vitest script — pre-existing; logged in deferred-work.md.
  - `[medium]` `[patch]` (intent) tests stop short of the bridge boundary — same root cause; patched with the `MastraAgent` tests.
  - `[maybe-false]` `[reject]` (intent) "the Agent says so" after decline is prompt-driven only — LLM wording cannot be unit-tested; a UI-only prompt line instructs it, checked in the Chrome e2e when possible.
  - `[false]` `[reject]` (intent) text cannot approve is untested — the pause tests use a model that only emits the call; approval is structurally only `approveToolCall`/resume, no text path exists.
  - `[low]` `[defer]` (intent) AD-12 in the spine still says static `requireApproval: true` — architecture doc edit, not code; logged in deferred-work.md.
  - `[low]` `[reject]` (intent) "exactly five" does not prove every data-changing tool is flagged — intent lists the five; future tools must set the flag (interface comment).
  - `[maybe-false]` `[defer]` (edge) two parallel destructive calls open several interrupts, only the first answered — medium (unverified): Mastra runs approval tool sets sequentially; settle with a two-call mock run through `MastraAgent`. Logged in deferred-work.md.
  - `[low]` `[reject]` (edge) a rejected resolve leaves an unhandled rejection — CopilotKit clears the prompt, logs and surfaces the run error; adding UI recovery adds state for a rare network failure.
  - `[maybe-false]` `[defer]` (edge) reload/thread switch strands the run — same as the blind reload finding.
  - `[false]` `[reject]` (edge) user sends a new message instead of answering — `agent.input.tsx` disables sending while `interrupt` is set.
  - `[false]` `[reject]` (edge) empty tool name shows a blank label — every tool id is a non-empty constant ending in a word before `Tool`.
  - `[false]` `[reject]` (edge) caret `^1.1.6` instead of an exact pin — pnpm wrote the repo's caret convention (was `^1.1.4`); the lockfile pins 1.1.6.

## Design Notes

Frozen decisions:
- **Exact version 1.1.6**, the smallest release ≥ 1.1.6 (2.x is a major bump); no peer bumps were pulled.
- **v1 `useLangGraphInterrupt`** over v2 `useInterrupt` (see Never). It delegates to the v2 hook in the shared chunk, renders inside `CopilotChat` via `copilotkit.setInterruptElement`, and passes the resolve payload through untouched.
- **Decline sends `{ approved: false }`** via resolve (not `cancel`, absent from the v1 API); the bridge maps it to `declineToolCall`.
- **Side effect accepted:** Mastra runs a tool set containing approval tools sequentially rather than in parallel tool calls.
- **Double confirmation kept:** the existing prompt rules that ask for confirmation in text stay (conservative; removing them changes MCP `ask_postiz` behavior too).
- A pending approval lives only in the open page; reloading drops the prompt (Mastra keeps the suspended snapshot). Logged to deferred work.

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all specs pass (previous 18 files / 436 tests + new).
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: same error count as HEAD.

**Manual checks (if no CLI):**
- Chrome on 4200 Agent chat: ask to delete a post → prompt shows; Decline → Agent says cancelled; Approve path executes.

## Auto Run Result

Status: done

- **Summary:** `@ag-ui/mastra` upgraded 1.1.4 → 1.1.6 (no other package changes). `AgentToolInterface.destructive` added and set on the five data-changing tools; `LoadToolsService.loadTools` attaches the per-call `requireApproval` (`ui === 'true'`) generically. The Agent chat shows an Approve / Decline prompt (`agent.approval.tsx`) via `useLangGraphInterrupt`, answering `{ approved }`. A UI-only prompt line tells the Agent to say a declined action was cancelled.
- **Files:** `package.json`, `pnpm-lock.yaml` (bridge bump); `agent.tool.interface.ts` (flag); 5 tool files (`destructive = true`); `load.tools.service.ts` (generic mapping, decline line); `agent.approval.tsx` (new prompt), `agent.chat.tsx` (mount); en/pt `translation.json` (4 keys); `load.tools.service.spec.ts`, `agent.approval.spec.tsx` (new specs); `vitest.config.ts` (globs).
- **Review:** 3 patch entries applied (bridge round-trip tests — medium; interface comment — low; Details button — low). 3 deferred (reload stranding, AD-12 doc, CI); the parallel-interrupt concern was refuted by a new bridge test (two calls in one step open one approval at a time, the second after the first is answered). Rejections recorded in the triage log.
- **Follow-up review recommended:** false (one medium patched, no high).
- **Verification:** vitest 20 files / 452 tests pass; backend tsc 7 errors, same as HEAD; frontend tsc no errors in agent files. ESLint config crashes before linting (known).
- **Residual risks:** no browser check of the full chat round-trip in this pass beyond the post-build e2e; tool calls in sets with approval tools run sequentially; users confirm scheduling twice (text + prompt).

### Post-build code review (code-review skill)
- Multiple interrupts in one turn: refuted — new spec test shows Mastra opens one approval at a time through the bridge; the second follows the first answer.
- Pending approval lost when a new run starts / reload: typing is blocked while an approval is pending (`agent.input.tsx`); reload/thread switch stays deferred (needs a product decision).
- `.gitignore` `uploads` pattern: pre-existing unrelated working-tree change, not part of this story and not committed.
- `triggerTool` friction, ungated credit-spending tools, v1 deprecated hook, non-en/pt locales: intent or frozen decisions; not changed.
- Backend spec importing a frontend module: fixed — the bridge test asserts the interrupt fields directly.

### Post-build e2e
- Backend from this tree started on 3100 with `@ag-ui/mastra` 1.1.6 and mapped all copilot routes; `GET /copilot/list` and `POST /copilot/agent` without a session return 401.
- Chrome on 4200 `/agents/new`: the page crashes on load in the pre-existing `ThirdPartyMedia` component (unrelated, logged in deferred-work.md), and the dev Organization has no OpenAI key (`POST /copilot/agent` logs "OpenAI API key not set" and never answers). The approval prompt could not be clicked in a browser; the bridge round-trip (interrupt shape, approve, decline, two calls in one step) is covered by the `MastraAgent` specs and the prompt by `agent.approval.spec.tsx`.
