---
title: 'Save the Visual Identity kit through the API'
type: 'feature'
created: '2026-12-02'
status: 'done'
baseline_revision: '67454b6140bc4e49f21e1d6302b776fa59b0ecaf'
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-3-context.md'
  - '{project-root}/CLAUDE.md'
warnings: [oversized]
deferred:
  - summary: >-
      Multer refuses a part over 1 MB or a 25th part with its own 413/400 body, without the errors[] shape, and no test covers these limits.
    evidence: |-
      AnyFilesInterceptor limits in the controller; the 200 KB and 20-element checks in the service still refuse the content. Mapping MulterError to { message, errors } needs an exception filter or a custom interceptor, and testing it needs a real multipart request harness the suite does not have.
    location: >-
      apps/backend/src/api/routes/brand-hub.controller.ts
    severity: medium
  - summary: >-
      The Context Export "Included" card still shows "Set it up" for Visual Identity even when the kit is filled.
    evidence: |-
      included.visualIdentity { lines } is now served and the empty check uses it; the card row belongs to Story 3.3's screen work.
    location: >-
      apps/frontend/src/components/brand-hub/brand.context.export.tsx
    severity: low
  - summary: >-
      GET /brand-hub reads every Logo and Graphic Element svgContent (up to 24 x 200 KB) only to report file sizes.
    evidence: |-
      Frozen spec decision because no size column exists; a size column written by createSvgFile would remove the read.
    location: >-
      libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts
    severity: medium
  - summary: >-
      elementKey follows FR-21 literally, so keys keep edge dashes, accented letters are dropped and names in non-Latin scripts all become "-" and are refused as duplicates.
    evidence: |-
      FR-21 defines the key as lowercase with every run of non a-z0-9 replaced by "-". Normalising (NFKD, trimming dashes, a fallback key) changes the export contract and needs a human decision before launch.
    location: >-
      libraries/nestjs-libraries/src/dtos/brand-hub/visual.identity.dto.ts
    severity: medium
  - summary: >-
      A large kit save runs up to about 44 sequential writes inside one interactive transaction with Prisma's default 5 s timeout.
    evidence: |-
      Unverified. A timing run of a 20-element plus 4-logo save against a slow database would settle whether P2028 can occur.
    location: >-
      libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts
    severity: medium (unverified)
---

<intent-contract>

## Intent

**Problem:** A Brand Editor cannot store the Visual Identity kit (four Logo Slots, two Font Roles, six Color Roles, up to 20 Graphic Elements), so the Context Export has no `## Visual Identity` section (FR-7–FR-12, FR-21, FR-22).

**Approach:** Add `PUT /brand-hub/visual-identity`, one multipart request with a JSON `kit` field plus one SVG part per changed Logo Slot or Graphic Element. Every check runs before `withOrgWriteLock` and a refusal returns all problems at once; a valid kit is written in one transaction that hard-deletes replaced or removed files. The snapshot, renderer, `GET /brand-hub` and the export payload learn the kit.

## Boundaries & Constraints

