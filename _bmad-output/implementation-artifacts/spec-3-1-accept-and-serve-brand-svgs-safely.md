---
title: 'Accept and serve brand SVGs safely'
type: 'feature'
created: '2026-12-02'
status: 'done'
baseline_revision: '487f54ae8ceb6cc2f5f267afa01de647f3cd233f'
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-3-context.md'
  - '{project-root}/CLAUDE.md'
warnings: [oversized]
deferred:
  - summary: >-
      Inkscape exports that keep editor metadata (sodipodi:*, inkscape:*, rdf metadata) are refused with the script message.
    evidence: |-
      Legacy Illustrator "Save As SVG" files with a DOCTYPE entity subset are refused too (found by the code-review pass). DOMPurify's SVG profile removes those elements and attributes, and AD-6 refuses any file where `removed` lists more than the BODY wrapper. Inkscape's "Plain SVG" export passes. Allowing editor namespaces, or giving these files their own message, changes the binding AD-6 rule and needs a human decision; Story 3.3 should at least tell users to export plain SVG.
    location: >-
      libraries/helpers/src/utils/accept.svg.ts
    severity: medium
  - summary: >-
      accept.svg.ts imports jsdom and builds a window at module load, so the frontend must never import it (not even for SVG_ERRORS or SVG_MAX_BYTES).
    evidence: |-
      The spine fixes the path in libraries/helpers, which the frontend also imports from. Today only server code and specs import it. Story 3.3 must copy the 200 KB limit as text or move the constants to a side-effect-free file.
    location: >-
      libraries/helpers/src/utils/accept.svg.ts
    severity: medium
  - summary: >-
      ThrottlerRealIpGuard keys on the first X-Forwarded-For entry, which a client can spoof to bypass the per-IP limit of the file route.
    evidence: |-
      Pre-existing guard shared with the auth and OAuth routes; the spine mandates it for this route. Whether production proxies overwrite the header decides the impact.
    location: >-
      libraries/nestjs-libraries/src/throttler/throttler.provider.ts:43
    severity: medium (unverified)
  - summary: >-
      No CI job runs the Brand Hub Vitest suite, including the two new spec files.
    evidence: |-
      .github/workflows has no test step; same root cause as the earlier deferred-work entries.
    severity: medium
---

<intent-contract>

## Intent

**Problem:** The Brand Hub needs SVG logos and Graphic Elements, but the Media upload refuses SVG on purpose because an SVG can carry script. There is no safe way to accept, store or serve one (FR-B8, FR-22, NFR-5).

**Approach:** Add one acceptance function `acceptSvg(text)` that refuses unsafe SVGs with a message and returns the sanitized SVG. Add a `BrandFile` model whose SVG rows get an unguessable `svgToken`. Add a public, IP-throttled `GET /public/brand-files/:token.svg` route that serves the stored SVG with headers that stop script and returns 404 for unknown tokens and deleted Organizations. Story 3.2 builds the save route on top of these.

## Boundaries & Constraints

**Always:**
- **`acceptSvg`** lives in `libraries/helpers/src/utils/accept.svg.ts`. It uses its own DOMPurify instance (`DOMPurify(new JSDOM('').window)`), never the default `isomorphic-dompurify` instance that `sanitize.post.content.ts` hooks. It returns `{ svg: string }` or `{ error: string }` and never throws. It runs these checks in order, stopping at the first refusal:
  1. Byte size (UTF-8) over 200 KB (204,800 bytes) → "This SVG is over 200 KB. Upload a smaller file."
  2. The raw text is parsed with the window's `DOMParser` (`text/html`, the same parse DOMPurify does; nothing runs). An `<image>` element → "This SVG has a bitmap image inside. Only vector shapes are accepted."
  3. In the same parse: a `feImage` or `foreignObject` element; an `href` or `*:href` attribute whose trimmed value does not start with `#`; a CSS `url(` whose target does not start with `#` (in any attribute value or `<style>` text); or an `@import` in a `<style>` → "This SVG references an external file."
  4. Sanitize with `USE_PROFILES: { svg: true, svgFilters: true }`, `ADD_TAGS: ['use']`, `RETURN_DOM_FRAGMENT: true`. If `removed` lists anything other than the wrapper `BODY` element → "This SVG contains a script or event handler."
  5. The fragment must hold exactly one element, an `<svg>`, and no non-whitespace text → else "This file is not an SVG."
  6. Return `{ svg }`, the `<svg>` element serialized with the window's `XMLSerializer`, so the served file is well-formed XML. The `<?xml?>` declaration, DOCTYPE and top-level comments are dropped.
