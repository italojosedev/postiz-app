---
title: 'Attach Product Assets'
type: 'feature'
created: '2026-12-02'
status: 'done'
baseline_revision: '870b4e1601c96dc63de2b4dcc14ed4f79503e4ff'
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-4-context.md'
  - '{project-root}/CLAUDE.md'
warnings: [oversized]
deferred:
  - summary: >-
      The media library's presigned and multipart R2 uploads still name objects with makeId(20), which uses Math.random.
    evidence: |-
      libraries/nestjs-libraries/src/upload/r2.uploader.ts generateRandomString. Brand Hub files only use IUploadProvider.uploadFile, which now uses randomBytes(16); the spine scopes the CSPRNG change to CloudflareStorage. Switching the media path is a separate change.
    location: >-
      libraries/nestjs-libraries/src/upload/r2.uploader.ts:66
    severity: low
  - summary: >-
      No test pins the 32-hex key of CloudflareStorage.uploadStream (the media streaming path).
    evidence: |-
      The naming test covers uploadFile and uploadSimple; uploadStream got the same one-line change but is outside the Product asset path.
    location: >-
      libraries/nestjs-libraries/src/upload/cloudflare.storage.ts
    severity: low
  - summary: >-
      An asset upload can hold up to 20 parts of up to 16 MB each in memory (about 320 MB per request).
    evidence: |-
      Frozen decision (multer per-part cap above the 10 MB limit, files kept in memory like the kit route). A streaming or lower cap needs a product decision about the per-file size message for files over 16 MB.
    location: >-
      apps/backend/src/api/routes/brand-hub.controller.ts
    severity: low
---

<intent-contract>

## Intent

**Problem:** A Product has no images, so local GPU scripts reading the Context Export cannot compose with the right product pictures, and a deleted Product would leave files behind (FR-15, FR-22, AD-6, AD-7).

**Approach:** Link `BrandFile` to `Product` (tenant-safe composite relation), add `POST /brand-hub/products/:id/assets` (multipart, per-file result) and `DELETE /brand-hub/products/:id/assets/:fileId`, store SVGs through `acceptSvg`/`createSvgFile` and rasters through `IUploadProvider.uploadFile`, list assets in the snapshot, the `## Products` export (`Assets:` lines) and `GET /brand-hub/products`, delete a Product's files on soft delete, and give every new upload file name 128 CSPRNG bits.

## Boundaries & Constraints