**Always:**
- **Schema (additive):** `BrandDna` gains `visualIdentity Json?`, `visualIdentityUpdatedAt DateTime?`, `visualIdentityUpdatedById String?` with relation `visualIdentityUpdatedBy User? @relation("visualIdentityUpdatedBy", …, onDelete: SetNull)` and `@@index([visualIdentityUpdatedById])`; `User` gains only the back-relation `visualIdentityUpdates`. Applied with `prisma db push`.
- **Stored JSON:** `{ v: 1, colors: { primary, secondary, accent, background, surface, text }, fonts: { headings, body } }`; each color is uppercase `#RRGGBB` or `null`, each font `{ family, weight }` or `null`. A kit with every color and font empty stores SQL `NULL` (`Prisma.DbNull`). Logos and elements live only in `BrandFile`.
- **Font catalog:** one JSON `libraries/nestjs-libraries/src/dtos/brand-hub/brand.fonts.json`, `[{ family, weights: number[] }]`, ~30 Google Fonts families with the weights Google serves (100–900 only), including at least Inter, Plus Jakarta Sans, Roboto, Open Sans, Lato, Montserrat, Poppins, Nunito, Raleway, Work Sans, DM Sans, Manrope, Source Sans 3, Playfair Display, Merriweather, Lora, Space Grotesk, IBM Plex Sans, Rubik, Outfit. The DTO file exports it as `FONT_CATALOG` for the UI and validation.
- **Element key:** `elementKey(name)` = `name.toLowerCase().replace(/[^a-z0-9]+/g, '-')`, exported once from the DTO file and used by both the duplicate check and the renderer.
- **Request contract:** multipart; field `kit` is a JSON string validated against `VisualIdentityDto` (`libraries/nestjs-libraries/src/dtos/brand-hub/visual.identity.dto.ts`, class-validator) by the service with `plainToInstance` + `validate` (the posts service pattern). `kit = { colors: {role?: string|null}, fonts: {role?: {family, weight}|null}, clear?: LogoKey[], elements: [{ id?: string, name: string }] }` where `LogoKey` is `primary|icon|lightBackground|monochrome` (slots `LOGO_PRIMARY|LOGO_ICON|LOGO_LIGHT|LOGO_MONO`). File parts are named by their error path: `logos.{key}` for a Logo Slot, `elements.{index}` for the element at that index of `kit.elements`. `kit.elements` is the full desired list: an existing element missing from it is removed; one with `id` keeps its file unless a part is sent (replace); one without `id` is new and needs a part.
- **Errors (400, nothing stored):** `{ message: "{n} things need fixing before you can save", errors: [{ path, message }] }` ("1 thing needs fixing before you can save" when n = 1). Paths and messages:
  - `colors.{role}`: not `#` + 6 hex → "Use 6 characters, 0–9 and A–F. Example: #D82D7E". Empty string or `null` means empty.
  - `fonts.{role}`: family not in the catalog → "Choose a font from the list."; family without weight → "Choose a weight for the {Role} font." (`Headings`/`Body`); weight the family lacks → "{family} does not come in weight {weight}."; weight without family → "Choose a font from the list.".
  - `logos.{key}` / `elements.{i}`: PNG/JPG/WebP/GIF bytes → "{file} is a {PNG|JPG|WebP|GIF}. This slot only accepts SVG files."; otherwise the `acceptSvg` refusal message (UTF-8 decode first).
  - `logos.{key}`: a part and a `clear` for the same slot → "Clear the slot or upload a file, not both."
  - `elements`: more than 20 → "You can add at most 20 Graphic Elements."
  - `elements.{i}`: empty/blank name → "Give this element a name."; over 100 characters → "Use at most 100 characters."; a line break → "Use one line for the name."; key equal to an earlier element's → "An element with this name already exists."; new element without a part → "Upload an SVG file for this element."; the same `id` twice → "This element is listed twice."
  - Any other part name, or a second part with the same name → that part's field name with "This file does not belong to a logo slot or an element."
  - Malformed shapes (wrong types) are reported per class-validator property path. A missing or non-JSON `kit` → 400 with the same body shape and path `kit`.
