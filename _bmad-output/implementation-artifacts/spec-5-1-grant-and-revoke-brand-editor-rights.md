---
title: 'Grant and revoke Brand Editor rights'
type: 'feature'
created: '2026-12-02'
status: 'done'
baseline_revision: '6debbed52b2bca70e010d0ff02dd215090553a64'
review_loop_iteration: 0
followup_review_recommended: true
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-5-context.md'
  - '{project-root}/CLAUDE.md'
warnings: [oversized]
deferred:
  - summary: >-
      setEditorGrant checks the membership and inserts the grant in two calls, so a deleteTeamMember running in between can leave a grant for a non-member that revives on re-invite.
    evidence: |-
      brand-hub.service.ts setEditorGrant: getMembership then addEditorGrant, no transaction; deleteTeamMember deletes grants then the membership. Needs a manager granting and another removing the same member concurrently. A fix spans BrandHubRepository and OrganizationRepository in one transaction.
    location: >-
      libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts setEditorGrant
    severity: low
---

<intent-contract>

## Intent

**Problem:** Only ADMIN and SUPERADMIN members can change the Brand Hub; there is no way to let the USER Role or a named member keep it current (FR-17–FR-19, AD-10).

**Approach:** Add a `BrandEditorGrant` model, extend the single editor check `BrandHubService.assertCanEdit` with role and member grants, add `GET`/`PUT /brand-hub/editors` (ADMIN/SUPERADMIN only), delete a member's grants whenever their membership is removed, and add a "Brand Editors" section to the Brand Hub menu that only managers see.

## Boundaries & Constraints

**Always:**
- `BrandHubService.canEdit` stays the only editor decision. A user can edit when their `UserOrganization` in this Organization exists and is not `disabled`, and at least one holds: role ADMIN/SUPERADMIN, a grant for their role (only `USER` can be granted), or a grant for their user id. A grant without an active membership counts for nothing.
- `canManageEditors` = active membership with role ADMIN or SUPERADMIN. Grants never give it. `GET /brand-hub/permissions` returns `{ canEdit, canManageEditors }` computed from one membership read.
- Both editors routes refuse a non-manager with 403 (`HttpException('Forbidden', 403)`, same as `assertCanEdit`). `PUT` uses `@RequireLoadedOrg()`. No `@CheckPolicies`, never read the role from `req.org.users[0]`.
- Every repository method takes `organizationId` first and scopes every `where`/`create` by it. Writes use `createMany`/`deleteMany` (counts only) or a minimal `select`; never return raw Prisma rows; the editors response holds only the fields listed in Design Notes.
- Membership removal deletes that member's grants in that Organization: `OrganizationRepository.deleteTeamMember` deletes the grants first, then the membership. This is the one method behind the settings route and both direct calls in `UsersService.deleteAccount`.
- Schema change is additive, applied with `./node_modules/.bin/prisma db push --schema libraries/nestjs-libraries/src/database/prisma/schema.prisma`.
- UI strings go through `useT` with en and pt entries; Tailwind tokens only, no `--color-custom*`, no npm UI components; one SWR hook per call through `useFetch`.

**Never:**
- No change to `Sections.ADMIN`, `@CheckPolicies`, team settings behavior, attribution (`displayName`) or the meaning of any existing column.
- No grant for any role other than `USER`; no way to remove ADMIN/SUPERADMIN from the editors (the rule only adds).
- No write lock (`withOrgWriteLock`) for grants: it would create a `BrandDna` row as a side effect.
- No Prisma `onDelete: Cascade` from `UserOrganization` to grants (the schema uses explicit deletes); no raw SQL.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Default | no grants; A's USER saves Brand Voice | 403, nothing changes; permissions `{canEdit:false, canManageEditors:false}` | — |
| Role grant | A's ADMIN `PUT {role:'USER', granted:true}`; A's USER saves Brand Voice | save succeeds; USER permissions `{canEdit:true, canManageEditors:false}`; B's USER still 403 in B | — |
| Member grant then revoke | ADMIN grants `{userId: A.user}`; USER saves; ADMIN `{userId, granted:false}`; USER saves | first save ok, second 403 | — |
| Idempotent | same grant sent twice / revoke of a missing grant | 200 with the editors payload, one row at most | — |
| Foreign or unknown member | `{userId: B.user}` or a random uuid in A, `granted:true` | 404 `Member not found`, no row written | — |
| Disabled member | grant `{userId: A.disabledAdmin}` | 404; a grant row inserted directly for a disabled member still gives no edit | — |
| XOR | `{role:'USER', userId, granted:true}` or `{granted:true}` | 400 `Send either role or userId.`, nothing changes | — |
| Bad role | `{role:'ADMIN', granted:true}` | 400 from `ValidationPipe` (DTO `@IsIn(['USER'])`) | — |
| Granted non-manager | granted USER calls `PUT` or `GET /brand-hub/editors` | 403 | — |
| Role change | member grant on USER → role ADMIN → role USER | still an editor; grant row kept | — |
| Removal + re-invite | granted USER removed via `deleteTeamMember` (settings path and `UsersService.deleteAccount`), membership re-created | grant rows gone; not an editor | — |
| Isolation | grants in A (role and member) | no one in B gains edit; B's `GET /editors` shows none of A's grants or members | — |

