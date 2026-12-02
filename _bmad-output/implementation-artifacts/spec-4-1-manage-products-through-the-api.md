---
title: 'Manage Products through the API'
type: 'feature'
created: '2026-12-02'
status: 'done'
baseline_revision: '2dcfda6fa8e76c39231253ee500a562fe85e49da'
review_loop_iteration: 0
followup_review_recommended: true
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-4-context.md'
  - '{project-root}/CLAUDE.md'
warnings: [oversized]
deferred:
  - summary: >-
      A description that starts with another block marker (- , 1. , > , ---, <div) exports as that block, and an indented Value Proposition after a list description nests inside it.
    evidence: |-
      FR-21 only requires escaping a leading #, which is done; no user text can create a # or ## line and open blocks are closed. Escaping every block start changes the export format.
    location: >-
      libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts
    severity: low
  - summary: >-
      hasPain counts letters in an HTML comment, a link reference definition or a blockquote holding only a heading.
    evidence: |-
      Frozen design decision of this spec; Story 4.3 reuses hasPain in the resolver, so tightening it there keeps one rule.
    location: >-
      libraries/nestjs-libraries/src/dtos/brand-hub/product.dto.ts
    severity: low
  - summary: >-
      The duplicate-name check uses toLowerCase(), which does not fold ß/SS or Turkish dotted I.
    evidence: |-
      The PRD asks for case-insensitive comparison without defining folding; full Unicode folding is a product decision.
    location: >-
      libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts
    severity: low
---

<intent-contract>

## Intent

**Problem:** An Organization cannot store its Products, so the Context Export has no `## Products` section and the AI cannot pitch what the Organization sells (FR-13, FR-14, FR-16, FR-21, FR-28).

**Approach:** Add the `Product` model and five JSON routes under `/brand-hub/products` (list, create, edit, toggle Active, soft-delete) through DTO → `BrandHubController` → `BrandHubService` → `BrandHubRepository`. Writes run in `withOrgWriteLock`, apply the change to the loaded `BrandSnapshot`, and check the cap through `render`. The snapshot, renderer and export payload learn the Active Products. Assets are Story 4.2.

## Boundaries & Constraints

**Always:**
- **Schema (additive, `prisma db push`):** `model Product { id String @id @default(uuid()); organizationId String; name String; description String @default(""); valuePropositionMd String; active Boolean @default(true); updatedById String?; createdAt DateTime @default(now()); updatedAt DateTime @updatedAt; deletedAt DateTime?; organization Organization @relation(...); updatedBy User? @relation("productUpdatedBy", ..., onDelete: SetNull); @@unique([id, organizationId]); @@index([organizationId]); @@index([deletedAt]); @@index([updatedById]) }`. `Organization` gains `products Product[]`, `User` gains `productUpdates Product[] @relation("productUpdatedBy")`. Nothing else changes.
- **DTOs** in `libraries/nestjs-libraries/src/dtos/brand-hub/product.dto.ts` (class-validator; the frontend resolver of 4.3 reuses them):
  - `ProductDto` (PUT body): `name` — trimmed by `@Transform`, string, `@IsNotEmpty` "Name is required.", `@MaxLength(100)` "Use at most 100 characters.", no `\r \n    ` "Use one line for the name."; `description` — optional, trimmed, string, `@MaxLength(500)` "Use at most 500 characters.", no line break "Write the description as one paragraph, with no line breaks."; `valueProposition` — string, `@MaxLength(4000)` "Use at most 4,000 characters.", stored as sent (never trimmed, FR-6), and must pass `hasPain` "Write at least one pain this product solves." (`@Validate` with a `ValidatorConstraint`).
  - `CreateProductDto extends ProductDto` adds `active?: boolean` (`@IsOptional @IsBoolean`), default `true`.
  - `ProductActiveDto` (PATCH body): `active: boolean` (`@IsDefined @IsBoolean`).
  - `hasPain(markdown)` exported from the same file: walks `marked.lexer` top-level tokens; `heading`, `space` and `hr` never count; a `list` counts when an item's `text` holds a letter or digit; any other token counts when its `text` (or `raw`) holds a letter or digit (`/[\p{L}\p{N}]/u`). So `## Pains it solves\n-` fails and `## Pains\n- Slow posting` passes.
  - `MAX_PRODUCTS = 50` exported from the same file.
