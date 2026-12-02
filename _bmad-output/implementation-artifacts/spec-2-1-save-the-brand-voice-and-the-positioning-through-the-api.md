---
title: 'Save the Brand Voice and the Positioning through the API'
type: 'feature'
created: '2026-12-01'
status: 'done'
baseline_commit: '6e1b462af47287d135462557a55adebd2f741fb5'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '{project-root}/CLAUDE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** An Organization has no place to store its brand rules. Every AI consumer starts from zero, and nothing scopes such rules to one tenant.

**Approach:**
- Add a `BrandDna` model (1:1 with Organization) with a repository, a service and a controller that save and read the Brand Voice and the Positioning as raw Markdown.
- Writes go through one per-Organization write lock. Edit rights are decided by one `assertCanEdit`.
- Ship a minimal Vitest harness with a two-Organization fixture that every later Brand Hub story reuses.

## Boundaries & Constraints

**Always:**
- Keep the DTO → Controller → Service → Repository layering, mirroring `signatures`. Only the repository touches Prisma.
- Every repository method takes `organizationId` first and filters by it.
- The Organization comes only from `@GetOrgFromRequest()`, and the user only from `@GetUserFromRequest()`.
- Store Markdown byte-identical. Saving one part never writes the other part's columns.
- `assertCanEdit(organizationId, userId)` is the only editor check. It requires an active (`disabled: false`) membership with role ADMIN or SUPERADMIN, and throws `HttpException('Forbidden', 403)` otherwise.
- `withOrgWriteLock(orgId, fn)` is the only transaction entry. It upserts `BrandDna` with `where: { organizationId }` and no nested writes, retries once on P2002, increments `revision`, then runs `fn(tx)`.
- Responses never return raw Prisma rows. Attribution exposes only the saver's display name (`name` + `lastName`, trimmed) or `null`.
- Schema changes are additive only; no data migration.

**Never:**
- No export rendering, size cap, `marked`, public endpoint, stale-page guard, Visual Identity columns or frontend in this story. Those belong to 2.2–2.6 and Epic 3.
- No `@CheckPolicies` for editor logic.
- No raw SQL.
- No `eslint-disable`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| First save | ADMIN, no `BrandDna`, `PUT /brand-hub/brand-voice {markdown}` | One row created; `brandVoiceMd`, `brandVoiceUpdatedAt`/`ById` set; positioning columns stay null | N/A |
| Concurrent first saves | Two PUTs for the same Organization at once | Exactly one `BrandDna` row | Upsert retries once on P2002 |
| Over limit | markdown of 20,001 characters | 400 "The document can have at most 20,000 characters."; stored text unchanged | DTO `MaxLength` |
| Non-editor | USER member, or ADMIN with `disabled: true` | 403; nothing changes | `assertCanEdit` |
| Read | any active member, `GET /brand-hub` | `{ brandVoice: { markdown, updatedAt, updatedBy }, positioning: {…} }`; `updatedBy` is a display name or `null` | Never an email |
| Permissions | any active member, `GET /brand-hub/permissions` | `{ canEdit, canManageEditors }`; both true only for active ADMIN/SUPERADMIN | N/A |
| Tenant isolation | User of Organization B, data in A | B reads only B's (empty) data; B's writes create or change only B's row | N/A |

**Decisions:**
- Repository tests run against `DATABASE_URL` (the dev database). They create their own fixture Organizations and delete them in `afterAll`, even when a test fails.
- The spec is kept whole (about 2,200 tokens) by the human's choice.

</frozen-after-approval>

## Code Map

