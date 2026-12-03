---
review: adversarial
target: ../ARCHITECTURE-SPINE.md
driven_by: ../../../prds/prd-brand-hub-2026-12-01/prd.md
date: 2026-12-01
lens: "Two units that each obey every AD to the letter yet build incompatibly; plus multi-tenant leak paths the ADs permit"
---

# Adversarial review: Brand Hub architecture spine

## Verdict

The spine gets the big pieces right: one builder, organizationId-first repositories, a stale-page guard, and files in one table. It still leaves the shape of shared state and the source of key values open, so two stories can each obey every AD and still build things that do not fit together. Two of these gaps allow cross-tenant writes: nested Prisma `include`/`connect` calls fall outside AD-2's `where` rule, and the `x-loaded-org` value can be refreshed to the new Organization.

| Severity | Count |
| --- | --- |
| Critical | 2 |
| High | 6 |
| Medium | 9 |
| Low | 6 |

Each finding below names **Unit A** and **Unit B**. Both obey the current ADs, and the finding shows where they diverge and which AD change closes the gap. The codebase facts were checked against the repo on 2026-12-01.

---

## Critical

### C1. AD-2 governs `where`, not relations: a cross-tenant `productId` reaches another tenant's export
- **Unit A (Product Assets upload story):** `POST /brand-hub/products/:productId/assets` calls `brandFile.create({ data: { organizationId: orgA, productId: req.params.productId, ... } })`. A `create` has no `where`, so AD-2 does not apply to it, and the story never checks that the Product belongs to orgA.
- **Unit B (BrandContextService story):** loads products with `product.findMany({ where: { organizationId: orgB, active: true, deletedAt: null }, include: { files: true } })`. The outer `where` carries the Organization, so this obeys AD-2, but the nested `include` has no Organization filter.
- **Divergence / leak:** an editor in A who learns one of B's Product ids can attach files that show up in B's Context Export, B's Agent prompt and B's MCP output. That is a cross-tenant write into another tenant's model context, which SM-C2 rules out entirely. The reverse also breaks: deleting B's Product hard-deletes files `where { organizationId: B, productId }`, so A's row is orphaned and its URL stays live (FR-22).
- **AD fix (tighten AD-2 and AD-5):**
  - Every `create`, `connect` and nested `include`/`select` of a Brand Hub relation also filters by, or is constrained to, `organizationId`.
  - Enforce this in the schema too:
    - `Product` gets `@@unique([id, organizationId])`.
    - `BrandFile` relates to `Product` through `fields: [productId, organizationId], references: [id, organizationId]`, so a row cannot point across tenants.
    - `BrandEditorGrant` gets the same treatment (see H4).
  - The two-Organization test must include a write that names the other Organization's id in the path.

### C2. AD-9 does not pin down where the `x-loaded-org` value comes from, so it can be refreshed to the new Organization
- **Unit A (fetch-layer story):** following AD-9 literally ("the `user.orgId` captured when the page loaded"), it reads `user.orgId` from the user context inside the `useFetch` provider on each request. That value comes from the SWR key `/user/self` (`new-layout/layout.component.tsx`).
- **Unit B (any existing or new screen):** calls `mutate('/user/self')`, as `public.component.tsx:749` already does after an API-key action. In tab 1 this refetches `/user/self` with the shared `showorg` cookie, which now points at B because tab 2 switched.
- **Divergence / leak:** tab 1's `user.orgId` silently becomes B, so the header now matches `req.org.id = B`. Tab 1's Brand Voice editor, still holding A's text, saves into B and gets 200. FR-27 exists to prevent exactly this. The Agent has the same hole: the CopilotKit client header follows the same value.
- **AD fix (tighten AD-9):**
  - The value is frozen when the app bootstraps: it is read once into a module-level constant, or a `useRef` in the root layout, from the **first** `/user/self` response, and it is never derived from SWR state afterwards.
  - Brand Hub editors also keep the org id that their form data was loaded under, and send that id. Simplest form: the SWR keys include the org id, as in `/brand-hub/voice?o=<orgId>`, and the mutation sends the org id of the data it loaded.
  - State explicitly that `mutate('/user/self')` must never change the header value.

---

## High