- **Routes** (all in `BrandHubController`, Organization only from `@GetOrgFromRequest()`):
  - `GET /brand-hub/products` → array of `{ id, name, description, valueProposition, active, createdAt, updatedAt, updatedBy }` (`updatedBy` = display name or `null`), non-deleted only, ordered `createdAt, id`. Readable by any member (like `GET /brand-hub`).
  - `POST /brand-hub/products` (`CreateProductDto`) → the created product in the same shape.
  - `PUT /brand-hub/products/:id` (`ProductDto`) → updates name, description, Value Proposition only; never `active`, even if the body carries it.
  - `PATCH /brand-hub/products/:id/active` (`ProductActiveDto`) → changes only `active`.
  - `DELETE /brand-hub/products/:id` → sets `deletedAt` (soft delete), returns `{ id }`.
  - Every mutation: `@RequireLoadedOrg()` and `assertCanEdit` (403) first; DTO validation by the global `ValidationPipe` (its standard 400 body); then `withOrgWriteLock`.
- **Inside the lock** (with `tx`): load the snapshot; for `:id` routes load the product by `{ id, organizationId, deletedAt: null }` → 404 "Product not found" when missing (another Organization's id included); create: count non-deleted products ≥ 50 → 400 "You can have at most 50 products."; create/edit: a non-deleted product of the Organization with the same name ignoring case (Prisma `mode: 'insensitive'`, excluding itself on edit) → 400 via the existing `refuse` shape `{ message: '1 thing needs fixing before you can save', errors: [{ path: 'name', message: 'A product with this name already exists.' }] }`; then build the next snapshot in memory (add / replace / remove the product in `products`, re-sorted `createdAt, id`) and call `assertWithinCap`; then write through `tx` with a minimal `select`. Every write sets `updatedById` (Prisma bumps `updatedAt`). Mutation responses are read after the lock.
- **Snapshot / renderer:** `BrandSnapshot` gains `products: { id, name, description, valuePropositionMd, createdAt }[]` — Active, non-deleted, ordered `createdAt, id`, loaded only by `loadSnapshot`. `render` adds `## Products` after Visual Identity when at least one exists; per product the blocks `### {name}` (any line break replaced by a space), the description when non-empty (a leading `#` escaped as `\#`, then passed through the same lexer-based `demote` so an open fence or HTML block is closed), and the Value Proposition demoted by three levels (capped at `######`). `demote` gains a `levels` argument (Brand Voice and Positioning keep 2).
- **Export payload:** `included.products: { count } | null` (count of Active products; `null` when 0). The Context Export screen's empty check counts it, and its Included card's Products row shows "1 product" / "{{count}} products" or an "Add one" action that opens the `products` tab, replacing "Not available yet" (en + pt strings).
- Repository methods take `organizationId` first and scope every `where` by it plus `deletedAt: null`. No raw Prisma rows in responses. Logs, if any, carry Organization id, action and sizes only.

**Never:** No asset routes, `BrandFile.productId`, file deletion or `Assets:` lines (Story 4.2). No Products screen (Story 4.3). No DB unique on the name. No `@CheckPolicies`. No change to `acceptSvg`, the Visual Identity routes or Brand Voice/Positioning output. No Organization id from body, query or path.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Create | `{ name: '  Postiz Cloud ', description: 'Hosted.', valueProposition: '## Pains it solves\n\n- Posting by hand.' }` | 200, name `Postiz Cloud`, `active: true`; export `## Products\n\n### Postiz Cloud\n\nHosted.\n\n##### Pains it solves\n\n- Posting by hand.` | No error expected |
| Inactive create | `active: false` | Stored, absent from export, not counted by the cap | No error expected |
| Validation | name `''`; description with `\n`; VP `## Pains\n-` | 400 with "Name is required.", the one-paragraph message, "Write at least one pain this product solves." | ValidationPipe 400 |
| Duplicate | second "postiz cloud" while "Postiz Cloud" exists; same after it is deleted | 400 `errors[0].path = 'name'`; after delete → 200 | Structured 400 |
| 51st | 50 non-deleted products exist | 400 "You can have at most 50 products." | HttpException 400 |
| PUT with `active` | active product, PUT body with `active: false` | Fields change, `active` stays `true` | No error expected |
| Toggle | PATCH `active: false` then `true` | Export loses then regains the product, in `createdAt, id` order | No error expected |
| Cap | Export near 60,000; create Active / toggle on / edit active to grow | 400 cap message, nothing stored; same change on an inactive product succeeds | HttpException 400 |
| Delete | DELETE | `deletedAt` set; gone from GET, export | No error expected |
| Injection | names `# Hack`, `a: b`, description `# x` | `### # Hack`, `### a: b`, `\# x`; no `#`/`##` line from user text | No error expected |
| Isolation | A calls PUT/PATCH/DELETE with B's id; A lists | 404, B unchanged; A's list and export never show B's products | 404 |
| Non-editor / stale | USER member; missing `x-loaded-org` | 403; 409 | Existing guards |

</intent-contract>

## Code Map

- `libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- `BrandDna` (~747) shows the attribution relation pattern; `BrandFile` (~772); `Organization` back-relations at ~49, `User` at ~124. Add `Product` after `BrandFile`.
- `libraries/nestjs-libraries/src/dtos/brand-hub/visual.identity.dto.ts` -- constants exported from a DTO for the UI (pattern for `MAX_PRODUCTS`, `hasPain`). `libraries/nestjs-libraries/src/dtos/videos/video.dto.ts` -- `@ValidatorConstraint` + `@Validate` pattern.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.snapshot.ts` -- `BrandSnapshot`; add `BrandSnapshotProduct` and `products`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- constructor injects `PrismaRepository<'…'>` per model (add `'product'`); `loadSnapshot` (add the Active products query); `saverSelect` for attribution; `renameElement`'s `updateMany` with `organizationId` scope is the write pattern.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `assertCanEdit`, `displayName`, `assertWithinCap`, `refuse` (structured 400), `saveBrandVoice` (lock + snapshot + cap pattern).
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts` -- `demote` (make depth configurable), `render` (add `## Products`), `getExportPayload` (`included.products`).
- `apps/backend/src/api/routes/brand-hub.controller.ts` -- add the five routes; `@RequireLoadedOrg()` from `apps/backend/src/services/auth/loaded.org.guard.ts`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/test/two-orgs.fixture.ts` -- `buildBrandHub` constructs the repository (add the product repository); `cleanup` must delete `product` rows before organizations and users.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.spec.ts` (~36 snapshot literal, ~131 manual repository) and `brand.context.service.spec.ts` (~36 snapshot literal) -- add `products: []` / the product repository.
- `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts` (~64 `included` type), `brand.context.export.tsx` (`BrandExportLinkTab`, `empty`, Products `IncludedRow` ~329), `brand.context.export.spec.tsx` (fixtures, "Not available yet" assertion ~128).
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- `brand_export_*` keys (~1021–1133).

## Tasks & Acceptance

**Execution:**
- `libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- add `Product` and the two back-relations; run `prisma db push` and `prisma generate` -- data model (AD-2, AD-5).
- `libraries/nestjs-libraries/src/dtos/brand-hub/product.dto.ts` -- `ProductDto`, `CreateProductDto`, `ProductActiveDto`, `hasPain`, `MAX_PRODUCTS` -- one validation source for API and resolver.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.snapshot.ts` -- `products` in the snapshot -- AD-3.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- inject `PrismaRepository<'product'>`; `loadSnapshot` products; `getProducts`, `getProduct`, `findProduct(tx)`, `countProducts(tx)`, `findProductByName(tx, name, exceptId?)`, `createProduct(tx)`, `updateProduct(tx)`, `setProductActive(tx)`, `softDeleteProduct(tx)` -- all `organizationId`-first, `deletedAt: null`, minimal selects.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `getProducts`, `createProduct`, `updateProduct`, `setProductActive`, `deleteProduct` with the lock / 404 / limit / name / cap flow -- FR-13, FR-14, FR-28.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts` -- `demote(markdown, levels)`, `## Products` rendering, `included.products` -- FR-16, FR-21.
- `apps/backend/src/api/routes/brand-hub.controller.ts` -- five routes -- thin controller.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/test/two-orgs.fixture.ts`, `brand-hub.service.spec.ts`, `brand.context.service.spec.ts` -- wire the new repository and snapshot field; cleanup products.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.products.spec.ts` -- new Vitest spec covering every I/O matrix row against the two-Organization fixture, plus DTO tests (validate the DTOs with `plainToInstance` + `validate`) and `hasPain` cases, and pure `render` cases (ordering, demotion to `######`, description escaping, open fence in a description closed).
- `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts`, `brand.context.export.tsx`, `brand.context.export.spec.tsx`, en/pt `translation.json` -- `included.products` type, empty check, Products row -- keep the export screen truthful.

**Acceptance Criteria:**
- Given the schema, when `prisma db push` runs, then `Product` exists with the fields, relations and indexes above and existing tables are unchanged.
- Given Organizations A and B, when the tests run, then every Product route proves A cannot read, change, toggle or delete B's Products, and A's export never includes B's Products.
- Given an Organization with Active Products, when `GET /brand-hub/export` or the public export runs, then `## Products` follows `## Visual Identity` and matches the addendum layout (minus `Assets:` lines).

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 25 findings — high 0, medium 2, low 14, false 9, maybe-false 0
- findings:
  - `[medium]` `[patch]` (edge) `findProductByName` uses Prisma insensitive `equals` (ILIKE on Postgres), so `_`/`%` act as wildcards and "A_C" is refused as a duplicate of "ABC" — replaced by reading the non-deleted names (at most 50) and comparing `toLowerCase()` in the service; test added.
  - `[low]` `[patch]` (edge) a name ending in ` #` (or just `#`) loses that text in `### {name}` because CommonMark reads it as the closing sequence — trailing run escaped in `productBlocks`; render tests added.
  - `[low]` `[reject]` (edge) a list-item description followed by an indented Value Proposition nests the VP — needs a typed leading indent on the VP plus a list description; rare, and the fix adds separator logic.
  - `[low]` `[reject]` (edge) a VP made only of an HTML comment or link definition with words passes `hasPain` — recorded design decision; rare and harmless.
  - `[low]` `[reject]` (edge) a concurrent delete between commit and the response read answers 404 for a successful write — needs a delete racing within milliseconds; the write itself stands.
  - `[low]` `[patch]` (edge) "Add one" on the Context Export Products row opens the `products` tab, which is still the placeholder until 4.3 — action removed, count kept.
  - `[low]` `[patch]` (blind) same root cause as the previous row ("Add one" leads nowhere).
  - `[false]` `[reject]` (blind) two error shapes for Product writes — frozen design decision in this spec (DTO errors use the global pipe; only database checks use `errors[]`), mirroring 3.2's split.
  - `[false]` `[reject]` (blind) cap check on delete/toggle-off is wasted work — rendering a ≤60k export twice inside the lock is sub-millisecond; keeping one generic flow is the AD-3 rule.
  - `[low]` `[reject]` (blind) toggling to the current state rewrites `updatedAt/ById` — the UI only sends real changes; adding a branch for a no-op call is not worth it.
  - `[false]` `[reject]` (blind) PUT without `description` clears it — PUT is a full replacement and the spec makes description optional with `''` as its empty value; documented behavior.
  - `[low]` `[patch]` (blind) unescaped name in `### {name}` — trailing `#` part grouped with the edge finding above; inline Markdown in names is copied as is by FR-21 ("Product names are single-line and are copied as is").
  - `[false]` `[reject]` (blind) description block-start characters (`---`, `- x`, `> x`) — FR-21 asks only for the leading `#` escape; none of these can produce a `#`/`##` line, and open blocks are closed by `demote`.
  - `[low]` `[reject]` (blind) the product field list is repeated in three selects — each select serves a different caller (snapshot, lock read, response); no named divergence.
  - `[false]` `[reject]` (blind) `@@index([deletedAt])` instead of a compound index — mandated by story-notes 1 and AD-5; `organizationId` index already narrows to ≤50 rows.
  - `[low]` `[patch]` (blind) no comment saying Product writes must go through the lock — comment added to `assertUniqueName`.
  - `[low]` `[patch]` (blind) no test for PUT/PATCH on a soft-deleted product — tests added.
  - `[false]` `[reject]` (blind) no test that the duplicate check matches an inactive product — the 51st-product test and the duplicate check query do not filter on `active`; behavior is shared with the tested path.
  - `[false]` `[reject]` (blind) no test for a toggle to the same state — rejected with the toggle finding above.
  - `[false]` `[reject]` (blind) no test that GET lists no product of B — covered by "keeps the products of B away from A", which asserts A's list.
  - `[low]` `[reject]` (blind) no Portuguese plural test — the frontend spec runs the en strings; pt is a translation entry.
  - `[low]` `[reject]` (blind) hard-coded `_one`/many plurals — matches the existing `brand_export_value_one` pattern on the same card.
  - `[low]` `[patch]` (blind) test name mentions "a former member" but asserts `null` — renamed.
  - `[medium]` `[patch]` (verification-gap) no concurrent Product write test, so losing the lock would not be caught — concurrent duplicate-name and 49+2 count tests added. Other finding (ILIKE wildcards) grouped with the first row.
  - `[false]` `[reject]` (intent-alignment) descriptive report: the diff implements Story 4.1 through this spec; tests exercise the controller, guard metadata, `ValidationPipe` and service in-process rather than over HTTP — the end-to-end curl check after the build covers the HTTP surface.

### 2026-12-02 — Code review pass (code-review skill, after the patches)
- verdicts: 6 findings — high 0, medium 0, low 4, false 2, maybe-false 0
- findings:
  - `[low]` `[defer]` description starting with another block marker (list, quote, fence, HTML) exports as that block; indented VP can nest under a list description — FR-21 asks only for the `#` escape; deferred-work entry added.
  - `[low]` `[defer]` `hasPain` accepts an HTML comment, link definition or heading-only blockquote — recorded design decision; deferred to 4.3's shared resolver.
  - `[low]` `[reject]` success answered with 404 when a delete lands between commit and the response read — same as the earlier rejected edge finding.
  - `[low]` `[defer]` `toLowerCase()` does not fully case-fold (ß/SS, Turkish I) — needs a folding decision; deferred-work entry added.
  - `[false]` `[reject]` a toggle to the current state still writes — rejected in the first pass; the UI sends real changes.
  - `[false]` `[reject]` Products reaching the public export needs sign-off — the human-approved PRD (FR-21) and spine (AD-3) put Active Products in the export; the outdated Swagger text ("and, later, products") was corrected in `public.context.controller.ts`.
- pattern check (CLAUDE.md): two mismatches kept because the spine mandates them — `@@unique([id, organizationId])` on Product (AD-2/AD-5) and `PATCH /brand-hub/products/:id/active` (route list of the spine, story-notes 26).

## Design Notes

Frozen decisions (unattended run, conservative choices):
- **Description is optional** (stored `''`, the column defaults to `''`). The PRD names no error for an empty description; an empty one produces no line in the export.
- **Field name `valueProposition`** in requests and responses (column `valuePropositionMd`), so 4.3 form paths match error paths.
- **DTO refusals use the global `ValidationPipe` body** (`message: string[]`), like every other JSON route; only checks that need the database (duplicate name) use the `{ message, errors: [{ path, message }] }` shape. The 4.3 screen validates the same DTOs client-side first.
- **Duplicate name is 400**, like the duplicate element name in 3.2, not 409 (409 is reserved for the stale-page guard).
- **`hasPain` counts letters or digits**, so a lone `-`, `- [ ]` or `---` is not a pain; an HTML comment with words counts (edge case, harmless).
- **`GET /brand-hub/products` returns a bare array**, without `@RequireLoadedOrg()`, like `GET /brand-hub`.
- **Delete sets `updatedById` too**, so the last writer is known.

Product block (golden):
```
## Products

### Postiz Cloud

The hosted version of Postiz.

##### Pains it solves

- Posting by hand to every network, every day.
```

## Verification

**Commands:**
- `./node_modules/.bin/prisma db push --schema libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- expected: schema in sync.
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all specs pass (previously 12 files, 290 tests).
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: no errors beyond the baseline at HEAD.

## Auto Run Result

Status: done

**Summary:** Story 4.1 adds the `Product` model and `GET/POST /brand-hub/products`, `PUT/DELETE /brand-hub/products/:id` and `PATCH /brand-hub/products/:id/active`. Writes go through `assertCanEdit`, then `withOrgWriteLock` (404, 50-product limit, case-insensitive name check, cap through `render`), and PUT never writes `active`. The Context Export renders `## Products` after Visual Identity (Active only, `createdAt, id` order, VP demoted three levels, leading `#` escaped, trailing `#` run of names escaped), and `included.products` drives the Context Export card.

**Files changed:**
- `libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- `Product` model and back-relations.
- `libraries/nestjs-libraries/src/dtos/brand-hub/product.dto.ts` -- DTOs, `hasPain`, `MAX_PRODUCTS` (new).
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.snapshot.ts` -- `products` in the snapshot.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- product reads and writes, `getProductNames`, snapshot query.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- the five product operations.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts` -- `demote(levels)`, `## Products`, `included.products`.
- `apps/backend/src/api/routes/brand-hub.controller.ts` -- five routes.
- `apps/backend/src/public-api/routes/v1/public.context.controller.ts` -- Swagger description now lists Visual Identity and Active Products.
- `apps/frontend/src/components/brand-hub/brand.context.export.tsx`, `brand-hub.hooks.ts` -- Products row shows the Active count; "Not available yet" removed.
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- product count strings.
- Tests: `brand.products.spec.ts` (new), `two-orgs.fixture.ts`, `brand-hub.service.spec.ts`, `brand.context.service.spec.ts`, `brand.context.export.spec.tsx`.

**Review:** first pass 25 findings (2 medium and 6 low patched: ILIKE wildcard in the name check, missing concurrency tests, trailing `#` in names, "Add one" to a placeholder tab, lock comment, soft-deleted 404 tests, test rename); 17 rejected with reasons in the triage log. Code-review pass 6 findings: 3 deferred (low), 3 rejected, Swagger text fixed. Patched counts by verdict: high 0, medium 2, low 6. Follow-up review recommended: true by the first-pass rule (two medium entries patched) -- the specific unverified risk is the duplicate-name check now reading all names in code; it is covered by the new wildcard and concurrency tests, and the code-review pass after the patches found no defect there.

**Note on the intent contract:** the contract still names Prisma `mode: 'insensitive'` for the name check. Review replaced it with a lowercase comparison in code, because Prisma compiles it to ILIKE on Postgres where `_`/`%` are wildcards. The behavior the contract asks for (case-insensitive, deleted names reusable, inside the lock) is unchanged.

**Verification:**
- `prisma db push` -- in sync.
- Vitest -- 13 files, 336 tests, all passing (was 12 files, 290).
- Backend `tsc` -- 7 errors, the same as HEAD; none new. ESLint not run (its config crashes before linting, known).
- E2E on a backend started on port 3100 with a throwaway user (deleted afterwards): 401 without auth; 409 without `x-loaded-org`; 201 create (trimmed name, active by default); 400 ValidationPipe messages ("Name is required.", the one-paragraph message, "Write at least one pain this product solves."); 400 duplicate name with `errors[0].path = name`; inactive create stored; PUT with `active:false` kept `active:true` and exported `\# Hosted.` and `#### Pains it solves`; PATCH off removed the product from the export; 400 for a non-boolean toggle; 404 for an unknown id and for deleting twice; cap refusals "The context export would have 60,042 characters. The limit is 60,000." on create and on toggling an inactive product on, while an inactive create over the cap succeeded.

**Residual risks:** export performance target not measured (deferred); description block markers and `hasPain` edge cases deferred; assets (`Assets:` lines, file deletion on delete) are Story 4.2.
