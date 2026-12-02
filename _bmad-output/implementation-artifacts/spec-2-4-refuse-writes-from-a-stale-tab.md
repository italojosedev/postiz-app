---
title: 'Refuse writes from a stale tab'
type: 'feature'
created: '2026-12-01'
status: 'done'
baseline_revision: '5f25013c543d4523b06cdc19145929ef6fbb84ad'
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '{project-root}/CLAUDE.md'
warnings: [oversized]
deferred:
  - summary: >-
      The frontend wiring of the stale-tab guard (setLoadedOrg in LayoutComponent and the 409 Reload modal in layout.context.tsx) has no automated test.
    evidence: |-
      The repository has no frontend test setup (no *.spec/*.test under apps/frontend); loaded.org.spec.ts covers setLoadedOrg, customFetch and isLoadedOrgMismatch directly but never renders LayoutComponent or LayoutContextInner.
    location: >-
      apps/frontend/src/components/layout/layout.context.tsx
    severity: medium
  - summary: >-
      No test checks that a credentialed cross-origin preflight carrying x-loaded-org is allowed by the backend CORS setup.
    evidence: |-
      customFetch now sends x-loaded-org on every request after /user/self; removing it from allowedHeaders in main.ts would block every cross-origin frontend request and no spec would fail. The repo has no HTTP/e2e harness.
    location: >-
      apps/backend/src/main.ts
    severity: medium
  - summary: >-
      loaded.org.spec.ts, like every Brand Hub spec, runs only through test:brand-hub by hand against a live database; no CI step runs it.
    evidence: |-
      No workflow in .github/workflows runs a test step; same root cause as the 2.1-2.3 entries in deferred-work.md.
    severity: medium
---

<intent-contract>

## Intent

**Problem:** The `showorg` cookie is shared by every tab, so a tab still showing Organization A saves into Organization B once another tab switched to B (FR-B27).

**Approach:** The frontend freezes the `orgId` of the first `/user/self` response and sends it as `x-loaded-org` on every `useFetch` request. A `LoadedOrgGuard` (`@RequireLoadedOrg()`) refuses Brand Hub mutations and `GET /brand-hub/export` with 409 when the header is missing or differs from `req.org.id`, and one handler in the `useFetch` layer shows "Your active organization changed. Reload to continue." with a reload action.

## Boundaries & Constraints

**Always:**
- **Frozen value.** A module-level value in `custom.fetch.func.ts`, set by an exported setter that only accepts the first non-empty id; nothing else writes it. `LayoutComponent` calls the setter from the `onSuccess` of its `/user/self` SWR hook, so a later `mutate('/user/self')` never changes it. `newFetch` adds `x-loaded-org` only when the value is set.
- **CORS.** `x-loaded-org` joins `allowedHeaders` in `apps/backend/src/main.ts` and gets an `allowedHeaders` entry in `copilotCors()` that keeps the headers the runtime accepts today.
- **Guard.** `LoadedOrgGuard` in `apps/backend/src/services/auth/loaded.org.guard.ts` with `RequireLoadedOrg = () => UseGuards(LoadedOrgGuard)` in the same file. Missing header or a value different from `req.org.id` → `HttpException({ message, code: 'loaded_org_mismatch' }, 409)` where `message` is the FR-B27 sentence. A match returns `true` and changes nothing on the request. The header never selects the Organization.
- **Guarded routes.** `PUT /brand-hub/brand-voice`, `PUT /brand-hub/positioning` and `GET /brand-hub/export`. `GET /brand-hub` and `GET /brand-hub/permissions` stay unguarded.
- **One 409 handler.** In `afterRequest` of `layout.context.tsx`: a 409 whose JSON body has `code: 'loaded_org_mismatch'` opens `useDecisionModal` with `onlyApprove`, the translated message and a "Reload" button that calls `window.location.reload()`, and returns `false` so no screen sees the response. Only one modal at a time. Strings via `useT` with en and pt entries.
- **Last-write-wins.** Two editors saving the same document one after the other from matching tabs both succeed; the second text is stored.

**Never:**
- No 409 handling in any screen; no change to other 409 responses (the OAuth authorize 409 keeps its own handling).
- No guard on `POST /copilot/agent` and no `<CopilotKit headers>` change (Story 6.x owns them).
- No Organization selection from `x-loaded-org`; no change to `AuthMiddleware` or the `showorg` cookie.
- No new frontend screen (Stories 2.5 and 2.6).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Stale tab save | session on B, `x-loaded-org: A`, PUT brand-voice | 409 `{ message, code }`; B's row unchanged | Guard |
| Missing header | session on A, no `x-loaded-org`, PUT positioning or GET export | 409, nothing written | Guard |
| Matching header | session on A, `x-loaded-org: A` | Same result as before this story | N/A |
| Unguarded reads | GET `/brand-hub`, `/brand-hub/permissions` without header | 200 as before | N/A |
| Frozen id | setter called with A then B; `mutate('/user/self')` | Header stays `A` | N/A |
| Last-write-wins | editor 1 then editor 2 save Brand Voice | Both 200; stored text and `UpdatedById` are editor 2's | N/A |
| Other 409 | 409 without `code: 'loaded_org_mismatch'` | Passed to the caller unchanged | N/A |

</intent-contract>

## Code Map

- `libraries/helpers/src/utils/custom.fetch.func.ts` -- `newFetch` builds headers at L47-68; add the module-level value, its setter and the header.
- `apps/frontend/src/components/new-layout/layout.component.tsx:64-72` -- the bootstrap `/user/self` SWR hook with `onSuccess` (already calls `setUserTimezone`); call the setter there.
- `apps/frontend/src/components/layout/organization.selector.tsx:44-54` -- switching Organization reloads the page, so the frozen value resets only by reload (read-only evidence).
- `apps/frontend/src/components/layout/layout.context.tsx` -- `afterRequest`; the 402 branch (L114-130) is the pattern: `response.clone().json()` and `decision.open({ onlyApprove, approveLabel })`.
- `apps/backend/src/main.ts:28-37` -- `allowedHeaders`.
- `apps/backend/src/api/routes/copilot.controller.ts:35-42` -- `copilotCors()`; check which headers the CopilotKit runtime allows by default before adding the list.
- `apps/backend/src/services/auth/super.admin.guard.ts` -- guard style (`CanActivate`, `request.org`, `HttpException`).
- `apps/backend/src/api/routes/brand-hub.controller.ts` -- add `@RequireLoadedOrg()` to `getExport`, `saveBrandVoice`, `savePositioning`.
- `apps/backend/src/api/routes/oauth.controller.ts:234-238` -- existing 409 without a `code`, must keep reaching its caller.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/test/two-orgs.fixture.ts` -- fixture; `brand-hub.service.spec.ts` L319-345 shows the try/finally role-change pattern for a second editor.
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- new keys.

## Tasks & Acceptance

**Execution:**
- [x] `libraries/helpers/src/utils/custom.fetch.func.ts` -- add `setLoadedOrg(id)` (first non-empty id wins) and send `x-loaded-org` when set.
- [x] `apps/frontend/src/components/new-layout/layout.component.tsx` -- call `setLoadedOrg(data?.orgId)` in the `/user/self` `onSuccess`.
- [x] `apps/backend/src/main.ts` and `apps/backend/src/api/routes/copilot.controller.ts` -- CORS entries.
- [x] `apps/backend/src/services/auth/loaded.org.guard.ts` -- `LoadedOrgGuard`, `RequireLoadedOrg`, exported message and code constants.
- [x] `apps/backend/src/api/routes/brand-hub.controller.ts` -- decorate the three routes.
- [x] `apps/frontend/src/components/layout/layout.context.tsx` -- the single 409 handler.
- [x] `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- `loaded_org_changed`, `loaded_org_changed_title`, `reload`(if absent).
- [x] `libraries/nestjs-libraries/src/database/prisma/brand-hub/loaded.org.spec.ts` -- every matrix row: guard on fixture Organizations chained to the real controller, guard metadata on exactly the three routes, frozen id and header with a mocked `fetch`, last-write-wins with a temporarily enabled second ADMIN.

**Acceptance Criteria:**
- Given `vitest run --config vitest.config.ts`, when it runs, then every earlier spec and the new one pass.
- Given the backend running, when `PUT /brand-hub/brand-voice` is called with a session but no `x-loaded-org`, then it returns 409 with the FR-B27 message.

## Spec Change Log

## Review Triage Log

### 2026-12-01 — Review pass
- verdicts: 30 findings — high 0, medium 4, low 14, false 10, maybe-false 2
- findings:
  - `[false]` `[reject]` (intent R1) The diff implements the narrow contract reading — descriptive, no defect claimed.
  - `[low]` `[reject]` (intent a) The two-tab scenario is proven only with a simulated request, not the real Nest pipeline and showorg cookie — the AuthMiddleware is untouched and the guard reads only `req.org`; the HTTP surface is covered by the curl end-to-end check of this run.
  - `[low]` `[reject]` (intent b) The freeze is tested by calling the setter directly, not through SWR — grouped with verification-gap 1 (no frontend test setup); deferred there.
  - `[false]` `[reject]` (intent c) The copilotCors entry is inert — the AC requires it to be listed; it is listed, and the global CORS in main.ts is what answers the preflight.
  - `[false]` `[reject]` (intent d) No guard on POST /copilot/agent — epics.md L1110 assigns it to Epic 6; the story's ACs name only the Brand Hub routes.
  - `[low]` `[reject]` (intent e) UX-DR-B12 says toast or banner, the diff uses a one-button modal — the shared Toaster has no action slot, and the existing 402 branch of the same handler uses `decision.open({ onlyApprove })`; the AC's text and reload action are met.
  - `[false]` `[reject]` (intent f) The handler keys on the body code, not the route — only LoadedOrgGuard emits the code, so the sets are identical today, and keying on code keeps the OAuth 409 untouched.
  - `[low]` `[reject]` (intent g) "Stated in the PR" cannot be checked from the diff — the last-write-wins sentence is recorded in the Auto Run Result for the PR description.
  - `[false]` `[reject]` (intent h) Test placement — descriptive; vitest.config.ts only includes brand-hub specs, as in Story 2.3.
  - `[medium]` `[defer]` (verification-gap 1) No test that `/user/self` orgId becomes the header — no frontend test setup exists; deferred.
  - `[medium]` `[defer]` (verification-gap 2) No test of the Reload modal branch — same; deferred.
  - `[medium]` `[defer]` (verification-gap 3) No CORS preflight test — no HTTP harness; deferred, and checked by curl preflight in this run.
  - `[medium]` `[defer]` (verification-gap 4) The spec never runs in CI — pre-existing for every Brand Hub spec; deferred.
  - `[false]` `[reject]` (blind 1) Missing header gets a false "organization changed" — `LayoutComponent` returns null until `/user/self` loads, so no child fetches without the value; `(provider)`/`(extension)` groups never call Brand Hub routes; old bundles have no Brand Hub screen.
  - `[low]` `[patch]` (blind 2) `'*'` in copilotCors would be literal under credentials if the runtime ever honors it — replaced with the explicit main.ts list.
  - `[low]` `[reject]` (blind 3) Header name and code duplicated between frontend and backend — sharing needs a new cross-app constants module; both sides are pinned by tests in loaded.org.spec.ts.
  - `[low]` `[reject]` (blind 4) The layout.context.tsx branch has no test — grouped with verification-gap 2 (deferred).
  - `[low]` `[reject]` (blind 5) A save hangs if the modal is closed — the spec's Design Notes choose a pending promise (same as the 406 branch) so no screen handles 409; the page is stale and only a reload continues.
  - `[false]` `[reject]` (blind 6) A plain `<a href>` download of the export always gets 409 — no such caller exists; story-notes 7 requires the export guard, so Story 2.6 must download through fetch.
  - `[low]` `[reject]` (blind 7) `GET /brand-hub` stays unguarded and a stale tab can load B's text — the story's AC names exactly the mutations and the export; writes from that tab are still refused.
  - `[low]` `[reject]` (blind 8) Tests share the unresettable module value — only one test sets it and the later test is unaffected by the header; adding a reset API adds public surface.
  - `[false]` `[reject]` (blind 9) Spec file location reverses dependencies — same placement as public.context.spec.ts, required by vitest.config.ts.
  - `[low]` `[reject]` (blind 10) Module-level value could leak across server requests — only a client component calls the setter; server-side `fetchBackend` never sets it.
  - `[medium]` `[patch]` (edge 1) `/user/self` already in the SWR cache never fires `onSuccess`, so the header is never set — `setLoadedOrg(user?.orgId)` now runs during `LayoutComponent` render (before children fetch); first id still wins.
  - `[maybe-false]` `[reject]` (edge 2) Missing value shows a misleading modal — same as blind 1; would only be low if true (needs a route that calls Brand Hub outside LayoutComponent, none exists).
  - `[low]` `[reject]` (edge 3) Pending promise after the modal — same as blind 5.
  - `[maybe-false]` `[reject]` (edge 4) `decision.open` might never settle and leave the ref true — `useDecisionModal` resolves on approve and on `onClose`; if true it would be low (one stuck tab already told to reload).
  - `[false]` `[reject]` (edge 5, claim) copilotCors `allowedHeaders` is dead config — true but required by the AC; comment now says so and the list is the safe explicit one.
  - `[low]` `[reject]` (implementer note) Tabs opened before the deploy have no value — they also have no Brand Hub screen (Stories 2.5/2.6), and a reload fixes it.
  - `[false]` `[reject]` (implementer note) The other-409 test only exercised a stand-in afterRequest — fixed before review: `isLoadedOrgMismatch` is now the shared predicate used by layout.context.tsx and tested directly.

## Design Notes

- The `code` field lets the single handler ignore the OAuth 409, which has its own UI; no backend route returned 409 with a body code before.
- Returning `false` from `afterRequest` leaves the caller's promise pending, the same as the 406 branch, which is how "screens never handle 409" holds; the reload clears it.

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all specs pass.
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: only the 7 existing errors.

**Manual checks (if no CLI):**
- curl the guarded routes on a backend on port 3100 with and without `x-loaded-org`.

## Auto Run Result

Status: done

**Summary:** The frontend freezes the `orgId` of the first `/user/self` response (`setLoadedOrg`, first non-empty id wins, called during `LayoutComponent` render) and `customFetch` sends it as `x-loaded-org`. `LoadedOrgGuard` (`@RequireLoadedOrg()`) returns 409 `{ message, code: 'loaded_org_mismatch' }` on `PUT /brand-hub/brand-voice`, `PUT /brand-hub/positioning` and `GET /brand-hub/export` when the header is missing or differs from `req.org.id`; the header never selects the Organization. One branch in `layout.context.tsx` `afterRequest` recognizes that 409 through `isLoadedOrgMismatch` and shows "Your active organization changed. Reload to continue." with a Reload button; other 409s (OAuth) are untouched. Concurrent saves stay last-write-wins with no error — state this in the PR.

**Files changed:**
- `apps/backend/src/services/auth/loaded.org.guard.ts`: new guard, decorator and constants.
- `apps/backend/src/api/routes/brand-hub.controller.ts`: guard on the three routes.
- `apps/backend/src/main.ts`, `apps/backend/src/api/routes/copilot.controller.ts`: `x-loaded-org` in CORS `allowedHeaders` (copilot list mirrors main.ts).
- `libraries/helpers/src/utils/custom.fetch.func.ts`: frozen value, `setLoadedOrg`, header, `isLoadedOrgMismatch`.
- `apps/frontend/src/components/new-layout/layout.component.tsx`: freezes the id from `/user/self`.
- `apps/frontend/src/components/layout/layout.context.tsx`: the single 409 Reload modal.
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json`: three keys.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/loaded.org.spec.ts`: 9 tests covering every matrix row.

**Review findings:** 30 findings. 2 patched (medium: cached `/user/self` never fired `onSuccess`; low: `'*'` in copilotCors). 3 deferred (frontend wiring untested, CORS preflight untested, no CI run), all for lack of test infrastructure. 25 rejected with reasons in the triage log, chiefly: the Copilot agent guard belongs to Epic 6; a modal instead of a toast because the Toaster has no action slot; the pending promise after a 409 is the spec's design so screens never handle 409.

**Follow-up review recommended:** false. Patched: 1 medium, 1 low, no high.

**Verification:**
- `vitest run --config vitest.config.ts`: 4 files, 102 tests pass.
- Backend `tsc`: the same 7 pre-existing errors; frontend `tsc` reports nothing in the changed files.
- End-to-end on a backend on port 3100 with a throwaway registered user (deleted afterwards): 409 with the FR-B27 body for missing and wrong `x-loaded-org` on both PUTs and the export; 200 for `GET /brand-hub` and `/permissions` without the header; 200 for a matching header, and the refused writes left the row unchanged; CORS preflight from `localhost:4200` lists `x-loaded-org`.

**Residual risks:**
- The Reload modal and the two-tab browser flow are not exercised (no Brand Hub screen until Story 2.5).
- After the modal is closed without reloading, the refused request stays pending by design.
- A stale tab can still read B's document through the unguarded `GET /brand-hub`; its writes are refused.