- **Order of work:** permissions (`assertCanEdit`, 403) → validation of everything above → `withOrgWriteLock`. Inside: load snapshot with `tx`; an element `id` that is not an `ELEMENT` file of this Organization → 404 "Graphic Element not found"; build the next snapshot in memory (new files use a 43-character placeholder token, exact size); cap check like `assertWithinCap` (same message); then write via `tx`: delete replaced/cleared logo rows and replaced/removed element rows (`organizationId` scoped), rename kept elements, create new SVG files through `BrandHubService.createSvgFile` (new elements get `createdAt` = now + index ms so they keep request order after all existing elements), update `visualIdentity` + `visualIdentityUpdatedAt/ById` (always, even for file-only changes). Never writes Brand Voice or Positioning columns.
- **Multer:** `AnyFilesInterceptor({ limits: { fileSize: 1 MB, files: 24 } })` with multer's default memory storage; never `streamUploadOptions`, `MediaService` or the upload provider. Over-limit parts get multer's own error.
- **Snapshot / renderer:** `BrandSnapshot` gains `visualIdentity: { colors, fonts } | null`, `logos: Partial<Record<LogoKey, { id, name, svgToken }>>`, `elements: { id, name, svgToken }[]` (ordered `createdAt, id`). `loadSnapshot` reads them with `organizationId` filters and selects no `svgContent`. `render` adds `## Visual Identity` after Positioning with `- key: value` lines in FR-21 order; URL = `${process.env.NEXT_PUBLIC_BACKEND_URL}/public/brand-files/${svgToken}.svg`; no heading when no line.
- **Reads:** `GET /brand-hub` adds `visualIdentity: { colors, fonts, logos: { key: { id, name, url, size } | null }, elements: [{ id, name, url, size }], updatedAt, updatedBy }` (size = UTF-8 bytes; display name only). `GET /brand-hub/export` `included` adds `visualIdentity: { lines } | null`, and the Context Export screen's empty check counts it. `PUT /brand-hub/visual-identity` returns `getBrandDna`.
- Controller → Service → Repository; repository methods are `organizationId`-first and return only `select`ed fields. Route uses `@RequireLoadedOrg()`. Logs, if any, hold Organization id, action and sizes only.

**Never:**
- No UI beyond the export empty check (Story 3.3). No raster storage, `IUploadProvider`, `MediaService` or `Media`. No change to `acceptSvg` or its refusal rule. No `@CheckPolicies`. No reading the Organization from body or headers. No SVG text in logs or error messages.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| First kit | colors `#612bd3`, fonts Inter 400, `logos.primary` part, one element "Card Stack" with part | 200; stored `#612BD3`; 2 `BrandFile` rows; export lines `colors.primary`, `fonts.headings: Inter 400`, `logos.primary: …/public/brand-files/<43>.svg`, `elements.card-stack: …` | No error expected |
| Keep | Second save with no parts, same element ids | Same tokens; attribution updated | No error expected |
| Replace / clear | `logos.primary` part; `clear: ['icon']` | Old primary and icon rows deleted; old tokens → `getSvgFile` null | No error expected |
| Element replace | Existing element id with a part | Row replaced, new token, moves to the end of `elements.*` | No error expected |
| Two errors | HEX `#12345` + PNG on `logos.monochrome` | 400 "2 things need fixing…", paths `colors.primary`, `logos.monochrome`; DB unchanged; lock not taken | Structured 400 |
| Fonts | Inter no weight; Lora 900 | "Choose a weight for the Headings font."; "Lora does not come in weight 900." | Structured 400 |
| Elements | 21 entries; "Card Stack" + "card-stack" | "You can add at most 20…"; second gets "An element with this name already exists." | Structured 400 |
| Cap | Kit pushing export over 60,000 and above current | 400 with FR-28 message, nothing stored | HttpException 400 |
| Isolation | A sends B's element id | 404, B's rows unchanged; A's saves never touch B's files | 404 |
| Non-editor / stale | USER member; missing `x-loaded-org` | 403; 409 | Existing guards |

</intent-contract>

## Code Map

