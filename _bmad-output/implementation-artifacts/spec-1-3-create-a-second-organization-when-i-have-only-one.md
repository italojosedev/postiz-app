---
title: 'Story 1.3: Create a second Organization when I have only one'
type: 'feature'
created: '2026-11-30'
status: 'done'
route: 'oneshot'
baseline_commit: 'ee05971313dd669ae16a588e47ceea821b826e6a'
review_loop_iteration: 0
context:
  - '{project-root}/CLAUDE.md'
  - '{project-root}/_bmad-output/implementation-artifacts/epic-1-context.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The top-bar Organization switcher renders nothing when the User belongs to exactly one Organization, so the "Create organization" row from Story 1.2 is unreachable for the main case: creating the second Organization.

**Approach:** In `organization.selector.tsx`, render the top-bar switcher for a single Organization too, with a menu holding the muted line "{name} is your only organization", the separator and the create row (frame `kdN9sUmQNf`). The `asOpenSelect` placements keep rendering nothing for one Organization, and nothing renders while the list loads, as today.

</frozen-after-approval>

## Implementation Notes

- Files: `apps/frontend/src/components/layout/organization.selector.tsx`; `only_organization` key in `en`/`pt` `translation.json`.
- The early return now hides the switcher for one Organization only when `asOpenSelect`; the menu renders for one Organization in the top bar; a muted line "{name} is your only organization" shows when there are no other Organizations.
- Surprise found in the browser: the hover menu rendered under the calendar filter button (its wrapper is `relative z-[500]`). Added `z-[999]` to the menu, the value other `absolute top-[100%]` dropdowns in the app use. This also fixes the same overlap that Users with several Organizations had before.
- Verified on localhost:4200 with the local single-Organization account (Portuguese): switcher visible, menu shows "Gamelo é sua única organização" and "Criar organização" above the page; the Story 1.2 modal opens with two statements (billing off locally), submit disabled when empty; "Br" shows the danger border and the translated length message; Cancel closes the modal. No Organization was submitted, by design.
- Frontend type-check: 0 errors.
- Review patches: comment corrected (only `asOpenSelect` hides the switcher; `first.billing.component.tsx` renders it without the prop, so the plan wall shows it too, as the intent allows); menu condition simplified to `data?.length > 0` (equivalent after the early return); `truncate` on the "only organization" line. Type-check 0 errors after patches.

- Walkthrough fixes (human-requested "fix everything" after the risk pass):
  - The switcher menu also opens on click: a `useState` flag toggled by the trigger and closed with `useClickOutside` from `@mantine/hooks` (returning early when already closed, as `repeat.component.tsx` does), applied as `open && '!flex'` beside `group-hover:flex`. Opening the modal closes it. Verified on localhost: click opens, outside click closes, second click closes.
  - New opt-in prop `noCreate` (named like `noModal`; a consistency check found no component prop defaulting to true). `first.billing.component.tsx` passes `noCreate={true}`, so the unpaid plan wall keeps the pre-1.3 behaviour (no switcher for one Organization, no create row).
  - Not changed, by decision: the switcher showing for every single-Organization User (the story's intent); `change-org` writing the cookie without a membership check (pre-existing; `AuthMiddleware` refuses a stale selection on the next request); the DTO message change on `POST /user/organizations` (route not released yet).
  - The deferred touch-device item is now resolved by the click toggle.

## Review Triage Log

| # | Source | Finding | Verdict | Evidence | Route |
|---|--------|---------|---------|----------|-------|
| 1 | blind | Comment says the plan screens hide the switcher, but `first.billing.component.tsx:192` renders it without `asOpenSelect`, so single-Organization Users on the plan wall now see it with the create row | low | Real for the comment; the behaviour matches the intent (only `asOpenSelect` placements keep hiding it) and a new Organization there is also unpaid, so no billing bypass | patch (comment) |
| 2 | blind | Every single-Organization User now sees the icon, name and separator; FREE-tier icon bounces | false | Required by the frozen intent; the bounce only applies to Tier `FREE`, which with billing on sees the plan wall, as Users with several Organizations already did | rejected |
| 3 | blind | `z-[999]` puts the menu above modals (`200 + index`) | false | Verified in the browser: the modal backdrop takes the pointer, `.group` loses hover and the menu hides; same value as `impersonate.tsx` dropdowns | rejected |
| 4 | blind | Hover-only menu may be unreachable on touch and mobile layouts | maybe-false | Pre-existing for all switcher rows; mobile browsers usually apply `:hover` on tap. Would be medium if true; settle on a real phone at the `mobile:` breakpoint | defer |
| 5 | blind | Long name overflows the "only organization" line | low | Real: `whitespace-nowrap` without `truncate` inside `max-w-[400px]`; direct correction | patch |
| 6 | blind | The "only organization" line repeats the trigger name | false | Required by frame `kdN9sUmQNf` in the frozen intent | rejected |
| 7 | blind | Menu condition redundant with the early return | low | Real readability cost; reduces to `data?.length > 0` with no behaviour change | patch |
| 8 | blind | Failed `/user/organizations` renders an icon with no name | low | Pre-existing (the old early return did not cover it either); rare | rejected |
| 9 | blind | 14 locales lack the new keys | false | Intent asks for `en` and `pt`; other locales fall back to the English default | rejected |
| 10 | blind | Untracked `uploads/` with local media is not git-ignored | low | Real but unrelated to this story; fixing edits repository configuration; already flagged to the user and kept out of every commit | defer |
| 11 | blind | `current`/`withoutCurrent` memos omit `user?.orgId` | maybe-false | Pre-existing; `user` loads before the list and does not change without a reload. Would be low | rejected |
| 12 | blind | Role labels and "Select Organization" are not translated | low | Pre-existing, outside this story | rejected |
