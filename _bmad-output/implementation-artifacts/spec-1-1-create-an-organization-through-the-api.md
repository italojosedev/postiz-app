---
title: 'Story 1.1: Create an Organization through the API'
type: 'feature'
created: '2026-11-30'
status: 'done'
route: 'dispatch'
baseline_commit: '831c59d6f68d6895635ade8c09c6f122ede838f1'
review_loop_iteration: 0
context:
  - '{project-root}/CLAUDE.md'
  - '{project-root}/_bmad-output/implementation-artifacts/epic-1-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A logged-in User can only get a second Organization by registering a second account; there is no endpoint to create one.

**Approach:** Add `POST /user/organizations`, which creates an empty Organization with the caller as its only `SUPERADMIN` member and returns `{ id }`, rate limited to 5 creations per User per hour. No UI in this story.

## Boundaries & Constraints

**Always:**
- DTO → Controller → Service → Repository; server logic in `libraries/nestjs-libraries`; Prisma only.
- Name: trimmed, 3 to 128 characters (same rule as `company` at sign-up); duplicates allowed.
- One Prisma write creates the Organization and the Membership; API key generated exactly as at registration; `allowTrial: false`, `isTrailing: false`; no subscription.
- The write selects only `id`; the controller returns only `{ id }`.
- Any activated User may create, whatever their Role in the active Organization; `DISABLE_REGISTRATION` does not apply.
- Rate limit keyed by User id: 5 per hour, then 429 with nothing created; other Users unaffected.

**Never:**
- No Prisma schema change, no migration, no new model.
- Do not change the active Organization or the `showorg` cookie; do not touch `createOrgAndUser`, `GET /user/organizations`, `POST /user/change-org`, registration, invitations or the global throttler guard.
- No `@CheckPolicies` on the route; no copy of data from the active Organization.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Happy path | Activated User, `{ "name": "Brightside Bakery" }` | 201 `{ "id": "<uuid>" }`; Organization with encrypted `apiKey`, `allowTrial` false, `isTrailing` false, no Subscription; one `UserOrganization` (caller, `SUPERADMIN`, `disabled` false) | N/A |
| Padded name | `{ "name": "  Brightside Bakery  " }` | Stored as `Brightside Bakery` | N/A |
| Too short | `{ "name": " Br " }` | Nothing created | 400 with validation message |
| Too long / missing | 129 characters, or no `name` | Nothing created | 400 with validation message |
| Role USER | Caller's Role in active Organization is `USER` | 201; Role in active Organization unchanged | N/A |
| Registration closed | `DISABLE_REGISTRATION=true` | 201 for an existing User; `POST /auth/register` still refused for a new person | N/A |
| Rate limit | 6th request by the same User within an hour | Nothing created; another User still succeeds | 429 |
| No session | No `auth` cookie/header | Nothing created | Refused by `AuthMiddleware`, as any authenticated route |

</frozen-after-approval>

## Code Map

- `libraries/nestjs-libraries/src/dtos/settings/add.team.member.dto.ts` -- DTO style to copy (class-validator decorators).
- `libraries/nestjs-libraries/src/dtos/auth/create.org.user.dto.ts` -- `company` rule: `IsString`, `IsDefined`, `MinLength(3)`, `MaxLength(128)`.
- `libraries/nestjs-libraries/src/dtos/posts/get.posts.list.dto.ts` -- existing `@Transform` from `class-transformer`; global `ValidationPipe({ transform: true })` in `apps/backend/src/main.ts` applies it.
- `apps/backend/src/api/routes/users.controller.ts` -- `UsersController` (`/user`, already in `authenticatedController` of `api.module.ts`); add the route next to `GET /organizations`; `@GetUserFromRequest()` gives the caller. Imports from `@nestjs/common` need `UseGuards`.
- `apps/backend/src/api/routes/auth.controller.ts:303-304` -- pattern: `@UseGuards(ThrottlerRealIpGuard)` + `@Throttle({ default: { limit, ttl: 3600000 } })`.
- `libraries/nestjs-libraries/src/throttler/throttler.provider.ts` -- `ThrottlerBehindProxyGuard` (global, only public post/comment routes, tracker by org) and `ThrottlerRealIpGuard` (tracker by IP). Add the User-keyed guard here. Do not change the existing two.
- `apps/backend/src/app.module.ts:35-43` -- single unnamed throttler (`default`) with Redis storage; `@Throttle({ default: … })` overrides it per route.
- `libraries/nestjs-libraries/src/database/prisma/organizations/organization.service.ts` -- add `createOrganization(userId, name)` delegating to the repository, like `createOrgAndUser`.
- `libraries/nestjs-libraries/src/database/prisma/organizations/organization.repository.ts:473-514` -- `createOrgAndUser`: nested `organization.create` with `apiKey: AuthService.fixedEncryption(makeSecureId(20))`; imports `Role`, `AuthService`, `makeSecureId` already present.