- `libraries/nestjs-libraries/src/database/prisma/schema.prisma:746` -- `BrandDna`; `User` back-relations at ~124.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- `loadSnapshot`, `getBrandDna`, `saveBrandVoice` (tx + `select: { id: true }` write pattern), `createSvgFile` (add optional `createdAt`).
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `assertCanEdit`, `assertWithinCap` (reuse its message; generalise to take a full next snapshot), `displayName`, `createSvgFile`, `getSvgFile`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts` -- `render` (add section), `getExportPayload` (`included`).
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.snapshot.ts` -- extend type.
- `libraries/helpers/src/utils/accept.svg.ts` -- `acceptSvg(text) → { svg } | { error }` (server-only, never imported by frontend code).
- `libraries/nestjs-libraries/src/database/prisma/posts/posts.service.ts:1066` -- `plainToInstance` + `validate` pattern.
- `libraries/nestjs-libraries/src/dtos/posts/providers-settings/youtube.settings.dto.ts` -- custom class-validator decorator pattern.
- `apps/backend/src/api/routes/brand-hub.controller.ts` -- add the route; `media.controller.ts:88` for interceptor usage.
- `apps/backend/tsconfig.json` -- lacks `resolveJsonModule` (only `tsconfig.build.json` has it); add it so `tsc --noEmit` accepts the catalog import.
- `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts`, `brand.context.export.tsx:126` -- `BrandExport.included` type and empty check.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/test/two-orgs.fixture.ts` -- fixture (already deletes `BrandFile` rows).
- Specs to extend/copy: `brand-hub.service.spec.ts` (controller + `ValidationPipe` + isolation patterns), `brand.context.service.spec.ts` (`snapshot()` helper must gain the new fields), `brand.files.spec.ts` (serving via `getSvgFile`).

## Tasks & Acceptance

**Execution:**
- `libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- add the three columns, relation, index, back-relation; `prisma db push` + generate -- AD-5.
- `libraries/nestjs-libraries/src/dtos/brand-hub/brand.fonts.json` -- the catalog -- story-notes 24.
- `libraries/nestjs-libraries/src/dtos/brand-hub/visual.identity.dto.ts` -- `VisualIdentityDto` and nested DTOs, `LOGO_KEYS`, `COLOR_ROLES`, `FONT_ROLES`, `FONT_CATALOG`, `elementKey`, `MAX_ELEMENTS` -- story-notes 29.
- `apps/backend/tsconfig.json` -- `resolveJsonModule: true`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.snapshot.ts` -- new fields.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- `loadSnapshot` reads kit and files; `getBrandDna` adds VI fields + file list (with `svgContent` only for size); `saveVisualIdentity`, `deleteFiles`, `renameElement`, `createSvgFile` `createdAt`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `saveVisualIdentity(orgId, userId, kit, files)` with validation, lock, cap, writes; `getBrandDna` VI payload.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts` -- render section; `included.visualIdentity`.
- `apps/backend/src/api/routes/brand-hub.controller.ts` -- `PUT /visual-identity` with `@RequireLoadedOrg()`, `AnyFilesInterceptor`, `@Body('kit')`, `@UploadedFiles()`.
- `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts`, `brand.context.export.tsx`, `brand.context.export.spec.tsx` -- type and empty check plus a spec case.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.visual.identity.spec.ts` -- DB-backed tests for every matrix row, lock-not-taken, attribution, Brand Voice/VI column independence, two-Organization isolation (replace, clear, remove, rename, read), controller metadata.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.spec.ts` -- render tests: order, addendum lines, empty kit no heading, element key.

