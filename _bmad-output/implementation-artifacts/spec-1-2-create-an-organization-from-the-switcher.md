---
title: 'Story 1.2: Create an Organization from the switcher'
type: 'feature'
created: '2026-11-30'
status: 'done'
route: 'dispatch'
baseline_commit: 'c2a9603a69e5daca368f031cecb267ca8537a4da'
review_loop_iteration: 0
context:
  - '{project-root}/CLAUDE.md'
  - '{project-root}/_bmad-output/implementation-artifacts/epic-1-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `POST /user/organizations` exists (Story 1.1) but nothing in the app calls it, so a User cannot create an Organization from the interface.

**Approach:** Add a "Create organization" row at the end of the top-bar Organization switcher menu that opens a modal with one name field; on submit, create the Organization, switch to it with the existing `change-org`, and open the onboarding inside it. Users with a single Organization are Story 1.3, not this one.

## Boundaries & Constraints

**Always:**
- Design: frames `aTMRkXiYqA`, `u5eni_TVkr`, `khEZSIWlfi` on https://doop.design/c/qgnn0tOIMN?page=hPEBVu7THb (row: separator line, small primary square with a plus, semibold "Create organization", hover background; modal: title, subtitle, name field, bordered box of check-marked statements, full-width primary submit beside a "Cancel" button).
- Browser validation uses `CreateOrganizationDto`; invalid name shows the danger border and "The organization name must have between 3 and 128 characters", submit disabled, no request.
- Statements: "It starts empty, with its own channels, posts, media and team members."; "Billing is separate from {active Organization name}. You choose a plan for it after creating it." only when `billingEnabled`; "You become its Super Admin and switch to it right away."
- Success: `POST /user/organizations` once, then `POST /user/change-org` with the returned id, then `window.location.href` = `/launches?onboarding=true`, or `/analytics?onboarding=true` when `isGeneral` is false.
- Server refusal (400, 429): warning toast with the server message; modal stays open with the typed name; no `change-org` call.
- Every new string through `useT` with a key and English default, present in `en` and `pt` `translation.json`.

**Never:**
- No create row in the `asOpenSelect` placements; no change to how the menu lists or switches Organizations, nor to its rendering when the User has one Organization.
- No component installed from npm; no `--color-custom*` / `customColor*` classes in new markup; no new SWR hook.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Entry | 2+ Organizations, hover the top-bar name | Other Organizations as today, separator, "Create organization" row | N/A |
| Plan screen | Switcher with `asOpenSelect` | No create row, unchanged | N/A |
| Billing on | `billingEnabled` true, modal opens | Three statements, second names the active Organization | N/A |
| Billing off | `billingEnabled` false | Two statements, billing one absent | N/A |
| Invalid | "Br", or 129 characters, after trimming | Danger border, message, submit disabled | No request sent |
| Valid | "Brightside Bakery" | create → change-org(id) → onboarding URL | N/A |
| Refused | Server answers 400 or 429 | Toast with server message, modal open, name kept | No change-org call |
| Cancel | "Cancel" or close icon | Modal closes | Nothing created |
| Double click | Submit clicked twice quickly | One create request | Button in loading state while pending |

</frozen-after-approval>

## Code Map

