---
title: 'Fill in the Visual Identity screen'
type: 'feature'
created: '2026-12-02'
status: 'done'
baseline_revision: '1db8667df936f9f5e95ae8ae308c6d97316d16bd'
review_loop_iteration: 0
followup_review_recommended: true
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-3-context.md'
  - '{project-root}/CLAUDE.md'
warnings: [oversized]
deferred:
  - summary: >-
      The font sample loads stylesheets from fonts.googleapis.com at runtime, a third-party request the app did not make before, and the links stay in document.head for the session.
    evidence: |-
      Frozen spec decision (catalog is Google Fonts, no CSP blocks it). Self-hosted or privacy-sensitive deployments may want the fonts served locally or the preview gated behind a config; that is a product decision for a human.
    location: >-
      apps/frontend/src/components/brand-hub/brand.visual.identity.tsx
    severity: medium
---

<intent-contract>

## Intent

**Problem:** The Brand Hub "Visual Identity" tab still shows the "not available yet" placeholder, so a Brand Editor cannot fill in or fix the kit that `PUT /brand-hub/visual-identity` (Story 3.2) already stores, and the Context Export "Included" card always says "Set it up" for Visual Identity (FR-7–FR-12, UX-DR-B2/B3/B4/B11).

**Approach:** One new component `BrandVisualIdentity` in `apps/frontend/src/components/brand-hub/` renders the four cards of frame `NSgPGVWrQ8` from `GET /brand-hub` (`useBrandDna`), keeps the edited kit locally, and saves it with one multipart `PUT` through `useFetch`, mapping a 400 `errors[].path` to the failing card, slot, role, input or element (frame `YYFc5SVAeR`). The hub renders it for the `visual-identity` tab; the export card shows the Visual Identity row from `included.visualIdentity`.

## Boundaries & Constraints

