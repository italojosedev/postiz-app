---
title: 'Edit the Brand Voice and the Positioning in the Brand Hub'
type: 'feature'
created: '2026-12-01'
status: 'done'
baseline_revision: 'c2e018c972964af6b1e3ebf80d1dfeeefb452f21'
review_loop_iteration: 0
followup_review_recommended: true
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '{project-root}/CLAUDE.md'
warnings: [oversized]
deferred:
  - summary: >-
      Browser Back/Forward inside the app leaves the Brand Hub with unsaved editor text and no confirmation.
    evidence: |-
      The guard covers beforeunload, secondary-menu switches and same-origin <a href> clicks only. The Next app router has no navigation-blocking API, so popstate needs a history-replay mechanism the story did not settle.
    location: >-
      apps/frontend/src/components/brand-hub/brand-hub.component.tsx
    severity: medium
  - summary: >-
      The new frontend Brand Hub specs, like every Brand Hub spec, run only by hand through vitest; no CI step runs them.
    evidence: |-
      No workflow in .github/workflows runs vitest; same root cause as the 2.1-2.4 entries in deferred-work.md.
    severity: medium
  - summary: >-
      A current member with no name on their profile is shown as "Last saved ... by a former member".
    evidence: |-
      BrandHubService.displayName returns null for a deleted saver and for an empty name alike; seen in the Chrome check with the logged-in SUPERADMIN. The AC and story-notes 44 define a null name as "a former member"; telling them apart needs a backend flag.
    location: >-
      libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts
    severity: medium
---

<intent-contract>

## Intent

**Problem:** The Brand Voice and Positioning can only be saved through the API (Story 2.1); a Brand Editor has no screen to write them, check the rendered result, or see how big the export is.

**Approach:** Add a "Brand" nav item opening `/brand` ("Brand Hub") with a secondary menu, and two Markdown editors (Brand Voice, Positioning) with a toolbar, a live sanitized preview, a footer with counts, the server's export size and attribution, Save/Discard, unsaved-change confirmation, read-only mode and the empty states of the Doop frames.

## Boundaries & Constraints

**Always:**
- **Nav.** `top.menu.tsx` gets a "Brand" item (palette icon) between Media and Billing, path `/brand`, visible to every member. `MenuItemInterface` gains an optional `title`; `Title` shows `item.title ?? item.name`, so the header reads "Brand Hub" while the nav reads "Brand".
- **Page.** `apps/frontend/src/app/(app)/(site)/brand/page.tsx` (same shape as `media/page.tsx`) renders `BrandHubComponent` from `apps/frontend/src/components/brand-hub/`. Secondary menu in the Settings style (`settings.component.tsx` L127-148): Visual Identity, Brand Voice, Positioning, Products, Context Export; the tab comes from `?tab=` (`visual-identity`, `brand-voice`, `positioning`, `products`, `context-export`), default `brand-voice`, and switching updates the URL with `router.replace`.
- **Not-yet-built sections** (Visual Identity, Products, Context Export) show one shared empty-state panel with the section title and "This section is not available yet."
- **Data.** One named SWR hook per call through `useFetch`: `useBrandDna` (key `brand-hub`, `GET /brand-hub`), `useBrandPermissions` (`brand-hub-permissions`), `useBrandExport` (`brand-hub-export`, `GET /brand-hub/export`). After a successful PUT: `mutate` the `brand-hub` key with the response and revalidate `brand-hub-export`.
- **Editor** (frames `BK8gBWRVWi`, `v6gXh7tMOh`): header with title, subtitle, Discard (only when dirty) and "Save changes" (disabled when not dirty); split pane, monospace `<textarea>` left, preview right. Toolbar H1, H2, B, I plus list (Brand Voice) or table (Positioning), acting on the textarea selection.
- **Preview.** `renderBrandPreview(markdown)`: `marked` (GFM) with a renderer whose `html` token output is the escaped token text, then `isomorphic-dompurify`, inserted with `dangerouslySetInnerHTML`. Raw HTML shows as text, never executes.
- **Footer.** Words (shared `countWords`, moved to `libraries/helpers/src/utils/count.length.ts` and imported by `brand.context.service.ts`), characters (code points), export size `{chars} / {cap}` from `GET /brand-hub/export` with warning style when `chars > 0.8 * cap`, and "Last saved {date} by {name}", "by a former member" when `updatedBy` is null and `updatedAt` is set, "Not saved yet" when `updatedAt` is null.
- **Discard** restores the last saved text locally, no request. **Leaving** with unsaved changes: `beforeunload` prompt, and a confirm dialog (`deleteDialog`) on secondary-menu switches and on clicks of internal `<a href>` links (capture-phase listener) — cancel keeps the user on the page.
- **Refusal.** A non-OK PUT shows `toaster.show(message, 'warning')` with the server message (string or joined array) and keeps the editor text; the stale-tab 409 stays with the global handler.
- **Read-only** when `canEdit` is false: textarea `readOnly`, no toolbar, Save, Discard or Insert outline.
- **Empty state** (frames `aVMRqSJKPi`, `E4d4VEzm7n`) when the editor text is empty: placeholder "Write your brand voice in Markdown..." / "Write your positioning in Markdown...", preview pane shows icon, "No brand voice yet" / "No positioning yet", its description, an "Insert outline" button (editors only) inserting the outline, and the section hint line.
- Every string via `useT` with en and pt entries; Tailwind tokens from `tailwind.config.cjs`, no `--color-custom*`.