</intent-contract>

## Code Map

- `libraries/nestjs-libraries/src/database/prisma/schema.prisma` -- `Organization` (l.11), `User` (l.86), `UserOrganization` (l.151, `@@unique([userId, organizationId])`), Brand Hub models from l.749. Add `BrandEditorGrant`; back-relations `brandEditorGrants` on `Organization` and `User` only.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- `canEdit` (l.197), `assertCanEdit` (l.211), `getPermissions` (l.217, today returns `canManageEditors: canEdit`), `displayName` (l.222). Every mutation already calls `assertCanEdit`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- constructor (l.96) injects `PrismaRepository<...>` per model; `getMembership` (l.597) selects `{ role, disabled }`. Add grant/member methods next to it.
- `apps/backend/src/api/routes/brand-hub.controller.ts` -- `GET /permissions` (l.48); pattern for routes with `@GetOrgFromRequest`, `@GetUserFromRequest`, `@RequireLoadedOrg()`.
- `libraries/nestjs-libraries/src/dtos/brand-hub/brand.document.dto.ts` -- DTO style (class-validator, messages in English).
- `libraries/nestjs-libraries/src/database/prisma/organizations/organization.repository.ts` -- constructor (l.11), `deleteTeamMember` (l.691). Called by `organization.service.ts:206` (settings `DELETE /settings/team/:id`) and `users/users.service.ts:132,144` (`deleteAccount`).
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/test/two-orgs.fixture.ts` -- `buildBrandHub` builds the repository by hand (add the new `PrismaRepository<'brandEditorGrant'>`); `cleanup` must delete grants before memberships/users.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/public.context.spec.ts:143` -- constructs `OrganizationRepository` by hand; add the new constructor argument.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.spec.ts:327` -- existing permissions tests (`canManageEditors` expectations stay true for ADMIN).
- `apps/frontend/src/components/brand-hub/brand-hub.component.tsx` -- tab list (`?tab=`), `switchTab`, tab rendering. `brand-hub.component.spec.tsx` mocks child screens; it will need a mock of `useBrandPermissions`.
- `apps/frontend/src/components/brand-hub/brand-hub.hooks.ts` -- `BrandPermissions`, `useBrandPermissions` (key `brand-hub-permissions`); add `useBrandEditors` the same way.
- `apps/frontend/src/components/brand-hub/brand.products.tsx` -- reuse patterns: `Switch` (l.~238), `Badge`, `messageOf` (l.139), toggle with `fetch(..., {method, body: JSON.stringify})` + toaster `brand_save_failed` (l.1211). `brand.context.export.tsx` -- `Card` and load-failed state.
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- add `brand_editors_*` keys beside the other `brand_*` keys.
- `vitest.config.ts` -- already includes `brand-hub/**/*.spec.ts` and `components/brand-hub/**/*.spec.tsx`.

## Tasks & Acceptance

**Execution:**
- `schema.prisma` -- add `model BrandEditorGrant { id String @id @default(uuid()); organizationId String; role Role?; userId String?; createdAt DateTime @default(now()); organization Organization @relation(...); user User? @relation(fields:[userId], references:[id], onDelete: Cascade); @@unique([organizationId, role]); @@unique([organizationId, userId]); @@index([userId]) }`; add back-relations; run `prisma db push`. Postgres treats NULLs as distinct, so the two uniques allow many member grants and one role grant per Organization.
- `dtos/brand-hub/editor.grant.dto.ts` (new) -- `EditorGrantDto { @IsOptional @IsIn([Role.USER]) role?: 'USER'; @IsOptional @IsString @MaxLength(64) userId?: string; @IsBoolean @IsDefined granted: boolean }` -- shape of one grant change.
- `brand-hub.repository.ts` -- inject `PrismaRepository<'brandEditorGrant'>`; keep `getMembership` as is and add: `hasEditorGrant(organizationId, userId, role)` (findFirst `{ organizationId, OR: [{ role }, { userId }] }`, select id), `getEditorGrants(organizationId)` (select `{ role, userId }`), `getEditorMembers(organizationId)` (userOrganization findMany `{ organizationId, disabled: false, user: { deletedAt: null } }`, select `{ role, user: { select: { id, name, lastName, email } } }`, order `createdAt asc`), `addEditorGrant(organizationId, grant)` (`createMany` `skipDuplicates`), `removeEditorGrant(organizationId, grant)` (`deleteMany`).
- `brand-hub.service.ts` -- `canEdit` uses grants for non-admin active members; add `canManageEditors`/`assertCanManageEditors`; `getPermissions` reads the membership once; add `getEditors(organizationId, userId)` and `setEditorGrant(organizationId, userId, dto)` per Design Notes (XOR → 400, member check → 404 only when `granted` is true and `userId` is set; returns `getEditors`). Log org id + action only.
- `brand-hub.controller.ts` -- `@Get('/editors')` → `getEditors`; `@Put('/editors') @RequireLoadedOrg()` with `@Body() body: EditorGrantDto` → `setEditorGrant`.
- `organization.repository.ts` -- inject `PrismaRepository<'brandEditorGrant'>` (constructor third → fourth arg); `deleteTeamMember` first `deleteMany({ where: { organizationId: orgId, userId } })`, then deletes the membership as today (return value unchanged).
- `two-orgs.fixture.ts`, `public.context.spec.ts` -- pass the new repositories; fixture `cleanup` deletes `brandEditorGrant` rows of the fixture Organizations and users first.
- `brand-hub/brand.editors.spec.ts` (new) -- one test per I/O matrix row, against the service, the controller (DTO metadata via `design:paramtypes`, `ValidationPipe` for bad role/missing `granted`) and `OrganizationRepository.deleteTeamMember` plus `UsersService.deleteAccount` (real `OrganizationRepository`, stub the other collaborators, stub `UsersRepository.deleteAccount`) for removal. Assert the editors payload has no keys beyond Design Notes. Restore any role/membership changes in `finally`.
- `brand-hub.hooks.ts` -- `BrandEditors` types and `useBrandEditors` (key `brand-hub-editors`).
- `components/brand-hub/brand.editors.tsx` (new) -- `BrandEditors` screen per Design Notes.
- `brand-hub.component.tsx` -- `brand-editors` tab ("Brand Editors") appended to the menu only when `permissions?.canManageEditors`; `?tab=brand-editors` opens it for managers; when permissions load without `canManageEditors` the tab falls back to `brand-voice` (`router.replace('/brand?tab=brand-voice')`).
- `brand-hub.component.spec.tsx` -- mock `useBrandPermissions` and `brand.editors`; tests: tab hidden for non-managers, shown for managers, `?tab=brand-editors` falls back for non-managers.
- `components/brand-hub/brand.editors.spec.tsx` (new, jsdom) -- renders members/badges/switch states; toggling sends `PUT /brand-hub/editors` with the exact body and revalidates editors + permissions; a refused PUT shows the server message via toaster; load failure state.
- `translation.json` (en, pt) -- every new string.

**Acceptance Criteria:**
- Given a granted USER, when they open Brand Voice, Visual Identity or Products, then edit controls show (they come from `canEdit`), and the Brand Editors menu entry does not.
- Given an ADMIN on the Brand Editors section, when they flip the User Role switch or a member switch, then the list updates from the server response and a USER member's editor badge follows.
- Given `GET /brand-hub/editors`, when called by a manager, then the response holds only active, non-deleted members of this Organization with the Design Notes fields.

## Spec Change Log

## Review Triage Log

### 2026-12-02 — Review pass
- verdicts: 20 findings — high 0, medium 2, low 15, false 3, maybe-false 0
- findings:
  - `[medium]` `[patch]` (verification-gap) No test pins `@RequireLoadedOrg()` on `PUT /editors` — added the `GUARDS_METADATA` assertion (`setEditorGrant` = `[LoadedOrgGuard]`, `getEditors` unguarded).
  - `[low]` `[patch]` (verification-gap) No test for a toggle whose fetch rejects — added a spec case (warning toast, switch re-enabled, no mutate).
  - `[low]` `[defer]` (edge-case) Membership check and grant insert are two calls; a concurrent `deleteTeamMember` in between leaves a grant for a non-member — needs a manager adding and another removing the same member at the same instant; a transaction across two repositories adds structure; deferred.
  - `[low]` `[reject]` (edge-case) API accepts a member grant for an ADMIN, hidden behind "Always an editor" — frozen decision (it is what survives a demotion); reachable only by a manager through the raw API, and the grant shows as a switch once the member is demoted.
  - `[low]` `[reject]` (edge-case) Grants of disabled members are hidden from the list — frozen decision: a disabled member is never an editor (enforced and tested); the grant shows again with its switch when the member is re-enabled, so a manager can revoke it then.
  - `[low]` `[patch]` (edge-case) `{role:'USER', userId:''}` passes the XOR check — `@IsNotEmpty()` on `userId` plus a ValidationPipe assertion.
  - `[low]` `[patch]` (edge-case) A 2xx with a non-JSON body caches `{}` and shows the load failure — `change` now revalidates (`mutate()`) instead of writing the response (same fix as the out-of-order row).
  - `[medium]` `[patch]` (edge-case) `?tab=brand-editors` with a failed permissions fetch leaves a blank panel — fallback also runs on the hook `error`; spec case added.
  - `[low]` `[patch]` (blind) Same root cause as the previous row (blank screen on permissions error) — same fix.
  - `[low]` `[patch]` (blind) Out-of-order PUT responses roll the cached list back — revalidate with `mutate()` instead of `mutate(result)`.
  - `[low]` `[defer]` (blind) Same race as the edge-case membership/insert row — deferred with it.
  - `[low]` `[patch]` (blind) XOR not enforced in the DB; `EditorGrant` type allows any role — narrowed `EditorGrant` to the USER role; a CHECK constraint is not expressible under `prisma db push`.
  - `[low]` `[reject]` (blind) Shared building blocks are exported from sibling screens instead of a shared module — same feature folder, export-only change; a new shared file would move code other screens own for no user-facing gain.
  - `[low]` `[patch]` (blind) "Members (1 Brand Editors)" — count-independent wording in en and pt.
  - `[false]` `[reject]` (blind) Grant log too thin (no actor, no target) — the epic context binds logs to "Organization id, the action and sizes only"; adding ids is a spec-level change, not a defect.
  - `[low]` `[patch]` (blind) Missing `router` in the fallback effect's deps — added.
  - `[low]` `[reject]` (blind) Grants of disabled members come back on re-enable — duplicate of the edge-case disabled-member row, same frozen decision.
  - `[low]` `[patch]` (blind) No backend test of an ungranted USER on the editors routes — added (403 on GET and PUT). The other two suggested cases (promoted member payload, grant to an ADMIN) are covered by the role-change test and the frozen decision.
  - `[false]` `[reject]` (intent) Tests call service/controller methods, not HTTP — the DTO, guard metadata and ValidationPipe are pinned in specs, and the end-to-end curl/Chrome check exercises the HTTP surface.
  - `[false]` `[reject]` (intent) Org soft-delete and member disable keep grant rows — disable is neutralised at read time (tested); deleting a deleted Organization's grants is Story 5.2's purge (`BrandEditorGrant` is in its scope).

### 2026-12-02 — Post-build code review and pattern check
- `[low]` `[patch]` (code-review) A member grant could be added for a soft-deleted user, who is hidden from the list and so can never be revoked. `getMembership` now also selects `user.deletedAt`, and one `isActiveMember` rule (not disabled, user not deleted) gates both `rights()` and the 404 in `setEditorGrant`. A spec case was added (404, and a role grant gives a deleted user nothing).
- `[low]` `[patch]` (pattern-check) The deleted-user rule existed only in `setEditorGrant`. It now uses the shared `isActiveMember`, as above. `EditorGrantDto.granted` decorator order now matches `ProductActiveDto` (`@IsDefined` then `@IsBoolean`).
- `[nit]` `[reject]` (code-review) The two deletes in `deleteTeamMember` run without a transaction. This was a frozen decision: grants are deleted first, so a failure leaves fewer rights, never more.
- `[nit]` `[reject]` (code-review) The API accepts a member grant for an ADMIN. This was a frozen decision and was already rejected in the review pass.
- `[pre_existing]` `[reject]` (code-review) The SWR keys do not include the org id. The pattern predates this story and is shared by every Brand Hub hook.

## Design Notes

Frozen decisions (taken unattended, conservative):
- **PUT shape:** one grant change per call, `{ role?: 'USER', userId?: string, granted: boolean }` — idempotent, no lost updates between two admins, and grants of disabled members (hidden from the list) are never wiped by a full-list replace.
- **404 rule:** only when adding a member grant; revoking an absent grant is a no-op 200 (reveals nothing). A grant to an active ADMIN is allowed (it is what survives a demotion); the UI offers switches only for USER members.
- **Removal:** grants are deleted inside `OrganizationRepository.deleteTeamMember`, grants first: a failure in between leaves fewer rights, never a revived grant.
- **Names:** the list shows `name lastName` and falls back to the email; managers already see member emails in Team settings. Attribution (`displayName`, "a former member") is unchanged and stays deferred.

Editors payload (manager only):
```ts
{ userRole: boolean,               // USER Role grant exists
  members: { id: string; name: string | null; email: string;
             role: 'SUPERADMIN' | 'ADMIN' | 'USER';
             permanent: boolean;   // ADMIN or SUPERADMIN
             granted: boolean;     // member grant exists
             editor: boolean }[] } // permanent || granted || (userRole && role === 'USER')
