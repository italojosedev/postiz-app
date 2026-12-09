# Epic 3 Context: Visual Identity kit

<!-- Generated from planning artifacts. Regenerate with compile-epic-context if planning docs change. -->

## Goal

A Brand Editor fills in the Organization's fixed Visual Identity kit: four SVG Logo Slots (Primary, Icon, Light background, Monochrome), two Font Roles (Headings, Body), six Color Roles (Primary, Secondary, Accent, Background, Surface, Text) and up to 20 named Graphic Elements. The kit saves all or nothing, every SVG is sanitized before storage and served so it can never run script, and the filled values plus unguessable file URLs appear in the Context Export's `## Visual Identity` section, so local scripts and models can render on-brand assets. It builds on the Epic 2 base (schema, snapshot/renderer, write lock, cap, stale-page guard, read-only mode, Vitest harness).

## Stories

- Story 3.1: Accept and serve brand SVGs safely
- Story 3.2: Save the Visual Identity kit through the API
- Story 3.3: Fill in the Visual Identity screen

## Requirements & Constraints

- **Tenant isolation:** the Organization comes only from the session; two-Organization tests prove A cannot replace, clear or read B's files through the save route, and cover the file-serving route.
- **SVG safety:** refuse (never strip) any SVG with script/event handlers ("This SVG contains a script or event handler."), an `<image>` bitmap ("This SVG has a bitmap image inside. Only vector shapes are accepted."), `<feImage>`, `foreignObject`, an `href`/`xlink:href` not starting with `#`, or a CSS `url(` that is not `#…` ("This SVG references an external file."), or a file over 200 KB (its own message). Served SVGs never execute script.
- **Logo Slots:** exactly four, cannot be added, renamed or reordered. A PNG is refused with "{file} is a PNG. This slot only accepts SVG files." Header shows "N of 4 filled".
- **Fonts:** family and weight from one fixed catalog; a family with no weight fails with "Choose a weight for the {role} font."; a weight the family does not offer is refused. Weight is stored as an integer 100–900.
- **Colors:** only `#` + 6 chars 0–9/A–F (case-insensitive), stored uppercase. Invalid: "Use 6 characters, 0–9 and A–F. Example: #D82D7E". An empty role is allowed and omitted from the export.
- **Graphic Elements:** SVG plus name; add, rename, remove; max 20. Names must be unique after export-key conversion, else "An element with this name already exists." Names are single-line (no newline injection into the export).
- **All or nothing:** with any invalid value the response is 400 `{ message: "{n} things need fixing before you can save", errors: [{ path, message }] }` (paths like `colors.accent`, `logos.monochrome`) and nothing is stored. The server repeats every client check.
- **Export lines** (`- key: value`, in this order, filled values only): `colors.primary|secondary|accent|background|surface|text`, `fonts.headings|body` as `{family} {weight}`, `logos.primary|icon|lightBackground|monochrome`, then `elements.{key}` in `createdAt, id` order. Element key = lowercase name with every run of non `a-z0-9` replaced by `-`. A replaced element moves to the end (documented). Empty kit → no `## Visual Identity` heading. The addendum example is the reference.
- **URLs:** `${NEXT_PUBLIC_BACKEND_URL}/public/brand-files/<svgToken>.svg`, never `NEXT_PUBLIC_OVERRIDE_BACKEND_URL`, so endpoint and MCP output stay byte-equal. Fetchable without a session; return 404 at once when the file is replaced, cleared, removed or the Organization is deleted.
- **Size cap:** a kit that would push the export over 60,000 characters (and is larger than the current size) is refused with the current size and cap.
- **Attribution:** every Visual Identity save, including logo/element-only changes, sets `visualIdentityUpdatedAt/ById`; display name only, "a former member" when null.
- **Logging:** Organization id, action and sizes only; never SVG text.
- **No breakage:** schema changes additive via `prisma db push`; Brand Hub files never touch `MediaService` or the `Media` table.

## Technical Decisions