**Acceptance Criteria:**
- Given `prisma db push`, when the schema is applied, then only additive changes are reported.
- Given a valid kit, when saved and the export is built, then the `## Visual Identity` lines match the addendum example format and order for the same values.
- Given a refused kit, when it is processed, then `withOrgWriteLock` is never called and every stored row is unchanged.
- Given Organizations A and B with kits, when A saves (with or without B's ids), then B's `BrandFile` rows and `BrandDna` are byte-identical and A's `GET /brand-hub` lists none of B's files.

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 32 findings — high 0, medium 7, low 12, false 11, maybe-false 2
- findings:
  - `[medium]` `[patch]` (verification-gap) Cap on the kit save tested only through a logo part — added cap tests for an elements-only kit, a colors-and-fonts-only kit, and a removal accepted while already over the cap.
  - `[medium]` `[defer]` (verification-gap) Multer limits (1 MB, 24 files) not covered by any test — needs a real multipart request harness the suite does not have; service checks still refuse the content. Deferred.
  - `[low]` `[defer]` (verification-gap, other) Export "Included" card has no Visual Identity row value — the card belongs to Story 3.3's screen; deferred to deferred-work.md for 3.3.
  - `[low]` `[reject]` (edge) Kept elements ignore request order — FR-21 orders elements by when they were added; the list is a set plus names, and error paths index the request, not storage.
  - `[false]` `[reject]` (edge) Replace makes a new id and moves the element to the end — documented behaviour (story-notes 18, epic context "A replaced element moves to the end").
  - `[low]` `[reject]` (edge) New element createdAt can interleave under clock skew or two saves within ~20 ms — unlikely in use; the fix needs extra reads of createdAt inside the lock.
  - `[medium]` `[patch]` (edge) Logo file names decoded as latin1 by multer — added `defParamCharset: 'utf8'` to the interceptor.
  - `[medium]` `[defer]` (edge) Multer over-limit refusals are a bare 413/400 without `errors[]` — same root cause as the blind multer row; mapping multer errors needs a filter or a custom interceptor. Deferred.
  - `[false]` `[reject]` (edge) Stored visualIdentity being an array breaks GET — the only writer stores `{ v: 1, colors, fonts }` or SQL NULL; unreachable.
  - `[false]` `[reject]` (edge) Version other than 1 / NaN weight misread — unreachable, the only writer stores v1 with catalog integer weights.
  - `[false]` `[reject]` (edge) Duplicate element keys rendered twice — every element name goes through the duplicate-key check of the save; no other writer exists.
  - `[low]` `[reject]` (edge) `NEXT_PUBLIC_BACKEND_URL` unset gives `undefined/...` URLs — required env of every deployment; the spine mandates this variable.
  - `[false]` `[reject]` (edge, claim) Foreign element id and cap refused inside the lock — spec frozen decision; the AC's "every check" lists the input checks, and both of these need the locked snapshot.
  - `[false]` `[reject]` (blind) Concurrent saves delete another admin's new element — last-write-wins is the documented rule (story-notes 8).
  - `[medium]` `[defer]` (blind) Multer limits disagree with acceptSvg and give another error shape — same root cause as the edge multer row. Deferred.
  - `[false]` `[reject]` (blind) "Graphic Element not found" 404 breaks the error contract — Consistency Conventions: 404 for anything outside this Organization.
  - `[low]` `[patch]` (blind) Frontend `BrandDna` type lacks `visualIdentity` — added the type in brand-hub.hooks.ts.
  - `[medium]` `[defer]` (blind) GET /brand-hub reads up to 24 svgContent bodies to compute sizes — spec frozen decision; a size column is a schema choice for later. Deferred.
  - `[medium]` `[defer]` (blind) elementKey keeps edge dashes, drops accents, collapses non-Latin names to `-` — the PRD FR-21 defines the slug exactly; changing it is a human contract decision. Deferred.
  - `[low]` `[reject]` (blind) createdAt-based element ordering — same as the edge interleave row.
  - `[false]` `[reject]` (blind) Stored kit JSON read without checks — same as the edge v/NaN row, unreachable.
  - `[low]` `[reject]` (blind) Value checks in the service instead of DTO decorators — follows the posts service `plainToInstance` + `validate` pattern so every problem is reported at once with its path (spec Request contract).
  - `[low]` `[reject]` (blind) Pure helpers in the repository file, redundant `kit?.colors` — cosmetic; no caller diverges.
  - `[false]` `[reject]` (blind) Tokens exposed through the public API and MCP need a decision — FR-22 and AD-6 decide that the export lists these URLs.
  - `[low]` `[reject]` (blind) brandFileUrl without fallback — same as the edge env row.
  - `[maybe-false]` `[defer]` (blind) Interactive transaction may hit Prisma's 5 s default timeout with 44 sequential writes — would need a timing run on a slow database; medium (unverified). Deferred.
  - `[maybe-false]` `[reject]` (blind) UTF-8 BOM / UTF-16 SVGs refused — would need an acceptSvg run on a BOM file; if true only low, and editors export UTF-8 without BOM by default.
  - `[low]` `[reject]` (blind) No test for clearing an already empty slot — deleteMany on no rows is a no-op; low value.
  - `[low]` `[reject]` (blind) No frontend test for the GET shape and the save flow — Story 3.3 owns the screen.
  - `[low]` `[reject]` (intent) HTTP pipeline not exercised by tests — covered by the end-to-end curl check of this run.
  - `[false]` `[reject]` (intent) 404 "at once" checked on getSvgFile, not the route — the route returns 404 exactly when getSvgFile is null (tested in brand.files.spec.ts).
  - `[false]` `[reject]` (intent) Additions beyond the story (GET payload, included, empty check, extra messages) — each is a recorded spec decision needed so the kit is readable and not shown as empty.

## Design Notes

Frozen decisions (unattended run):
- Font catalog: one JSON of 32 Google Fonts families (human decision); weights above 900 (Nunito, DM Sans, Mulish 1000) are left out because weights are stored 100–900.
- File part names equal error paths (`logos.{key}`, `elements.{index}`), so the UI maps errors and parts with one key; the slot enum stays internal.
- `kit.elements` is the full desired list; logos keep their file unless a part or a `clear` is sent (spine wording).
- "1 thing needs fixing…" for n = 1; PRD gives only the plural form.
- Raster detection covers PNG, JPG, WebP and GIF with the PRD PNG message pattern; other bytes fall to `acceptSvg` ("This file is not an SVG.").
- Messages not in the PRD (unknown family, missing file, too many, too long, listed twice, clear+file, foreign part) are fixed above.
- A foreign or stale element id is a 404 for the whole request, checked inside the lock (no enumeration, race-safe).
- Multer per-file cap is 1 MB so files a little over 200 KB get the friendly `acceptSvg` message; bigger parts get multer's 413.
- `included.visualIdentity` and the export empty check are updated now so a kit-only Organization is not shown as empty; the "Included" card row stays for Story 3.3.
- `GET /brand-hub` returns file size computed from `svgContent` (24 × 200 KB worst case) because 3.3 shows it and no size column exists.

## Verification

**Commands:**
- `./node_modules/.bin/prisma db push --schema libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- expected: additive, no data-loss prompt.
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all specs pass.
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: no errors beyond the pre-existing ones at HEAD.

**Manual checks (if no CLI):**
- Backend on port 3100, throwaway user: `curl -X PUT /brand-hub/visual-identity` with `-F kit=…` and `-F logos.primary=@logo.svg` → 200; bad HEX + PNG → 400 with two errors; no `x-loaded-org` → 409; the logo URL → 200 then 404 after `clear`.

## Auto Run Result

Status: done

**Summary:** `PUT /brand-hub/visual-identity` saves the whole Visual Identity kit from one multipart request (JSON `kit` field plus `logos.{key}` / `elements.{index}` SVG parts), all or nothing. Every input check (shapes, HEX, font catalog, raster sniffing, `acceptSvg`, part names, clear+file, element names, count, duplicate keys) runs before `withOrgWriteLock` and refuses with one 400 `{ message, errors: [{ path, message }] }`. Inside the lock: 404 for an element id outside the Organization, an in-memory next snapshot with placeholder tokens for the FR-28 cap, then hard-deletes of replaced/cleared/removed `BrandFile` rows, renames, new files through `createSvgFile`, and `visualIdentity` + `visualIdentityUpdatedAt/ById`. The snapshot, renderer (`## Visual Identity` after Positioning, FR-21 key order, `NEXT_PUBLIC_BACKEND_URL` URLs), `GET /brand-hub` and the export `included` payload know the kit; the Context Export screen no longer calls a kit-only export empty.

**Files changed:**
- `libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- `BrandDna.visualIdentity`, `visualIdentityUpdatedAt/ById` (+ relation, index), `User.visualIdentityUpdates`.
- `libraries/nestjs-libraries/src/dtos/brand-hub/brand.fonts.json` -- new; the 32-family Google Fonts catalog.
- `libraries/nestjs-libraries/src/dtos/brand-hub/visual.identity.dto.ts` -- new; `VisualIdentityDto`, role/key lists, `FONT_CATALOG`, `elementKey`, `MAX_ELEMENTS`, `KIT_PART_MAX_BYTES`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.snapshot.ts` -- kit fields, `LOGO_SLOTS`, `toVisualIdentity`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- snapshot and GET read the kit; `saveVisualIdentity`, `deleteFiles`, `renameElement`, `getVisualIdentityFiles`; `createSvgFile` `createdAt`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `saveVisualIdentity` + `checkKit`; `assertWithinCap(current, next)`; GET payload.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts` -- `brandFileUrl`, Visual Identity section, `included.visualIdentity`.
- `apps/backend/src/api/routes/brand-hub.controller.ts` -- the route (`@RequireLoadedOrg()`, in-memory `AnyFilesInterceptor`, UTF-8 file names).
- `apps/backend/tsconfig.json`, `apps/orchestrator/tsconfig.json`, `apps/commands/tsconfig.json` -- `resolveJsonModule` for the catalog import.
- `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts`, `brand.context.export.tsx`, `brand.context.export.spec.tsx` -- types and the empty check.
- Specs: new `brand.visual.identity.spec.ts`; `brand.context.service.spec.ts`, `brand-hub.service.spec.ts`, `loaded.org.spec.ts` updated.

**Review findings:** 32 findings. Patched 3 (cap tests for elements-only, colors/fonts-only and shrinking saves; UTF-8 multipart file names; frontend `BrandDna` type). Deferred 5 (multer limit errors and tests; Included card row for 3.3; svgContent read for sizes; FR-21 element key for non-Latin/accented names; transaction timeout, unverified). Rejected 24, each with its reason in the triage log. Post-workflow code-review: the important items (replace moves to end, request order ignored, stale full-list save deletes) are documented FR-21/story-notes 8 and 18 behaviour and were rejected; logo file names are now one line and at most 100 characters (patched with a test); the rest duplicate triaged rows. Pattern check: helpers moved from the repository to `brand.snapshot.ts`, `BrandFilePart` is a `Pick<Express.Multer.File>`, multer limits are named constants, frontend role types import the DTO types, `resolveJsonModule` added to the orchestrator and commands tsconfigs, cap test uses the shared helper; `file-type` for raster sniffing was not adopted (sync check is enough for four signatures).

**Follow-up review recommendation:** false -- patched entries: 0 high, 2 medium, 1 low. Both medium patches are verified: the cap cases by new tests, the UTF-8 file name by the curl check (`logó.svg` stored intact).

**Verification:** `prisma db push` -- additive, no data-loss prompt. `vitest run --config vitest.config.ts` -- 11 files, 264 tests passed (repeated runs stable after making one test independent of same-millisecond row order). `tsc --noEmit` -- backend 7, orchestrator 4, commands 7 errors, identical to HEAD; frontend tsc shows no Brand Hub errors. ESLint not run (known config crash). Backend on port 3100 with a throwaway user: no `x-loaded-org` 409; no session 401; valid kit 200 with uppercase color, files and UTF-8 name; HEX + PNG 400 "2 things need fixing" with both paths; font errors 400; non-JSON kit 400 at `kit`; foreign element id 404; export lists the four lines in FR-21 order and `included.visualIdentity.lines = 4`; served logo 200 with the four AD-6 headers; after `clear` the old logo URL 404 while the renamed element still serves; after removal the element URL 404; 300 KB part 400 with the 200 KB message; 2 MB part 413 (multer, deferred). Throwaway user and Organization deleted with Prisma; server stopped.

**Residual risks:** a stale full-list save deletes elements another editor just added (last-write-wins by design); multer limit refusals lack per-path errors; element keys for non-Latin names collapse to `-` until a human revisits FR-21.