## Tasks & Acceptance

**Execution:**
- [x] `libraries/nestjs-libraries/src/dtos/settings/create.organization.dto.ts` -- new `CreateOrganizationDto { name }` with `@Transform` trimming strings, `IsString`, `IsDefined`, `MinLength(3)`, `MaxLength(128)` -- shared later by the frontend resolver.
- [x] `libraries/nestjs-libraries/src/throttler/throttler.provider.ts` -- add `ThrottlerUserGuard extends ThrottlerGuard` whose `getTracker` returns `'user_' + req.user.id` -- per-User limit; existing guards key by org or IP.
- [x] `libraries/nestjs-libraries/src/database/prisma/organizations/organization.repository.ts` -- add `createOrganization(userId, name)`: `organization.create` with `name`, generated `apiKey`, `allowTrial: false`, `isTrailing: false`, `users: { create: { role: Role.SUPERADMIN, user: { connect: { id: userId } } } }`, `select: { id: true }`.
- [x] `libraries/nestjs-libraries/src/database/prisma/organizations/organization.service.ts` -- add `createOrganization(userId, name)` delegating to the repository.
- [x] `apps/backend/src/api/routes/users.controller.ts` -- add `@UseGuards(ThrottlerUserGuard)`, `@Throttle({ default: { limit: 5, ttl: 3600000 } })`, `@Post('/organizations')` taking `@GetUserFromRequest() user` and `@Body() body: CreateOrganizationDto`, returning `{ id }` from the service result.

**Acceptance Criteria:**
- Given a User who just created an Organization, when they call `GET /user/organizations`, then the new Organization is listed with Role `SUPERADMIN`, and the request's active Organization (`showorg`) is unchanged.
- Given the change, when the backend is type-checked, then it compiles with no new errors, and no file outside the Code Map is modified.

## Implementation Notes

- Files touched: the five in Tasks; nothing else. No schema change.
- Type-check: `tsc --noEmit -p apps/backend/tsconfig.json` reports 4 errors, all in untouched files (`wallet.provider.ts`, `media.repository.ts`, `emails/empty.provider.ts`, `short-linking/providers/empty.ts`); none in touched files.
- Lint: ESLint 8.57.0 crashes loading the root `eslint.config.mjs` ("Converting circular structure to JSON" in the react plugin config); repository setup issue, not run.
- The repository has no automated test suite (`git ls-files` finds no `*.spec.ts`/`*.test.ts`). The I/O matrix was verified with a throwaway harness kept outside the repo: a Nest app with the real `ThrottlerUserGuard`, `CreateOrganizationDto`, global `ValidationPipe({ transform: true })`, the real `UsersController.createOrg`, `OrganizationService` and `OrganizationRepository` over a fake Prisma client, plus checks of the real route's decorator metadata. 15/15 checks passed: 201 `{ id }` only; data shape (`allowTrial`/`isTrailing` false, `apiKey` set, no subscription, `SUPERADMIN` connect, `select { id }`); trim; 400 on short/long/missing with nothing created; 3 and 128 accepted; 6th call by one User 429 with nothing created, other User unaffected; no session refused.
- Matrix rows "Role USER" and "Registration closed" are covered by construction: the route has no `@CheckPolicies` (checked in metadata) and calls neither policies nor `canRegister`. "No session" used a stand-in middleware; in the app `UsersController` is in `authenticatedController`, so `AuthMiddleware` refuses first.
- Pattern check (CLAUDE.md): a consistency agent found the code matches its siblings; two style differences fixed (`@IsDefined()` before `@IsString()` as in sibling DTOs; IP fallback ends with `|| 'unknown'` as in `ThrottlerBehindProxyGuard`). Harness re-run: 15/15 pass.
- Walkthrough fix (human-requested): `createOrg` refuses with 400 "Organization cannot be created while impersonating" when the `impersonate` cookie or header is set, mirroring `delete-account`; reason: an Organization cannot be deleted, so staff must not leave one in a customer's account. Harness extended to 17 checks, all pass.
- Known behaviour: the guard runs before validation, so a 400 request still consumes one of the User's 5 hourly slots.