- **`acceptSvg(text)`** in `libraries/helpers/src/utils/accept.svg.ts` is the only SVG acceptance path. It uses its own DOMPurify instance (`DOMPurify(window)` from `isomorphic-dompurify`, SVG profile), not the default instance carrying the `sanitize.post.content` hook. It refuses when `DOMPurify.removed` lists anything other than the wrapper `BODY` entry, plus the explicit checks above, and returns the sanitized output (that is what gets stored). Tested without a DB against a known SVG XSS corpus plus real logos with `<?xml?>`, comments and self-closing tags; the spec file is already in the Vitest scope.
- **`BrandFile` model** (added in 3.1): `organizationId`, `productId?`, `slot` enum (`LOGO_PRIMARY`, `LOGO_ICON`, `LOGO_LIGHT`, `LOGO_MONO`, `ELEMENT`, `PRODUCT_REFERENCE`, `PRODUCT_CUTOUT`), `name`, `contentType`, `svgToken @unique?`, `svgContent?`, `storagePath?`, `publicUrl?`, `createdAt`, `@@index([organizationId])`. No `deletedAt` — rows are hard-deleted. Epic 4 later relates it to `Product` on `[productId, organizationId]`. `svgToken` = 32 bytes `crypto.randomBytes`, base64url.
- **`BrandDna` additions** (3.2): `visualIdentity Json?` holding only `{ v: 1, colors: {primary…text}, fonts: { headings: {family, weight}, body: {…} } }`; nullable `visualIdentityUpdatedAt/ById` with `onDelete: SetNull`. Logos and elements live only in `BrandFile`, never in the JSON.
- **Serving:** `BrandFilesController` (`apps/backend/src/api/routes/brand-files.controller.ts`) at `GET /public/brand-files/:token.svg`, no auth, throttled by IP with `ThrottlerRealIpGuard` (high limit), registered in **both** the normal and `MCP_ONLY` controller lists of `api.module.ts`. Headers: `Content-Type: image/svg+xml`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, `Cache-Control: public, max-age=300`. Unknown token or Organization with `deletedAt` → 404.
- **`findFileByToken(token)`** is the only repository method without `organizationId`; it filters `organization.deletedAt: null` and selects only `svgContent` and `contentType`. Every other method stays `organizationId`-first and scopes every where/create/connect/include.
- **Save route:** `PUT /brand-hub/visual-identity`, one multipart request with a JSON `kit` field (colors, fonts, element names, `clear` flags) plus one file part per changed Logo Slot or Graphic Element. A slot with no part keeps its file; a `clear` flag removes it. Guarded by `@RequireLoadedOrg()` and `assertCanEdit` like every Brand Hub mutation.
- **Order of work:** DTO validation, `acceptSvg`, font/color/name/count checks all run **before** `withOrgWriteLock`, so an invalid kit never takes the lock. Inside the lock: load snapshot with `tx`, apply the change in memory, `render` to check the cap, then write via `tx`. Replaced/cleared/removed `BrandFile` rows are hard-deleted inside the transaction. Saving the kit never writes Brand Voice or Positioning columns.
- **Shared helpers:** one font catalog JSON (families with available weights) used by the DTO and the UI; one exported element slug function used by the uniqueness check and the renderer.
- **Snapshot/renderer:** extend `BrandSnapshot` and `loadSnapshot` with the kit and its files; `BrandContextService.render` stays the only place that formats the `## Visual Identity` section (after Positioning, before Products).
- **Frontend:** lives under `apps/frontend/src/components/brand-hub/` in the existing Brand Hub route; SWR via `useFetch`, one named hook per call; uploads only as `FormData` through `useFetch` to `/brand-hub/*` (never Uppy or presigned `/media`); every save revalidates the export key. SVGs are shown only via `<img>`, never inline `<svg>` or `<object>`. Strings via `useT` (en + pt). Tailwind tokens, no `--color-custom*`, no npm UI components.

## UX & Interaction Patterns

- Visual Identity screen (Doop frame `NSgPGVWrQ8`), four cards:
  - **Logos:** four slots with preview, file name, size, Replace and Download; empty slot is a dashed drop area; badges "SVG only" and "N of 4 filled".
  - **Typography:** Headings and Body, each with family select, weight select and a sample rendered in the chosen font.
  - **Colors:** six swatches with HEX inputs and a "HEX" badge; invalid swatch shows "No preview".
  - **Graphic Elements:** tiles with name and file, plus an "Add element" tile; header shows the count.
- Header: Discard, Save changes and an "Unsaved changes" indicator when the kit differs from the saved one. Discard restores the saved kit locally; Save sends one multipart request.
- Error state (frame `YYFc5SVAeR`): top banner "{n} things need fixing before you can save. Nothing has been changed yet; your last saved kit is still in use."; an "N error" badge on each affected card; red border and inline message on each failing slot, role, input or element (mapped from server `errors[].path`); Save disabled.
- Empty state (frame `j8-EAhPqXX`) for an Organization with no kit.
- Read-only when `canEdit` is false: no upload, Save, Discard, Add or remove controls; fields non-editable.
- 409 stale page is handled by the shared `useFetch` handler from Epic 2; the screen does not handle it.

## Cross-Story Dependencies

- Epic 2 must be done: schema base, `withOrgWriteLock`, `loadSnapshot`/`render`/`build`, size helper, `assertCanEdit`, `@RequireLoadedOrg()`, `GET /brand-hub/permissions`, the Brand Hub route and secondary menu, and the Vitest two-Organization fixture.
- 3.1 provides `acceptSvg`, the `BrandFile` model, `svgToken` generation and the serving route; 3.2 uses all of them.
- 3.2 provides the save route, the error shape, the font catalog JSON and the slug function; 3.3 consumes all of them (the UI reuses the catalog and maps `errors[].path` to fields).
- Epic 4 reuses `BrandFile` (`PRODUCT_*` slots, `[productId, organizationId]` relation), `acceptSvg` for Product SVGs (200 KB cap) and the serving route. Epic 5's `purgeOrganization` deletes `BrandFile` rows.