**Never:**
- No client-side export-size computation; no backend route, DTO or schema change (besides moving `countWords`).
- No 409 handling in the screen; no npm UI component; no new dependency.
- No Context Export, Visual Identity or Products screen content (Stories 2.6, 3.3, 4.3).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Save | editor changes Voice, Save | PUT 200; footer attribution updates; export size revalidated | N/A |
| Over 20,000 | 20,001-char text, Save | warning toast "The document can have at most 20,000 characters."; text kept | toast |
| Over cap | save making export > 60,000 | warning toast with the cap message; text kept | toast |
| Raw HTML | `<script>alert(1)</script><img src=x onerror=…>` | preview shows the tags as text; nothing executes | sanitizer |
| Discard | dirty text, Discard | last saved text restored, no request | N/A |
| Non-editor | `canEdit: false` | read-only, no toolbar/Save/Discard | N/A |
| Empty | nothing saved | empty-state frame content, "Not saved yet" | N/A |
| Deleted saver | `updatedBy: null`, `updatedAt` set | "Last saved {date} by a former member" | N/A |
| Size warning | export `chars` 50,000 of 60,000 | size shown in warning color | N/A |

**Decisions:**
- Default tab is Brand Voice (the frames show it selected; Visual Identity has no screen yet) — conservative, nothing breaks.
- Not-yet-built sections share one generic empty panel instead of drawing Story 3.3/4.3/2.6 frames.
- Tabs via `?tab=` like Settings, not nested routes, so the one page keeps the dirty state and confirms switches.
- `countWords` moves to the existing `count.length.ts` so frontend and export share one helper without importing a Nest service.
- The empty frames omit list/table in the toolbar; the AC wins, the toolbar is always complete.

</intent-contract>

## Code Map