### H1. AD-11's transaction has no layer that can legally own it
- **Unit A (BrandHubService story):** owns the steps "upsert → build → write". To open `prisma.$transaction` the service needs Prisma, which AD-1 forbids. So it calls the repository three times outside a transaction. The cap race reopens: two concurrent writes each pass `build()` and together exceed 60,000.
- **Unit B (BrandHubRepository story):** follows the codebase pattern, where transactions live in repositories through `PrismaTransaction` (`clipping.repository.ts:219`, `users.repository.ts:54`). It runs the transaction itself and calls `BrandContextService.build` inside it. Now the repository depends on a service, against the spine's "dependencies point only left to right".
- **Second gap:** "Upsert … takes the row lock" depends on how Prisma 6 compiles `upsert`. An upsert with `update: {}`, or one Prisma does not run as a native `ON CONFLICT DO UPDATE`, may not lock the row under READ COMMITTED. Raw `SELECT … FOR UPDATE` is banned.
- **AD fix (rewrite AD-11):**
  - Split the builder into a pure `render(snapshot): string` (in `brand.context.service.ts`) and a repository method `withOrgWriteLock(orgId, fn: (tx, snapshot) => Promise<void>)`.
  - That method upserts `BrandDna` with a real column change (for example `writeSeq: { increment: 1 }`) so it always takes the lock, loads the snapshot inside the same `tx`, and hands both to the callback.
  - The service passes a callback that applies the change, calls `render`, checks the cap and writes through `tx`.
  - Repository methods accept an optional `tx` as their **last** argument, so `organizationId` stays first.

### H2. The shape of `proposed` is undefined, and every write story will invent its own
- **Unit A (Products story):** passes `proposed = { product: { id, active: true, valuePropositionMd } }`, a patch of one entity.
- **Unit B (Visual Identity story):** passes `proposed = { visualIdentity: {...}, files: [{ slot, svgContent }] }`, with logo files that have no token yet.
- **Unit C (builder story):** expects a full replacement state and renders URLs from `token`.
- **Divergence:** each write path measures a slightly different export from the one that will be served, which is exactly what AD-3 forbids. Writes that delete files must also remove them from the snapshot, and nothing says how. A file without a token renders a URL of the wrong length.
- **AD fix (new AD "BrandSnapshot"):**
  - Define one exported type, `BrandSnapshot { org: { name }, dna, products: Array<Product & { files }>, files }`, with a single loader in the repository.
  - `proposed` is a function `(s: BrandSnapshot) => BrandSnapshot`, so writers mutate the full state rather than passing patches.
  - New files get their token **before** the cap check, so URL length is exact.

### H3. Visual Identity has two possible owners of "when a logo becomes live"
- **Unit A (Logo Slot story, FR-7):** `PUT /brand-hub/logos/:slot` sanitizes, writes the `BrandFile` and hard-deletes the old row at once (AD-6 and AD-7 both satisfied).
- **Unit B (Visual Identity save story, FR-12):** one Save posts colors and fonts in `visualIdentity` and expects the whole kit to be all-or-nothing.
- **Divergence:** with one invalid HEX and one new logo, Unit A has already replaced the live logo and deleted the old file, so "the stored kit is unchanged" fails. Discard cannot bring back the deleted logo. If a story instead stages uploads until Save, nothing defines the staging state, how staged rows are kept out of the export, or how abandoned uploads are cleaned up.
- **AD fix (tighten AD-5 and AD-7):**
  - Choose one model. Recommended: the Visual Identity save is a single multipart request that carries colors, fonts, any new or cleared slot files, and element add/rename/remove. Validation runs over all of it, then one AD-11 transaction swaps rows, and replaced files are removed after commit.
  - If staging is chosen instead, add `BrandFile.stagedAt`. The builder must ignore staged rows, Save promotes them, and a cleanup step removes staged rows older than N hours.

### H4. Brand Editor grants survive membership removal on two of three paths
- **Unit A (grants story, following AD-10):** deletes grants inside `OrganizationService.deleteTeamMember` (`organization.service.ts:189`).
- **Unit B (existing `UsersService.deleteAccount`):** calls `_organizationRepository.deleteTeamMember` directly, in `users.service.ts:132` and `:144`, which skips the service.
- **Divergence:** a user who deletes their account, or the members removed from an Organization that is deleted with it, keep grant rows. If the same user id rejoins later, the grant quietly makes them an editor again. FR-18 says "Removing Joana from the Organization removes her grant", and that only holds on one path.
- **AD fix (tighten AD-5 and AD-10):**
  - `BrandEditorGrant` (user grants) gets a composite relation to `UserOrganization` through `[userId, organizationId]` with `onDelete: Cascade`, so every removal path cleans up at the database.
  - `assertCanEdit` also requires a current membership row, so a grant is never enough without membership.

