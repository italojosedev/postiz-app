---
title: 'Remove Brand Hub data when an account is deleted'
type: 'feature'
created: '2026-12-02'
status: 'done'
baseline_revision: 'bffd032c11e1dd7548ee7e3434f0d78d6274f611'
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-5-context.md'
  - '{project-root}/CLAUDE.md'
warnings: []
deferred:
  - summary: >-
      A failed purge is only logged and never retried, and Organizations soft-deleted before this change keep their Brand Hub rows and raster files.
    evidence: |-
      purgeOrganization catches a DB failure and returns (intent: log and continue); nothing sweeps Organizations with deletedAt set and remaining BrandFile rows. Their SVGs already serve 404 through findFileByToken's deletedAt filter, but raster publicUrls stay reachable at the provider. A one-off or periodic sweep needs a human decision on touching historical production rows.
    location: >-
      libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts purgeOrganization
    severity: medium
---

<intent-contract>

## Intent

**Problem:** When an owner deletes their account, `UsersService.deleteAccount` only soft-deletes the Organization; its Brand Hub rows (Brand DNA, Products, editor grants) and files (SVG content in `BrandFile`, rasters in the upload provider) stay behind, and raster URLs handed to third-party tools stay reachable (FR-22, AD-7, story-notes 34).

**Approach:** Add `BrandHubService.purgeOrganization(orgId)` backed by one repository transaction that hard-deletes the Organization's `BrandFile`, `Product`, `BrandEditorGrant` and `BrandDna` rows (files before Products, because `BrandFile.productId` is `onDelete: Restrict`) and returns the raster storage paths; after commit the service removes each raster through the upload provider. `deleteAccount` calls it right before `deleteOrganization`; the purge never throws.

## Boundaries & Constraints

**Always:**
- Scope: every `BrandFile` row of the Organization (Logo Slots, Graphic Elements, Product assets, SVG or raster), every `Product` row (Active, inactive and soft-deleted), every `BrandEditorGrant` row and the `BrandDna` row — all hard-deleted, scoped by `organizationId` only.
- The DB deletes run in one transaction through `withOrgWriteLock`, so a concurrent Brand Hub write of that Organization runs before or after the purge, never in between. Order inside it: collect raster paths, delete `BrandFile`, `Product`, `BrandEditorGrant`, then `BrandDna`.
- Storage removal happens after commit (AD-11); each `removeFile` failure is only logged, and the next path is still tried.
- `purgeOrganization` never throws: a DB failure is caught and logged (organization id, action, error message), nothing is removed from storage, and `deleteAccount` continues to `deleteOrganization` and `deleteAccount` as today.
- Logs carry the organization id, the action and counts only — never file names, content or paths.
- `UsersService` receives `BrandHubService` by DI (both live in `DatabaseModule`); its existing behavior and return value `{ deletedOrgs }` are unchanged.

**Never:**
- No purge for Organizations the user only leaves (non-owned, or with another SUPERADMIN): those keep their Brand Hub data.
- No `throw` added in the account-deletion path; no raw SQL; no `onDelete: Cascade` or schema change; no change to `findFileByToken` (it already filters `organization.deletedAt: null`).
- No `MediaService`/`Media` table involvement.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Full purge | A has BrandDna, Logo SVG, a Product with an SVG and a raster asset, a soft-deleted Product, role and member grants | `purgeOrganization(A)`: zero BrandFile/Product/BrandEditorGrant/BrandDna rows for A; `removeFile` called with the raster path | — |
| Isolation | same data in B | B's rows and B's raster untouched; `removeFile` never called with B's path | — |
| Empty org | Organization with no Brand Hub data | resolves, no rows left (no BrandDna created), `removeFile` not called | — |
| Storage failure | `removeFile` throws for the first of two rasters | resolves; both paths attempted; failure logged; rows still deleted | logged only |
| DB failure | repository purge rejects | resolves; `removeFile` not called; logged | logged only |
| Account deletion | owner of A calls `deleteAccount` | purge runs for A before `deleteOrganization(A)`; A's SVG token then serves nothing (`getSvgFile` null) | — |
| Account deletion, purge fails | repository purge rejects during `deleteAccount` | `deleteAccount` resolves with `{ deletedOrgs }`, `deleteOrganization` and `UsersRepository.deleteAccount` still called | logged only |
| Leaving member | a USER of A deletes their account | A's Brand Hub data untouched | — |
| Deleted org, purge failed | A soft-deleted but its BrandFile rows remain | `getSvgFile(token)` returns null (404 at the route) | — |