- `libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- add `BrandDna`; back-relations on `Organization` (L11-54) and `User` (L83-131). `UserOrganization` (L144-158) has `@@unique([userId, organizationId])`, `role` and `disabled`.
- `libraries/nestjs-libraries/src/database/prisma/prisma.service.ts` -- `PrismaRepository<T>` (L25-31) and `PrismaTransaction` (L33-39). Pattern for an interactive `$transaction`: `users.repository.ts` L18/L54.
- `libraries/nestjs-libraries/src/database/prisma/signatures/signature.{repository,service}.ts` -- the layout to mirror.
- `libraries/nestjs-libraries/src/database/prisma/database.module.ts` -- register providers (Signature at L38-39, L89, L92). The module is `@Global`.
- `apps/backend/src/api/api.module.ts` -- add the controller to `authenticatedController` (L60+, Signature at L72).
- `apps/backend/src/api/routes/signature.controller.ts` -- controller style; `GetOrgFromRequest` comes from `@gitroom/nestjs-libraries/user/org.from.request`, `GetUserFromRequest` from `@gitroom/nestjs-libraries/user/user.from.request`.
- `libraries/nestjs-libraries/src/dtos/signature/signature.dto.ts` -- DTO style (class-validator).
- `tsconfig.base.json` L27-37 -- path aliases. `vite-tsconfig-paths` ^5.1.4 and `vitest` 4.1.12 are already installed.

## Tasks & Acceptance

**Execution:**
- [x] `libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- add `model BrandDna` with:
  - `id`, `organizationId @unique`, `brandVoiceMd String?`, `positioningMd String?`, `revision Int @default(0)`;
  - `brandVoiceUpdatedAt`/`brandVoiceUpdatedById`, `positioningUpdatedAt`/`positioningUpdatedById`, with the `ById` fields relating to User with `onDelete: SetNull`;
  - `createdAt`, `updatedAt`;
  - back-relations on Organization and User only.
- [x] `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- inject `PrismaRepository<'brandDna'>`, `PrismaRepository<'userOrganization'>` and `PrismaTransaction`. Provide:
  - `withOrgWriteLock`;
  - `getBrandDna(orgId)`, selecting the parts plus the saver's name and last name;
  - `saveBrandVoice(orgId, userId, md, tx)` and `savePositioning(…)`, each writing only its own columns;
  - `getMembership(orgId, userId)`.
- [x] `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- add `assertCanEdit`, `getPermissions`, `getBrandDna` (maps rows to the response shape) and `saveBrandVoice`/`savePositioning` (`assertCanEdit` first, then the write lock).
- [x] `libraries/nestjs-libraries/src/dtos/brand-hub/brand.document.dto.ts` -- `BrandDocumentDto { @IsString() @IsDefined() @MaxLength(20000) markdown }`.
- [x] `apps/backend/src/api/routes/brand-hub.controller.ts` -- add `@Controller('/brand-hub')` with `GET /`, `PUT /brand-voice`, `PUT /positioning` and `GET /permissions`.
- [x] `database.module.ts`, `api.module.ts` -- register the repository and service, and the controller.
- [x] `vitest.config.ts` (root) and `package.json` script `test:brand-hub` -- use `vite-tsconfig-paths`, with `include` set to `libraries/nestjs-libraries/src/database/prisma/brand-hub/**/*.spec.ts` and `libraries/helpers/src/utils/accept.svg.spec.ts`.
- [x] `libraries/nestjs-libraries/src/database/prisma/brand-hub/test/two-orgs.fixture.ts` -- create Organizations A and B with an ADMIN, a USER and a disabled ADMIN each, plus a cleanup that deletes them. Classes are built by hand with `new PrismaService()`, without Nest DI.
- [x] `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.spec.ts` -- cover every row of the I/O matrix, including the concurrent first save.

**Acceptance Criteria:**
- Given `prisma db push`, when it runs on an existing database, then it only adds the `BrandDna` table and relations, with no data change.
- Given the suite, when `pnpm test:brand-hub` runs, then every spec passes, and the existing `pnpm test` (Jest) setup is untouched.

## Implementation Notes

- Implemented by a subagent from this spec. `pnpm` is not on PATH here, so checks ran through `node_modules/.bin`. The repo's ESLint config fails to load ("Converting circular structure to JSON") before reading any file, so lint did not run. Jest cannot load (`@nx/jest` is missing), which predates this story.

## Spec Change Log

## Review Triage Log