- `apps/frontend/src/components/layout/top.menu.tsx` -- `useMenuItem` `firstMenu` (Media is last, L111-133) and `MenuItemInterface`; Billing is in `secondMenu`. Insert Brand as the last `firstMenu` item.
- `apps/frontend/src/components/layout/title.tsx` -- header title from `menuItems.find(...).name`.
- `apps/frontend/src/app/(app)/(site)/media/page.tsx` -- page shape (metadata + component).
- `apps/frontend/src/components/layout/settings.component.tsx:115-148` -- secondary menu markup (`SVGLine`, `bg-boxHover`, `rounded-e-[8px]`), `?tab=` init.
- `apps/frontend/src/components/settings/signatures.component.tsx:20-26` -- `useFetch` + `useSWR` pattern; `deleteDialog` usage.
- `libraries/react-shared-libraries/src/helpers/delete.dialog.tsx` -- `deleteDialog(message, confirm, title, cancel)`.
- `libraries/react-shared-libraries/src/toaster/toaster.tsx:114` -- `useToaster().show(text, 'warning')`.
- `libraries/react-shared-libraries/src/form/button.tsx` -- `Button` (`secondary`, `loading`, `disabled`).
- `libraries/helpers/src/utils/sanitize.post.content.ts` -- existing `isomorphic-dompurify` import style.
- `libraries/helpers/src/utils/count.length.ts` -- destination of `countWords`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts:15` -- current `countWords`; `getExportPayload` L141 returns `{ markdown, chars, cap, tokensApprox, included }`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `getBrandDna` shape `{ brandVoice|positioning: { markdown, updatedAt, updatedBy } }`; save returns the same; 400 cap message; 403 `Forbidden`.
- `libraries/nestjs-libraries/src/dtos/brand-hub/brand.document.dto.ts` -- 20,000 message (ValidationPipe returns `message` as an array).
- `apps/frontend/src/components/layout/layout.context.tsx` -- `afterRequest` already handles the 409; 400/403 reach the caller.
- `apps/frontend/tailwind.config.cjs` -- tokens: `newBgColorInner`, `newTextColor`, `textItemBlur`, `newBorder`, `boxHover`, `btnPrimary`, `newTableBorder`, `newTableHeader`.
- `vitest.config.ts` -- include list; add `apps/frontend/src/components/brand-hub/**/*.spec.ts`.
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- new keys.

## Tasks & Acceptance

**Execution:**
- [x] `libraries/helpers/src/utils/count.length.ts`, `brand.context.service.ts`, `brand.context.service.spec.ts` -- move `countWords`, update imports.
- [x] `apps/frontend/src/components/layout/top.menu.tsx`, `title.tsx` -- Brand item and optional `title`.
- [x] `apps/frontend/src/app/(app)/(site)/brand/page.tsx` -- route.
- [x] `apps/frontend/src/components/brand-hub/brand.preview.ts` -- `renderBrandPreview`.
- [x] `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts` -- the three SWR hooks.
- [x] `apps/frontend/src/components/brand-hub/brand-hub.component.tsx` -- layout, secondary menu, unsaved-change guard, placeholder panel.
- [x] `apps/frontend/src/components/brand-hub/brand.document.editor.tsx` -- shared editor used by both sections with per-section config (labels, toolbar extra, outline, endpoint, data key).
- [x] translation files -- en and pt keys.
- [x] `vitest.config.ts` + `apps/frontend/src/components/brand-hub/brand.preview.spec.ts` -- raw HTML escaped, script/event handlers absent, GFM table/list/heading/bold/italic rendered, `countWords` shared.
- [x] `apps/frontend/src/components/brand-hub/brand.document.editor.spec.tsx` (`// @vitest-environment jsdom`, `@testing-library/react` 16.3.0 and `jsdom` are already root devDependencies; include `*.spec.tsx` in `vitest.config.ts`) -- render the editor with `vi.mock` of the hooks module, `useFetch`, `useT` (returns the interpolated default), `useToaster` and `deleteDialog`; cover every matrix row except Raw HTML: save PUT + `mutate` of both keys, 400 string and array messages → warning toast with text kept, Discard with no request, read-only, empty state + Insert outline, former member, Not saved yet, size warning class above 80%.