</intent-contract>

## Code Map

- `libraries/nestjs-libraries/src/database/prisma/users/users.service.ts` -- `deleteAccount` (l.124); `deleteOrganization(org.id)` at l.142 inside the owned-org branch. Constructor (l.14) gains `BrandHubService` as last argument.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `storage = UploadFactory.createStorage()` (l.205), `_logger` (l.206), `deleteProduct` (l.1092) is the golden example (lock → collect paths → delete rows → `removeRasters` after commit), `removeRasters(organizationId, productId, action, paths)` (l.1138) logs with `console.error` and swallows. `getSvgFile` (l.1468).
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- `withOrgWriteLock` (l.110, upserts BrandDna then bumps revision), `getProductRasterPaths` (l.438) pattern for collecting `storagePath`, `deleteProductFiles` (l.452), `findFileByToken` (l.352). Add `purgeOrganization(organizationId, tx)` near the file methods.
- `libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- `BrandDna` (unique `organizationId`), `BrandFile.product` `onDelete: Restrict`, `Product`, `BrandEditorGrant`. Read-only.
- `libraries/nestjs-libraries/src/database/prisma/database.module.ts` -- provides both `UsersService` and `BrandHubService`; no change needed.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.editors.spec.ts` (l.402, l.454) -- constructs `UsersService` by hand with 5 args; add the 6th (`ctx.service`).
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.product.assets.spec.ts` (l.110 `fakeStorage`, l.344 `(ctx.service as any).storage = storage`) -- how to fake the upload provider.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/test/two-orgs.fixture.ts` -- `createTwoOrgs`, `buildBrandHub`.

## Tasks & Acceptance

**Execution:**
- `brand-hub.repository.ts` -- add `purgeOrganization(organizationId, tx)`: find `storagePath` of the org's BrandFiles with a path, `deleteMany` BrandFile, Product, BrandEditorGrant, BrandDna by `organizationId`; return `{ paths, files, products, grants }` counts (paths as string array).
- `brand-hub.service.ts` -- add `purgeOrganization(organizationId)`: `withOrgWriteLock` + repository purge inside try/catch (log and return on failure); then `removeRasters`; log org id and counts. Let `removeRasters` take `productId: string | null` so the purge reuses it.
- `users.service.ts` -- inject `BrandHubService`; `await this._brandHubService.purgeOrganization(org.id)` right before `deleteOrganization(org.id)`.
- `brand.editors.spec.ts` -- pass `ctx.service` as the new `UsersService` argument.
- `brand-hub/brand.purge.spec.ts` (new) -- one test per I/O matrix row with the two-Organization fixture and a fake storage; `deleteAccount` tests use a real `OrganizationRepository` built as in `brand.editors.spec.ts` or stubs that record call order.