- **`BrandFile`** model and `BrandFileSlot` enum (`LOGO_PRIMARY`, `LOGO_ICON`, `LOGO_LIGHT`, `LOGO_MONO`, `ELEMENT`, `PRODUCT_REFERENCE`, `PRODUCT_CUTOUT`). Columns: `id String @id @default(uuid())`, `organizationId`, `slot`, `name`, `contentType`, `svgToken String? @unique`, `svgContent String?`, `storagePath String?`, `publicUrl String?`, `createdAt DateTime @default(now())`, relation to `Organization`, `@@index([organizationId])`. `Organization` gains only the back-relation `brandFiles BrandFile[]`. Applied with `prisma db push`.
- **Token:** `randomBytes(32).toString('base64url')` (43 characters), generated in `BrandHubService.createSvgFile` and nowhere else.
- **Repository:** `findFileByToken(token)` is the only method without `organizationId`: `where: { svgToken: token, organization: { deletedAt: null } }`, `select: { svgContent: true, contentType: true }`. `createSvgFile(organizationId, file, tx)` takes `organizationId` first, writes through the caller's `tx`, and selects only `{ id: true, svgToken: true }`.
- **Controller:** `BrandFilesController` (`@Controller('/public/brand-files')`) in `apps/backend/src/api/routes/brand-files.controller.ts`, `@Get('/:token.svg')`, `@UseGuards(ThrottlerRealIpGuard)`, `@Throttle({ default: { limit: 600, ttl: 60000 } })`. It is listed in **both** controller arrays of `api.module.ts` and is not in `authenticatedController`, so no session middleware runs. A token that is not 43 base64url characters returns 404 without a database read. A found row whose `contentType` is not `image/svg+xml` or whose `svgContent` is null also returns 404. Otherwise status 200 with body `svgContent` and the headers `Content-Type: image/svg+xml`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, `Cache-Control: public, max-age=300`.
- Controller → `BrandHubService.getSvgFile(token)` → `BrandHubRepository.findFileByToken`. No shortcuts.
- The two-Organization fixture builds the repository with the new `PrismaRepository<'brandFile'>` and its cleanup deletes `BrandFile` rows before the Organizations.

**Never:**
- No save route, DTO, font catalog, slug function, snapshot or export changes (Story 3.2). No UI (Story 3.3). No raster upload or `CloudflareStorage` change (Epic 4).
- No `MediaService`, `Media` table or upload provider for Brand Hub files.
- No stripping-and-accepting: an unsafe SVG is refused, never stored with parts removed.
- No session, cookie or Organization header read by the serving route; no logging of SVG text.
- No `productId` column yet (Epic 4 adds it with the `Product` relation).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Clean logo | Real logo with `<?xml?>`, a comment, DOCTYPE, `<defs>`, gradient `fill="url(#g)"`, `<use xlink:href="#p"/>`, self-closing tags | `{ svg }` starting with `<svg` and still holding the gradient and `<use>` | No error expected |
| Script | `<script>`, `onload=`, `<a href="javascript:…">` with `#`-free href, `<set>`/`<animate>` with `on*` | refused | "This SVG contains a script or event handler." (or the external-file message when the href check fires first) |
| Bitmap | `<image href="data:image/png…">` | refused | "This SVG has a bitmap image inside. Only vector shapes are accepted." |
| External | `foreignObject`, `feImage`, `<use href="https://…">`, `fill="url(http://…)"`, `<style>@import …</style>` | refused | "This SVG references an external file." |
| Too big | 204,801 bytes | refused | "This SVG is over 200 KB. Upload a smaller file." |
| Not an SVG | `<p>hi</p>`, plain text, PNG bytes read as text | refused | "This file is not an SVG." |
| Serve | `GET /public/brand-files/<token>.svg`, live Organization | 200, stored `svgContent`, the four headers | No error expected |
| Unknown token | Random 43-char token, or `abc.svg` | 404 | Nest 404 |
| Deleted Organization | Token of an Organization with `deletedAt` | 404 | Nest 404 |
| Throttle | 601st request from one IP in 60 s | 429; another IP still 200 | ThrottlerRealIpGuard |

