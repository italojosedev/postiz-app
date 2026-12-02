# Epic 5 Context: Delegated Brand Editors and clean-up

<!-- Generated from planning artifacts. Regenerate with compile-epic-context if planning docs change. -->

## Goal

By default only ADMIN and SUPERADMIN members are Brand Editors. This epic lets an ADMIN or SUPERADMIN grant Brand Editor rights to the whole USER Role or to named members of the Organization, and revoke them. Marketing teammates can then keep the Brand Hub current without admin rights. The epic also closes the data lifecycle: deleting an account purges its Organization's Brand Hub data and files, so no logo or product image stays reachable through the URLs that were handed to third-party tools and LLM logs. It builds on the Epic 2 base (`assertCanEdit`, `GET /brand-hub/permissions`, write lock, Brand Hub route and menu, two-Organization Vitest fixture), and the purge also covers the Epic 3 and Epic 4 data (`BrandFile`, `Product`).

## Stories

- Story 5.1: Grant and revoke Brand Editor rights
- Story 5.2: Remove Brand Hub data when an account is deleted

## Requirements & Constraints

- **Default editors:** with no grant, ADMIN and SUPERADMIN are editors and USER is not. A USER gets 403 on every Brand Hub write, nothing changes, and every screen is read-only for them.
- **Grants:**
  - A grant targets either the USER Role as a whole or one named member, never both.
  - Grants apply only in the Organization where they were made. A grant in A never makes anyone an editor in B.
  - The rule only adds: ADMIN and SUPERADMIN cannot be removed from the editors.
  - Only ADMIN and SUPERADMIN can change the rule. A granted Brand Editor who calls `PUT /brand-hub/editors` gets 403.
  - After a revoke, the member's next write returns 403.
- **Membership checks:**
  - A grant `userId` that is not an active member of this Organization returns 404 and changes nothing, so members cannot be enumerated.
  - A disabled member is never an editor, even with a grant.
  - A grant survives a role change from USER to ADMIN and back to USER.
- **Removal:** when a member is removed by any path, their grants in that Organization are deleted. This includes the two direct `_organizationRepository.deleteTeamMember` calls in `UsersService.deleteAccount`, not only the team-settings route. A user who leaves and is invited back is not an editor.
- **Account deletion purge:**
  - `UsersService.deleteAccount` calls `BrandHubService.purgeOrganization(orgId)` before `deleteOrganization`.
  - The purge hard-deletes the Organization's `BrandFile` rows and calls `removeFile` for every raster. It also deletes the `BrandDna`, `Product` and `BrandEditorGrant` rows.
  - The PR states this scope explicitly.
  - The call is wrapped so any failure is logged and account deletion still completes. It must never block or throw out of `deleteAccount`.
- **URL revocation:** once the Organization is deleted, its SVG URLs return 404 even if the purge failed, because the serving route checks `organization.deletedAt`. Raster URLs may stay cached at the CDN edge for the provider's TTL; that is the documented lag.
- **Tests:** two-Organization tests cover the editors routes and grant `userId`s, alongside the existing Brand Hub routes.
- **No breakage:** schema changes are additive and applied with `prisma db push`. Logs record the Organization id, the action and sizes only, never content.

## Technical Decisions

- **`BrandEditorGrant` model:**
  - Fields: `organizationId` and exactly one of `role` or `userId`, unique per combination.
  - Ids are `String @id @default(uuid())`, there is no `@@map`, and `Organization` and `User` gain back-relations only.
- **One permission decision:** `BrandHubService.assertCanEdit(organizationId, userId)` is the only editor check and throws 403.
  - Edit is allowed when the user has an active (not `disabled`) `UserOrganization` and at least one of: an ADMIN or SUPERADMIN role, a grant for their role, or a grant for their user id. A grant without an active membership counts for nothing.
  - Never read the role from `req.org.users[0]`, and do not use `@CheckPolicies` for Brand Editor logic. Do not weaken `Sections.ADMIN`.
  - `GET /brand-hub/permissions` returns `{ canEdit, canManageEditors }`, and only ADMIN and SUPERADMIN get `canManageEditors`.
- **Routes:** `GET` and `PUT /brand-hub/editors`, using `EditorGrantDto`.
  - `EditorGrantDto` accepts `role` only as `USER`. The service enforces role XOR userId.
  - The mutation uses `@RequireLoadedOrg()` and checks `canManageEditors`, not just `assertCanEdit`.
  - Errors are `HttpException`: 403 for a non-manager, 404 for a `userId` outside the Organization. A refusal covering several fields uses `{ message, errors: [{ path, message }] }`.
  - Never return raw Prisma rows; writes use a minimal `select`.
- **Layers:** DTO → `brand-hub.controller` → `BrandHubService` → `BrandHubRepository`. Every repository method takes `organizationId` first and scopes every where, create and connect by it.
- **Grant clean-up on removal:** member removal deletes grants in the same service path. Hook every removal path, including the direct repository calls inside `deleteAccount`.
- **Purge:** `purgeOrganization` lives in `BrandHubService`. It deletes rows in the DB, then removes the raster storage objects through `IUploadProvider.removeFile`; a storage failure is only logged. Brand Hub files never go through `MediaService` or the `Media` table. Treat this path like webhook code: no new `throw`, and wrap every call that can fail.
- **SVG serving:** `findFileByToken` already filters `organization.deletedAt: null`. That is what makes deleted-Organization SVGs 404 without relying on the purge.

## UX & Interaction Patterns

- **Brand Editors section:** an entry in the Brand Hub secondary menu, visible only when `canManageEditors` is true. Members without it never see the section.
  - It lists the current Brand Editors, with ADMIN and SUPERADMIN shown as permanent and not removable.
  - It offers to add or remove the USER Role, or a specific member.
  - Doop has no frame for this section. Follow the existing Brand Hub screens and settings/team components.
- **Frontend conventions:** the section goes in `apps/frontend/src/components/brand-hub/`.
  - SWR via `useFetch`, with one named hook per call. Writes revalidate the permissions and editors keys.
  - Strings go through `useT` in en and pt. Use Tailwind tokens, no `--color-custom*` and no npm UI components.
  - A 409 stale page is handled by the shared `useFetch` handler.

## Cross-Story Dependencies

- Epic 2 must be done first. It provides `assertCanEdit`, `GET /brand-hub/permissions`, `@RequireLoadedOrg()`, `withOrgWriteLock`, the Brand Hub route and menu, and the two-Organization test fixture. Story 5.1 extends `assertCanEdit` with the grant lookup.
- Story 5.2 also needs Epic 3 (`BrandFile`, `svgToken`, the `/public/brand-files` route) and Epic 4 (`Product`, product assets). It deletes `BrandEditorGrant` rows, so it comes after 5.1 or must tolerate the model being absent.
- Both stories touch `UsersService.deleteAccount`: 5.1 deletes grants on the direct `deleteTeamMember` calls, and 5.2 adds the `purgeOrganization` call before `deleteOrganization`.
- Epic 6 relies on this trust boundary: text from delegated editors reaches ADMIN Agent runs, which is why destructive Agent tools need approval.