### H5. Raster storage keys, reachability and the read path are unspecified
- **Unit A (raster upload story):** uses a key the Brand Hub service generates, `brand/${orgId}/${productId}/${originalName}`, which AD-6 allows because only `token` must be random.
- **Unit B (serving story):** "streams from the provider", but `IUploadProvider` has no read or stream method (only an optional text `readFile`). So it fetches the provider's public URL over HTTP, or adds a new optional method.
- **Divergence / leak:**
  - On R2 (public bucket) and local storage (statically served upload dir), the object can also be reached at its raw storage URL. That URL does not pass through the token route, can be guessed from ids, and leaks the org id.
  - The spine's own Deployment note ("cached at the CDN edge") assumes the CDN URL is what is served, which contradicts "streamed from the provider".
  - AD-11 uploads before the transaction. If the cap check then refuses, nothing removes the uploaded object, which leaves an orphaned file that cannot be revoked.
- **AD fix (tighten AD-6 and AD-11):**
  - `storagePath` is the 128-bit random token plus an extension, with no org, product or user-supplied name.
  - Add an optional `IUploadProvider.readStream(key)` for all providers, so the token route is the only documented URL.
  - If the transaction fails after an upload, call `removeFile` on the pre-uploaded object in a `finally`.
  - Change the Deployment note to match the chosen serving path.

### H6. The token-serving route contradicts AD-2 and outlives a failed purge
- **Unit A (serving story):** AD-2 says every repository method takes `organizationId` first, but the public route has only a token. The story adds `findByToken(token)`, which is the only Organization-less method and has no rule of its own.
- **Unit B (purge story, AD-7):** `purgeOrganization` is wrapped so that a failure is only logged. When it fails, the Organization is soft-deleted (`deleteOrganization` only sets `deletedAt`), but its `BrandFile` rows and tokens stay, and the URLs keep serving forever. That breaks FR-22 ("the Organization is deleted → 404").
- **AD fix (add to AD-2 and AD-6):**
  - Name the single exemption `findFileByToken(token)`.
  - It must join `organization: { deletedAt: null }`, and for product files also `product: { deletedAt: null }`.
  - Any further Organization-less method needs a new AD.

---

## Medium

### M1. AD-11's upsert creates an empty `BrandDna` on writes to Products and grants
- **Unit A (Products / grants story):** obeys AD-11 step 1 and upserts `BrandDna` on the first Product create or grant.
- **Unit B (empty-state and SM-1 stories):** treat "`BrandDna` row exists" as "Brand DNA saved". FR-1 says the record is created on the first save **of a DNA part**.
- **Divergence:** Brand Voice, Positioning and Visual Identity show "saved" chrome with no content, and the SM-1 adoption metric is inflated.
- **AD fix:** AD-5 states that a `BrandDna` row is only a lock anchor. "Empty" is defined by its part columns (all null), never by whether the row exists. The empty-state logic and SM-1 query use that definition.

### M2. No rule says which write bumps which attribution or version
- **Unit A (logo or Graphic Element story):** writes `BrandFile` rows and leaves `visualIdentityUpdatedAt/ById` alone, because AD-5 attaches those fields to `BrandDna` JSON parts.
- **Unit B (Agent logging story, AD-12):** logs only the `*UpdatedAt` values of BrandDna.
- **Divergence:** a logo swap or a delegated editor's Value Proposition change (the NFR-6 trust boundary) reaches the Agent without changing the logged version. The audit trail misses exactly the content NFR-6 is meant to watch.
- **AD fix:**
  - Any `BrandFile` write with a `LOGO_*` or `ELEMENT` slot bumps `visualIdentityUpdatedAt/ById`.
  - A `PRODUCT_*` write bumps the Product's `updatedAt/ById`.
  - The Agent log records the BrandDna part timestamps plus the ids and `updatedAt` of the active Products, or a SHA-256 of the rendered export.

