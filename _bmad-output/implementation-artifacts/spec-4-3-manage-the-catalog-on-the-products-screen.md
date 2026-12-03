---
title: 'Manage the catalog on the Products screen'
type: 'feature'
created: '2026-12-02'
status: 'done'
baseline_revision: 'e1c30268f4de57a703fc1c8b2f0fc2ebd4163aac'
review_loop_iteration: 0
followup_review_recommended: true
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-4-context.md'
  - '{project-root}/CLAUDE.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** Products and their assets can only be managed through the API (4.1, 4.2); the Brand Hub "Products" tab is still the "not available yet" placeholder, so a Brand Editor cannot maintain the catalog (UX-DR-B6, B7, B8, B11).

**Approach:** Build the Products tab in `apps/frontend/src/components/brand-hub/` on the existing routes: a list of cards with an Active toggle, an editor pane with the Visual Identity local-draft pattern (Save/Discard/"Unsaved changes"), an "Add a product" modal with per-file upload results and retry/Remove, the existing "Are you sure?" dialog for delete, an empty state and a read-only view. No backend change.

## Boundaries & Constraints

**Always:**
- **Data:** one new SWR hook `useBrandProducts` (key `brand-hub-products`, `GET /brand-hub/products`) in `brand-hub.hooks.ts`, with `BrandProduct`/`BrandProductAsset` types matching `toProduct` (`id, name, description, valueProposition, active, createdAt, updatedAt, updatedBy, assets[{id, kind, name, contentType, url}]`). Every write calls the list `mutate` and `useBrandExport().mutate`.
- **Fields:** `react-hook-form` + `classValidatorResolver(CreateProductDto)` (modal) / `classValidatorResolver(ProductDto)` (editor) — the DTO messages, including `hasPain`'s, show under the fields. Native inputs styled like `brand.visual.identity.tsx`. Value Proposition is a monospace `<textarea>` with a "Markdown" badge; the modal prefills `## Pains it solves\n-`.
- **Server errors:** a 400 with `errors[]` maps `path` (`name`, `description`, `valueProposition`) to the field; any other refusal (cap, 50 limit, 404) shows its `message` in the toaster (warning), or the fallback "The changes could not be saved.".
- **Active:** the card toggle and the editor's Active toggle both call `PATCH /brand-hub/products/:id/active` at once (never part of the draft, never sent in `PUT`). The modal's Active row is the `active` of `POST`, on by default. A refused toggle toasts the server message and leaves the list unchanged.
- **Assets (client pre-checks, before any request):** PNG/JPG/WebP (by MIME or extension) over `ASSET_MAX_BYTES` → "This file is {n} MB. The limit is 10 MB per file." (`n` = MB rounded up to one decimal, no trailing `.0`); SVG over 200 KB → "This SVG is over 200 KB. Upload a smaller file."; any other type → "Videos are not supported here. Upload an image (PNG, JPG, WebP or SVG)."; files beyond `MAX_ASSETS` (saved + queued) → "A product can hold at most 20 assets.". A pre-checked file is listed with its message and Remove and is never sent; Save / Add product stays disabled while one is listed. Constants come from `product.dto.ts` (`import 'reflect-metadata'`); never import `accept.svg.ts`.
- **Kind:** every queued file shows a Reference/Cutout tag the user can switch; default Reference. Sent as the multipart field name (`reference`/`cutout`) to `POST /brand-hub/products/:id/assets` in one `FormData` through `useFetch`.
- **Upload results:** map `files[i]` back to the i-th sent file: success → the file leaves the queue (it is now a saved asset); error → it stays with the server message and Remove. A whole-request failure (400/404/413) puts its message on every sent file.
- **Editor draft:** fields + queued files + saved assets marked for removal. Save runs `PUT` (only if fields changed; a refusal stops here), then `DELETE …/assets/:fileId` per removed asset, then one `POST …/assets` for queued files. Discard resets everything. "Unsaved changes" + `onDirtyChange` like Visual Identity; selecting another card while dirty asks the same "Leave without saving?" dialog the tab switch uses.
- **Modal:** "Add product" `POST`s, then uploads queued files. All uploaded → close, select the new Product. Some fail → the Product stays (list revalidated), the modal switches to the result state: "{x} of {y} uploaded", each failed file with its message and Remove, plus "Retry" (re-sends the remaining failed files) and "Done".
- **Delete:** `deleteDialog` with "Are you sure you want to delete {name}? Its description, value proposition and {n} media files will be removed, and it will no longer appear in the context export. This cannot be undone." and the dialog's default "Yes, delete it!" / "No, cancel!"; then `DELETE`, revalidate, select the first remaining Product.
- **States:** empty (frame `7FrokiAU-K`, "No products yet" + "Add a product" when `canEdit`); read-only when `!canEdit`: no Add, toggles shown disabled, fields read-only, no Add file / Remove / Save / Discard / Delete.
- **Images** (cards' thumbnail = first asset, tiles, queue previews of image files) only through `<img>`.
- **Context Export:** the Products "Included" row gets an "Add one" action opening the `products` tab (`BrandExportLinkTab` gains `'products'`).
- Every string through `useT`, with en and pt entries.

**Never:** No backend, DTO or schema change. No Uppy, `/media` or `MediaService`. No npm UI component. No `--color-custom*` / `customColor*` classes (so no `Slider`; a native `role="switch"` button). No raw HTML rendering of Markdown. No organization id sent by the client.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| List | 3 products, first selected | "Products (3)", cards with thumbnail/name/description/toggle, editor filled | — |
| Toggle | click a card's toggle | `PATCH /brand-hub/products/:id/active {active:false}`, list + export revalidated | cap 400 → toast |
| Edit + save | change name, add a PNG (cutout), remove an asset | `PUT` then `DELETE …/assets/:fileId` then `POST …/assets` (field `cutout`); draft cleared | 400 `errors[{path:'name'}]` → under Name, nothing else sent |
| Pre-check | 12 MB PNG, MP4, 210 KB SVG, 21st file | each listed with its message; no request; Save disabled | Remove clears it |
| Modal partial | 3 files, server fails 2 | Product created; "1 of 3 uploaded", 2 failed rows with Remove; Retry re-sends 2 | Done closes |
| Modal invalid | empty name, VP only `## Pains it solves\n-` | "Name is required." and "Write at least one pain this product solves." under the fields; no request | — |
| Delete | Delete product, confirm | dialog text with name and asset count; `DELETE`, next product selected | cancel → nothing |
| Empty | no products | "No products yet" + "Add a product" | read-only → no button |
| Read-only | `canEdit:false` | no add/toggle/upload/save/discard/delete; fields read-only | — |

</intent-contract>

## Code Map

- `apps/frontend/src/components/brand-hub/brand-hub.component.tsx` -- replace the `products` placeholder with `<BrandProducts key={tab} onDirtyChange={setDirty} />`; `confirmLeave` logic to mirror for card switching; `BrandSectionPlaceholder` becomes unused (remove it and its key only if unused).
- `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts` -- add types + `useBrandProducts` (pattern: `useBrandDna`).
- `apps/frontend/src/components/brand-hub/brand.visual.identity.tsx` -- reference for draft/dirty, `Badge`, `ErrorText`, `FileChooser`/`dropHandlers`, `PlusIcon`, blob-URL previews and revocation, `linkClass`, header with Unsaved/Discard/Save, `toaster` error fallback. Copy the patterns; do not refactor this file.
- `apps/frontend/src/components/brand-hub/brand.context.export.tsx` -- `BrandExportLinkTab` (~15), Products `IncludedRow` (~328) gains the action.
- `libraries/nestjs-libraries/src/dtos/brand-hub/product.dto.ts` -- `ProductDto`, `CreateProductDto`, `ASSET_KINDS`, `MAX_ASSETS`, `ASSET_MAX_BYTES` (read-only).
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `toProduct` (~738) response shape; `refuse` (~396) error shape; asset message texts (read-only reference).
- `apps/frontend/src/components/layout/new-modal.tsx` -- `useModals().openModal({ title, withCloseButton, children })`, `closeCurrent` (pattern: `settings/signatures.component.tsx`).
- `libraries/react-shared-libraries/src/helpers/delete.dialog.tsx` -- `deleteDialog(message, confirm?, title?, cancel?)`.
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- append keys after the last `brand_*` entry.
- `apps/frontend/src/components/brand-hub/brand.visual.identity.spec.tsx` -- jsdom spec mocking pattern (hooks, `useFetch`, `useT`, toaster).

## Tasks & Acceptance

**Execution:**
- `brand-hub.hooks.ts` -- `BrandProduct`, `BrandProductAsset`, `useBrandProducts`.
- `brand.products.tsx` (new) -- `BrandProducts` screen (list, editor pane, empty, read-only), `AddProductModal`, the asset queue helpers (pre-check, kind tag, results mapping) shared by both.
- `brand-hub.component.tsx` -- mount `BrandProducts`.
- `brand.context.export.tsx` -- `'products'` link tab and "Add one" action.
- `translation.json` (en, pt) -- all new keys.
- `brand.products.spec.tsx` (new) -- every I/O matrix row with mocked hooks/fetch/modals/deleteDialog; plus the export row action in `brand.context.export.spec.tsx`.

**Acceptance Criteria:**
- Given the Products tab with Products, when it opens, then it shows "Products (N)", "Add a product", the cards and the editor pane with Name, Active, Description, Value proposition + "Markdown", Media assets tiles tagged Reference/Cutout, "Add file", Delete product, Discard and Save changes.
- Given "Add a product", when the modal opens, then Name, Description, the prefilled Value proposition, the drop zone "Optional. You can add them later.", the Active row "Active products are included in the context export.", "Add product" and "Cancel" are shown.
- Given any write succeeds, when it returns, then the export SWR key is revalidated.
- Given `canEdit` false, when the screen opens, then no control that writes is rendered or enabled.

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 36 findings — high 0, medium 6, low 25, false 2, maybe-false 3
- findings:
  - `[medium]` `[patch]` (blind) the modal's X after a create (partial view or mid-upload) never selects the new Product — `onCreated` now runs right after the POST succeeds; `finish` only closes.
  - `[low]` `[reject]` (blind) Retry/Save resend files the server refused for good — the user sees each message and has Remove; re-sending only repeats the same message, telling final from transient refusals needs new API surface.
  - `[low]` `[reject]` (blind) blank tab when the list or permissions request fails — same `return null` as Visual Identity and the document editor; a shared error state is a cross-screen change.
  - `[low]` `[patch]` (blind) a persisted PUT followed by a throw skips revalidation — `onSaved` now runs in `finally` whenever a write happened.
  - `[low]` `[patch]` (blind) one toast per failed asset delete — failures are collected into one toast.
  - `[low]` `[reject]` (blind) leaving while a save is in flight — the confirmation still asks; needs a busy channel from the editor for a rare race.
  - `[low]` `[reject]` (blind) draft dropped when the selected Product is deleted elsewhere — needs another member deleting it mid-edit; the Product is gone, so the draft could not be saved anyway.
  - `[low]` `[reject]` (blind) a switch nested in a `role="button"` card — keyboard handled (Enter/Space on the switch no longer reach the card); a listbox rewrite is not a direct correction.
  - `[low]` `[patch]` (blind) Value proposition has no `maxLength` (DTO 4,000) — `maxLength={4000}` added; the copied 100/500 literals are rejected (they match the DTO, same practice as `MAX_SVG_BYTES` in Visual Identity).
  - `[low]` `[reject]` (blind) the editor's partial upload has no "x of y" summary — the spec asks the summary only in the modal; failed tiles show their messages.
  - `[low]` `[reject]` (blind) the modal revalidates twice — two cheap GETs on create; harmless.
  - `[low]` `[patch]` (blind) dead null guard in `useRefusal` — removed.
  - `[low]` `[patch]` (blind) Context Export became the hub's catch-all branch — explicit `context-export` branch restored.
  - `[low]` `[reject]` (blind) missing tests for drag-and-drop, Enter/Space on cards, network-level toggle failure, empty-state add, X/Cancel, confirmed tab leave — the essential failure paths are covered by the verification-gap patches below; these are thin DOM wiring.
  - `[medium]` `[patch]` (edge) dirty flag cleared by "Leave" before Add, then the modal cancelled, leaves the draft on screen unguarded — a confirmed leave now remounts the editor (draft dropped, as the user chose).
  - `[low]` `[patch]` (edge) files dropped into the modal during the POST are lost — the chooser is hidden while saving.
  - `[medium]` `[patch]` (edge) Enter in a modal field during the POST sends a second POST — `submit` returns early while saving (ref).
  - `[medium]` `[patch]` (edge) keyboard double activation of Save uploads files twice — Save is disabled while saving and `run` returns early.
  - `[medium]` `[patch]` (edge) keyboard double activation of Retry uploads twice — same guard on Retry.
  - `[medium]` `[patch]` (edge) X during create/partial view — same root cause as the blind X row, same fix.
  - `[low]` `[reject]` (edge) blank tab on a failed GET — duplicate of the blind row, same reason.
  - `[low]` `[reject]` (edge) draft dropped when the selected Product disappears — duplicate of the blind row.
  - `[low]` `[reject]` (edge) leave confirmed while saving still applies the save — duplicate of the blind row.
  - `[false]` `[reject]` (edge) delete selects the first Product, not the neighbour — the spec says "select the first remaining Product"; that is what happens.
  - `[low]` `[patch]` (edge, claim) a persisted PUT reported as failed skips revalidation — same as the blind `finally` row.
  - `[low]` `[patch]` (verification-gap) failed asset DELETE during Save untested — test added.
  - `[low]` `[patch]` (verification-gap) whole-request upload failure untested — editor and modal tests added (400 and rejected fetch).
  - `[low]` `[patch]` (verification-gap) failed product delete untested — test added.
  - `[low]` `[patch]` (verification-gap) selection of the created Product untested — test added, including a create with no files.
  - `[low]` `[patch]` (verification-gap) editor validation untested (filed as defer) — cheap test added instead.
  - `[maybe-false]` `[reject]` (verification-gap other) modal X skips `finish` — same as the blind X row, fixed there.
  - `[maybe-false]` `[reject]` (verification-gap other) unhandled rejection of `changed()` in toggle — SWR's bound `mutate()` revalidation does not reject by default; would only be low.
  - `[low]` `[patch]` (intent) read-only view still renders disabled Active switches although the story says "without … toggle" — read-only shows an "Active"/"Inactive" badge instead.
  - `[false]` `[reject]` (intent) "1 media files" — the wording is the story's own template.
  - `[maybe-false]` `[reject]` (intent) Figma fidelity, the real dialog and the pt locale are not exercised by the unit tests — settled by the Chrome end-to-end check and key parity by inspection; would only be low.
  - `[low]` `[reject]` (intent) additions beyond the story (card/Add leave guards, "Add one" export link) — small, tested, and consistent with the 2.6 note to update the Included card.

### 2026-12-02 — Code review pass (code-review skill, after the patches)
- verdicts: 8 findings — high 0, medium 1, low 4, false 1, maybe-false 0, out-of-scope 2
- findings:
  - `[medium]` `[patch]` a confirmed "Leave" before Add, then a cancelled modal, still threw the draft away — "Add a product" no longer asks; a draft in the editor is kept and the created Product is only selected when the editor is clean (supersedes the review-pass remount fix).
  - `[low]` `[reject]` draft dropped when the selected Product is deleted elsewhere — same as the review-pass row; recorded in deferred-work.md.
  - `[low]` `[patch]` removed assets reappear and stored files vanish until the list refetch ends — `removed`/`queue` are now updated after `onSaved()`.
  - `[out-of-scope]` `[reject]` `.gitignore` `uploads` pattern — pre-existing local change, not part of this story and never staged.
  - `[false]` `[reject]` "Videos are not supported here" for a GIF/PDF — FR-15 wording and the server's own message (4.2 frozen decision).
  - `[low]` `[patch]` Context Export "Add one" when Products exist but none is active — the action reads "Manage products".
  - `[out-of-scope]` `[reject]` "1 media files" — the story's literal template.
  - `[low]` `[reject]` switch nested in a card button — same as the review-pass row.
- pattern check (CLAUDE.md): one mismatch fixed — `toggle` and `remove` now use try/catch with the `brand_save_failed` fallback like the sibling screens instead of `.catch((): null => null)`. Everything else (modal, form resolver, dialogs, buttons, hooks, specs, translations, tokens) matches.

## Design Notes

Frozen decisions (unattended run, conservative choices):
- **Assets are part of the editor draft** (uploaded/removed on Save, reverted by Discard), matching the frame's Save/Discard and the Visual Identity pattern; Active is not, because the API keeps it on its own route.
- **Pre-checked files block Save/Add product** until removed: nothing is sent silently without the user seeing it.
- **Default kind Reference:** the bytes cannot say whether an image is a cutout; the user switches the tag.
- **DTO messages are shown as-is** (English, like the server's per-file messages and other `classValidatorResolver` forms in the app); the screen's own strings go through `useT`.
- **The modal closes only when every file is stored**; a partial failure keeps the created Product and offers Retry/Remove/Done, so no hidden orphan or duplicate Product is created by a second "Add product".

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all pass (was 14 files, 360 tests).
- `./node_modules/.bin/tsc --noEmit -p apps/frontend/tsconfig.json` -- expected: no new errors in brand-hub files.

**Manual checks:**
- Chrome at `http://localhost:4200/brand?tab=products`: filled, empty, error (pre-check + server) and read-only states.

## Auto Run Result

Status: done

**Summary:** The Brand Hub "Products" tab replaces the "not available yet" placeholder. It lists the Products as cards (thumbnail, name, description, Active switch calling `PATCH …/active`), shows an editor pane (Name, Active, Description, Value proposition with a "Markdown" badge, Media assets tiles tagged Reference/Cutout, "Add file", Delete product, Discard, Save changes) with the Visual Identity draft pattern, an "Add a product" modal (prefilled Value proposition, drop zone, Active row, per-file results "{x} of {y} uploaded" with Remove/Retry/Done), the existing "Are you sure?" dialog for delete, the empty state and a read-only view (Active/Inactive badge, no write control). Files are pre-checked on the client (10 MB raster, 200 KB SVG, type, 20 assets) and sent as one `FormData` whose part names are the kinds. Every write revalidates the list and the export. No backend change.

**Files changed:**
- `apps/frontend/src/components/brand-hub/brand.products.tsx` (new): the screen, editor, modal and asset queue helpers.
- `apps/frontend/src/components/brand-hub/brand.products.spec.tsx` (new): every I/O matrix row plus the review cases.
- `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts`: `BrandProduct`, `BrandProductAsset`, `useBrandProducts`.
- `apps/frontend/src/components/brand-hub/brand-hub.component.tsx`: mounts `BrandProducts`, drops the unused placeholder.
- `apps/frontend/src/components/brand-hub/brand.context.export.tsx`: `products` link tab and the "Manage products" action on the Included row.
- `brand-hub.component.spec.tsx`, `brand.context.export.spec.tsx`: updated.
- en/pt `translation.json`: new keys; `brand_section_not_available` removed (no longer used).

**Review:** review pass 36 findings (high 0, medium 6, low 25, false 2, maybe-false 3); code-review pass 8 findings (medium 1, low 4, false 1, 2 out of scope). Patched: double-send guards (Save, Retry, Add product), new Product selected right after the POST, draft handling around "Add a product", files chooser hidden while saving, revalidation after a persisted write, one toast for failed asset removals, Value proposition `maxLength`, read-only badge instead of a disabled switch, explicit Context Export branch, state cleared after refetch, export action label, try/catch alignment, and new tests for every failure path. Deferred (deferred-work.md): nameless saver shown as "a former member", draft lost when another member deletes the open Product, no CI step. Rejected findings and reasons are in the triage log. Patched entries by verdict: medium 6 (review) + 1 (code review), low 11.

**Follow-up review recommended:** true — several medium guards (busy refs on Save/Retry/Add product, the modal X after a create, keeping a draft while a Product is created) are proven only by jsdom specs with mocked modals; the real modal manager's close path was not driven in Chrome.

**Verification:**
- Vitest: 15 files, 394 tests, all pass (before: 14 files, 360 tests).
- `tsc` frontend: 0 errors; backend: 7 errors, the HEAD baseline.
- ESLint: config crashes on load ("Converting circular structure to JSON"), not run.
- Chrome (pt locale, user's session on the running frontend :4200, API calls redirected in-page to this tree's backend on :3100): empty state; "Manage products" link from Context Export; modal with DTO errors ("Name is required.", "Write at least one pain this product solves."); pre-check of a .mov ("Vídeos não são aceitos aqui…") blocking "Adicionar produto"; create with a PNG (Reference) and an SVG (Cutout); edit description + remove an asset + Save; card toggle off; read-only view (permissions mocked in-page) with "Inativo" badges and no write controls; delete dialog text and delete back to the empty state. The test Product row was hard-deleted with Prisma afterwards; its raster was removed by the asset removal. SVG previews showed broken in this setup only because their URLs point at the stale backend on :3000.

**Residual risks:**
- A failed list/permissions request leaves the tab blank (same as the sibling screens).
- "Delete product" has no busy state; the confirmation dialog sits in front of each click.

