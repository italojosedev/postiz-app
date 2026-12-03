---
title: 'See and copy what the machines receive'
type: 'feature'
created: '2026-12-02'
status: 'done'
baseline_revision: '4a236e3369ac457165a6043dbdb7bb4bf9006235'
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '{project-root}/CLAUDE.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** The Context Export tab of the Brand Hub is a "not available yet" placeholder, so nobody can see what `GET /public/v1/context/export` returns for their Organization or copy the endpoint into M-Core, Claude or a script.

**Approach:** Replace the placeholder with a Context Export screen (Doop `dBEV16TqSJ`, empty `lWVZiPcmJi`) that reads the existing `GET /brand-hub/export` payload through the existing `useBrandExport` hook and shows an Endpoint card, an Included card and a Preview card of the exact Markdown, with copy and download actions. Frontend only.

## Boundaries & Constraints

**Always:**
- **Component** `apps/frontend/src/components/brand-hub/brand.context.export.tsx` (`BrandContextExport`), rendered by `BrandHubComponent` for `tab === 'context-export'` with an `onOpenTab(tab)` prop wired to the hub's existing `switchTab` (so the checklist links reuse the leave guard). Title "Context Export" and subtitle "Everything in the Brand Hub as one Markdown file, built on request. Point Claude, Cursor or your own scripts at it."
- **Data**: only `useBrandExport` (key `brand-hub-export`); `BrandExport` gains `included: { brandVoice: BrandPartSize | null; positioning: BrandPartSize | null }` with `BrandPartSize = { words: number; chars: number }`. The client never computes the size or tokens: it shows `chars`, `tokensApprox` and `included` from the server.
- **Endpoint card**: title "Endpoint", subtitle "Returns text/markdown"; GET chip + monospace URL `${backendUrl}/public/v1/context/export` with `backendUrl` from `useVariables()` (that is `NEXT_PUBLIC_BACKEND_URL`, never the override URL, story-notes 17); "Copy URL" copies the URL; "Copy curl" copies `curl -H "Authorization: Bearer <YOUR_API_KEY>" "<url>"` — the literal placeholder, never a key. Hint "Send your API key as a Bearer token. You can find it under Settings > Agents / Dev." (filled) or "The endpoint already works. It returns an empty file until a section is filled in." (empty). Below it, always: "Any URL listed in this file can be opened by anyone who has it."
- **Included card**: title "Included"; subtitle "Edit a section to change what the file says." (filled) / "Nothing yet. Fill in a section to add it to the file." (empty). Rows: Brand Voice and Positioning — check icon + "{words} words" when `included.<part>` is set, otherwise muted with a "Write it" link (opens that tab); Visual Identity — muted with "Set it up" (opens `visual-identity`), since the export does not carry it until Epic 3; Products — muted, "Not available yet", no link, until Story 4.3 builds that screen.
- **Preview card**: title "Preview", meta "brand-context.md · {chars} characters · about {tokens} tokens (approximate)"; "Copy Markdown" copies `markdown` exactly; "Download .md" saves `markdown` as `brand-context.md` (`text/markdown;charset=utf-8`, Blob + temporary `<a download>`, as `billing.history.component.tsx`). Body: `markdown` verbatim in a monospace `<pre>` as React text (never `dangerouslySetInnerHTML`), lines starting with `#` tinted.
- **Empty** = `included.brandVoice` and `included.positioning` both null: meta "brand-context.md · empty", body shows a file icon, "Nothing to export yet" and "The file is built from the sections of the Brand Hub. Once you fill in at least one of them, its content shows up here.", Copy Markdown and Download .md disabled.
- **Error / loading**: nothing rendered while loading; a response without a string `markdown` (error body cached as data) shows "The export could not be loaded." and no actions.
- Same screen for every member: copy and download are reads, so `canEdit` is not consulted. Copy feedback: `copy-to-clipboard` + `toaster.show(..., 'success')`. Buttons use `Button` from `@gitroom/react/form/button` (`secondary` for Copy). Strings via `useT` (en + pt); Tailwind tokens only.