</intent-contract>

## Code Map

- `libraries/helpers/src/utils/sanitize.post.content.ts` -- the default DOMPurify instance with an `uponSanitizeElement` hook; `acceptSvg` must not use it.
- `libraries/nestjs-libraries/src/database/prisma/autopost/autopost.service.ts:10` -- existing `import { JSDOM } from 'jsdom'` pattern on the server (jsdom 22 is a root dependency).
- `libraries/nestjs-libraries/src/database/prisma/schema.prisma:745` -- `BrandDna` model to sit next to; `Organization` model gets the back-relation.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- constructor of `PrismaRepository`s; add `_brandFile`, `findFileByToken`, `createSvgFile`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- add `createSvgFile` (token generation) and `getSvgFile`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/test/two-orgs.fixture.ts` -- `buildBrandHub` builds the repository by hand; cleanup order.
- `libraries/nestjs-libraries/src/throttler/throttler.provider.ts:43` -- `ThrottlerRealIpGuard`; used with `@Throttle` in `apps/backend/src/api/routes/auth.controller.ts:303`.
- `apps/backend/src/api/api.module.ts` -- `MCP_ONLY` and normal controller arrays.
- `apps/backend/src/public-api/routes/v1/public.context.controller.ts` -- `@Res` + `setHeader` pattern for a non-JSON body.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/public.context.spec.ts` -- `FakeResponse`, throttle guard test (`ThrottlerStorageService`, `Reflector`, `onModuleInit`) and `MCP_ONLY` module-metadata test to copy.
- `vitest.config.ts` -- already includes `libraries/helpers/src/utils/accept.svg.spec.ts` and `brand-hub/**/*.spec.ts`.

## Tasks & Acceptance