| # | Layer | Finding | Verdict | Evidence | Route |
|---|---|---|---|---|---|
| 1 | verification-gap | Brand Hub specs never run in CI or `pnpm test` | medium | Pre-verified: `.github/workflows` runs only install and build; no test step exists anywhere in the repo | defer |
| 2 | verification-gap, blind | HTTP layer (controller binding, DTO via the global pipe) untested; the over-limit "unchanged" assertion is trivially true | medium | Pre-verified: the spec builds the service by hand and runs the pipe with an explicit metatype; nothing instantiates `BrandHubController` | patch |
| 3 | verification-gap, blind | `vitest.config.ts` includes the missing `accept.svg.spec.ts` | false | The spec requires this include for Story 3.1; Vitest ignores globs that match no file, so nothing breaks | reject |
| 4 | edge-case | P2028 when many writes queue on the lock past 5 s | low | Contention requires more than 5 s of serialized saves on one Organization; unlikely in everyday use | reject |
| 5 | edge-case, blind | The P2002 retry reruns the whole transaction, not just the upsert | low | Real, but the first attempt is rolled back, so the rerun is a clean retry; today's `fn` cannot raise P2002 | reject |
| 6 | edge-case | Membership revoked between `assertCanEdit` and the locked write | low | A milliseconds-long window, unlikely in everyday use; the fix moves the check into the transaction | reject |
| 7 | edge-case | The PUT response can show another concurrent save | low | Last-write-wins is the documented rule; the follow-up GET returns the current state, which is correct data | reject |
| 8 | edge-case, blind | Empty or whitespace-only markdown is stored as `""` | medium | `IsString`+`IsDefined` let `""` through; the epic defines empty as a null part column, and Story 2.2 omits empty sections by that rule | patch |
| 9 | edge-case, blind | `MaxLength` counts UTF-16 units, not characters | low | Real (`'😀'.length === 2`), but reaching 20,000 units only through emoji-heavy text is unlikely; the fix adds a custom validator | reject |
| 10 | edge-case, blind | Account deletion leaves `BrandDna` behind | medium | `users.service.ts` deletes `AgentSettings` but nothing touches `BrandDna`; Story 5.2 owns `purgeOrganization` | defer |
| 11 | blind | `revision` is never read | false | AD-11: the increment takes the row lock that serializes writes; it is not an optimistic-concurrency token | reject |
| 12 | blind | Bypasses `@CheckPolicies` | false | AD-10 and the frozen Constraints forbid `@CheckPolicies` for editor logic, because `req.org.users[0]` differs on the public API | reject |
| 13 | blind | `canManageEditors` always equals `canEdit` | false | The spine's contract fixes the field now; with no grants yet, both are true exactly for ADMIN/SUPERADMIN, which is correct | reject |
| 14 | blind | Tests may write to a non-local `DATABASE_URL` | low | Real risk, but the human chose `DATABASE_URL` in the frozen Decisions; the fix would renegotiate the spec | reject |
| 15 | blind | The fixture compiles into the library build | low | `tsconfig.lib.json` includes it, but the backend build only compiles imported files and nothing imports the fixture | reject |
| 16 | blind | Swagger lacks response types | false | `signature.controller.ts` and its neighbours declare only `@ApiTags`; this matches the codebase | reject |

## Design Notes

The lock keeps concurrent first saves to a single row and serializes later writes. Its shape (Epic 2.2 adds the cap check inside `fn`):

```ts
withOrgWriteLock(orgId, fn) =>
  this._tx.model.$transaction(async (tx) => {
    await upsertOnce(tx, orgId);            // retry once on P2002
    await tx.brandDna.update({ where: { organizationId: orgId }, data: { revision: { increment: 1 } } });
    return fn(tx);
  });
```

## Verification

**Commands:**
- `pnpm exec prisma db push --schema libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- expected: the schema applies with no data-loss warning.
- `pnpm test:brand-hub` -- expected: all specs pass.
- `pnpm exec tsc --noEmit -p apps/backend/tsconfig.json` -- expected: no errors in the touched files.
- `pnpm exec eslint <touched files>` -- expected: no new errors.

**Manual checks (if no CLI):**
- With the backend running, logged in as an ADMIN: `PUT /brand-hub/brand-voice` then `GET /brand-hub` returns the text with your name; as a USER the PUT returns 403.