**Acceptance Criteria:**
- Given `vitest run --config vitest.config.ts`, then every earlier spec and the new one pass.
- Given a logged-in member, when the app loads, then "Brand" sits between Media and Billing and `/brand` shows "Brand Hub" with the five-entry secondary menu.
- Given an editor in Chrome, when they type, save, discard and switch tabs with unsaved text, then the matrix rows hold, and a second tab switched to another Organization gets the Reload dialog on Save.

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 36 findings — high 0, medium 9, low 20, false 5, maybe-false 2
- findings:
  - `[false]` `[reject]` (intent a) Brand is not adjacent to Billing when Affiliate shows — Affiliate already sat in `secondMenu` before Billing; Brand is the item right after Media and before Billing, which is what the AC says.
  - `[medium]` `[defer]` (intent b) Browser Back/Forward inside the SPA is not guarded — true; the Next app router exposes no navigation-blocking API, and intercepting `popstate` needs a history-replay mechanism the spec does not settle; deferred.
  - `[low]` `[reject]` (intent c) Not-yet-built sections share one placeholder — a frozen Decision of this spec; their real empty states ship with Stories 2.6, 3.3 and 4.3.
  - `[low]` `[reject]` (intent d) Nothing ties the empty states to the Doop frames — copy, icon, Insert outline and hint come from the frames; fidelity is checked by the Chrome screenshots of this run, not by a unit test.
  - `[false]` `[reject]` (intent e) The nav item is hidden for FREE-tier general deployments — `LayoutComponent` renders `FirstBillingComponent` instead of the whole layout for that case, so no member there sees any menu; nothing changed.
  - `[medium]` `[patch]` (intent, tests) The hub shell and leave guard have no test — grouped with verification-gap 1; `brand-hub.component.spec.tsx` added.
  - `[medium]` `[patch]` (blind 1) Text typed during an in-flight save is wiped by `setText(null)` — textarea is read-only while saving; test added.
  - `[medium]` `[patch]` (blind 2) An error body from `GET /brand-hub` shows an empty editable document that Save would overwrite — the editor renders nothing unless the section is in `data`; test added.
  - `[low]` `[patch]` (blind 3) `save` has no catch — catch shows the `brand_save_failed` warning toast; test added.
  - `[false]` `[reject]` (blind 4) Concurrent edits are last-write-wins with no warning — required by the epic (story-notes 8, Story 2.4 AC); stated for the PR.
  - `[false]` `[reject]` (blind 5) The footer counts code points while MaxLength counts UTF-16 — class-validator's MaxLength uses validator.js `isLength`, which subtracts surrogate pairs, so both count code points; showing the 20,000 limit is not required.
  - `[low]` `[reject]` (blind 6) Date and number formats are English — the server's cap message uses `en-US` too, so the footer matches it; localizing needs a dayjs-locale switch for a cosmetic gain.
  - `[low]` `[reject]` (blind 7) Back/Forward unguarded and the tab drifts from `?tab=` when the Brand nav item is clicked on `/brand` — the Back/Forward half is deferred under intent b; the drift is cosmetic (the screen shown stays valid) and syncing needs a new effect.
  - `[low]` `[reject]` (blind 8) Missing hook dependencies — `useFetch`, `useToaster`, `useT` and `useRouter` return stable values; the same omissions run through `signatures.component.tsx` and other SWR hooks; ESLint crashes before linting in this repo.
  - `[false]` `[reject]` (blind 9) The full export is fetched only for its size — the spine and story-notes 32 require the size to come from the server's export payload, and Story 2.6 reuses the same key.
  - `[low]` `[reject]` (blind 10) No loading state — SWR loads in well under a second; Settings tabs also render nothing while loading.
  - `[low]` `[reject]` (blind 11) Toolbar edits do not toggle; B/I with no selection insert empty markers — the same as common Markdown toolbars; the trailing-newline case is patched under edge 5.
  - `[low]` `[reject]` (blind 12) Secondary menu not keyboard-accessible — it copies the Settings menu markup; fixing it only here would diverge from the existing pattern.
  - `[medium]` `[patch]` (blind 13) Coverage gaps for the hub, failed load, network failure, typing during save — grouped with the patches above and verification-gap 1.
  - `[medium]` `[patch]` (verification-gap 1) `BrandHubComponent` leave guard untested — `brand-hub.component.spec.tsx` covers `?tab=` parsing, tab switch with and without changes, Stay/Leave, and link interception.
  - `[low]` `[patch]` (verification-gap 2) The save test never shows the dirty state clears — assertions added for `onDirtyChange(false)`, Save disabled and no Discard.
  - `[low]` `[patch]` (verification-gap 3) List, Italic and Table never clicked in tests — toolbar test extended.
  - `[medium]` `[defer]` (verification-gap other 1) The new specs only run by hand, no CI step — pre-existing for every Brand Hub spec; deferred.
  - `[low]` `[reject]` (verification-gap other 2) `title ?? name` untested — one-line visual change checked in Chrome.
  - `[low]` `[reject]` (verification-gap other 3) A stale-tab save stays loading and Reload triggers a second leave prompt — Story 2.4's design keeps the refused request pending so no screen handles 409; the leave prompt correctly warns that the unsaved text will be lost.
  - `[medium]` `[patch]` (edge 1) Error body cached as `data` — same as blind 2.
  - `[low]` `[reject]` (edge 2) Save never resolves after a 409 or 406 modal — same as verification-gap other 3.
  - `[low]` `[patch]` (edge 3) Network error unhandled — same as blind 3.
  - `[medium]` `[patch]` (edge 4) Keystrokes lost during save — same as blind 1.
  - `[low]` `[patch]` (edge 5) `prefixLines` prefixes the next line when the selection ends after `\n` — the block now stops before that newline; test added.
  - `[low]` `[patch]` (edge 6) A table inserted before existing text swallows the next line as a row — a blank line is now added after the table when text follows; test added.
  - `[low]` `[reject]` (edge 7) A current member with an empty name shows as "a former member" — telling them apart needs a backend response change; registration requires a name, and story-notes 44 defines null as "a former member".
  - `[low]` `[reject]` (edge 8) Whitespace-only text can be saved and comes back empty — the backend stores blank as null by design (Story 2.1); the result is the empty state, which is what was saved.
  - `[maybe-false]` `[reject]` (edge 9) `router.push` to a same-origin non-app route 404s — would need a same-origin `<a href>` to a non-Next route inside the layout; the backend is on its own origin and logout is a button; would only be low if true.
  - `[low]` `[reject]` (edge 10) URL and tab drift — same as blind 7.
  - `[maybe-false]` `[reject]` (edge 11) Stacked confirm dialogs — the open modal's overlay blocks clicks on the menu and links; would only be low if true.

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all specs pass.
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: only the 7 existing errors.
- `./node_modules/.bin/tsc --noEmit -p apps/frontend/tsconfig.json` -- expected: no error in the changed files.