**Always:**
- **Data:** read with `useBrandDna`, `useBrandPermissions`; after a 200, `mutate(response, { revalidate: false })` the `brand-hub` key and `mutateExport()` (as `BrandDocumentEditor` does). No new SWR hook is needed.
- **Request:** `FormData` with field `kit` = JSON `{ colors: {role: string|null}, fonts: {role: {family, weight}|null}, clear: LogoKey[], elements: [{ id?, name }] }` plus parts `logos.{key}` (a chosen file) and `elements.{index}` (new element, or a replacement for an existing `id`), index = position in `kit.elements`. Sent with `fetch('/brand-hub/visual-identity', { method: 'PUT', body: formData })` — `custom.fetch.func.ts` already drops the JSON content type for `FormData`. Every color, font and the element list are sent each time (the API treats `elements` as the full list).
- **Shared constants:** import `LOGO_KEYS`, `COLOR_ROLES`, `FONT_ROLES`, `FONT_CATALOG`, `MAX_ELEMENTS`, `elementKey` from `@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto` (frontend already imports DTOs). Never import `libraries/helpers/src/utils/accept.svg.ts`.
- **Client checks (the server repeats them):** HEX not `^#[0-9A-Fa-f]{6}$` when non-empty → "Use 6 characters, 0–9 and A–F. Example: #D82D7E" and the swatch shows "No preview"; a family without weight → "Choose a weight for the {Role} font."; a chosen file whose name/type is PNG/JPG/WebP/GIF → "{file} is a {PNG|JPG|WebP|GIF}. This slot only accepts SVG files."; element blank name → "Give this element a name."; element key equal to an earlier one → "An element with this name already exists."; Add element hidden at `MAX_ELEMENTS`. Client errors use the same paths as the server.
- **Errors:** a 400 body `{ message, errors: [{ path, message }] }` is stored per path; `elements.{i}` is mapped to the local element that was at index `i` when the request was sent, so later removals do not move messages. A server error on a path is dropped when that field is edited. Shown errors = server errors + client errors (client wins on the same path). When any error is shown: banner "{n} things need fixing before you can save. Nothing has been changed yet; your last saved kit is still in use." ("1 thing needs fixing…" for n = 1), an "{n} error(s)" badge on each card that has errors (`logos.*` → Logos, `fonts.*` → Typography, `colors.*` → Colors, `elements*` → Graphic Elements), a red (`border-red-500`) border and inline message on the failing item, Save disabled. Paths that belong to no card (`kit`, unknown parts) are listed under the banner. A non-400 failure shows the toast "The changes could not be saved." and keeps the local edits.
- **Cards** (frame `NSgPGVWrQ8`):
  - Logos: four fixed slots (Primary, Icon, Light background, Monochrome; Light background preview on a white tile); filled slot = `<img>` preview, name, size in KB, Replace, Download (`<a href={url} target="_blank" download={name}>`), Remove (editors, sends `clear`); empty slot = dashed drop area with the slot's description, click to choose or drag & drop; badges "SVG only" and "{n} of 4 filled".
  - Typography: Headings ("Titles, hooks, overlays") and Body ("Captions, descriptions, small print"), each with a family select ("Select a font" + catalog) and a weight select ("Weight" + the family's weights labelled "400 Regular" etc.); changing the family keeps the weight only if the new family offers it. Sample text in the chosen font and weight, or "Choose a font to see it here." / "Choose a weight to see the {role} font here."; badge "{n} of 2 set".
  - Colors: six swatches (Primary, Secondary, Accent, Background, Surface, Text) with a HEX text input each; empty swatch dashed; badges "HEX" and "{n} of 6 set".
  - Graphic Elements: tiles with `<img>` preview, editable name, file name, Replace and Remove (editors); an "Add element" dashed tile (click or drop; new element name = file name without `.svg`); empty list = one wide dashed area "No graphic elements yet"; badges "SVG only" and "{n} elements".
  - Under the Logos and Graphic Elements grids: "Upload plain SVG files. In Inkscape use Save As > Plain SVG; in Illustrator use File > Export > Export As > SVG."
- **Header:** title "Visual Identity", subtitle; "Unsaved changes" dot + Discard (only when dirty) + Save changes (disabled when not dirty or errors). Discard restores the saved kit and clears errors. `onDirtyChange` is reported to the hub like `BrandDocumentEditor`.
- **Read-only** (`canEdit` false): no Save, Discard, Replace, Remove, Add element, drop or file chooser; selects and inputs `disabled`/`readOnly`; Download stays.
- **SVG display:** only `<img src>` with the served URL or a `URL.createObjectURL(file)` blob URL (revoked when replaced/unmounted); never inline `<svg>`, `<object>` or `dangerouslySetInnerHTML` for kit files.
- **Fonts:** the sample loads the chosen family and weight with a `<link rel="stylesheet">` to `https://fonts.googleapis.com/css2?family=<Family+Name>:wght@<weight>&display=swap`, added once per family+weight to `document.head`.
- **Export card:** `brand.context.export.tsx` Visual Identity row shows `value` "{n} values" (`included.visualIdentity.lines`) and no action when filled; "Set it up" only when null.
- Tailwind tokens already used by the Brand Hub (`newBorder`, `newTableHeader`, `newColColor`, `textItemBlur`, `btnPrimary`, `boxHover`, `newBgColorInner`); no `--color-custom*`; native elements only. Every string via `useT` with keys in `libraries/react-shared-libraries/src/translation/locales/en/translation.json` and `pt/translation.json`.

**Never:** no backend, DTO, schema or API change; no Uppy, `/media` or `MediaService`; no inline SVG of kit files; no import of `accept.svg.ts`; no new npm package; no handling of the 409 (shared handler does it).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Filled kit | GET with 3 logos, fonts, 6 colors, 5 elements | Four cards, "3 of 4 filled", previews via `<img>`, samples, swatches, 5 tiles | No error expected |
| Edit + save | Change accent to `#d82d7e`, choose a file in Monochrome | "Unsaved changes"; Save sends one PUT with `kit` + `logos.monochrome`; on 200 cache updated, export revalidated, indicator gone | No error expected |
| Discard | Edits pending | Saved kit restored, no request | No error expected |
| Client HEX | Accent `#D82D7` | Swatch "No preview", message, red border, banner "1 thing…", Colors "1 error", Save disabled | Inline |
| Server 400 | `errors` for `logos.monochrome`, `fonts.body`, `colors.accent`, `elements.3` | Banner "4 things…", one badge per card, messages on the slot, Body role, Accent input and 4th element | Inline |
| Remove after 400 | Remove element 1 after an `elements.3` error | Message stays on the same element | Inline |
| Empty kit | All null, no files | Empty state of frame `j8-EAhPqXX`: dashed slots with descriptions, "0 of 4 filled", "Select a font", "0 of 6 set", "No graphic elements yet" | No error expected |
| Read-only | `canEdit` false | No Save, Discard, Replace, Remove, Add; inputs disabled; Download visible | No error expected |
| Save failure | Network error or 500 | Toast "The changes could not be saved.", edits kept | Toast |

</intent-contract>

## Code Map

- `apps/frontend/src/components/brand-hub/brand-hub.component.tsx` -- `BrandHubComponent` renders `BrandSectionPlaceholder` for `visual-identity`; add the branch (`key`, `onDirtyChange={setDirty}`).
- `apps/frontend/src/components/brand-hub/brand.document.editor.tsx` -- reference for save flow (`useFetch`, `mutate(..., { revalidate: false })`, `mutateExport()`, toaster, `Button` from `@gitroom/react/form/button`, header layout, `onDirtyChange`, read-only, "Last saved … by …" footer).
- `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts` -- `BrandVisualIdentity`, `BrandKitFile`, `BrandFont`, role/key types, `useBrandDna`, `useBrandPermissions`, `useBrandExport`.
- `apps/frontend/src/components/brand-hub/brand.context.export.tsx` -- `IncludedRow` for Visual Identity (~line 330) and `Card` component pattern (header with badges).
- `libraries/nestjs-libraries/src/dtos/brand-hub/visual.identity.dto.ts` -- `LOGO_KEYS`, `COLOR_ROLES`, `FONT_ROLES`, `FONT_CATALOG`, `MAX_ELEMENTS`, `elementKey`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `checkKit` messages and paths (`colors.{role}`, `fonts.{role}`, `logos.{key}`, `elements`, `elements.{i}`, `kit`); `getBrandDna` payload.
- `libraries/helpers/src/utils/custom.fetch.func.ts:82` -- no JSON content type for `FormData`.
- `apps/frontend/src/components/brand-hub/brand.document.editor.spec.tsx`, `brand-hub.component.spec.tsx`, `brand.context.export.spec.tsx` -- jsdom spec patterns (hoisted `state`, mocked hooks/`useFetch`/`useT`/toaster).
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- `brand_*` keys.
- `vitest.config.ts` -- already includes `apps/frontend/src/components/brand-hub/**/*.spec.tsx`.

## Tasks & Acceptance

**Execution:**
- `apps/frontend/src/components/brand-hub/brand.visual.identity.tsx` -- new `BrandVisualIdentity` component with the four cards, local kit state, client checks, error mapping, multipart save, read-only and empty states -- UX-DR-B2/B3/B4/B11.
- `apps/frontend/src/components/brand-hub/brand-hub.component.tsx` -- render it for `visual-identity`.
- `apps/frontend/src/components/brand-hub/brand.context.export.tsx` -- Visual Identity row value/action from `included.visualIdentity`.
- `libraries/react-shared-libraries/src/translation/locales/en/translation.json`, `pt/translation.json` -- new keys.
- `apps/frontend/src/components/brand-hub/brand.visual.identity.spec.tsx` -- jsdom tests for every matrix row: rendered cards and badges, `<img>` only (no inline `svg` from kit), dirty + Discard, FormData contents (kit JSON, part names, clear), 400 mapping incl. index remap, client HEX/weight/raster/name checks, empty, read-only, failure toast.
- `apps/frontend/src/components/brand-hub/brand-hub.component.spec.tsx`, `brand.context.export.spec.tsx` -- hub renders the screen for the tab; Included row shows "{n} values".

**Acceptance Criteria:**
- Given a Brand Editor on `/brand?tab=visual-identity`, when the screen opens, then it shows the four cards of frame `NSgPGVWrQ8` and every kit SVG is an `<img>`.
- Given edits, when Save is clicked, then exactly one PUT with a `FormData` body is sent and the Context Export key is revalidated after a 200.
- Given a 400 with `errors`, when it returns, then the banner, badges, borders and messages of frame `YYFc5SVAeR` show and Save is disabled.
- Given `canEdit` false, when the screen opens, then no upload, Save, Discard, Add or Remove control is present.
- Given a filled kit, when the Context Export opens, then the Visual Identity row shows its value count and no "Set it up".

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 29 findings — high 0, medium 7, low 14, false 8, maybe-false 0
- findings:
  - `[medium]` `[patch]` (verification-gap) Edits during an in-flight save are dropped and untested — file choosers, Remove and drop targets are now unavailable while saving; deferred-fetch spec case added.
  - `[low]` `[patch]` (verification-gap) Drag & drop never exercised — drop tests added for an empty logo slot, an element tile and read-only.
  - `[low]` `[patch]` (verification-gap) 400 without `errors[]` (cap) untested — spec case added.
  - `[medium]` `[patch]` (edge) A 404 "Graphic Element not found" only shows the generic toast — non-ok responses now toast the server message when present; the user can Discard to reload the kit.
  - `[medium]` `[patch]` (edge) Over-size files get only a generic toast (multer 413) — client 200 KB check with the server's message, same keys as the raster check.
  - `[false]` `[reject]` (edge) 400 with `errors: []` saves silently — `refuse` is only called with at least one error; unreachable.
  - `[false]` `[reject]` (edge) Error entry without a message — every server error entry carries a fixed message string.
  - `[false]` `[reject]` (edge) 200 with a non-JSON body — the route always returns `getBrandDna` JSON.
  - `[low]` `[reject]` (edge) A replaced element jumps to the end — documented 3.2 behaviour (story-notes 18, spec Design Notes).
  - `[low]` `[reject]` (edge) Several files dropped at once keep only the first — uncommon; supporting it adds branches and count checks.
  - `[low]` `[patch]` (edge) A file name over 100 characters becomes an element name the server refuses — new names are cut to 100 characters.
  - `[low]` `[patch]` (edge) Export row reads "1 values" — singular key added.
  - `[low]` `[patch]` (edge) `save` deps omit `t`/`toaster` — `fetch`, `t`, `toaster` added.
  - `[low]` `[patch]` (blind) Pluralisation inconsistent / "1 values" — same root cause as the export row; fixed there.
  - `[low]` `[patch]` (blind) Portuguese weight names left in English — translated.
  - `[medium]` `[patch]` (blind) No client-side size check — same root cause as the over-size row.
  - `[low]` `[reject]` (blind) Only four bitmap types are caught on the client — other files get the server's "This file is not an SVG." on the slot; the spec defines the client raster check.
  - `[medium]` `[patch]` (blind) Upload controls active during save lose edits — same root cause as the in-flight row.
  - `[medium]` `[patch]` (blind) Keyboard users cannot reach the file inputs — input is now `sr-only` and focusable; repeated "Replace"/"Remove" names rejected as low.
  - `[low]` `[patch]` (blind) Hook dependency lists incomplete — same as the deps row; `onDirtyChange` omission matches `BrandDocumentEditor`.
  - `[false]` `[reject]` (blind) Save overwrites another editor's kit — last-write-wins is the documented rule (story-notes 8); the API has no version check to send.
  - `[medium]` `[defer]` (blind) Google Fonts stylesheets pile up and are a new third-party request — frozen spec decision; needs a human product/privacy decision. Deferred.
  - `[low]` `[patch]` (blind) HEX without `#` is an error — six hex digits typed without `#` are stored with it.
  - `[low]` `[reject]` (blind) Only one file per Add element — same as the multi-drop row.
  - `[false]` `[reject]` (blind) Download opens a tab; elements have no Download — recorded spec decision; the frame draws no Download on element tiles.
  - `[false]` `[reject]` (blind) Frontend imports the class-validator DTO — existing pattern (`teams.component.tsx`, `login.tsx` import DTOs); the spec mandates one shared source.
  - `[low]` `[patch]` (blind) Test gaps (drop, non-errors 400, saving) — covered by the patches above; the `card()` helper fragility and blob revoke test rejected as low.
  - `[false]` `[reject]` (intent) Error banner shown for client checks, singular form, extra controls — recorded spec decisions within UX-DR-B3/B11.
  - `[false]` `[reject]` (intent) Tests are jsdom with mocks, frame fidelity unchecked — the Chrome e2e check of this run covers the real screen.

## Design Notes

Frozen decisions (unattended run):
- A Remove action on a filled logo slot is added (not drawn in the frame) because the API's `clear` is otherwise unreachable from the UI; it is an edit control, hidden in read-only.
- Client checks block Save only for what the client can know (HEX, missing weight, raster file, blank/duplicate name, count); size and SVG content are checked only by the server (`acceptSvg` stays server-only).
- The banner shows whenever an error is shown, not only after a refused save; its wording stays true because nothing is stored.
- Fonts load from Google Fonts CSS2 because the catalog is Google Fonts; no CSP blocks it today. Only the two chosen family+weight pairs are requested.
- Download uses the public file URL with `target="_blank"`; browsers ignore `download` across origins, so it may open the SVG in a new tab.
- Element names are edited inline in the tile; a replaced element keeps its local position but the server moves it to the end on save (documented in 3.2).

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all specs pass (11 files / 264 tests before this story, plus the new ones).
- `./node_modules/.bin/tsc --noEmit -p apps/frontend/tsconfig.json` -- expected: no errors in `components/brand-hub/`.

**Manual checks (if no CLI):**
- `/brand?tab=visual-identity` on a backend with this tree: filled, empty, error (bad HEX + PNG) and read-only states match frames `NSgPGVWrQ8`, `YYFc5SVAeR`, `j8-EAhPqXX`.

## Auto Run Result

Status: done

**Summary:** The Brand Hub "Visual Identity" tab now renders `BrandVisualIdentity` (frames `NSgPGVWrQ8`, `YYFc5SVAeR`, `j8-EAhPqXX`): four cards (Logos with `<img>` previews, Replace/Download/Remove and dashed drop slots; Typography with catalog family/weight selects and a sample in the chosen font; six HEX swatches; Graphic Elements tiles with an Add element tile), a local draft with "Unsaved changes", Discard and one multipart `PUT /brand-hub/visual-identity`. Client checks (HEX, missing weight, raster or over-200 KB file, blank/duplicate name, count) and server `errors[].path` share keys; `elements.{i}` is remapped to the element that was sent at that index. Errors show the banner, per-card "N error" badges, red borders and inline messages and disable Save. Read-only hides every edit and upload control. The Context Export "Included" row shows "{n} values" when the kit is filled.

**Files changed:**
- `apps/frontend/src/components/brand-hub/brand.visual.identity.tsx` -- new screen.
- `apps/frontend/src/components/brand-hub/brand.visual.identity.spec.tsx` -- new jsdom spec (every matrix row, drop, in-flight save, failure toasts).
- `apps/frontend/src/components/brand-hub/brand-hub.component.tsx` (+ spec) -- renders the screen for the tab, dirty guard.
- `apps/frontend/src/components/brand-hub/brand.context.export.tsx` (+ spec) -- Visual Identity row value/action.
- `apps/frontend/src/components/brand-hub/brand.document.editor.tsx` -- narrowed `dataKey` type (type error left by 3.2's `BrandDna` change).
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- new `brand_*` keys.

**Review findings:** 29 findings in the review pass (0 high, 7 medium, 14 low, 8 false). Patched: controls and drops disabled during a save; drop, non-errors 400 and 404 toasts tested; server message toasted for any failure; client 200 KB check; 100-character new element names; "1 value"; hook deps; pt weight names; focusable `sr-only` file input; HEX without `#`. Deferred: Google Fonts runtime request (human decision). Rejected: see the triage log (replace moves to end and last-write-wins are documented 3.2 behaviour; multi-file drop; other non-SVG files; Download across origins; DTO import pattern; impossible server bodies). Post-workflow code-review: patched drops in read-only navigating away (always `preventDefault`); rejected stale-draft overwrite and replace-to-end (documented, deferred-work entry for the stale draft), unknown stored family (catalog-only writer), `.gitignore` (pre-existing, not this story); deferred English server messages. Pattern check: error text uses `text-red-400` like the form components; singular key renamed `brand_kit_errors_one`; kept native selects/inputs (compact grid cells, `Select` is form-bound), the hand-rolled drop (per-slot targets) and the "Unsaved changes" indicator (drawn in the frame).

**Follow-up review recommendation:** true -- this pass patched 5 medium entries (in-flight edits, 404/413 toasts, client size check, keyboard-focusable input; the size row twice). Unverified risk: the `sr-only` file input inside a label was not checked with a real keyboard in a browser.

**Verification:** `vitest run --config vitest.config.ts` -- 12 files, 290 tests passed. Frontend `tsc --noEmit` -- 0 errors; backend `tsc` -- 7, same as HEAD (no backend change). ESLint not run (known config crash). Chrome on the running frontend (4200) with this tree's backend on 3100 (in-tab fetch redirect, user's session, no save that stores data): empty state matched `j8-EAhPqXX` in pt; chosen SVG logo and element previewed via `<img>`, fonts rendered in Plus Jakarta Sans 600 / Inter 400, `612bd3` accepted; Save with a script SVG in Monochrome returned the server 400 mapped to the slot ("This SVG contains a script or event handler."), plus a client HEX error gave "2 itens…", "1 erro" badges, "Sem prévia" and Save disabled; Discard restored the empty kit; mocked `canEdit: false` removed Save, Discard and every file input and disabled the selects. Nothing was stored; server stopped, tab closed.

**Residual risks:** a stale draft overwrites another editor's newer kit (last-write-wins); server-only refusals are shown in English; Google Fonts is a new third-party request.