**Never:**
- No backend route, DTO, service or schema change; no new dependency; no 409 handling in the screen.
- No `?workspace=` or any other Organization selector in the URL or curl (the Organization comes from the credential only).
- No Visual Identity or Products data in the Included card beyond the static rows above.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Filled | Voice and Positioning saved | three cards; Voice and Positioning rows with words; preview equals `markdown` | N/A |
| One part | only Voice saved | Voice checked; Positioning row muted with "Write it" | N/A |
| Empty | both parts null | "Nothing to export yet", empty hint, Copy/Download disabled, "Write it" ×2, "Set it up" | N/A |
| Copy curl | click | clipboard gets `Authorization: Bearer <YOUR_API_KEY>` and the URL; success toast | N/A |
| Copy Markdown | click | clipboard gets `markdown` byte for byte | N/A |
| Download | click | Blob of `markdown`, file `brand-context.md` | N/A |
| Write it | click | `onOpenTab('brand-voice' or 'positioning')` | N/A |
| Error body | `{ statusCode: 500, message }` cached | "The export could not be loaded." | shown inline |
| HTML in text | `<script>` in Voice | shown as text in the `<pre>` | React escapes |

</intent-contract>

## Code Map

- `apps/frontend/src/components/brand-hub/brand-hub.component.tsx` -- `BrandSectionPlaceholder` used for `context-export` today; `switchTab(next)` guarded by `confirmLeave`.
- `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts` -- `useBrandExport`, `BrandExport` type (no `included` yet).
- `apps/frontend/src/components/brand-hub/brand.document.editor.tsx` -- header markup (`h3 text-[20px]`, subtitle `text-textItemBlur`), card borders `border-newBorder rounded-[8px]`, `bg-newTableHeader` bars, empty-state icon circle `bg-newColColor`; error-body guard pattern (`typeof exportData?.chars === 'number'`).
- `apps/frontend/src/components/brand-hub/brand.document.editor.spec.tsx` -- jsdom spec pattern: `vi.hoisted` state, mocks of hooks, `useT`, `useToaster`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts:141` -- `getExportPayload` → `{ markdown, chars, cap, tokensApprox, included: { brandVoice, positioning } }` (part = `{ words, chars }` or null); `markdown` comes from the same `render(loadSnapshot)` as `build`.
- `apps/backend/src/public-api/routes/v1/public.context.controller.ts` -- `@Controller('/public/v1/context')`, `GET export`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/public.context.spec.ts` -- chain `call({ authorization })`, `keyA`/`keyB`, A/B texts; add the screen-vs-endpoint equality test here.
- `libraries/react-shared-libraries/src/helpers/variable.context.tsx` -- `useVariables().backendUrl` (= `NEXT_PUBLIC_BACKEND_URL`, `app/(app)/layout.tsx:55`).
- `apps/frontend/src/components/public-api/public.component.tsx:274` -- `CopyButton` pattern: `copy()` from `copy-to-clipboard` + success toast.
- `apps/frontend/src/components/billing/billing.history.component.tsx:172` -- Blob download pattern.
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- append keys.

## Tasks & Acceptance

