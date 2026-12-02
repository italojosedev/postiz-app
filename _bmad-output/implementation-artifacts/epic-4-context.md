# Epic 4 Context: Product catalog

<!-- Generated from planning artifacts. Regenerate with compile-epic-context if planning docs change. -->

## Goal

A Brand Editor keeps a catalog of up to 50 Products for the Organization. Each Product has a name, a one-paragraph description, a Markdown Value Proposition listing the pains it solves, an Active flag, and Reference or Cutout image assets. Active Products appear in the Context Export's `## Products` section, which is what M-Core, local GPU scripts, the Agent and MCP read, so the AI pitches only what the Organization actually sells. Switching a Product off removes it from the export at once. Deleting it soft-deletes the record and really deletes its files, so their public URLs stop working. The epic builds on the Epic 2 base (schema, snapshot/renderer, write lock, cap, stale-page guard, read-only mode, Vitest harness) and on Epic 3 (`BrandFile`, `acceptSvg`, SVG serving route).

## Stories

- Story 4.1: Manage Products through the API
- Story 4.2: Attach Product Assets
- Story 4.3: Manage the catalog on the Products screen

## Requirements & Constraints

- **Tenant isolation:** the Organization comes only from the session. A Product or asset id from another Organization returns 404 and changes nothing. Two-Organization tests cover every Product and asset route (read, create, edit, toggle, delete, upload, remove).
- **Product fields:**
  - Name: trimmed, 1–100 characters, single-line. Empty → "Name is required.". Unique per Organization ignoring case, among Products with `deletedAt: null` only, so a deleted Product's name can be reused. There is no DB unique constraint.
  - Description: one paragraph, up to 500 characters; a newline is refused.
  - Value Proposition: up to 4,000 characters. If it holds only headings (no list item or other text), it fails with "Write at least one pain this product solves.". One shared function makes this check for both the DTO and the frontend resolver.
  - Active is on by default. An Organization can have at most 50 Products; the 51st is refused.
- **Active is separate:** `PUT /brand-hub/products/:id` changes name, description and Value Proposition, never `active`. Only `PATCH /brand-hub/products/:id/active` changes it, so a stale editor cannot turn a Product back on.
- **Delete:** soft delete (`deletedAt`). The Product disappears from every list, export, Agent prompt and MCP result. Its `BrandFile` rows are hard-deleted in the same transaction, and raster files are removed after commit.
- **Assets:** PNG, JPG, WebP or SVG, marked Reference or Cutout, at most 20 per Product.
  - Rasters: the type is sniffed from the bytes, never from the extension. Over 10 MB → "This file is {n} MB. The limit is 10 MB per file.".
  - SVGs: go through `acceptSvg` with its 200 KB limit, and the UI says so.
  - Other types → "Videos are not supported here. Upload an image (PNG, JPG, WebP or SVG).".
  - In a multi-file upload each file succeeds or fails on its own. The response lists, per file, its id and URL, or its error.
- **Cap:** the export stays at or under 60,000 characters. Creating an Active Product, turning one on, or editing an active one is refused with the current size and the cap if it would exceed it. Inactive Products do not count.
- **Export block:** `## Products` holds only Active Products in `createdAt, id` order (the list uses the same order). Each block:
  - `### {name}`;
  - the description, with a leading `#` escaped as `\#`;
  - the Value Proposition, with headings demoted by three levels (capped at `######`);
  - `Assets:`, then `- {reference|cutout}: {absolute URL}` per asset in upload order. A Product without assets has no `Assets:` line.
  - Fixtures with `#`, `:` and `\n` in names prove that no line injection is possible. The addendum example is the reference.
- **URLs:** SVG assets use `${NEXT_PUBLIC_BACKEND_URL}/public/brand-files/<svgToken>.svg`. Rasters use the provider's `publicUrl`. File names carry at least 128 CSPRNG bits. Removed SVGs return 404 at once. Raster URLs stop working after the documented CDN lag.
- **Attribution:** every Product write, including asset uploads and removals, updates the Product's `updatedAt` and `updatedById`. Only the display name is shown, with "a former member" when it is null.
- **Performance:** with 50 Active Products that have assets, plus full documents, the Export Endpoint answers within 300 ms at p95, measured in the PR.
- **No breakage:** schema changes are additive and applied with `prisma db push`. Existing upload URLs keep working. Logs record the Organization id, action and sizes only, never content.

## Technical Decisions

- **`Product` model (4.1):**
  - Fields: `organizationId`, `name`, `description`, `valuePropositionMd`, `active @default(true)`, `createdAt`, `updatedAt`, `deletedAt`, and a nullable `updatedById` with `onDelete: SetNull`.
  - Constraints: `@@unique([id, organizationId])`, `@@index([organizationId])`, `@@index([deletedAt])`.
  - `Organization` and `User` gain back-relations only.