### M3. Uniqueness rules have no database owner, and the export key function can be duplicated
- **Unit A (Graphic Element upload):** derives `elements.{key}` with its own slug function to check for duplicates.
- **Unit B (builder):** derives the key with a slightly different regex, for example one that handles Unicode differently.
- **Unit C (Product create):** checks case-insensitive uniqueness only among `deletedAt: null`. A DB-level unique, if anyone adds one, would also block names used by soft-deleted Products.
- **Divergence:** two keys collide in the export. Concurrent creates both pass an application-level check.
- **AD fix:**
  - Export one `elementExportKey(name)` from `brand.context.service.ts` and use it for validation too.
  - Store `BrandFile.exportKey` with `@@unique([organizationId, exportKey])`, where the key is null except for elements.
  - Store `Product.nameKey` (lowercased) and check it inside the AD-11 lock against non-deleted Products only. No DB unique on it, because soft-deleted rows would block reuse.

### M4. In `MCP_ONLY` deployments the MCP tool returns dead asset URLs, and the base URL can differ
- **Unit A (MCP tool):** works in `MCP_ONLY`, as the Deployment section says.
- **Unit B (serving route):** lives in `api/routes/public.controller.ts`, and that controller is dropped when `MCP_ONLY` is set (`api.module.ts:84`).
- **Divergence:** every logo and asset URL in the MCP output returns 404 in those deployments. Separately, `start.mcp.ts:99` prefers `NEXT_PUBLIC_OVERRIDE_BACKEND_URL`. A story that copies that line into the tool path, or into the builder, breaks byte equality between the endpoint and MCP (FR-26).
- **AD fix:**
  - Register the brand-files controller in the `MCP_ONLY` controller list too, or put it in its own always-on controller.
  - State that the builder uses `NEXT_PUBLIC_BACKEND_URL` only, with no override.

### M5. "`requireApproval` only for Agent runs" conflicts with one tool object serving both the Agent and MCP
- **Unit A (approval story):** sets `requireApproval: true` on the `createTool` of `deletePostTool` and the other three tools, as AD-12 says.
- **Unit B (MCP server):** `start.mcp.ts` builds its toolset from `agent.listTools()`, the same tool objects.
- **Divergence:** a static flag also changes direct MCP calls, which breaks NFR-4 ("MCP tools already shipped unchanged"). A conditional flag needs a runtime hook that AD-12 does not name.
- **AD fix:** say how the flag becomes conditional. Either Mastra's per-call approval check reads `requestContext.get('ui') === 'true'`, or the Agent gets wrapped copies of those four tools while MCP keeps the originals. Add a test that an MCP call to `deletePostTool` runs without approval.

### M6. The Context Export screen and the editor size warnings need data that AD-3 does not provide
- **Unit A (export-screen story):** must show the "Included" checklist ("94 words", "2 of 3 active", inactive Products listed as left out) while AD-3 hands it only a Markdown string. So it parses that Markdown on the client.
- **Unit B (editor story, FR-28):** must warn at 80% of the cap **while typing**. So it re-implements the size calculation in the browser, which AD-3 forbids.
- **Divergence:** the counts and sizes on screen drift from the server's.
- **AD fix:**
  - `GET /brand-hub/export` returns `{ markdown, chars, included: {...} }`, all computed by the builder from one snapshot.
  - Add `POST /brand-hub/export/size` as a dry run that takes a proposed part and returns `chars`, debounced on the client.
  - The client never computes export size itself.

### M7. Partial and full writes overwrite each other
- **Unit A (Product list toggle):** `PATCH /products/:id { active }`.
- **Unit B (Product editor):** `PUT /products/:id` with every field, including the `active` value loaded when the editor opened.
- **Unit C (any BrandDna part save):** upserts the whole row.
- **Divergence:** an editor open in another tab turns back on a Product someone just switched off, which brings it back into the export. Saving Brand Voice could overwrite a newer Positioning.
- **AD fix:**
  - Each write touches only its own part's columns.
  - Product writes carry `ifUnmodifiedSince: updatedAt` and are refused with 409 if they are stale. The same error is used as for stale pages, with its own message.

### M8. The upload transport and the order of create-then-upload are open
- **Unit A (frontend upload story):** reuses `useUppyUploader`. On R2 that uploads straight to storage through presigned `/media/*` calls (`uppy.upload.ts`), which bypasses the token keys, the `x-loaded-org` header and AD-6.
- **Unit B (Add Product modal):** sends one multipart create request with the Product and its assets.
- **Unit C (another story):** creates the Product first, then posts each asset.
- **Divergence:** the backend contracts do not line up, and partial failures behave differently (FR-15 requires each file to succeed or fail on its own).
- **AD fix:**
  - Brand Hub files are sent as multipart `POST` through `useFetch` (`FormData`) to `/brand-hub/*` only. Never Uppy, and never presigned uploads.
  - Product creation is a JSON create first, then one request per asset, each cap-checked under AD-11.