**Acceptance Criteria:**
- Given an owner deleting their account, when `deleteAccount` runs, then `purgeOrganization(orgId)` is called before `deleteOrganization(orgId)` for each owned Organization being deleted, and never for Organizations the user only leaves.
- Given a purge of A, when it finishes, then B's Brand Hub rows, files and rasters are unchanged (NFR-1).

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 17 findings — high 0, medium 2, low 7, false 7, maybe-false 1
- findings:
  - `[low]` `[reject]` (blind) Purge runs before `deleteOrganization`, so a later throw leaves a live Organization with its Brand Hub data gone — the intent's AC explicitly orders the purge before `deleteOrganization` (AD-7); a later throw in the existing soft-delete is not a path introduced here.
  - `[low]` `[reject]` (blind) A Brand Hub write queued on the org lock can commit after the purge and before the soft-delete, recreating rows — window is milliseconds during the owner's own deletion; any recreated SVG serves 404 via `deletedAt`, and a raster upload needs a Product (gone, 404, rollback removes the upload). Fix would add a deletedAt guard to every writer.
  - `[medium]` `[defer]` (blind) A failed purge is never retried, and Organizations soft-deleted before this change keep their Brand Hub data — the intent accepts log-and-continue; the backfill of already-deleted Organizations is pre-existing data and needs a one-off sweep decision. Recorded in deferred.
  - `[medium]` `[patch]` (blind) Raster removal is sequential inside the HTTP request (up to ~1000 rasters) — patched: removals run in bounded parallel batches of 10, every path still attempted.
  - `[low]` `[patch]` (blind) Org-level removal failures still say "product file", and the purge failure uses `console.error` instead of the Nest logger — patched the message to "could not remove a file" when no product; `console.error` is kept because `removeRasters` and the rest of the file use it.
  - `[low]` `[reject]` (blind) Repository `purgeOrganization` relies on running inside `withOrgWriteLock` and drops the BrandDna count — single caller, documented by the comment; cosmetic.
  - `[false]` `[reject]` (blind) Purge spec's `clear()` can disturb other suites sharing the fixture, and its spy leaks — each spec file builds its own random Organizations via `createTwoOrgs`; `vi.restoreAllMocks()` runs in `beforeEach` and `ctx` is per-file.
  - `[low]` `[reject]` (blind) Missing tests: several owned Organizations with one failing purge; DNA-only Organization; "creates nothing" naming — `purgeOrganization` never rejects so the loop cannot stop; the empty-org test asserts the final counts that matter.
  - `[false]` `[reject]` (blind) `storagePath as string` unchecked cast — the query filters `storagePath: { not: null }`; same pattern as `getProductRasterPaths`.
  - `[low]` `[reject]` (edge) Concurrent write between purge and soft-delete recreates BrandDna / orphan rows — same as the blind finding above; nothing becomes reachable.
  - `[false]` `[reject]` (edge) Purge transaction can exceed Prisma's 5 s interactive timeout for large Organizations — the purge is five bulk statements (one findMany, four deleteMany) bounded by 50 Products x 20 assets; no per-row work.
  - `[medium]` `[defer]` (edge) A failed purge leaves rows and raster URLs with no retry — same root cause as the deferred blind finding.
  - `[maybe-false]` `[reject]` (edge) A hanging `removeFile` stalls the deletion before `deleteOrganization` — R2 uses the AWS SDK client and local storage uses `fs`; settling it needs the provider timeouts. Batching (patched above) bounds the number of rounds; if true it would be low.
  - `[false]` `[reject]` (verification-gap) No verification gaps; brand-hub specs are not in CI — pre-existing for every Brand Hub spec, not caused here.
  - `[false]` `[reject]` (intent) AC2 is tested only through `getSvgFile`, not the HTTP 404 — `brand.files.spec.ts` "returns 404 once the Organization is deleted" already exercises the route.
  - `[low]` `[reject]` (intent) DI wiring of `BrandHubService` into `UsersService` not tested — both providers live in `DatabaseModule`; checked by starting the backend in the end-to-end step.
  - `[false]` `[reject]` (intent) "The PR states this scope" not visible in the diff — the scope is stated in this spec's Design Notes and the commit message; no PR is opened by this run.

## Design Notes

Purging through `withOrgWriteLock` serializes against in-flight Brand Hub writes (an asset upload waiting for the lock then sees its Product gone and gets 404, its raster removed by the existing rollback path). The lock's BrandDna upsert is harmless: the row is deleted last in the same transaction.