- `apps/frontend/src/components/layout/organization.selector.tsx` -- the switcher. `current` = active Organization (has `name`); menu container renders when `data?.length > 1`; `asOpenSelect` marks the plan-screen placement; `changeOrg` shows the `POST /user/change-org` call. Keep the early return and list logic as they are.
- `apps/frontend/src/components/settings/teams.component.tsx` -- `AddMember`: pattern to copy for the modal (`useModals().openModal({ title, withCloseButton, children })`, `FormProvider`, `classValidatorResolver`, `fetch` + `response.ok` + `toast.show(message, 'warning')`, `modals.closeAll()`).
- `libraries/react-shared-libraries/src/form/input.tsx` -- `Input` (`label`, `name`, `error`, `className` on the bordered wrapper; shows the form error under the field).
- `libraries/react-shared-libraries/src/form/button.tsx` -- `Button` with `disabled`, `loading`, `secondary`.
- `libraries/react-shared-libraries/src/helpers/variable.context.tsx` -- `useVariables()` gives `billingEnabled`, `isGeneral`.
- `apps/frontend/src/components/layout/layout.context.tsx:74-76` -- the onboarding URL rule to mirror.
- `libraries/nestjs-libraries/src/dtos/settings/create.organization.dto.ts` -- from Story 1.1; add the human message to `MinLength`/`MaxLength`.
- `apps/frontend/tailwind.config.cjs` -- tokens: `btnPrimary`, `boxHover`, `newTableBorder`, `textItemBlur`, `blockSeparator`.
- `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- flat key/value files.

## Tasks & Acceptance

**Execution:**
- [x] `libraries/nestjs-libraries/src/dtos/settings/create.organization.dto.ts` -- add `{ message: 'The organization name must have between 3 and 128 characters' }` to `MinLength` and `MaxLength` -- one message for browser and server.
- [x] `apps/frontend/src/components/layout/create.organization.component.tsx` -- new `CreateOrganization` modal body taking the active Organization name; form, statements, submit/cancel, success and refusal handling per the matrix; the error text under the field comes from `t()`.
- [x] `apps/frontend/src/components/layout/organization.selector.tsx` -- when not `asOpenSelect`, append the separator and create row to the menu; the row opens the modal with the translated title.
- [x] `libraries/react-shared-libraries/src/translation/locales/en/translation.json`, `.../pt/translation.json` -- add every new key.

**Acceptance Criteria:**
- Given the change, when the frontend is type-checked, then no new errors appear in the touched files, and no file outside the Code Map is modified.

## Implementation Notes

- Files: the four in Tasks plus the new `create.organization.component.tsx`; nothing else.
- Type-check: frontend 0 errors; backend the same 4 pre-existing errors in untouched files.
- Lint not run: ESLint crashes loading the root config (same as Story 1.1).
- Translations: 9 new keys in `en` and `pt`; `cancel` reused. Both files parse.
- Double submit: blocked by `formState.isSubmitting` plus a `redirecting` flag that keep the button disabled and loading until navigation.
- If `change-org` fails after a successful create, the code still redirects; the User lands in the previous Organization and the new one is in the switcher.
- Review patches applied: `change-org` failure handled (toast, close, revalidate `organizations`, no redirect); 429 shows translated `too_many_organizations_created`; Cancel uses `secondary` and is disabled while loading; 2 new keys in `en`/`pt`. Frontend type-check 0 errors after patches.
- Browser check: the local account has a single Organization, so the switcher is hidden by design until Story 1.3; the row and modal could not be seen yet. Visual checks run after Story 1.3. No automated frontend test exists in the repo.

## Spec Change Log

## Review Triage Log

| # | Source | Finding | Verdict | Evidence | Route |
|---|--------|---------|---------|----------|-------|
| 1 | edge-case, blind, verification-gap | `change-org` response unchecked; a failure or throw redirects into onboarding of the previous Organization or leaves the button loading forever | medium | Real: `submit` awaits the call without checking `ok` and has no catch after `setRedirecting(true)` | patch |
| 2 | blind | A 429 shows the raw "ThrottlerException: Too Many Requests" in English | medium | Real: `@nestjs/throttler` `throttler.guard.js` returns `throttlerMessage` when no `errorMessage` is configured; `submit` shows `message` as-is | patch |
| 3 | pattern, blind | Cancel restyles a primary `Button` with `!` overrides instead of `secondary` | low | Real: siblings such as `pre-condition.component.tsx` use `secondary={true}`; direct correction | patch |
| 4 | edge-case | Cancel stays enabled while the create request is in flight, so cancelling still creates and redirects | low | Real; one-prop fix (`disabled={loading}`) | patch |
| 5 | edge-case, blind | `POST /user/organizations` network rejection throws with no toast | low | Real but rare; `AddMember` has the same shape; fix adds a branch | rejected |
| 6 | edge-case | Success body without `id` sends `change-org` an undefined id | false | Story 1.1 always returns `{ id }` from a `select { id }` create | rejected |
| 7 | edge-case, blind | Billing statement can read "Billing is separate from ." when `current` is undefined | maybe-false | `current` is the member's active Organization from the same list; empty only if `user.orgId` is missing from it, which the auth middleware prevents. Would need a session whose active Organization is absent from `GET /user/organizations` | rejected (low if true) |
| 8 | edge-case | `closeAll` also closes stacked modals | false | The modal opens from the switcher with nothing beneath it; `AddMember` uses the same call | rejected |
| 9 | blind | Server messages (length, impersonation) reach the toast in English | low | Browser validation stops length errors before the request; impersonation affects staff only; fix needs server-side translation | rejected |
| 10 | blind | Create row visible while impersonating; backend refuses | low | Staff only, refusal is explicit; hiding adds a condition | rejected |
| 11 | blind, verification-gap | Hook dependency arrays omit `fetch`, `toast`, `modals` | false | Same as the existing `load` and `changeOrg` in the file; consistent with the codebase | rejected |
| 12 | blind | New row not reachable by keyboard | low | Pre-existing for every row of the hover menu | rejected |
| 13 | blind, pattern | Only `en`/`pt` translated; two keys differ only in casing | false | Intent asks for `en` and `pt`; frames use "Create organization" for the row and "Create Organization" for the title | rejected |
| 14 | pattern | Custom `error` and `!border-red-400` on `Input` | false | Frozen intent requires the danger border and a translated message; `Input` shows the raw DTO message otherwise | rejected |
| 15 | pattern | Create row styled unlike the list rows | false | Frozen intent follows frame `aTMRkXiYqA` (separator, badge, hover) | rejected |
| 16 | verification-gap, blind | No automated test for the DTO message or the create → switch → redirect flow; no manual run yet | medium | Pre-verified: no runnable test project; switcher hidden for the single-Organization local account until Story 1.3 | defer |

## Verification

**Commands:**
- `./node_modules/.bin/tsc --noEmit -p apps/frontend/tsconfig.json` -- expected: no errors in touched files.
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: no new errors (the DTO is shared).

**Manual checks (if no CLI):**
- On the running frontend with a User of 2+ Organizations: hover the switcher, see the row; open the modal; type "Br" and see the error and disabled submit; Cancel closes it. Do not submit a valid name against a real account: an Organization cannot be deleted.