**Manual checks (if no CLI):**
- Chrome on `/brand`: filled, empty, error (toast) and read-only states; two-tab Reload dialog.

## Auto Run Result

Status: done

**Summary:** A "Brand" item (between Media and Billing) opens `/brand`, titled "Brand Hub", with a Settings-style secondary menu (Visual Identity, Brand Voice, Positioning, Products, Context Export; `?tab=`, default Brand Voice). Brand Voice and Positioning share `BrandDocumentEditor`: Markdown textarea with H1/H2/B/I plus List or Table, a live preview (`marked` GFM with raw HTML escaped, then `isomorphic-dompurify`), a footer with words (shared `countWords`), characters, the server's export size (warning above 80%) and "Last saved {date} by {name}" / "by a former member" / "Not saved yet", Save and local Discard, the empty states of the Doop frames with Insert outline, and read-only mode when `canEdit` is false. Refusals show a warning toast with the server message and keep the text; leaving with unsaved text asks first (menu switch, internal links, `beforeunload`). Every save updates `brand-hub` and revalidates `brand-hub-export`. Concurrent saves stay last-write-wins with no error — state this in the PR.

**Files changed:**
- `apps/frontend/src/components/layout/top.menu.tsx`, `title.tsx`: Brand item, optional `title` shown in the header.
- `apps/frontend/src/app/(app)/(site)/brand/page.tsx`: the route.
- `apps/frontend/src/components/brand-hub/brand-hub.component.tsx`: secondary menu, leave guard, placeholder for sections not built yet.
- `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts`: `useBrandDna`, `useBrandPermissions`, `useBrandExport`.
- `apps/frontend/src/components/brand-hub/brand.document.editor.tsx`: the editor and `renderBrandPreview` (kept in this file instead of a separate `brand.preview.ts`, per the CLAUDE.md rule on pure-logic files).
- `apps/frontend/src/components/brand-hub/*.spec.ts(x)`: preview, editor and hub specs (jsdom for the two components).
- `libraries/helpers/src/utils/count.length.ts`, `brand.context.service.ts` (+ spec): `countWords` moved to the shared helper.
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json`: 52 keys each, appended.
- `vitest.config.ts`: frontend brand-hub specs and automatic JSX runtime.

**Review findings:** 36 findings. Patched: 3 medium entries (hub leave guard untested; keystrokes lost during save; error body shown as an empty editable document) and 5 low (no catch on save, save test never shows dirty cleared, untested toolbar actions, `prefixLines` next-line prefix, table swallowing the next line). Deferred: Back/Forward unguarded, specs outside CI, plus the nameless-member attribution found in Chrome. Rejected with reasons in the triage log, chiefly last-write-wins (required), English date/number format (matches the server message), Settings-style tabs without keyboard roles (existing pattern), and the stuck save after a 409 (Story 2.4 design).

**After the build workflow:**
- `/code-review`: fixed the caret-at-0 bug in `prefixLines` (test added) and moved the preview renderer into the editor file; rejected last-write-wins (required), the nameless-member attribution (AC wording; deferred), the stuck save after 409 and the `?tab=` drift (both already triaged).
- Pattern check: outline headings and the table header now go through `useT` (12 new en/pt keys); English number/date formats kept to match the server's cap message.

**Follow-up review recommended:** true. Three medium entries were patched on this first pass; the capture-phase link guard is verified only in jsdom and one Chrome dialog, not across every in-app link (Story 2.6 adds more).

**Verification:**
- `vitest run --config vitest.config.ts`: 7 files, 136 tests pass.
- Backend `tsc`: 4 errors, all in untouched files (wallet.provider, media.repository, emails/empty.provider, short-linking/empty) — none new. Frontend `tsc`: 0 errors. ESLint config crashes before linting (known).
- Chrome on the running `localhost:4200` frontend with a backend of this tree on port 3100 (requests from 3000 redirected in the page): nav and "Central da Marca" title; empty states with Insert outline (both sections); filled Brand Voice saved (footer counts, export size 166 / 60,000, attribution); `<script>` shown as text in the preview; 20,001 characters refused with the server message in a warning toast and the text kept; Discard restored the saved text; the unsaved-changes dialog on a tab switch with Stay keeping the text; read-only (permissions mocked to `canEdit: false` in the page) with no toolbar, Save or Discard; a save with a mismatched `x-loaded-org` got the real server 409 and the "Organização alterada" Reload dialog. The test Brand DNA row was deleted afterwards.

**Residual risks:**
- Back/Forward in the app is not guarded (deferred).
- A nameless current member is shown as "a former member" (deferred, AC wording).
- After a 409 the editor stays in its saving state until reload (Story 2.4 design).
