---
status: final
stepsCompleted: [1, 2, 3, 4]
inputDocuments:
  - _bmad-output/planning-artifacts/prds/prd-organizations-2026-11-30/prd.md
  - _bmad-output/planning-artifacts/prds/prd-postiz-app-2026-11-30/prd.md
  - CLAUDE.md
  - "Doop canvas https://doop.design/c/qgnn0tOIMN (frames aTMRkXiYqA, kdN9sUmQNf, u5eni_TVkr, khEZSIWlfi)"
---

# postiz-app - Epic Breakdown

## Overview

This document provides the complete epic and story breakdown for postiz-app, decomposing the requirements from the PRD, UX Design if it exists, and Architecture requirements into implementable stories.

Scope of this breakdown: section 6 of the Organizations PRD, "create an additional Organization". Sections 4 and 5 of that PRD describe screens already built and produce no stories. There is no Architecture document; the PRD's "Where to build it" table (6.4) and `CLAUDE.md` stand in for it. There is no UX document; the Doop frames are the design contract.

## Requirements Inventory

### Functional Requirements

FR-O1: A logged-in, activated User can create an Organization by sending a name. The server creates the Organization and a `SUPERADMIN` Membership for the caller in one write. The response contains only the new Organization id.
FR-O2: The name is a trimmed string of 3 to 128 characters, validated in the browser with the same DTO and again on the server. Duplicate names are allowed.
FR-O3: The new Organization starts with a generated encrypted API key, no subscription, no Channels, Posts, media, customers, settings or agent settings, default `shortlink`, and the creator as the only member. Nothing is copied from another Organization.
FR-O4: [ASSUMPTION] The new Organization is created with `allowTrial: false` and `isTrailing: false`.
FR-O5: [ASSUMPTION] Any activated User may create, whatever their Role in the active Organization; `DISABLE_REGISTRATION` does not block it.
FR-O6: [ASSUMPTION] The endpoint is rate limited by a route-level guard keyed by the User id to 5 creations per User per hour; no cap on the total per User.
FR-O7: On success the frontend calls the existing `POST /user/change-org` with the new id. No new cookie logic.
FR-O8: [ASSUMPTION] The frontend then opens the onboarding address the app already uses after registration: `/launches?onboarding=true`, or `/analytics?onboarding=true` when `isGeneral` is false (same rule as `apps/frontend/src/components/layout/layout.context.tsx`), so the existing onboarding runs. With billing enabled the existing plan screen shows first.
FR-O9: The top-bar switcher gains a last row, "Create organization", separated from the list by a line, which opens the create modal through `useModals`.
FR-O10: With one Organization the top-bar switcher still renders: the name, and on hover the line "{name} is your only organization" plus the create row. The always-open placements on the plan screens keep today's behaviour and do not show the create row.
FR-O11: The create modal has the title "Create Organization", a subtitle, one Input "Organization name", three statements, and the buttons "Create Organization" and "Cancel". The billing statement shows only when `billingEnabled` is true. A server refusal shows a warning toast with the server message.
FR-O12: Every new string goes through `useT` with a key and an English default, with entries in the en and pt translation files.

### NonFunctional Requirements

NFR1: Backend code passes the layers DTO → Controller → Service → Repository with no shortcut; server logic lives in `libraries/nestjs-libraries`.
NFR2: Prisma only; no raw SQL. No Prisma schema change and no new model.
NFR3: `Organization` holds credentials (`apiKey`, `paymentId`): the write uses `select: { id: true }` and the controller never returns the raw row.
NFR4: Existing behaviour is not broken for production users: listing, switching, the `showorg` cookie, invitations, team removal, billing per Organization, account deletion and the always-open switcher on the plan screens are unchanged.
NFR5: Frontend uses `useFetch` and SWR with one hook per call, complying with `react-hooks/rules-of-hooks`; no component installed from npm; Tailwind 3 with the project's tokens and no `--color-custom*`.
NFR6: New code looks like nearby code (`AddMember`, `createOrgAndUser`, `joinOrg`); no new pure-logic files.
NFR7: Lint runs from the repository root with pnpm and passes.