**Execution:**
- [x] `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts` -- add `BrandPartSize` and `included` to `BrandExport`.
- [x] `apps/frontend/src/components/brand-hub/brand.context.export.tsx` -- `BrandContextExport` per Boundaries.
- [x] `apps/frontend/src/components/brand-hub/brand-hub.component.tsx` -- render it for `context-export` with `onOpenTab={switchTab}`.
- [x] translation files -- en and pt keys.
- [x] `apps/frontend/src/components/brand-hub/brand.context.export.spec.tsx` -- jsdom; mock hooks, `useVariables`, `useT`, `useToaster`, `copy-to-clipboard`; cover every matrix row (download via stubbed `URL.createObjectURL` and the clicked anchor's `download`).
- [x] `apps/frontend/src/components/brand-hub/brand-hub.component.spec.tsx` -- `?tab=context-export` renders the export screen, not the placeholder.
- [x] `libraries/nestjs-libraries/src/database/prisma/brand-hub/public.context.spec.ts` -- for A and for B, the `BrandHubController.getExport` markdown equals the public endpoint body except the `Generated` line, and A's screen payload never contains B text.

**Acceptance Criteria:**
- Given `vitest run --config vitest.config.ts`, then every earlier spec and the new ones pass.
- Given a member in Chrome on `/brand?tab=context-export`, then the filled and empty states match the frames (minus the Visual Identity/Products data), Copy curl puts the placeholder (never a key) on the clipboard, and the preview text matches `GET /public/v1/context/export` except `Generated`.

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 23 findings — high 0, medium 0, low 15, false 8, maybe-false 0
- findings:
  - `[low]` `[reject]` (blind 1) No warning near or over the cap on this screen — the AC lists no size warning here; the editors warn above 80% (Story 2.5) and the server refuses any save past the cap, so the screen cannot show an over-cap file a user can fix from here.
  - `[low]` `[patch]` (blind 2) A rejected fetch leaves the tab blank — `error` from `useBrandExport` now shows "The export could not be loaded."; test added.
  - `[low]` `[patch]` (blind 3) Copy always reports success — a `false` from `copy()` now shows a warning toast (`brand_export_copy_failed`); test added.
  - `[low]` `[patch]` (blind 4) Hashtag lines tinted as headings — only ATX heading lines (`/^#{1,6}(\s|$)/`) are tinted; the test has a hashtag line. Lines inside fences are not tracked (rejected: needs a fence parser for a cosmetic tint).
  - `[low]` `[reject]` (blind 5) Empty derived from two `included` fields — the frozen spec defines empty this way; Epics 3 and 4 add their parts to `included` and this check in the same change.
  - `[false]` `[reject]` (blind 6) Export stale after a save — `brand.document.editor.tsx:338` calls `mutateExport()` after every save (asserted in its spec).
  - `[low]` `[reject]` (blind 7) Parity test calls the controller directly — the route's guards and org resolution are covered by the Story 2.2/2.4 specs; the new test proves the payload equals the endpoint body per org.
  - `[false]` `[reject]` (blind 8) "Set it up" is a dead end — the AC requires the "Set it up" link; Story 3.3 fills the target tab.
  - `[false]` `[reject]` (blind 9) The Bearer hint disappears when empty — the AC says the hint reads the empty text in that state.
  - `[low]` `[reject]` (blind 10) Icons without aria labels, truncated URL without title, `text-green-500` — the row text names the state; Copy URL gives the full URL; `text-green-500` is already used elsewhere in the app and the config has no success token.
  - `[low]` `[reject]` (blind 11) Cleanups: no-op `useCallback`, `BrandExportLinkTab` subset, unrevoked timeout on unmount, "about … (approximate)" — no user harm; the wording follows the AC ("about N tokens" labelled approximate).
  - `[low]` `[patch]` (edge 1) Rejected fetch → blank tab — same as blind 2.
  - `[low]` `[patch]` (edge 2) Success toast when copy fails — same as blind 3.
  - `[false]` `[reject]` (edge 3) Stale export after a save — same refutation as blind 6.
  - `[low]` `[patch]` (edge 4) `#` lines in fences or hashtags tinted — same as blind 4.
  - `[low]` `[reject]` (edge 5) Empty or slash-ended `backendUrl` — `NEXT_PUBLIC_BACKEND_URL` is required config; `public.component.tsx` builds URLs the same way.
  - `[low]` `[reject]` (edge 6) en-US number grouping in pt — matches the Story 2.5 decision and the server's cap message.
  - `[low]` `[reject]` (intent 1) Byte-identical proven in two halves, not end to end — closed by the Chrome check of this run (preview vs curl of the endpoint).
  - `[low]` `[reject]` (intent 2) No automated comparison with the Doop frames — checked by the Chrome screenshots.
  - `[false]` `[reject]` (intent 3) "Size" shown as words, not characters — the frame shows words per section; the file size is shown in characters from the server.
  - `[false]` `[reject]` (intent 4) Non-editors not exercised — `GET /brand-hub/export` has no editor check and `brand.context.service.spec.ts` "returns the export payload to any member" covers it; the screen never reads permissions.
  - `[false]` `[reject]` (intent 5) Empty hint replaces the Bearer hint — literal AC reading.
  - `[false]` `[reject]` (intent 6) Products shows "Not available yet" instead of "Add a product" — the AC conditions that link on the screen existing.
  - verification-gap: no gaps reported.

## Design Notes

- The frame's URL `.../export?workspace=postiz` is not followed: the Organization comes only from the credential, and the endpoint ignores query params; adding one would suggest a selector that does not exist.
- The frame's Visual Identity/Products metrics and the "Self-hosted" inactive row need Epics 3 and 4; until then they are static rows. "Add a product" appears with Story 4.3, as the AC says.
- Size shown as characters (the server's `chars`), not KB, so the client never derives a size of its own.
- Frozen decisions: same screen for read-only members (all actions are reads); copy toasts are translated instead of reusing `CopyButton`'s English message, so the screen can disable Copy Markdown.

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all specs pass.
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: only the 4 existing errors.
- `./node_modules/.bin/tsc --noEmit -p apps/frontend/tsconfig.json` -- expected: no errors.

**Manual checks (if no CLI):**
- Chrome on `/brand?tab=context-export`: filled, empty, error and read-only states.

## Auto Run Result

Status: done

**Summary:** The Context Export tab of the Brand Hub now shows the real screen (Doop `dBEV16TqSJ`, empty `lWVZiPcmJi`) instead of the placeholder. It reads the existing `GET /brand-hub/export` payload through `useBrandExport` and shows, in two columns, an Endpoint card (GET chip, `${NEXT_PUBLIC_BACKEND_URL}/public/v1/context/export`, Copy URL, Copy curl with `Authorization: Bearer <YOUR_API_KEY>`, the Bearer hint or the empty hint, and the "listed URLs are reachable by anyone who has them" note), an Included card (Brand Voice and Positioning with the server word counts or "Write it", Visual Identity "Set it up", Products "Not available yet"), and a Preview card (`brand-context.md · {chars} characters · about {tokens} tokens (approximate)`, Copy Markdown, Download .md, the Markdown verbatim as React text with ATX heading lines tinted). The empty state disables Copy and Download and shows "Nothing to export yet". A failed request or a cached error body shows "The export could not be loaded.". Frontend only; no backend route, DTO or schema change.

**Files changed:**
- `apps/frontend/src/components/brand-hub/brand.context.export.tsx` (new): the screen.
- `apps/frontend/src/components/brand-hub/brand-hub.component.tsx`: renders it for `context-export`, links go through `switchTab` and its leave guard.
- `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts`: `BrandPartSize` and `included` on `BrandExport`.
- `apps/frontend/src/components/brand-hub/brand.context.export.spec.tsx` (new, 13 tests), `brand-hub.component.spec.tsx` (+2): every matrix row, copy failure, fetch error, hashtag line untinted.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/public.context.spec.ts`: screen payload equals the public endpoint body except `Generated`, for both Organizations; A's payload never holds B text.
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json`: 25 `brand_export_*` keys each.

**Review findings:** 23 findings (high 0, medium 0, low 15, false 8). Patched 3 low entries: blank tab on a rejected fetch, success toast when the copy fails, hashtag lines tinted as headings. Nothing deferred. Rejected with reasons in the triage log: no cap warning here (not in the AC; editors warn), empty derived from `included` (frozen spec), stale export after save (false, the editor revalidates), "Set it up" and the empty hint (AC wording), en-US numbers (Story 2.5 decision), fence-aware tinting, a11y labels, small cleanups.

**After the build workflow:**
- `/code-review` (medium): six nits, all already triaged (empty hint and "Set it up" are AC wording, en-US numbers, fence tinting, no retry button) plus "characters" excluding the title and Generated lines — kept, since `chars` is the server's export size used against the cap.
- Pattern check: own copy buttons instead of `CopyButton` (kept: frozen decision, Copy Markdown must be disabled and toasts are translated); Blob download copied from billing (existing pattern); `text-green-500` (no success token exists; used elsewhere).
- Chrome check moved the URL onto its own row (it was truncated to "http…" beside the buttons) and added a `title` with the full URL.

**Follow-up review recommended:** false (no high, fewer than two medium patched; patched counts: low 3).

**Verification:**
- `vitest run --config vitest.config.ts`: 8 files, 154 tests pass.
- Backend `tsc`: 4 errors, all pre-existing in untouched files. Frontend `tsc`: 0 errors. ESLint config crashes before linting (known).
- curl against this tree's backend on port 3100 with a throwaway user: empty export payload (`chars: 0`, both parts null); after saving both parts the screen payload and `GET /public/v1/context/export` (Bearer key of that user) are byte-identical except `Generated`; public endpoint 401 without a key; `/brand-hub/export` 409 without `x-loaded-org`.
- Chrome on the running `localhost:4200` (API calls redirected from 3000 to 3100 in the page): empty state (disabled Copy/Download, "Write it" ×2, "Set it up", "Not available yet", empty hint), filled state (word counts, meta, tinted headings, `<script>` and `#bakery` shown as text), Copy curl captured with the `<YOUR_API_KEY>` placeholder, Copy Markdown captured with the export text, preview text equal to the payload, error state from a 500 body. Read-only: the screen never reads permissions, so a non-editor sees the same screen. Test rows and the throwaway user were deleted afterwards.

**Residual risks:**
- Visual Identity and Products rows are static until Epics 3 and 4; the empty check uses only the two `included` parts and must grow with them.
- copy-to-clipboard's fallback opens a `window.prompt` when `execCommand('copy')` fails (seen once in Chrome automation); same behavior as every other copy button in the app.