**Execution:**
- `libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- add `BrandFileSlot` enum, `BrandFile` model, `Organization.brandFiles`; run `prisma db push` and `prisma generate` -- AD-5.
- `libraries/helpers/src/utils/accept.svg.ts` -- implement `acceptSvg` per the checks above -- FR-B8, AD-6.
- `libraries/helpers/src/utils/accept.svg.spec.ts` -- XSS corpus (script, on* handlers, `javascript:` links, `<animate>`/`<set>` handlers, `foreignObject` HTML, `<image>`, `feImage`, external `use`, CSS `url(http)`, `@import`, `<iframe>`/`<embed>`, mixed-case tags, entity-encoded `javascript:`), real logos passing, size boundary, not-an-SVG, and proof the default instance's hook is untouched -- story-notes 45.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- add `_brandFile`, `findFileByToken`, `createSvgFile` -- story-notes 9.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- add `createSvgFile(organizationId, slot, name, svg, tx)` and `getSvgFile(token)`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/test/two-orgs.fixture.ts` -- new repository argument; delete `BrandFile` rows in cleanup.
- `apps/backend/src/api/routes/brand-files.controller.ts` -- new controller per the rules above.
- `apps/backend/src/api/api.module.ts` -- register `BrandFilesController` in both arrays.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.files.spec.ts` -- DB-backed tests: token shape and uniqueness, serve A's and B's files each by own token (no cross-leak), unknown/malformed token 404, deleted Organization 404, headers, raster row 404, guard metadata and 429 by IP, both controller lists under `MCP_ONLY` on and off.

**Acceptance Criteria:**
- Given an SVG stored through `createSvgFile`, when its row is read, then `svgToken` matches `/^[A-Za-z0-9_-]{43}$/` and decodes to 32 bytes.
- Given Organizations A and B each with a file, when each token is fetched, then each returns only its own `svgContent`, and `findFileByToken` selects only `svgContent` and `contentType`.
- Given `MCP_ONLY` set or unset, when `ApiModule` controllers are read, then `BrandFilesController` is listed in both cases.

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 22 findings — high 0, medium 6, low 5, false 9, maybe-false 2
- findings:
  - `[medium]` `[defer]` (blind) Inkscape/Sodipodi exports refused as "script or event handler" — AD-6 makes any non-BODY removal a refusal; changing it is a spine decision. Deferred to frontmatter `deferred` and deferred-work.md.
  - `[false]` `[reject]` (blind) One message covers every DOMPurify removal — the story AC defines exactly this message for any non-BODY `removed` entry.
  - `[medium]` `[patch]` (blind) CSS `image-set("…")` / `src(` fetch remotely without `url(` — patched: both refused as external file, with spec cases.
  - `[false]` `[reject]` (blind) `createSvgFile` trusts its caller to sanitize — AD-6/epic context put `acceptSvg` before `withOrgWriteLock`, so validating inside the transaction would contradict the spine; the service comment states the contract and 3.2 owns the caller.
  - `[low]` `[reject]` (blind) `catch` returns notSvg without logging — a runtime sanitizer failure is unlikely; logging from the shared helpers library would add a new dependency path.
  - `[medium]` `[defer]` (blind) jsdom side effect at import in a library the frontend can import — no frontend import exists today; deferred with a note for Story 3.3.
  - `[low]` `[reject]` (blind) `'image/svg+xml'` repeated three times — every copy is covered by the serving tests, which would fail on a typo.
  - `[false]` `[reject]` (blind) `Cache-Control: public` defeats "404 once deleted" — the header is mandated verbatim by AC/AD-6; the 300 s cache lag is the accepted trade-off.
  - `[maybe-false]` `[defer]` (blind) X-Forwarded-For spoofing bypasses the throttle — pre-existing guard required by the spine; depends on production proxy behaviour.
  - `[false]` `[reject]` (blind) Missing BrandFile constraints (one row per slot, updatedAt, deletedAt) — AD-5 fixes the columns and says no `deletedAt`; slot replacement is Story 3.2's transaction.
  - `[low]` `[reject]` (blind) `url(` in free-text attributes refused — rare in real logos; narrowing to CSS-read attributes adds an allowlist.
  - `[medium]` `[patch]` (edge) Comment inside `<svg>` (Sketch export) refused as script — patched: comment nodes in `removed` are ignored; Sketch-style logo test added.
  - `[medium]` `[defer]` (edge) Inkscape export refused — same root cause as the blind Inkscape row.
  - `[medium]` `[patch]` (edge) `image-set(` accepted — same root cause as the blind image-set row; patched.
  - `[maybe-false]` `[defer]` (edge) X-Forwarded-For throttle bypass — same as the blind row.
  - `[false]` `[reject]` (edge) Non-script removals mapped to script message — AC-defined.
  - `[low]` `[reject]` (edge) `url(` in aria-label refused — same as the blind row.
  - `[low]` `[patch]` (edge, claim) "Real logos pass" covers only Illustrator and Figma — patched with the Sketch-style test; Inkscape stays deferred.
  - `[false]` `[reject]` (edge, claim) "refuses external references" — after the image-set patch the claim holds for url(, @import, image-set( and src(.
  - `[false]` `[reject]` (edge, claim) "IP-throttled" — the route uses the guard the spine names; spoofing is the deferred pre-existing issue.
  - `[medium]` `[patch]` (verification-gap) Route path `/:token.svg` not pinned by a test — patched: PATH_METADATA test on controller and handler.
  - `[false]` `[reject]` (intent) No production caller of `acceptSvg`/`createSvgFile`, tests call the controller directly — the story ACs (R1) deliver the pieces; Story 3.2 owns the upload route; the HTTP surface is exercised by the end-to-end curl check.

## Design Notes

Explicit checks run on the raw parse **before** sanitizing, because DOMPurify silently drops `foreignObject` and keeps `<image>`, so checking after would give the wrong message or none. DOMPurify's SVG profile drops `<use>`, which real logos often contain; `ADD_TAGS: ['use']` keeps it, and the `#`-only href check (step 3) blocks every external `use`. The `XMLSerializer` output keeps namespaces and writes characters such as `&nbsp;` literally, so the served file parses as `image/svg+xml`.

Frozen decisions (unattended run):
- Size message wording is not in the PRD: "This SVG is over 200 KB. Upload a smaller file." 200 KB = 204,800 bytes.
- "This file is not an SVG." refusal added so that non-SVG text cannot be stored as an SVG.
- `acceptSvg` is server-side (jsdom); a client-side check, if Story 3.3 wants one, is its own decision.
- Throttle limit: 600 requests per 60 s per IP ("high limit").
- `productId` deferred to Epic 4, following the AC field list.

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all specs pass, including the two new files.
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: only the 4 pre-existing errors.

**Manual checks (if no CLI):**
- Backend on port 3100: `curl -i localhost:3100/public/brand-files/<token>.svg` for a stored test row → 200 with the four headers; an unknown token → 404.

## Auto Run Result

Status: done

**Summary:** `acceptSvg` refuses unsafe SVGs (size, bitmap, external reference incl. `image-set(`/`src(`/`@import`/CSS escapes, any DOMPurify removal other than the BODY wrapper or a comment, not-an-SVG) and returns the sanitized SVG as XML. New `BrandFile` model + `BrandFileSlot` enum (applied with `prisma db push`). `BrandHubService.createSvgFile` makes the 32-byte base64url `svgToken`; `findFileByToken` is the only repository method without `organizationId`. `GET /public/brand-files/:token.svg` serves the SVG with the four AD-6 headers, 404s unknown/malformed tokens, deleted Organizations and non-SVG rows, is throttled by IP (600/60 s) and is registered in both `ApiModule` controller lists.

**Files changed:**
- `libraries/helpers/src/utils/accept.svg.ts` -- new; the only SVG acceptance path.
- `libraries/helpers/src/utils/accept.svg.spec.ts` -- new; XSS corpus and real logos (Illustrator, Figma, Sketch).
- `libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- `BrandFile`, `BrandFileSlot`, `Organization.brandFiles`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- `_brandFile`, `findFileByToken`, `createSvgFile`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `createSvgFile`, `getSvgFile`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.files.spec.ts` -- new; DB-backed two-Organization serving, token, throttle, route path and module tests.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/test/two-orgs.fixture.ts`, `brand-hub.service.spec.ts` -- new repository argument, BrandFile cleanup.
- `apps/backend/src/api/routes/brand-files.controller.ts` -- new public controller.
- `apps/backend/src/api/api.module.ts` -- registered in both controller lists.

**Review findings:** 22 findings. Patched 4 (comment inside `<svg>` refused; `image-set(`/`src(` accepted; route path not pinned by a test; Sketch logo missing from the corpus). Deferred 4 (Inkscape/legacy Illustrator editor metadata refused with the script message; jsdom at import in a frontend-reachable library; X-Forwarded-For spoofing of the pre-existing guard; no CI for the suite). Rejected 14, each with its reason in the triage log. Post-workflow code-review found the legacy Illustrator entity-DOCTYPE case (added to the Inkscape deferral); the pattern check led to renaming the spec to `brand.files.spec.ts`.

**Follow-up review recommendation:** false -- patched entries: 3 medium, 1 low, 0 high. The medium patches are narrow and each has a test.

**Verification:** `vitest run --config vitest.config.ts` -- 10 files, 234 tests passed. `tsc --noEmit -p apps/backend/tsconfig.json` -- 7 errors, all pre-existing in untouched files (same count at HEAD). Backend on port 3100 with curl: a live token returns 200, the stored SVG and the four headers (Express appends `; charset=utf-8` to the content type); a deleted Organization's token, an unknown token, `abc.svg` and a token without `.svg` return 404 with `{"msg":"File not found"}`; the 601st request within 60 s from one `x-forwarded-for` returns 429 while another address still gets through.

**Residual risks:** editor-metadata exports are refused with a misleading message until a human decides on AD-6; `acceptSvg` must stay server-only; nothing stores an SVG in production until Story 3.2.