### Additional Requirements

- No starter template: this is a change to an existing codebase.
- New route `POST /user/organizations` goes in `apps/backend/src/api/routes/users.controller.ts`, already an authenticated controller; it takes no `@CheckPolicies`.
- DTO `CreateOrganizationDto { name }` in `libraries/nestjs-libraries/src/dtos/settings/`, shared by backend validation and the frontend `classValidatorResolver`.
- Service method in `organization.service.ts`, repository method in `organization.repository.ts`, modelled on `createOrgAndUser` and `createMaxUser`, connecting the existing User instead of creating one.
- API key generated with the same call as registration: `AuthService.fixedEncryption(makeSecureId(20))`.
- Rate limiting by a route-level guard keyed by the User id, added beside `ThrottlerRealIpGuard` in `libraries/nestjs-libraries/src/throttler/throttler.provider.ts` and applied with `@UseGuards` and `@Throttle` as the Farcaster routes in `auth.controller.ts` do. The global guard only acts on public post and comment routes, and `ThrottlerRealIpGuard` counts by IP address, so neither fits as is.
- No data migration.
- The pull request follows `.github/PULL_REQUEST_TEMPLATE.md` with a `# QA` section of numbered checkbox steps.

### UX Design Requirements

UX-DR1: Create row in the switcher menu as in frame `aTMRkXiYqA`: a separator line across the menu, then a row with a small primary square holding a plus icon and the label "Create organization" in semibold, with a hover background.
UX-DR2: Single-Organization menu as in frame `kdN9sUmQNf`: a muted line "{name} is your only organization", the separator, then the create row.
UX-DR3: Create modal as in frame `u5eni_TVkr`: opened with `useModals`, title "Create Organization" with a close button; muted subtitle "A separate workspace for another company, brand or client."; the shared `Input` labelled "Organization name"; a bordered box with three check-marked statements; a primary button "Create Organization" taking the remaining width and an outline "Cancel" button beside it.
UX-DR4: Validation state as in frame `khEZSIWlfi`: the field border turns to the danger colour, the message "The organization name must have between 3 and 128 characters" shows under it, and the submit button is disabled.
UX-DR5: Statement copy, in order: "It starts empty, with its own channels, posts, media and team members."; "Billing is separate from {active name}. You choose a plan for it after creating it." (billing-enabled instances only); "You become its Super Admin and switch to it right away."
UX-DR6: The switcher keeps its current behaviour of opening on hover, and the menu must still work on the mobile layout where the Organization name is hidden.

### FR Coverage Map

FR-O1: Epic 1 - Create endpoint (Story 1.1)
FR-O2: Epic 1 - Name validation, server (Story 1.1) and browser (Story 1.2)
FR-O3: Epic 1 - Initial state of the new Organization (Story 1.1)
FR-O4: Epic 1 - No second trial (Story 1.1)
FR-O5: Epic 1 - Any activated User may create (Story 1.1)
FR-O6: Epic 1 - Rate limit (Story 1.1)
FR-O7: Epic 1 - Switch to the new Organization (Story 1.2)
FR-O8: Epic 1 - Landing and onboarding (Story 1.2)
FR-O9: Epic 1 - Create row in the switcher (Story 1.2)
FR-O10: Epic 1 - Switcher with a single Organization (Story 1.3)
FR-O11: Epic 1 - Create modal (Story 1.2)
FR-O12: Epic 1 - Translations (Story 1.2)

UX-DR1, UX-DR3, UX-DR4, UX-DR5: Story 1.2
UX-DR2, UX-DR6: Story 1.3

## Epic List

### Epic 1: Create an additional Organization
With a single login, a User creates a second Organization from the top-bar switcher, lands inside it as Super Admin and starts from zero, with its own Channels, team and billing.
**FRs covered:** FR-O1, FR-O2, FR-O3, FR-O4, FR-O5, FR-O6, FR-O7, FR-O8, FR-O9, FR-O10, FR-O11, FR-O12

## Epic 1: Create an additional Organization