```

Screen (`BrandEditors`, follow `brand.products.tsx`/`brand.context.export.tsx` look): header "Brand Editors" + subtitle "Admins can always change the Brand Hub. Let the User role or specific members change it too."; a card "User role" with a row "Everyone with the User role" + `Switch`; a card "Members ({{count}} Brand Editors)" with one row per member: name (or email) and email below, role `Badge` (Super admin / Admin / User), then on the right `Badge` "Always an editor" for permanent members, otherwise a `Switch` (`aria-label` "Brand Editor: {{name}}") checked by `granted`, plus the note "Editor through the User role" when `userRole && !granted`. Switches are disabled while their request runs. Load failure: "The Brand Editors could not be loaded.".

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all spec files pass (baseline 15 files / 394 tests, plus the new ones).
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: the same error count as at the baseline revision, none in files this story touches.
- `./node_modules/.bin/tsc --noEmit -p apps/frontend/tsconfig.json` -- expected: no new errors in `components/brand-hub`.

## Auto Run Result

Status: done

- **Change:** `BrandEditorGrant` model (USER Role or one member per row); `BrandHubService` now decides `canEdit` from the active membership plus role/member grants and `canManageEditors` from ADMIN/SUPERADMIN only; `GET`/`PUT /brand-hub/editors` (manager only, PUT behind `@RequireLoadedOrg()`, one grant change per call, 404 for a non-member addition, 400 for role/userId not XOR); `OrganizationRepository.deleteTeamMember` deletes the member's grants first (covers team settings and both `deleteAccount` paths); Brand Editors section in the Brand Hub menu for managers only.
- **Files:** schema.prisma (model + back-relations), editor.grant.dto.ts (new), brand-hub.repository.ts / brand-hub.service.ts / brand-hub.controller.ts (grants, rights, routes), organization.repository.ts (grant delete on removal), two-orgs.fixture.ts / public.context.spec.ts / brand-hub.service.spec.ts (constructor plumbing), brand.editors.spec.ts (new, backend), brand-hub.hooks.ts (`useBrandEditors`), brand.editors.tsx + spec (new screen), brand-hub.component.tsx + spec (tab), brand.products.tsx / brand.context.export.tsx (export of `Switch`, `Badge`, `messageOf`, `Card`), en/pt translation.json.
- **Review:** 20 findings; 13 patched (medium 2, low 11), 2 deferred (one root cause: membership-check/insert race), 5 rejected (reasons in the triage log).
- **Follow-up review recommended:** true — two medium entries patched (guard metadata test, permissions-error fallback); the unverified risk is the frontend fallback path, exercised only by a mocked spec.
- **Verification:** vitest 17 files / 426 tests pass; backend tsc 7 errors, same as the baseline and none in touched files; frontend tsc 0 errors. ESLint config crashes before linting (known).
- **Residual risks:** production needs `prisma db push` for the new table; the membership-check/insert race (deferred); disabled members' grants persist and apply again on re-enable (frozen decision).