- **`BrandFile` changes (4.2):** `productId?` relates on `[productId, organizationId]` → `Product[id, organizationId]`, so a file can never point to another Organization's Product. Add `@@index([organizationId, productId])`. The 3.1 enum may already contain `PRODUCT_REFERENCE` and `PRODUCT_CUTOUT`; if not, add them. Rasters fill `storagePath` and `publicUrl`; SVGs fill `svgToken` and `svgContent`.
- **Routes:** `GET` and `POST /brand-hub/products`, `PUT` and `DELETE /brand-hub/products/:id`, `PATCH /brand-hub/products/:id/active`, `POST /brand-hub/products/:id/assets` (multipart, with a kind per file), `DELETE /brand-hub/products/:id/assets/:fileId`. Every mutation uses `@RequireLoadedOrg()` and `assertCanEdit`. A refusal covering several fields uses `{ message, errors: [{ path, message }] }`. Never return raw Prisma rows; writes use a minimal `select`.
- **Layers:** DTO → `brand-hub.controller` → `BrandHubService` → `BrandHubRepository`. Every repository method takes `organizationId` first and scopes every where, create, connect and include by it, plus `deletedAt: null` on `Product`.
- **Write lock:** DTO validation runs before `withOrgWriteLock`. The case-insensitive name check, the 50-Product limit, the 20-asset limit and the cap check run inside it. In the lock: load the snapshot with `tx`, apply the change in memory, `render` to check the cap, then write through `tx`.
- **Storage:** rasters go through `IUploadProvider.uploadFile`, before the transaction. `CloudflareStorage` switches **all** new uploads from `makeId(10)` to 16 bytes from `crypto.randomBytes`, hex-encoded. Local storage stays at 32 hex characters, and the provider interface does not change. If a save is refused (validation or cap), the request's error path removes the rasters already uploaded for it. `removeFile` runs after commit, and a failure there is only logged. Brand Hub files never use `MediaService` or the `Media` table.
- **Snapshot/renderer:** extend `BrandSnapshot`/`loadSnapshot` with the Active Products in `createdAt, id` order and their files. `BrandContextService.render` is the only place that formats `## Products`, which comes after Visual Identity. Heading demotion reuses the `marked.lexer` token walk.
- **Frontend:** under `apps/frontend/src/components/brand-hub/`, inside the existing Brand Hub route and secondary menu.
  - SWR via `useFetch`, with one named hook per call.
  - Uploads only as `FormData` through `useFetch` to `/brand-hub/*`, never Uppy or presigned `/media`.
  - Every write revalidates the export key. DTOs are reused in `classValidatorResolver`.
  - Images, including SVGs, are shown only through `<img>`.
  - Strings go through `useT` in en and pt. Use Tailwind tokens, no `--color-custom*` and no npm UI components.

## UX & Interaction Patterns

- **Products screen** (frame `05ySgOOEVQ`):
  - "Products (N)" and an "Add a product" button.
  - Cards with thumbnail, name, description and an Active toggle that calls `PATCH …/active`.
  - Editor pane: Name, Active toggle, Description, Value proposition with a "Markdown" badge, Media assets tiles tagged Reference or Cutout plus an "Add file" tile, and the buttons Delete product, Discard and Save changes.
  - Empty state: frame `7FrokiAU-K`.
- **Add a product modal** (frame `8RkRgsHm0L`):
  - Name and Description.
  - Value proposition prefilled with `## Pains it solves` and `-`.
  - Media assets drop zone ("Optional. You can add them later.").
  - Active row ("Active products are included in the context export.").
  - "Add product" and "Cancel".
  - Error state (frame `Rc8m74ygw5`): "{x} of {y} uploaded", and each failed file shows its message and Remove. If the Product is created but some uploads fail, the Product stays and the modal offers retry or Remove, leaving no orphan rows.
- **Delete confirmation** (frame `3tJqHaT46V`) uses the existing "Are you sure?" dialog:
  - Text: "Are you sure you want to delete {name}? Its description, value proposition and {n} media files will be removed, and it will no longer appear in the context export. This cannot be undone."
  - Buttons: "Yes, delete it!" and "No, cancel!".
- **Read-only** when `canEdit` is false: no add, toggle, upload, Save, Discard or Delete, and fields cannot be edited.
- A 409 stale page is handled by the shared `useFetch` handler from Epic 2. The screen does not handle it.

## Cross-Story Dependencies

- Epics 2 and 3 must be done. This epic needs `withOrgWriteLock`, `loadSnapshot`/`render`/`build`, the cap check, `assertCanEdit`, `@RequireLoadedOrg()`, `GET /brand-hub/permissions`, the Brand Hub route, the Vitest two-Organization fixture, plus `BrandFile`, `acceptSvg`, `svgToken` generation and the `/public/brand-files` route.
- 4.1 provides the `Product` model, the CRUD/toggle routes and the Products export block. Its delete leaves asset deletion to 4.2.
- 4.2 adds `BrandFile.productId`, the asset routes, the CSPRNG change to `CloudflareStorage`, file deletion when a Product is deleted, and the `Assets:` lines.
- 4.3 uses every route from 4.1 and 4.2, the shared Value Proposition check and the per-file upload result shape.
- Epic 5's `purgeOrganization` deletes `Product` and `BrandFile` rows and their storage objects. Epic 6's Agent run log records the active Product ids and their `updatedAt`.