**Always:**
- **Schema (additive, `prisma db push`):** `BrandFile` gains `productId String?` and `product Product? @relation(fields: [productId, organizationId], references: [id, organizationId], onDelete: Restrict)` plus `@@index([organizationId, productId])`; `Product` gains `files BrandFile[]`. The slot enum already holds `PRODUCT_REFERENCE` / `PRODUCT_CUTOUT`.
- **Constants** exported from `product.dto.ts` for the 4.3 UI: `ASSET_KINDS = ['reference', 'cutout']`, `MAX_ASSETS = 20`, `ASSET_MAX_BYTES = 10 MB`, `ASSET_PART_MAX_BYTES = 16 MB` (multer cap, well above the limit so a slightly bigger file still gets the per-file message, like `KIT_PART_MAX_BYTES`).
- **Upload route** `POST /brand-hub/products/:id/assets`: `@RequireLoadedOrg()`, `AnyFilesInterceptor({ limits: { fileSize: ASSET_PART_MAX_BYTES, files: MAX_ASSETS }, defParamCharset: 'utf8' })`. The part's field name is its kind (`reference` or `cutout`). Service flow: `assertCanEdit` → 404 "Product not found" pre-check → 400 "Choose at least one file." when no part → per part, in request order:
  - unknown field name → "Mark this file as Reference or Cutout.";
  - PNG/JPG/WebP sniffed from the bytes (the service's `RASTERS` table) → over `ASSET_MAX_BYTES` "This file is {n} MB. The limit is 10 MB per file." (`n` rounded up to one decimal, no trailing `.0`), else uploaded through `uploadFile` before the lock; an upload failure → "This file could not be uploaded. Try again.";
  - text holding `<svg` → `acceptSvg` (its own messages, 200 KB);
  - anything else (GIF, video, PDF…) → "Videos are not supported here. Upload an image (PNG, JPG, WebP or SVG).".
- **Inside `withOrgWriteLock`:** load snapshot; load the product (404); existing asset count + accepted files beyond `MAX_ASSETS` → per-file "A product can hold at most 20 assets."; if the product is Active, `assertWithinCap` with its assets appended (SVG with the 43-char placeholder token); create rows in request order (`createdAt` now + index) — SVG via `createSvgFile` (gains an optional `productId`), raster via a new `createRasterFile`; then `touchProduct` (sets `updatedById`, bumps `updatedAt`) when at least one row was created.
- **Error path:** if the lock throws (404, cap, DB), every raster uploaded for the request is removed, then the error is rethrown. Rasters refused inside the lock (20 limit) are removed after commit. `removeFile` failures are only logged (`console.error` with Organization id, product id and action, never content).
- **Response:** `{ files: [{ name, kind, id, url } | { name, kind, error }] }` in request order (`kind` is `null` for an unknown field name), status 201.
- **Remove route** `DELETE /brand-hub/products/:id/assets/:fileId`: `@RequireLoadedOrg()`, `assertCanEdit`; in the lock load the product (404) and the file by `{ id: fileId, organizationId, productId: id }` (404 "Asset not found"), `assertWithinCap`, hard-delete, `touchProduct`; after commit `removeFile(storagePath)` for a raster. Returns `{ id: fileId }`.
- **Product delete:** in the same transaction read the product's raster `storagePath`s, `deleteMany` its `BrandFile` rows, soft-delete; after commit remove the rasters.
- **Snapshot/renderer:** `BrandSnapshotProduct` gains `assets: { kind: 'reference' | 'cutout'; svgToken: string | null; publicUrl: string | null }[]` (ordered `createdAt, id`, nested select scoped by `organizationId`). `render` adds, after the Value Proposition of a product with assets, the block `Assets:\n- {kind}: {url}` per asset, where `url` = `brandFileUrl(svgToken)` or `publicUrl`. No assets → no `Assets:` line.
- **List:** `GET /brand-hub/products` and every product response gain `assets: [{ id, kind, name, contentType, url }]` in upload order.
- **Storage:** `CloudflareStorage.uploadSimple/uploadFile/uploadStream` name objects `randomBytes(16).toString('hex')` instead of `makeId(10)`. `LocalStorage.newFilePath` keeps 32 hex characters but takes them from `randomBytes(16)` instead of `Math.random`. Interface unchanged; existing URLs unaffected.
- Every repository method takes `organizationId` first and scopes every `where` (and nested select) by it.

**Never:** No Products screen (4.3). No `MediaService`/`Media` table. No change to `acceptSvg`, the Visual Identity routes or output, Brand Voice/Positioning output. No provider interface change. No Organization id from body, query or path. No raw Prisma row in a response. No asset rename or kind change route.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Mixed upload | `reference`=PNG, `cutout`=valid SVG, `reference`=MP4 | 201, files[0] id+raster url, files[1] id+`/public/brand-files/<43>.svg`, files[2] Videos message; product `updatedById` set | per-file |
| Big raster | 12 MB PNG | files[0].error "This file is 12 MB. The limit is 10 MB per file.", nothing uploaded | per-file |
| Bad kind / bad SVG | field `logo`; SVG with `<script>` | "Mark this file as Reference or Cutout."; acceptSvg message | per-file |
| 21st asset | 19 assets, upload 2 | first stored, second "A product can hold at most 20 assets." and its raster removed | per-file |
| Cap | Active product near 60,000 | 400 cap message, no row, uploaded rasters removed | HttpException 400 |
| Export | Active product, reference PNG then cutout SVG | block ends `Assets:\n- reference: <publicUrl>\n- cutout: <backend>/public/brand-files/<token>.svg` | — |
| Remove | DELETE asset | 200 `{id}`, row gone, SVG URL 404, raster `removeFile` called | 404 unknown |
| Product delete | product with SVG + raster | rows gone, SVG 404, `removeFile` called for the raster after commit; failure only logged | — |
| Isolation | A uploads to / removes from B's product or B's file id via A's product | 404, B unchanged, nothing uploaded | 404 |
| Non-editor / stale | USER member; missing `x-loaded-org` | 403; 409 | guards |

</intent-contract>

## Code Map

- `libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- `BrandFile` (~774), `Product` (~790), `BrandFileSlot` (~1927, already has product slots).
- `libraries/nestjs-libraries/src/dtos/brand-hub/product.dto.ts` -- add asset constants (pattern: `KIT_PART_MAX_BYTES` in `visual.identity.dto.ts`).
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.snapshot.ts` -- `BrandSnapshotProduct` gains `assets`; add `ASSET_SLOTS: Record<AssetKind, BrandFileSlot>` next to `LOGO_SLOTS` and a slot→kind helper.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- `loadSnapshot` products select (~146), `productSelect` (~23), `findProduct` (~358), `createSvgFile` (~316, add optional `productId`), `softDeleteProduct` (~442); add `countProductFiles`, `createRasterFile`, `findProductFile`, `deleteProductFile`, `getProductRasterPaths`, `deleteProductFiles`, `touchProduct` (all tx, `organizationId` first).
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `RASTERS` (~68), `createSvgFile` (~290), `PLACEHOLDER_TOKEN`, `assertWithinCap`, `toProduct` (~668), product in-memory builds in create/update/setActive (~787, ~829, ~873) need `assets`, `deleteProduct` (~898). Storage via `private storage = UploadFactory.createStorage();` like `media.service.ts:86`; log-and-continue removal like `clipping.service.ts:113`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts` -- `productBlocks` (~155) adds the `Assets:` block; `brandFileUrl`.
- `apps/backend/src/api/routes/brand-hub.controller.ts` -- multipart pattern of `saveVisualIdentity` (~87); add the two routes.
- `libraries/nestjs-libraries/src/upload/cloudflare.storage.ts` (`makeId(10)` ×3), `libraries/nestjs-libraries/src/upload/local.storage.ts` (`newFilePath`).
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/test/two-orgs.fixture.ts` -- cleanup must delete `brandFile` before `product` (Restrict FK); same in `brand.products.spec.ts` (~338).
- `brand.products.spec.ts`, `brand.context.service.spec.ts`, `brand-hub.service.spec.ts` -- product literals need `assets: []`.

## Tasks & Acceptance

**Execution:**
- `schema.prisma` -- relation, index, back-relation; `prisma db push` + `prisma generate`.
- `product.dto.ts` -- asset constants.
- `brand.snapshot.ts` -- `assets` on products, `ASSET_SLOTS`.
- `brand-hub.repository.ts` -- snapshot/list/lock selects with files; new asset methods; `createSvgFile` `productId`.
- `brand-hub.service.ts` -- `addProductAssets`, `removeProductAsset`, product delete file removal, `assets` in responses and in-memory products.
- `brand.context.service.ts` -- `Assets:` block.
- `brand-hub.controller.ts` -- two routes.
- `cloudflare.storage.ts`, `local.storage.ts` -- CSPRNG names.
- `two-orgs.fixture.ts`, existing specs -- cleanup order, `assets: []`.
- `brand.product.assets.spec.ts` (new) -- every I/O matrix row against the two-Organization fixture with a fake storage provider (`service.storage` replaced), route metadata (guard, multer), render cases, a storage naming test (Cloudflare key from a mocked S3 client is 32 hex chars), and the export p95 measurement with 50 Active Products with assets plus full documents (asserts < 300 ms, logs the value).

**Acceptance Criteria:**
- Given the schema, when `prisma db push` runs, then `BrandFile.productId` exists with the composite relation and index, and existing rows are untouched.
- Given Organizations A and B, when the tests run, then upload and remove prove A cannot touch B's products or files, and A's export and list never show B's assets.
- Given 50 Active Products with assets plus full documents, when the export payload is built 50 times, then p95 ≤ 300 ms.

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 30 findings — high 0, medium 2, low 22, false 6, maybe-false 0
- findings:
  - `[low]` `[reject]` (blind) a part over 16 MB or a 21st part fails the whole request through multer — the frozen design decision mirrors `KIT_PART_MAX_BYTES`; the 4.3 UI pre-checks size and count.
  - `[low]` `[defer]` (blind) up to 20 × 16 MB held in memory, uploads all started at once — frozen trade-off; deferred-work entry added.
  - `[medium]` `[patch]` (blind) bytes passing the magic test but refused by the provider (truncated JPG) get "Try again", and the upload error is not logged — `checkAsset` now confirms the type with `fileTypeFromBuffer` and returns the type message; the upload failure is logged with ids only.
  - `[false]` `[reject]` (blind) GIF/PDF get the "Videos are not supported" message — FR-15 wording, frozen decision in Design Notes.
  - `[low]` `[patch]` (blind) stored `contentType` can differ from the provider's detected type — same fix as the type confirmation: only an exact match is uploaded.
  - `[low]` `[reject]` (blind) the cap check in `removeProductAsset` cannot fail — kept for the one generic lock flow, like `deleteProduct` in 4.1; sub-millisecond.
  - `[false]` `[reject]` (blind) the global CSPRNG naming change is out of scope — the spine (AD-6) mandates it for all new CloudflareStorage uploads; no consumer depends on the key length (grep for `{10}`/`{32}` patterns found none).
  - `[low]` `[reject]` (blind) `assetKind` casts away `undefined` — every `productId` row is written with a product slot by this code only; adding a branch for an impossible state is not worth it.
  - `[false]` `[reject]` (blind) asset lines lack the file name — the export layout is fixed by FR-21 and the addendum (`- {kind}: {url}`).
  - `[false]` `[reject]` (blind) `GET /brand-hub/products` shape changed without a consumer check — grep shows the controller is the only consumer (the screen is 4.3); `deleteProduct` still returns `{ id }`.
  - `[low]` `[reject]` (blind) rasters orphaned on a crash between upload and commit — AD-7 accepts log-only removal; a sweeper is new infrastructure.
  - `[low]` `[reject]` (blind) no concurrent-upload test for the 20 limit — the count runs inside `withOrgWriteLock`, whose serialization is proven by the 4.1 concurrency tests.
  - `[low]` `[patch]` (blind) no UTF-8 file name test — covered by the new real-interceptor test.
  - `[low]` `[reject]` (blind) no test for an SVG over 200 KB through this route — `acceptSvg`'s limit is tested in its own spec and the route passes its message through (unsafe SVG case covers the path).
  - `[low]` `[reject]` (blind) no test that `updatedAt` stays when every part fails — `touchProduct` runs only when `accepted.length`, a single guarded line.
  - `[low]` `[reject]` (blind) tests swap the private `storage` field — the service creates storage as a field like `media.service.ts`; a constructor change would ripple into DI for no user benefit.
  - `[false]` `[reject]` (blind) the p95 test is flaky — measured 5 ms against 300 ms, a 60× margin.
  - `[low]` `[reject]` (blind) the 404 pre-check reads the full product select — at most 20 file rows; it reuses an existing method.
  - `[low]` `[patch]` (blind) `touchProduct` sets `updatedAt` by hand although the column is `@updatedAt` — manual value removed.
  - `[low]` `[reject]` (edge) multer `LIMIT_FILE_SIZE` fails the whole request — duplicate of the first blind row, same frozen decision.
  - `[low]` `[reject]` (edge) multer `files: 20` rejects a 21-part request without per-file errors — same frozen decision; the UI never sends more than 20.
  - `[medium]` `[patch]` (edge) APNG / truncated JPG pass the magic test and get "Try again" — same root cause as the blind type-confirmation row; patched together.
  - `[low]` `[patch]` (edge) stored `contentType` can disagree with the provider — patched with the row above.
  - `[low]` `[reject]` (edge) `createdAt = now + order` can sort a fast follow-up upload before a previous batch — needs a second request within ~20 ms of a 20-file batch; same pattern as Graphic Elements in 3.2.
  - `[false]` `[reject]` (edge) `Promise.all` leaves rasters orphaned if `checkAsset` rejects — `checkAsset` catches every upload error and `acceptSvg` returns errors instead of throwing.
  - `[low]` `[reject]` (edge) raster stays reachable if `removeFile` fails after commit — AD-7 makes this log-only by design.
  - `[low]` `[defer]` (edge) `r2.uploader.ts` still uses `makeId(20)` — not a Brand Hub path (presigned media uploads); recorded in `deferred` for a separate change.
  - `[low]` `[patch]` (verification-gap) existing assets are not proven to count on activate/edit — tests added for `setProductActive(true)` and `updateProduct` with assets near the cap.
  - `[low]` `[patch]` (verification-gap) multer options of the asset route are not verified — test drives the real interceptor (UTF-8 name, 21 parts refused).
  - `[low]` `[defer]` (verification-gap) `uploadStream` key not tested — outside the asset path; recorded in `deferred`.
- intent-alignment (descriptive, no finding rows): the diff implements the backend reading (R1); the UI strings and `useFetch` upload are Story 4.3. The p95 is measured in-process by the spec and again over HTTP in the end-to-end check.

### 2026-12-02 — Code review pass (code-review skill, after the patches)
- verdicts: 6 findings — high 0, medium 1, low 4, false 1, maybe-false 0
- findings:
  - `[medium]` `[patch]` a throwing `fileTypeFromBuffer` in one part rejects `Promise.all` after other parts uploaded rasters, leaving them orphaned — the sniff now catches and refuses that part (`acceptSvg` already catches internally).
  - `[low]` `[defer]` up to 320 MB per request in memory — already deferred in this spec.
  - `[low]` `[reject]` rasters uploaded before the 20-asset check on a full product — the lock is the authority; the extra uploads are removed after commit, an unlikely path (the UI hides "Add file" at 20).
  - `[low]` `[reject]` a failed `removeFile` after commit loses the path — AD-7 makes removal failures log-only by design.
  - `[false]` `[reject]` "Videos are not supported here" for non-video types — FR-15 wording, frozen decision.
  - `[low]` `[reject]` a raster without a file name is stored as `reference`/`cutout` with no extension — browsers always send a file name; cosmetic.
- pattern check (CLAUDE.md): 3 mismatches, all fixed. `assetUrl` now lives once, next to `brandFileUrl` in `brand.context.service.ts`, and the renderer and the service both use it. The upload 404 pre-check reuses the service's `getProduct`. `uploadFile` gets a full Multer literal, like `posts.service.ts`, with no cast and no spread of the part. Everything else matches the existing patterns.

## Design Notes

Frozen decisions (unattended run, conservative choices):
- **Kind = part field name** (`reference` / `cutout`): one multipart request carries any mix, and the response is indexed by request order so 4.3 maps results back to files.
- **Multer cap 16 MB, 20 files:** a file up to 16 MB gets the per-file "{n} MB" message; above that multer answers 413 for the whole request (same trade-off as `KIT_PART_MAX_BYTES`); 4.3 pre-checks size client-side.
- **Cap refusal is all-or-nothing** for the request (FR-28 "refused when it would exceed"; AC "the request fails (validation or cap)"), the 20-asset limit is per file.
- **GIF and other sniffed types get the generic message** (FR-15 "or a matching message for the type").
- **LocalStorage uses `randomBytes(16)` hex**: same 32-character names, but FR-22 requires ≥128 CSPRNG bits for every Brand Hub file and `Math.random` is not one; the spine's "already" was inaccurate.
- **`onDelete: Restrict`** on the product relation: a Product is only soft-deleted; a hard delete (Epic 5 purge) must delete files and storage objects first.
- **`storagePath` = the `path` returned by `uploadFile`** (public URL), which both providers' `removeFile` accept.

Export golden:
```
##### Pains it solves

- Posting by hand.

Assets:
- reference: https://uploads.example.com/5d1e…b3.png
- cutout: https://api.example.com/public/brand-files/a90f…6e.svg
```

## Verification

**Commands:**
- `./node_modules/.bin/prisma db push --schema libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- expected: in sync.
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all pass (was 13 files, 336 tests).
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: no errors beyond HEAD's baseline (7).

## Auto Run Result

Status: done

**Summary:** Story 4.2 links `BrandFile` to `Product` through the composite relation `[productId, organizationId]` (`onDelete: Restrict`, index `[organizationId, productId]`). It adds two routes:
- `POST /brand-hub/products/:id/assets`: multipart, where the part's field name is its kind, with a per-file `{ name, kind, id, url } | { name, kind, error }` result.
- `DELETE /brand-hub/products/:id/assets/:fileId`.

SVG files go through `acceptSvg`/`createSvgFile`. Rasters are checked by their magic bytes and confirmed by `fileTypeFromBuffer`, then uploaded through `IUploadProvider.uploadFile` before the lock. Those uploads are removed when the request fails, and after commit when a file is refused for the 20-asset limit. Inside the lock the service checks the 20-asset limit, checks the cap for Active products, writes the rows in upload order and touches the Product's attribution. Product delete now hard-deletes the Product's files in the same transaction and removes its rasters after commit. The snapshot, the export (`Assets:` block) and `GET /brand-hub/products` (`assets`) list the files. `CloudflareStorage` and `LocalStorage` now name new files with 16 `crypto.randomBytes` bytes, hex-encoded.

**Files changed:**
- `libraries/nestjs-libraries/src/database/prisma/schema.prisma`: `BrandFile.productId`, the relation, the index, and `Product.files`.
- `libraries/nestjs-libraries/src/dtos/brand-hub/product.dto.ts`: `ASSET_KINDS`, `MAX_ASSETS`, `ASSET_MAX_BYTES`, `ASSET_PART_MAX_BYTES`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.snapshot.ts`: `BrandSnapshotAsset`, `assets` on products, `ASSET_SLOTS`, `assetKind`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts`: product file selects scoped by organization, plus the asset write and read methods and `touchProduct`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts`: `addProductAssets`, `saveAssets`, `removeProductAsset`, file removal in `deleteProduct`, and `assets` in responses.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts`: the `Assets:` block.
- `apps/backend/src/api/routes/brand-hub.controller.ts`: the two routes.
- `libraries/nestjs-libraries/src/upload/cloudflare.storage.ts`, `local.storage.ts`: CSPRNG file names.
- Tests: `brand.product.assets.spec.ts` (new, 24 tests), plus updates to `brand.products.spec.ts` and `test/two-orgs.fixture.ts`.

**Review:** 30 findings: high 0, medium 2, low 22, false 6.
- Patched:
  - Raster type confirmed with `fileTypeFromBuffer` and upload failures logged (medium, the blind and edge findings grouped).
  - `touchProduct` no longer sets `updatedAt` by hand.
  - New tests: the cap counts existing assets when a Product is turned on or edited, the real multer interceptor (UTF-8 file name, 21 parts gives 400, 16 MB + 1 byte gives 413), and APNG or truncated rasters are refused without an upload.
- Deferred (3 items): `r2.uploader` `makeId(20)`, the `uploadStream` key test, and memory per request.
- Rejected: every other finding, with its reason in the triage log.
- Patched entries by verdict: high 0, medium 1, low 4. A follow-up review is not recommended.

**Verification:**
- `prisma db push`: in sync.
- Vitest: 14 files, 360 tests, all pass (before: 13 files, 336 tests).
- Backend `tsc`: 7 errors, the same as HEAD.
- Export p95 with 50 Active Products, each with assets, plus full documents: 5 ms in-process, and 8.9 ms over HTTP (`GET /brand-hub/export`, 50 calls, 40,527 characters), against a 300 ms limit.
- End-to-end check on a backend started on port 3100, with a throwaway user that was deleted afterwards:
  - 401 without auth; 409 without `x-loaded-org`; 404 for an unknown Product; 400 "Choose at least one file."
  - A mixed upload returned 201 with a per-file result: `café.png` stored with its name intact, the SVG stored, and these refusals: the MP4 with the Videos message, the unknown kind, the script SVG, and the 12 MB PNG ("This file is 12.1 MB…").
  - The export ended with `Assets:` and the raster URL, then the SVG URL. The SVG served 200 `image/svg+xml`, and 404 after its asset was removed.
  - Removing the asset again gave 404 "Asset not found".
  - Deleting the Product removed its raster file, and no removal error was logged.

**Residual risks:**
- A part over 16 MB, or a 21st part, fails the whole request through multer. This is a frozen decision; the 4.3 UI must check size and count before sending.
- When `removeFile` fails after commit, the failure is only logged, as AD-7 says.