With a single login, a User creates a second Organization from the top-bar switcher, lands inside it as Super Admin and starts from zero, with its own Channels, team and billing.

Read before starting any story: PRD `prds/prd-organizations-2026-11-30/prd.md` sections 5.1, 6 and 9, and `CLAUDE.md`. The NFRs in the Requirements Inventory apply to every story.

### Story 1.1: Create an Organization through the API

As a User who already has an account,
I want to create a new Organization with a name,
So that I own a separate, empty workspace without registering a second account.

**Covers:** FR-O1, FR-O2 (server side), FR-O3, FR-O4, FR-O5, FR-O6; NFR1, NFR2, NFR3, NFR4.

**Implementation notes:**

- DTO `CreateOrganizationDto { name }` in `libraries/nestjs-libraries/src/dtos/settings/`, with `IsString`, `MinLength(3)`, `MaxLength(128)`; the name is trimmed before validation.
- Route `POST /user/organizations` in `apps/backend/src/api/routes/users.controller.ts`, no `@CheckPolicies`.
- `OrganizationService.createOrganization(userId, name)` → `OrganizationRepository.createOrganization`, modelled on `createOrgAndUser`, with `users: { create: { role: SUPERADMIN, user: { connect: { id } } } }` and `select: { id: true }`.
- Rate limit: the global `ThrottlerBehindProxyGuard` only acts on public post and comment routes, and no existing guard is keyed by User. Add a route-level guard beside `ThrottlerRealIpGuard` in `libraries/nestjs-libraries/src/throttler/throttler.provider.ts` whose tracker is the User id, and apply it with `@UseGuards(...)` and `@Throttle({ default: { limit: 5, ttl: 3600000 } })`, as the Farcaster routes in `auth.controller.ts` do.

**Acceptance Criteria:**

**Given** a logged-in, activated User
**When** they send `POST /user/organizations` with `{ "name": "Brightside Bakery" }`
**Then** one `Organization` named "Brightside Bakery" exists with an encrypted `apiKey`, `allowTrial` false, `isTrailing` false and no `Subscription`
**And** one `UserOrganization` links the caller to it with Role `SUPERADMIN` and `disabled` false
**And** the response body is exactly `{ "id": "<new id>" }`

**Given** a logged-in User
**When** they send a name that, once trimmed, has fewer than 3 or more than 128 characters, or no name
**Then** the server answers 400 with the validation message
**And** no `Organization` is created

**Given** a User whose Role in the active Organization is `USER`
**When** they create an Organization
**Then** it succeeds, and their Role in the active Organization is unchanged

**Given** an instance with `DISABLE_REGISTRATION=true` and at least one Organization
**When** an existing User creates an Organization
**Then** it succeeds
**And** `POST /auth/register` is still refused for a new person

**Given** a User who created 5 Organizations in the last hour
**When** they send a sixth request
**Then** the server answers 429 and nothing is created
**And** another User is not affected by that limit

**Given** a User who just created an Organization
**When** they call `GET /user/organizations`
**Then** the list contains the new Organization with their Role `SUPERADMIN`
**And** the active Organization has not changed

**Given** a request without a valid session
**When** it reaches `POST /user/organizations`
**Then** it is refused like any other authenticated route

### Story 1.2: Create an Organization from the switcher

As a User who belongs to more than one Organization,
I want a "Create organization" action in the top-bar switcher that opens a short form,
So that I can create a new Organization and be working inside it a moment later.

**Covers:** FR-O2 (browser side), FR-O7, FR-O8, FR-O9, FR-O11, FR-O12; UX-DR1, UX-DR3, UX-DR4, UX-DR5; NFR4, NFR5, NFR6, NFR7.

**Design:** frames `aTMRkXiYqA` (entry), `u5eni_TVkr` (modal), `khEZSIWlfi` (validation) on https://doop.design/c/qgnn0tOIMN?page=hPEBVu7THb

**Implementation notes:**

