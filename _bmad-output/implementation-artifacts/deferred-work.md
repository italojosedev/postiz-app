- source_spec: `_bmad-output/implementation-artifacts/spec-1-1-create-an-organization-through-the-api.md`
  summary: Make the default active Organization deterministic when no `showorg` cookie is set (`getOrgsByUserId` has no `orderBy`; `AuthMiddleware` falls back to `organization[0]`).
  evidence: Unverified, would be medium. Pre-existing for every multi-Organization User and made more common by Epic 1. Settle by checking which row Postgres returns first after the original Organization's row is updated (e.g. `streakSince`), with no `showorg` cookie. A fix changes a shared method used by the auth middleware, listing and account deletion, so it needs its own story.
- source_spec: `_bmad-output/implementation-artifacts/spec-1-1-create-an-organization-through-the-api.md`
  summary: Add automated tests for `POST /user/organizations` (repository write shape, DTO trim and length, 5-per-hour limit per User).
  evidence: The repository has no runnable Jest project, so nothing guards these rules against regression; the story was verified with a throwaway harness. Until a test setup exists, cover them with numbered steps in the PR's `# QA` section.
- source_spec: `_bmad-output/implementation-artifacts/spec-1-2-create-an-organization-from-the-switcher.md`
  summary: Add automated tests for the create modal (DTO message and trim, create → change-org → onboarding redirect, refusal toast) and run its manual QA once Story 1.3 shows the switcher to single-Organization Users.
  evidence: No runnable test project exists for frontend or backend; the local account has one Organization, so the row could not be seen in the browser during Story 1.2.
- source_spec: `_bmad-output/implementation-artifacts/spec-1-3-create-a-second-organization-when-i-have-only-one.md`
  summary: Confirm the hover-only Organization switcher menu (and its "Create organization" row) is reachable on touch devices and at the `mobile:` breakpoint.
  evidence: Unverified, would be medium. The menu opens only through `group-hover:flex`, with no click toggle; mobile browsers usually emulate hover on tap. Settle by tapping the Organization icon on a real phone.
- source_spec: `_bmad-output/implementation-artifacts/spec-1-3-create-a-second-organization-when-i-have-only-one.md`
  summary: Add `uploads/` to `.gitignore` or move `UPLOAD_DIRECTORY` outside the repository.
  evidence: `git check-ignore` does not ignore `uploads/`, which holds local media files; a `git add -A` would commit them.

- source_spec: `_bmad-output/implementation-artifacts/spec-2-1-save-the-brand-voice-and-the-positioning-through-the-api.md`
  summary: No CI step runs `pnpm test:brand-hub` against a migrated Postgres, so the Brand Hub specs only protect behavior when run by hand.
  evidence: `.github/workflows/build.yml` runs only `pnpm install` and `pnpm run build`; the repo has no test step at all, and adding one with a Postgres service is broader than this story.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-1-save-the-brand-voice-and-the-positioning-through-the-api.md`
  summary: Account deletion leaves the `BrandDna` row (brand voice and positioning text) of the soft-deleted Organization in the database.
  evidence: `users.service.ts` `deleteAccount` deletes `AgentSettings` but not `BrandDna`; Story 5.2 (`purgeOrganization`) is planned to remove it.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-2-build-the-context-export-and-enforce-its-size-cap.md`
  summary: The Context Export renderer and size cap specs run only through `pnpm test:brand-hub` by hand; no CI step runs them.
  evidence: No workflow in `.github/workflows` runs a test script; same root cause as the 2.1 entry.