Frozen decisions:
- Hard-delete everything, including soft-deleted Products: the Organization is gone, and nothing should keep brand content (story-notes 34).
- The Organization row itself stays soft-deleted (existing behavior); SVG URLs 404 through `findFileByToken`'s `deletedAt` filter even when the purge failed. Raster URLs may stay cached at the CDN edge for the provider's TTL (documented FR-22 lag).
- Conservative wrapping: the purge catches inside the service, so `deleteAccount` has no new failure mode.

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all specs pass (previous 427 + new).
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: no errors beyond HEAD's baseline.

## Auto Run Result

Status: done

**Summary:** `UsersService.deleteAccount` now calls `BrandHubService.purgeOrganization(org.id)` right before `deleteOrganization` for every owned Organization it deletes. The purge, under `withOrgWriteLock`, hard-deletes the Organization's `BrandFile` (Logo Slots, Graphic Elements, Product assets), `Product` (Active, inactive and soft-deleted), `BrandEditorGrant` and `BrandDna` rows, files before Products, then removes the raster files from the upload provider after commit (`removeRasters` now removes in parallel batches of 10 for every caller). It never throws: DB and storage failures are logged with the organization id and action only. Organizations the user only leaves are not purged. SVG URLs of a deleted Organization 404 through the existing `deletedAt` filter even if the purge failed.

**Files changed:**
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- `purgeOrganization(organizationId, tx)`: collects raster paths, deletes the four models scoped by `organizationId`, returns paths and counts.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `purgeOrganization(organizationId)` (lock, catch-and-log, batched raster removal, count log); `removeRasters` accepts `productId: null`.
- `libraries/nestjs-libraries/src/database/prisma/users/users.service.ts` -- injects `BrandHubService`, calls the purge before `deleteOrganization`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.editors.spec.ts` -- new `UsersService` constructor argument.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.purge.spec.ts` -- 9 tests, one per I/O matrix row, two-Organization fixture.

**Review findings:** 17 findings; 2 patched (medium: sequential raster removal -> batches of 10; low: org-level log wording), 2 deferred as one entry (no retry/backfill for failed or historical purges), 13 rejected with reasons in the Review Triage Log.

**Follow-up review recommendation:** false (first pass patched 1 medium and 1 low; no high).

**Verification:** `./node_modules/.bin/vitest run --config vitest.config.ts` -- 18 files, 436 tests passed. `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- 7 errors, same as HEAD baseline, none in touched files.

**Residual risks:** raster URLs may stay cached at the CDN edge for the provider TTL (documented FR-22 lag); a Brand Hub write queued on the lock in the milliseconds between purge and soft-delete can leave unreachable rows; failed purges are not retried (deferred).

**Post-build checks:**
- `code-review` (medium): 4 findings. Purge-before-`deleteOrganization` (and the write window it opens) kept, because the AC and AD-7 require that order; recorded as a residual risk. Sequential removal is now batched. The `withOrgWriteLock` BrandDna upsert/delete is documented in Design Notes.
- Pattern check: moved the batching into `removeRasters` (no per-path wrapper), added a named `PurgedOrganization` type next to `SavedAssets`, and moved/renamed the deleted-Organization SVG test.
- End-to-end (backend on port 3100, throwaway user): saved Brand Voice, created a Product, uploaded an SVG and a PNG asset (local storage), granted the USER Role. Before deletion: 1 DNA, 2 files, 1 product, 1 grant, SVG 200, PNG on disk. `POST /user/delete-account` returned 200. Afterwards: all four counts were 0, the Organization was soft-deleted, the SVG returned 404, the PNG file was gone, another Organization's BrandDna was untouched, and the log line read "Brand Hub purged (organization …): 2 files, 1 products, 1 grants, 1 rasters". The throwaway user and Organization were then deleted with Prisma.
- Final: vitest 18 files / 436 tests pass; backend tsc 7 errors (HEAD baseline).