- Create row in `apps/frontend/src/components/layout/organization.selector.tsx`, only when `asOpenSelect` is not set.
- Modal as a component in the same folder, opened with `useModals`; form with `react-hook-form` and `classValidatorResolver(CreateOrganizationDto)`, as `AddMember` in `teams.component.tsx`.
- After success: `POST /user/change-org` with the new id, then `window.location.href` to `/launches?onboarding=true`, or `/analytics?onboarding=true` when `isGeneral` from `useVariables` is false, as `layout.context.tsx` does.
- `billingEnabled` from `useVariables`; active Organization name from the switcher's own data.

**Acceptance Criteria:**

**Given** a User with two or more Organizations on any app page
**When** they hover the Organization name in the top bar
**Then** the menu lists the other Organizations as today, then a separator line, then the row "Create organization" with the plus icon

**Given** the switcher rendered with `asOpenSelect` on the plan screens
**When** it is shown
**Then** it has no create row and behaves as before this story

**Given** the menu is open
**When** the User clicks "Create organization"
**Then** a modal opens with the title "Create Organization", the subtitle "A separate workspace for another company, brand or client.", the field "Organization name", the statements, and the buttons "Create Organization" and "Cancel"

**Given** an instance with billing enabled
**When** the modal opens
**Then** it shows three statements, the second being "Billing is separate from {active Organization name}. You choose a plan for it after creating it."

**Given** an instance with billing disabled
**When** the modal opens
**Then** the billing statement is absent and the other two remain

**Given** the modal is open
**When** the name has fewer than 3 or more than 128 characters after trimming
**Then** the field shows the danger border and the message "The organization name must have between 3 and 128 characters"
**And** the submit button is disabled and no request is sent

**Given** a valid name
**When** the User submits
**Then** `POST /user/organizations` is called once, then `POST /user/change-org` with the returned id
**And** the browser opens `/launches?onboarding=true` (`/analytics?onboarding=true` when `isGeneral` is false) inside the new Organization, whose name shows in the top bar

**Given** an instance with billing enabled
**When** the User lands in the new Organization
**Then** the existing plan screen shows, with its switcher listing the previous Organization

**Given** the server refuses the creation (validation or rate limit)
**When** the response arrives
**Then** a warning toast shows the server message, the modal stays open with the typed name, and the active Organization does not change

**Given** the modal is open
**When** the User clicks "Cancel" or the close icon
**Then** the modal closes and nothing is created

**Given** the interface language is Portuguese
**When** the row and the modal are shown
**Then** every new string is translated, each coming from `useT` with a key present in both `locales/en/translation.json` and `locales/pt/translation.json`

### Story 1.3: Create a second Organization when I have only one

As a User who belongs to a single Organization,
I want the switcher to be visible with the create action,
So that I can create my second Organization, which is the main reason this feature exists.

**Covers:** FR-O10; UX-DR2, UX-DR6; NFR4.

**Design:** frame `kdN9sUmQNf` on https://doop.design/c/qgnn0tOIMN?page=hPEBVu7THb

**Implementation notes:**

- In `organization.selector.tsx` the early return for `data?.length === 1` stays for `asOpenSelect` and is removed for the top bar. The menu container today renders only when `data?.length > 1`; it must render for one Organization too.

**Acceptance Criteria:**

**Given** a User with exactly one Organization
**When** any app page loads
**Then** the top bar shows the Organization name and icon where the switcher is, with the separator after it

**Given** that User hovers the Organization name
**When** the menu opens
**Then** it shows the muted line "{Organization name} is your only organization", a separator line and the row "Create organization"
**And** clicking the row opens the same modal as in Story 1.2 and the creation flow works to the end

**Given** a User with exactly one Organization on the plan screen
**When** the always-open switcher would render
**Then** it renders nothing, as before this story

**Given** a User with exactly one Organization on the mobile layout
**When** they tap the Organization icon
**Then** the menu with the create row is reachable, even though the name is hidden at that width

**Given** the User created their second Organization
**When** they open the switcher
**Then** it lists the other Organization with the Role label and the create row, as in Story 1.2

**Given** the list of Organizations is still loading
**When** the top bar renders
**Then** the switcher shows nothing until the data arrives, with no layout jump for Users who had the switcher before