### M9. The cap's unit and its inputs are not pinned
- **Unit A (cap check):** uses `string.length` (UTF-16 code units) over the whole file, including the title.
- **Unit B (Agent truncation and screen size):** counts code points, or only the body.
- **Divergence:** the cap is measured differently in different places. Also, renaming the Organization, or changing `NEXT_PUBLIC_BACKEND_URL`, changes the export length without any Brand Hub write. That can push a saved export over 60,000, which FR-28 says never happens.
- **AD fix:**
  - "Characters" means `[...s].length` (code points) of the full rendered string, and that one helper is exported for every use.
  - The cap applies to the body. The title and `Generated` lines are excluded, as FR-28's "plus the header lines" already implies.
  - Truncate the Organization name in the title to 100 characters.

---

## Low

### L1. The middleware answers 403 before the controller can answer 400
- **Unit A:** the export controller returns 400 when `x-postiz-org` is present.
- **Unit B:** the existing `PublicAuthMiddleware` already returns 403 for that header when the key is not a super-admin key, so the controller never runs.
- **Divergence:** FR-20 says 400 "whatever the key".
- **Fix:** AD-8 either accepts 403 for that case or adds an early 400 in the middleware for this one path.

### L2. The MCP tool's Organization source is under-specified
- **Unit A:** the tool calls `checkAuth(inputData, context)` first, like existing tools, then reads `requestContext`.
- **Unit B:** skips that call and falls back to `getAuth()?.id`, as `load.tools.service.ts:133` does.
- **Divergence:** in relay (`psh_`) context `auth` is undefined. The tools also have no log or throttle, which is a gap against NFR-8 and against the 60/min limit, since MCP becomes a way around it.
- **Fix:** AD-12 requires `checkAuth` and fails closed if no organization id is present, with no fallback. The tool logs like AD-8 and uses the same `org_<id>` throttle key.

### L3. The asset URL form differs from the reference example
- **Divergence:** AD-6 defines `/public/brand-files/<token>` with no extension. `addendum.md`, which FR-21 makes the line-by-line reference, shows `…/brand/<hash>.svg`. Builder and consumer stories will follow different documents.
- **Fix:** AD-6 says whether the URL carries an extension (recommended `<token>.<ext>`), and the addendum is updated to match.

### L4. The "exactly one of `role` or `userId`" rule cannot be expressed in Prisma
- **Divergence:** a CHECK constraint cannot be pushed with `db push`, and the grant DTO can accept `role: ADMIN`.
- **Fix:** AD-10 says `EditorGrantDto` accepts `role` only as `USER`, and the service enforces the XOR.

### L5. The source of the title name, and of the org passed to the builder, is not fixed
- **Divergence:** the Agent has a full Organization JSON in `requestContext`, including `apiKey`, so a story may pass that object to the builder. The endpoint uses `req.org`. A stale name breaks FR-23 and FR-26 identity, and passing the whole object widens where the key travels.
- **Fix:** AD-3 says `build` takes the id only and loads `name` through the repository with `select: { name: true }`.

### L6. Reads have no stale-page guard
- **Divergence:** tab 1, still showing A, can load and copy B's export, because the GET follows the cookie. The user is a member of both, but the copy is then pasted into A's tooling.
- **Fix:** AD-9 also checks `x-loaded-org` on `GET /brand-hub/export` (409), or the frontend includes the org id in SWR keys (see C2).

---

## Multi-tenant leak paths, summary

| Path | Permitted by | Closed by |
| --- | --- | --- |
| A writes a `BrandFile` onto B's Product, which then shows up in B's export, Agent and MCP | AD-2 covers only `where`; nested `include` | C1 |
| A stale tab's refreshed `user.orgId` makes the guard pass, so A's text is written into B | AD-9 does not fix where the value comes from | C2 |
| Raw storage URL with a guessable key, outside the token route | AD-6 leaves `storagePath` unspecified | H5 |
| A soft-deleted Organization's files keep serving after a failed purge | AD-6 lookup by token only, AD-7 purge only logs failures | H6 |
| A former member's grant comes back when they rejoin | AD-10 covers one removal path | H4 |
| Relay or no-auth MCP context falls back to another identity | AD-12 says nothing on fallback | L2 |