## Spec Change Log

## Review Triage Log

| # | Source | Finding | Verdict | Evidence | Route |
|---|--------|---------|---------|----------|-------|
| 1 | edge-case, blind | Super admin impersonating a customer creates an Organization owned by that customer and uses their quota | low | Real: `AuthMiddleware` sets `req.user` to the impersonated User. Impersonation exists so staff can act as the customer; `delete-account` refuses only because it is destructive. Rare, and the fix adds a guard | rejected; reopened in the human walkthrough and patched: the route now refuses with 400 while impersonating, as `delete-account` does |
| 2 | edge-case, blind | Requests rejected with 400 still consume one of the 5 hourly slots | low | Real: the guard runs before `ValidationPipe`. Story 1.2 validates in the browser with the same DTO, so a 400 needs a hand-made request; fixing means counting only successes | rejected |
| 3 | edge-case, blind | No total cap on Organizations per User | false | The frozen intent excludes it ("no cap on the total") | rejected |
| 4 | blind | Route comment says the limit prevents mass-creating tenants, which overstates 5 per hour with no cap | low | Real and misleading to the next reader; direct comment correction | patch |
| 5 | edge-case, blind | IP fallback in `ThrottlerUserGuard` can produce a shared `ip_undefined` bucket; IP parsing duplicated a third time | false | Unreachable on this route: `UsersController` is in `authenticatedController`, so `AuthMiddleware` sets `req.user` or refuses before the guard runs | rejected |
| 6 | edge-case, blind | Names of zero-width or control characters pass after trim | low | Real, same as the sign-up `company` rule today; needs a new `@Matches` rule | rejected |
| 7 | blind | Without a `showorg` cookie the active Organization falls to `organization[0]` of an unordered query, so the new Organization may become the default | maybe-false | Pre-existing in `getOrgsByUserId` (no `orderBy`) and `AuthMiddleware` for every multi-Organization User; Story 1.2 sets `showorg` right after creation. Settling it needs a check of row order after the original Organization's row is updated | defer |
| 8 | blind | Nothing records who created an Organization | false | `UserOrganization.createdAt` with Role `SUPERADMIN` records the creator and time; registration's tracking is marketing attribution, not an audit | rejected |
| 9 | verification-gap, blind | No automated test covers the repository write, the DTO rules or the per-User limit; the 15-check harness was not committed | medium | Pre-verified: the repository has no runnable Jest project (`getJestProjects()` finds none). Adding a test harness is a new project pattern | defer |

## Design Notes

The route guard runs after `AuthMiddleware`, so `req.user` is set; if it is ever absent, fall back to the IP tracker logic rather than throwing. Guard sketch:

```ts
@Injectable()
export class ThrottlerUserGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, any>): Promise<string> {
    if (req.user?.id) return 'user_' + req.user.id;
    const forwarded = String(req.headers?.['x-forwarded-for'] || '');
    return 'ip_' + (forwarded.split(',')[0].trim() || req.ip);
  }
}
```

## Verification

**Commands:**
- `pnpm exec tsc --noEmit -p apps/backend/tsconfig.json` -- expected: no errors in the touched files.
- `pnpm exec eslint <touched files>` -- expected: no new errors.

**Manual checks (if no CLI):**
- With the backend running and logged in: `POST /user/organizations` `{ "name": "Brightside Bakery" }` returns only `{ id }`; in the database the row has `allowTrial` false, `isTrailing` false, an `apiKey`, no Subscription; a 6th call within an hour returns 429.
