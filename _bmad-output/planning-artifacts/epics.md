---
status: final
stepsCompleted: [1, 2, 3, 4]
brandHubStatus: final
brandHubStepsCompleted: [1, 2, 3, 4]
inputDocuments:
  - _bmad-output/planning-artifacts/prds/prd-brand-hub-2026-12-01/prd.md
  - _bmad-output/planning-artifacts/prds/prd-brand-hub-2026-12-01/addendum.md
  - _bmad-output/planning-artifacts/prds/prd-brand-hub-2026-12-01/review-rubric.md
  - _bmad-output/planning-artifacts/prds/prd-brand-hub-2026-12-01/review-adversarial.md
  - _bmad-output/planning-artifacts/architecture/architecture-brand-hub-2026-12-01/ARCHITECTURE-SPINE.md
  - _bmad-output/planning-artifacts/architecture/architecture-brand-hub-2026-12-01/reviews/review-rubric.md
  - _bmad-output/planning-artifacts/architecture/architecture-brand-hub-2026-12-01/reviews/review-adversarial.md
  - _bmad-output/planning-artifacts/architecture/architecture-brand-hub-2026-12-01/reviews/review-reality.md
  - "Doop canvas https://doop.design/c/qgnn0tOIMN page 'New features' (Brand Hub frames NSgPGVWrQ8, j8-EAhPqXX, YYFc5SVAeR, BK8gBWRVWi, aVMRqSJKPi, v6gXh7tMOh, E4d4VEzm7n, 05ySgOOEVQ, 7FrokiAU-K, 8RkRgsHm0L, Rc8m74ygw5, 3tJqHaT46V, dBEV16TqSJ, lWVZiPcmJi)"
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

---

# Brand Hub (Epics 2+)

Everything below this line covers the Brand Hub. Epic 1 above is unchanged.

Sources:
- PRD: `prds/prd-brand-hub-2026-12-01/prd.md`, with its addendum.
- Architecture spine: `architecture/architecture-brand-hub-2026-12-01/ARCHITECTURE-SPINE.md`, decisions AD-1 to AD-14.
- Review notes for the PRD and the spine.
- Doop frames on the page "New features".

To keep these ids apart from Epic 1's `FR-O*`, each Brand Hub requirement adds a `B` to the PRD's number. For example, `FR-B21` is the PRD's `FR-21` and `NFR-B1` is the PRD's `NFR-1`. The PRD text is authoritative; the lines below are summaries.

## Brand Hub — Requirements Inventory

### Functional Requirements

FR-B1: An Organization has at most one Brand DNA. It is created on the first save of any part. A new Organization starts with no Brand DNA and no Products.
FR-B2: Every Brand Hub read and write (app, Export Endpoint, Agent, MCP) is scoped to one Organization, resolved from the session or credential and never from a client-supplied id. A Product id from another Organization returns 404.
FR-B3: Each Brand DNA part and each Product records its last save time and User, shown as "Last saved {date} by {name}". It never shows an email address or a User from another Organization.
FR-B4: A Brand Editor writes, previews, saves and discards Brand Voice and Positioning as Markdown. Preview supports GFM headings, lists, bold, italic and tables. Discard restores without a server call. Leaving with unsaved changes asks for confirmation. Members who are not editors get a read-only view.
FR-B5: Each document holds up to 20,000 characters. A save over the limit is refused by the server and nothing changes. The editor shows the count and warns before the limit.
FR-B6: Stored Markdown is byte-identical to what was saved.
FR-B7: A Brand Editor uploads, replaces, downloads and clears the SVG of each of the 4 Logo Slots (Primary, Icon, Light background, Monochrome). A PNG is refused with "{file} is a PNG. This slot only accepts SVG files." The header shows "N of 4 filled". Slots cannot be added, renamed or reordered.
FR-B8: Every Brand Hub SVG is sanitized and checked. Script, event handlers, external references and foreignObject are refused. An embedded bitmap is refused with "This SVG has a bitmap image inside. Only vector shapes are accepted." A served SVG never executes script.
FR-B9: A Brand Editor sets family and weight for the Headings and Body Font Roles from a fixed list. A family without a weight fails with "Choose a weight for the {role} font."
FR-B10: A Brand Editor sets each of the 6 Color Roles by typing HEX. Only `#` plus 6 characters 0-9 or A-F is accepted, stored uppercase. An invalid value shows "Use 6 characters, 0–9 and A–F. Example: #D82D7E", and its swatch shows "No preview". An empty role is omitted from the export.
FR-B11: A Brand Editor adds (SVG plus name), renames and removes Graphic Elements, at most 20. The header shows the count. Names must be unique after export-key conversion, otherwise "An element with this name already exists."
FR-B12: The Visual Identity saves all or nothing. A banner shows "{n} things need fixing before you can save", and each error is marked in place. The stored kit is unchanged until a valid save. "Unsaved changes" and Discard are shown. The server repeats every check.
FR-B13: A Brand Editor creates a Product with a name (trimmed, 1–100 characters, unique per Organization ignoring case, "Name is required."), a description (one paragraph, up to 500 characters), a Value Proposition (up to 4,000 characters, at least one pain: "Write at least one pain this product solves."), Active on by default, and optional assets. At most 50 Products per Organization.
FR-B14: A Brand Editor edits any Product field, toggles Active from the list or the editor, and deletes the Product after a confirmation that names it and its file count. A deleted Product vanishes from every screen, export, Agent prompt and MCP result. The record is soft-deleted and its files are deleted.
FR-B15: Product Assets are PNG, JPG, WebP or SVG, each up to 10 MB ("This file is {n} MB. The limit is 10 MB per file."), marked Reference or Cutout, at most 20 per Product. In a multi-file upload, files succeed or fail one by one ("{x} of {y} uploaded", Remove on failed files). Each asset has a stable absolute URL.
FR-B16: Products are ordered by creation, oldest first, in the list and the export.
FR-B17: By default, ADMIN and SUPERADMIN are Brand Editors. A USER gets 403 on writes and sees every Brand Hub screen read-only.
FR-B18: An ADMIN or SUPERADMIN grants and revokes Brand Editor rights to the USER Role or to named members, in this Organization only. Removing a member removes their grant. ADMIN and SUPERADMIN can never lose editor rights. A Brand Editor who holds only a grant cannot grant others.
FR-B19: The Brand Hub shows who the Brand Editors are. The rule setting is a section of the Brand Hub menu, visible only to members who may change it.
FR-B20: `GET /public/v1/context/export` accepts the Organization API key or an authorized OAuth `pos_` token, with or without `Bearer `.
  - Returns 401 for a missing, wrong, rotated or revoked credential, or a deleted Organization.
  - Without a subscription, refuses the request the same way the rest of the public API does.
  - Returns 400 when `x-postiz-org` or `x-postiz-include-deleted` is present.
  - Responds `200 text/markdown; charset=utf-8` with `Cache-Control: no-store` and `Vary: Authorization`. With `?download=1` it adds `Content-Disposition`.
  - Ignores other query parameters.
  - Allows 60 requests per minute per Organization, then returns 429.
FR-B21: The export follows the fixed layout of PRD FR-21: title, `Generated`, Brand Voice, Positioning, Visual Identity keys in their exact order, and the Products block. It also follows FR-21's demotion and escaping rules. Empty values and sections are omitted. Two exports of the same data differ only in the timestamp. The addendum example is the reference.
FR-B22: Export URLs can be fetched without a session. SVGs never run script on any storage provider. File names carry at least 128 CSPRNG bits. URLs return 404, after a documented lag, once their content is deleted, replaced, removed, or the Organization is deleted.
FR-B23: The Context Export screen preview comes from the same builder as the endpoint; only the timestamp differs. The token count is labeled approximate.
FR-B24: Any member can copy the endpoint URL and a curl command that uses an API key placeholder, never the key.
FR-B25: Every Postiz Agent run includes the active Organization's export in a delimited block, framed as reference data.
  - With an empty Brand Hub, no block is added.
  - After an Organization switch, only the new Organization's export is used.
  - Destructive tools require explicit human confirmation in the chat.
  - Each run logs the brand version it injected.
  - An oversized export is truncated at a section boundary and marked as truncated.
FR-B26: The MCP Brand Context tool takes no Organization argument. It accepts the API key or an OAuth token, and returns the same file as the endpoint, apart from the timestamp. It is optional for self-hosted instances: an older instance without it still connects through the relay, and through the relay it returns that instance's own brand.
FR-B27: Every Brand Hub write and every Agent request carries the id of the Organization the page loaded. A mismatch or a missing id returns 409, and the page shows "Your active organization changed. Reload to continue."
FR-B28: The export never exceeds 60,000 characters. Every write that would exceed it is refused with the current size and the cap: documents, Products, turning a Product on, and the Visual Identity. Inactive Products do not count. The screens show the size and warn above 80%.

### NonFunctional Requirements

NFR-B1: Tenant isolation is critical. Every read path has a test with two Organizations. No cache key spans Organizations.
NFR-B2: No Brand Hub response contains the API key or any Organization field other than its name. Writes use a minimal `select`.
NFR-B3: The Export Endpoint answers in 300 ms or less at p95 for 50 Products with full documents.
NFR-B4: Nothing existing breaks: public API routes, their auth and the MCP tools already shipped keep working. Schema changes are additive only, applied by `prisma db push`, with no data migration.
NFR-B5: SVGs are sanitized, and Markdown is rendered with HTML sanitized, so no markup or script is injected.
NFR-B6: Delegated Brand Editor text reaches ADMIN Agent runs. The control is human confirmation of destructive tools plus a brand-version log.
NFR-B7: Every UI string goes through `useT` in en and pt. The export's fixed headings stay in English.
NFR-B8: Export and MCP calls log the Organization id, channel, status and size, never the content.
NFR-B9: Follow CLAUDE.md conventions: DTO → Controller → Service → Repository, Prisma only, SWR with one hook per call, Tailwind tokens, no components installed from npm.
NFR-B10: Before launch, the OAuth consent screen and the API docs state that authorized apps can read brand context.

### Additional Requirements

- No starter template: this is a brownfield change following the `signatures` feature layout (AD-1).
- The schema adds `BrandDna`, `Product`, `BrandFile` and `BrandEditorGrant` (AD-5), additive only:
  - `Product` has `@@unique([id, organizationId])`.
  - `BrandFile` relates to `Product` on `[productId, organizationId]` (AD-2).
  - `BrandDna` has a `revision` column for the write lock (AD-11).
- Every repository method takes `organizationId` first and scopes every where, create, connect and include by it (AD-2).
- `BrandSnapshot`, `BrandHubRepository.loadSnapshot` and the pure `BrandContextService.render`/`build` are the only path to the Markdown and to the cap check (AD-3).
- Markdown demotion uses `marked.lexer` tokens. `marked` 16.4.2 becomes a direct dependency. The frontend preview uses `marked` and `isomorphic-dompurify` (AD-4).
- `acceptSvg` lives in `libraries/helpers` and is the only SVG acceptance path. It decides from `DOMPurify.removed` (AD-6). SVGs are served by `GET /public/brand-files/:token` with a CSP sandbox and a 404 for deleted Organizations.
- Rasters go through `IUploadProvider`. `CloudflareStorage` switches all new uploads to 16-byte CSPRNG hex names (AD-6).
- File deletion happens in the write transaction. `removeFile` runs after commit. Files uploaded for a refused save are cleaned up. `UsersService.deleteAccount` calls `purgeOrganization`, wrapped so it cannot fail (AD-7).
- The export route sits in `public.api.module.ts`, with `RefuseTenantOverrideMiddleware` running before `PublicAuthMiddleware`.
  - `PublicAuthMiddleware` strips `Bearer` for all routes, additively.
  - A new `ThrottlerOrgGuard` applies 60 requests per minute (AD-8).
- `x-loaded-org`:
  - The frontend freezes it at bootstrap and sends it from `custom.fetch.func.ts` and from `<CopilotKit headers>`.
  - It is added to the CORS `allowedHeaders` in `main.ts` and in `copilotCors()`.
  - `LoadedOrgGuard` applies to Brand Hub mutations and to `POST /copilot/agent` (AD-9).
- `BrandHubService.assertCanEdit` is the only editor check. It requires an active membership. `GET /brand-hub/permissions` returns `{ canEdit, canManageEditors }` (AD-10).
- `BrandHubRepository.withOrgWriteLock` (upsert, increment `revision`, `fn(tx)`) is the only transaction entry. The cap is checked inside it (AD-11).
- Agent injection goes in the `instructions` callback, inside `<brand_context>`.
  - `AgentToolInterface.destructive` maps to Mastra `requireApproval` for UI runs. Destructive tools: `deletePostTool`, `postAttachmentsTool`, `postSettingsTool`, `integrationSchedulePostTool`, `triggerTool`.
  - The `brand.context.tool` is `optionalOnSelfHosted` (AD-12).
- Before injection ships, upgrade `@ag-ui/mastra` from 1.1.4 to ≥ 1.1.6 and add the approve/decline UI to the Agent chat (AD-13).
- The first Brand Hub story sets up a Vitest 4.1.12 harness scoped to brand-hub and `accept.svg`, with a root pnpm script and a real Postgres via `DATABASE_URL` (AD-14).
- App API routes and the error shape `{ message, errors: [{ path, message }] }` are fixed in the spine's Consistency Conventions.
- PRs follow `.github/PULL_REQUEST_TEMPLATE.md` with a `# QA` section of numbered checkbox steps.

### UX Design Requirements

UX-DR-B1: A "Brand" item in the left nav, between Media and Billing (`top.menu.tsx`). The Brand Hub page has the title "Brand Hub" and a secondary menu: Visual Identity, Brand Voice, Positioning, Products, Context Export, plus the Brand Editors section for those who may manage it. Frames `NSgPGVWrQ8` and `BK8gBWRVWi`.
UX-DR-B2: The Visual Identity screen, frame `NSgPGVWrQ8`, has four cards:
  - Logos: four slots with preview, name and size, and Replace/Download; an empty slot is a dashed drop area; header badges "SVG only" and "N of 4 filled".
  - Typography: Headings and Body, each with a family select, a weight select and a sample rendered in the font.
  - Colors: six swatches with HEX inputs and a "HEX" badge.
  - Graphic Elements: tiles with name and file, plus an "Add element" tile.
  - The header holds Discard and Save changes and an "Unsaved changes" indicator.
UX-DR-B3: The Visual Identity error state, frame `YYFc5SVAeR`:
  - a top banner "{n} things need fixing before you can save. Nothing has been changed yet; your last saved kit is still in use.";
  - an "N error" badge on each affected card;
  - a red border and inline message on the failing slot, role, input or element;
  - Save disabled.
UX-DR-B4: The Visual Identity empty state, frame `j8-EAhPqXX`.
UX-DR-B5: The Brand Voice and Positioning editors, frames `BK8gBWRVWi` and `v6gXh7tMOh`:
  - a split view with the Markdown editor on the left and the live preview on the right;
  - a toolbar with H1, H2, B, I and list (Positioning has table instead of list);
  - a footer with word count, character count and "Last saved {date} by {name}".
  Empty states: frames `aVMRqSJKPi` and `E4d4VEzm7n`.
UX-DR-B6: The Products screen, frame `05ySgOOEVQ`:
  - the title "Products (N)" and an "Add a product" button;
  - a list of cards with thumbnail, name, description and an Active toggle;
  - an editor pane with Name, an Active toggle, Description, Value proposition (with a "Markdown" badge), Media assets (tiles tagged Reference or Cutout, plus an "Add file" tile), and the buttons Delete product, Discard and Save changes.
  Empty state: frame `7FrokiAU-K`.
UX-DR-B7: The Add a product modal, frame `8RkRgsHm0L`:
  - fields Name, Description, and Value proposition prefilled with "## Pains it solves\n-";
  - a Media assets drop zone ("Optional. You can add them later.");
  - an Active row ("Active products are included in the context export.");
  - the buttons "Add product" and "Cancel".
  Error state: frame `Rc8m74ygw5`, with per-file rows showing check or error and Remove.
UX-DR-B8: The delete confirmation, frame `3tJqHaT46V`, uses the existing "Are you sure?" dialog: "Are you sure you want to delete {name}? Its description, value proposition and {n} media files will be removed, and it will no longer appear in the context export. This cannot be undone." with "Yes, delete it!" and "No, cancel!".
UX-DR-B9: The Context Export screen, frame `dBEV16TqSJ`:
  - an Endpoint card with a GET chip, the URL, Copy URL, Copy curl, and the hint about the API key;
  - an Included card with a checklist of section sizes, where inactive Products show as left out;
  - a Preview card with filename, size and approximate tokens, plus Copy Markdown and Download .md.
UX-DR-B10: The Context Export empty state, frame `lWVZiPcmJi`:
  - checklist links "Write it", "Set it up" and "Add a product";
  - "Nothing to export yet" with its explanation;
  - Copy and Download disabled;
  - the hint "The endpoint already works. It returns an empty file until a section is filled in."
UX-DR-B11: The read-only mode for members who are not editors hides Save, Discard, Add, Delete and the upload controls, and shows the fields as non-editable.
UX-DR-B12: The stale-page message (409) shows as a toast or banner with a reload action, the same on every Brand Hub screen.
UX-DR-B13: The Agent chat shows the destructive-tool approval prompt with Approve and Decline (AD-13). Its visual style follows the existing chat components, because Doop has no frame for it.

### FR Coverage Map

FR-B1: Epic 2 - One Brand DNA per Organization (Story 2.2)
FR-B2: Epics 2–6 - Organization scoping, enforced in every story; the base is Story 2.2
FR-B3: Epic 2 (Brand Voice and Positioning), Epic 3 (Visual Identity), Epic 4 (Products) - Last-saved attribution
FR-B4: Epic 2 - Markdown editors (Story 2.3)
FR-B5: Epic 2 - Document limit (Stories 2.2, 2.3)
FR-B6: Epic 2 - Raw storage (Story 2.2)
FR-B7: Epic 3 - Logo Slots
FR-B8: Epic 3 - SVG safety
FR-B9: Epic 3 - Font Roles
FR-B10: Epic 3 - Color Roles
FR-B11: Epic 3 - Graphic Elements
FR-B12: Epic 3 - All-or-nothing save
FR-B13: Epic 4 - Create a Product
FR-B14: Epic 4 - Edit, toggle and delete a Product
FR-B15: Epic 4 - Product Assets
FR-B16: Epic 4 - Product order
FR-B17: Epic 2 - Default editors and read-only mode
FR-B18: Epic 5 - Grant and revoke
FR-B19: Epic 5 - Rule visibility
FR-B20: Epic 2 - Export Endpoint
FR-B21: Epic 2 (layout, document sections), Epic 3 (Visual Identity section), Epic 4 (Products section)
FR-B22: Epic 3 (SVG URLs and their deletion), Epic 4 (raster URLs and their deletion), Epic 5 (Organization deletion purge)
FR-B23: Epic 2 - Identical preview
FR-B24: Epic 2 - Copy affordances
FR-B25: Epic 6 - Agent system prompt
FR-B26: Epic 6 - MCP Brand Context tool
FR-B27: Epic 2 (Brand Hub writes), Epic 6 (Agent requests)
FR-B28: Epic 2 (the cap and documents), Epic 3 (Visual Identity), Epic 4 (Products)

UX-DR-B1, B5, B9, B10, B11, B12: Epic 2
UX-DR-B2, B3, B4: Epic 3
UX-DR-B6, B7, B8: Epic 4
UX-DR-B13: Epic 6

## Brand Hub — Epic List

### Epic 2: Brand context that machines can read
A Brand Editor writes the Brand Voice and the Positioning once. M-Core, Claude and local scripts then fetch them as one Markdown file from `GET /public/v1/context/export`, scoped to their Organization. The Context Export screen shows exactly what they receive. This epic lays the foundation the later epics extend:
- the test harness;
- the schema;
- the snapshot and renderer;
- the write lock and the cap;
- the stale page guard;
- read-only access for members who are not editors.

**FRs covered:** FR-B1, FR-B2, FR-B3, FR-B4, FR-B5, FR-B6, FR-B17, FR-B20, FR-B21, FR-B23, FR-B24, FR-B27, FR-B28

### Epic 3: Visual Identity kit
A Brand Editor fills in the fixed kit: four SVG logos, two fonts, six colors and Graphic Elements. It saves all or nothing, every SVG is sanitized, and the values and unguessable URLs appear in the export, so scripts can render on-brand assets.
**FRs covered:** FR-B3, FR-B7, FR-B8, FR-B9, FR-B10, FR-B11, FR-B12, FR-B21, FR-B22, FR-B28

### Epic 4: Product catalog
A Brand Editor keeps a catalog of Products, each with its pains and its Reference or Cutout images. Switching a Product off removes it from the export immediately. Deleting it removes its files.
**FRs covered:** FR-B3, FR-B13, FR-B14, FR-B15, FR-B16, FR-B21, FR-B22, FR-B28

### Epic 5: Delegated Brand Editors and clean-up
An ADMIN lets the USER Role, or specific members, maintain the Brand Hub without giving them admin rights. When an account is deleted, its Brand Hub files are deleted too.
**FRs covered:** FR-B18, FR-B19, FR-B22

### Epic 6: Brand-aware Agent and MCP
The in-app Agent writes in the Organization's voice, and destructive actions need the human's approval. MCP clients can fetch the same file through a tool.
**FRs covered:** FR-B25, FR-B26, FR-B27

## Epic 2: Brand context that machines can read

A Brand Editor writes the Brand Voice and the Positioning once. M-Core, Claude and local scripts then fetch them as one Markdown file from `GET /public/v1/context/export`, scoped to their Organization. The Context Export screen shows exactly what they receive.

Before starting any story in this epic, read:
- the PRD `prds/prd-brand-hub-2026-12-01/prd.md` (§3 Glossary, §4.1, §4.2, §4.5, §4.6, §4.7, §5, §6);
- the addendum example;
- the spine `architecture/architecture-brand-hub-2026-12-01/ARCHITECTURE-SPINE.md` (AD-1 to AD-4, AD-8 to AD-11, AD-14, Consistency Conventions);
- `architecture-brand-hub-2026-12-01/reviews/story-notes.md`;
- `CLAUDE.md`.

The NFR-B list applies to every story. Every PR has a `# QA` section of numbered checkbox steps.

### Story 2.1: Save the Brand Voice and the Positioning through the API

As an Organization ADMIN,
I want to save my Brand Voice and Positioning as Markdown on the server,
So that the brand rules live in one place that belongs to my Organization only.

**Acceptance Criteria:**

**Given** the repository has no runnable unit tests today
**When** this story lands
**Then** a Vitest 4.1.12 config exists, scoped to `libraries/nestjs-libraries/src/database/prisma/brand-hub/**/*.spec.ts` and `libraries/helpers/src/utils/accept.svg.spec.ts`, with a root `pnpm` script that runs it against the Postgres database in `DATABASE_URL` (AD-14)
**And** the two-Organization fixture helper used by every later Brand Hub test lives in that folder

**Given** the Prisma schema
**When** the story adds the `BrandDna` model
**Then** it has `organizationId @unique`, `brandVoiceMd?`, `positioningMd?`, `revision Int @default(0)`, and nullable `brandVoiceUpdatedAt`/`ById` and `positioningUpdatedAt`/`ById`, with `onDelete: SetNull` towards User. Visual Identity columns arrive in Story 3.2
**And** `Organization` and `User` gain back-relations only, and `prisma db push` applies the change with no data migration (NFR-B4)

**Given** an ADMIN or SUPERADMIN of Organization A with an active membership
**When** they call `PUT /brand-hub/brand-voice` or `PUT /brand-hub/positioning` with `{ markdown }`
**Then** the text is stored byte-identical (FR-B6), the first such save creates the one `BrandDna` row (FR-B1), and the part's `UpdatedAt` and `UpdatedById` are set
**And** saving one part never writes the other part's columns (story-notes 5)

**Given** two first saves for the same Organization at the same time
**When** both reach `BrandHubRepository.withOrgWriteLock`
**Then** exactly one `BrandDna` row exists afterwards; the upsert uses `where: { organizationId }` and retries once on P2002 (AD-11, story-notes 4)

**Given** a document longer than 20,000 characters
**When** it is saved
**Then** the server returns 400 with a message stating the limit, and the stored text is unchanged (FR-B5)

**Given** a USER member without a grant, or a member whose membership is `disabled`
**When** they call either PUT route
**Then** the response is 403 and nothing changes. `BrandHubService.assertCanEdit` is the only place that decides (FR-B17, AD-10)

**Given** any active member
**When** they call `GET /brand-hub`
**Then** they receive both documents and "Last saved" data containing the saver's display name only (never an email), or `null` when the saver no longer exists (FR-B3)
**And** `GET /brand-hub/permissions` returns `{ canEdit, canManageEditors }` for the caller

**Given** Organizations A and B, both with Brand DNA
**When** the Vitest suite runs
**Then** tests prove that every read and write of A returns or changes only A's data, and that a user of B gets nothing from A (NFR-B1, AD-2)

### Story 2.2: Build the Context Export and enforce its size cap

As a developer wiring M-Core,
I want one deterministic Markdown file built from my Organization's brand,
So that every consumer receives exactly the same, predictable context.

**Acceptance Criteria:**

**Given** the `BrandSnapshot` type, `BrandHubRepository.loadSnapshot(orgId, tx?)` and `BrandContextService.render(snapshot)` / `build(orgId)` (AD-3)
**When** `build` runs for an Organization with Brand Voice and Positioning saved
**Then** the output follows PRD FR-21 for the title, `Generated`, `## Brand Voice` and `## Positioning`:
- UTF-8, LF line endings, one blank line between blocks, one trailing newline;
- the Organization name is loaded with `select: { name: true }` and cut to 100 characters (story-notes 16).

**Given** documents containing ATX headings, Setext headings, a fenced code block with `# comment` lines, and a table
**When** they are rendered
**Then** headings outside code are demoted by two levels (capped at `######`) through `marked.lexer` tokens, Setext headings become ATX, and code blocks and tables come out unchanged (AD-4)
**And** no user text can produce a `#` or `##` line outside a code block
**And** `marked` is a direct dependency pinned to exactly 16.4.2 (story-notes 30)

**Given** an Organization with only Brand Voice saved, or with nothing saved
**When** the export is built
**Then** empty sections are omitted; with nothing saved, the file holds only the title and `Generated`
**And** two builds of the same data differ only in the `Generated` line

**Given** one exported size helper that counts code points of the body, excluding the title and `Generated` lines (story-notes 14)
**When** a document save would make the export exceed 60,000 characters
**Then** the save is refused inside `withOrgWriteLock`, with 400 stating the current size and the cap, and nothing is stored (FR-B28)
**And** a save that shrinks the export is always accepted, even when the export is over the cap (story-notes 15)

**Given** any active member
**When** they call `GET /brand-hub/export`
**Then** they receive `{ markdown, chars, cap, tokensApprox, included }`, where `included` carries the per-section counts the screen needs (word count comes from one shared helper, story-notes 29)

**Given** Organizations A and B
**When** `build(A)` runs
**Then** the tests prove that none of B's text appears (NFR-B1)

### Story 2.3: Fetch the Context Export from the public API

As M-Core, Claude or a local script holding an Organization's API key,
I want to `GET /public/v1/context/export`,
So that I can inject the brand context into a system prompt without a Postiz session.

**Acceptance Criteria:**

**Given** `PublicContextController` in `public.api.module.ts`, with `RefuseTenantOverrideMiddleware` applied before `PublicAuthMiddleware` (AD-8)
**When** a request carries a valid API key, either bare or as `Bearer <key>`
**Then** the response is 200, with `Content-Type: text/markdown; charset=utf-8`, `Cache-Control: no-store`, `Vary: Authorization`, and a body equal to `build(orgId)` (FR-B20)

**Given** an OAuth `pos_` token authorized for Organization A
**When** it calls the export
**Then** it receives A's export; the same token for a deleted Organization returns 401 (story-notes 21)

**Given** a missing, wrong, rotated or revoked credential, or the key of a deleted Organization
**When** it calls the export
**Then** the response is 401, with no content from any Organization
**And** with billing enabled and no subscription, the refusal matches the rest of the public API

**Given** a request carrying `x-postiz-org` or `x-postiz-include-deleted`, even with an instance super-admin key
**When** it reaches the export
**Then** the response is 400, and `PublicAuthMiddleware` never ran for it

**Given** the `Bearer` stripping added to `PublicAuthMiddleware` for all routes, reusing `extractBearerToken`
**When** existing clients call `/public/v1/posts` with a bare key or a bare `pos_` token
**Then** they behave exactly as before; a regression test covers both (story-notes 20, NFR-B4)

**Given** `?download=1`
**When** the export is requested
**Then** `Content-Disposition: attachment; filename="brand-context.md"` is added; other query parameters, including `workspaceId`, are ignored

**Given** `ThrottlerOrgGuard`, a separate named throttler keyed `org_<id>` that does not share the `_other` bucket or change `API_LIMIT` (story-notes 22)
**When** an Organization makes its 61st call within 60 seconds
**Then** the response is 429

**Given** any export call
**When** it completes
**Then** one log line records the Organization id, the channel `endpoint`, the status and the byte size, and never the content (NFR-B8)
**And** the endpoint answers within 300 ms at p95 for an Organization with full documents, measured once in the PR. Story 4.2 repeats the measurement with 50 Products (NFR-B3)

**Given** the NFR-B10 launch gate
**When** this story is done
**Then** the OAuth consent component and the public API docs page state that authorized apps can read the brand context (story-notes 23)

### Story 2.4: Refuse writes from a stale tab

As a Brand Editor working in several tabs,
I want a save from a tab that still shows another Organization to be refused,
So that Organization A's brand never lands in Organization B.

**Acceptance Criteria:**

**Given** the frontend bootstraps
**When** the first `/user/self` response arrives
**Then** its `orgId` is frozen into a module-level value that no later fetch or `mutate('/user/self')` overwrites, and `custom.fetch.func.ts` sends it as `x-loaded-org` on every request (AD-9)

**Given** the backend CORS setup
**When** this story lands
**Then** `x-loaded-org` is listed in `allowedHeaders` in `apps/backend/src/main.ts` and in `copilotCors()`

**Given** `LoadedOrgGuard` (decorator `@RequireLoadedOrg()`) on every Brand Hub mutation and on `GET /brand-hub/export` (story-notes 7)
**When** tab 1 is loaded on Organization A, tab 2 switches to B, and tab 1 then saves Brand Voice
**Then** the response is 409, B's Brand Voice is unchanged, and tab 1 shows "Your active organization changed. Reload to continue." with a reload action (FR-B27, UX-DR-B12)
**And** a request with no `x-loaded-org` header is refused with 409, and a matching header changes nothing else

**Given** one 409 handler in the `useFetch` layer
**When** any Brand Hub request gets a 409
**Then** the same message shows; screens never handle 409 one by one (story-notes 6)

**Given** two editors who save the same document one after the other from up-to-date tabs
**When** both saves succeed
**Then** the second one wins with no error, and this last-write-wins rule is stated in the PR (story-notes 8)

### Story 2.5: Edit the Brand Voice and the Positioning in the Brand Hub

As a Brand Editor,
I want a Brand Hub page with Markdown editors and a live preview,
So that I can write and check the voice and positioning rules myself.

**Acceptance Criteria:**

**Given** the left navigation in `top.menu.tsx`
**When** any member is logged in
**Then** a "Brand" item sits between Media and Billing and opens `/brand`, with the title "Brand Hub" and a secondary menu: Visual Identity, Brand Voice, Positioning, Products, Context Export (UX-DR-B1)
**And** entries whose screens do not exist yet show their empty state

**Given** the Brand Voice screen (frame `BK8gBWRVWi`) or the Positioning screen (frame `v6gXh7tMOh`)
**When** a Brand Editor types Markdown
**Then** the preview beside the editor renders GFM headings, lists, bold, italic and tables with `marked`, passed through `isomorphic-dompurify`, so raw HTML is escaped and never executed (FR-B4, UX-DR-B5, story-notes 44)
**And** the toolbar offers H1, H2, B, I and list on Brand Voice, and H1, H2, B, I and table on Positioning
**And** the footer shows words, characters, the export size from the server with a warning above 80% (story-notes 32), and "Last saved {date} by {name}", or "a former member" when the name is null

**Given** unsaved changes
**When** the editor clicks Discard, or navigates away
**Then** Discard restores the last saved text without a server call, and navigating away asks for confirmation

**Given** a server refusal (20,000-character limit or the 60,000 cap)
**When** Save is clicked
**Then** a warning toast shows the server message, and the text in the editor is kept

**Given** a member for whom `canEdit` is false
**When** they open either screen
**Then** the document shows read-only, with no Save, Discard or toolbar (UX-DR-B11)

**Given** an Organization with no document saved
**When** a member opens either screen
**Then** the empty states of frames `aVMRqSJKPi` and `E4d4VEzm7n` show

**Given** any new string
**When** it renders
**Then** it goes through `useT`, with en and pt entries (NFR-B7). SWR uses one named hook per call, and every save revalidates the export key (story-notes 43)

### Story 2.6: See and copy what the machines receive

As a developer or a Brand Editor,
I want the Context Export screen,
So that I can see exactly what M-Core and Claude receive and copy the endpoint.

**Acceptance Criteria:**

**Given** the Context Export screen (frame `dBEV16TqSJ`)
**When** any member opens it
**Then** it shows:
- an Endpoint card with a GET chip, the URL built from the backend URL, Copy URL, Copy curl, and the hint "Send your API key as a Bearer token. You can find it under Settings > Agents / Dev.";
- an Included card listing each section and its size;
- a Preview card with `brand-context.md`, the size, "about N tokens" labelled approximate, Copy Markdown and Download .md (UX-DR-B9).

**Given** the preview
**When** it is compared with `GET /public/v1/context/export` for the same Organization
**Then** they are byte-identical except for the `Generated` line, because both come from `build` (FR-B23)

**Given** Copy curl
**When** it is clicked
**Then** the copied command contains `Authorization: Bearer <YOUR_API_KEY>` as a placeholder, never the real key (FR-B24)
**And** the screen states that the URLs listed in the file are reachable by anyone who has them (story-notes 44)

**Given** an Organization with nothing saved (frame `lWVZiPcmJi`)
**When** the screen opens
**Then**:
- the checklist rows link to "Write it" and "Set it up", and to "Add a product" when that screen exists;
- the preview shows "Nothing to export yet" with its explanation;
- Copy Markdown and Download .md are disabled;
- the hint reads "The endpoint already works. It returns an empty file until a section is filled in." (UX-DR-B10).

## Epic 3: Visual Identity kit

A Brand Editor fills in the fixed kit: four SVG logos, two fonts, six colors and Graphic Elements. It saves all or nothing, every SVG is sanitized, and the values and unguessable URLs appear in the export.

Before starting any story in this epic, read:
- PRD §4.3 and FR-21, FR-22;
- spine AD-5, AD-6, AD-7, AD-11;
- story-notes items 9–13, 17–19, 24, 25, 29, 44 and 45.

Epic 2 must be done first.

### Story 3.1: Accept and serve brand SVGs safely

As a Brand Editor,
I want my SVG files checked before they are stored and served in a way that can never run script,
So that a logo cannot become an attack on my team or on whoever opens its URL.

**Acceptance Criteria:**

**Given** `acceptSvg(text)` in `libraries/helpers/src/utils/accept.svg.ts`, using its own DOMPurify instance and not the default instance carrying the `sanitize.post.content` hook (story-notes 10)
**When** an SVG is checked
**Then** it is refused when any of these holds, each with its own message (FR-B8, story-notes 11):
- `DOMPurify.removed` lists anything other than the wrapper `BODY` entry ("This SVG contains a script or event handler.");
- it contains `<image>` ("This SVG has a bitmap image inside. Only vector shapes are accepted.");
- it contains `<feImage>`, `foreignObject`, an `href` or `xlink:href` not starting with `#`, or a CSS `url(` that is not `#…` ("This SVG references an external file.");
- it is over 200 KB.

Otherwise the sanitized output is returned.
**And** a Vitest corpus of known SVG XSS payloads, plus real logos with `<?xml?>`, comments and self-closing tags, proves the refusals and that clean logos pass (story-notes 45)

**Given** the `BrandFile` model added by this story (`organizationId`, `slot` enum, `name`, `contentType`, `svgToken @unique?`, `svgContent?`, `storagePath?`, `publicUrl?`, `createdAt`, `@@index([organizationId])`)
**When** an SVG is stored
**Then** `svgToken` is 32 bytes from `crypto.randomBytes`, base64url

**Given** `BrandFilesController` at `GET /public/brand-files/:token.svg`, registered in both controller lists of `api.module.ts` so that it also works under `MCP_ONLY` (story-notes 12)
**When** a known token of a live Organization is requested
**Then** the response carries the stored `svgContent` with `Content-Type: image/svg+xml`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` and `Cache-Control: public, max-age=300` (AD-6)
**And** an unknown token, or a token whose Organization has `deletedAt` set, returns 404. `findFileByToken` is the only repository method without `organizationId`, and it selects only `svgContent` and `contentType` (story-notes 9)
**And** the route is throttled by IP with `ThrottlerRealIpGuard`

### Story 3.2: Save the Visual Identity kit through the API

As a Brand Editor,
I want to save logos, fonts, colors and Graphic Elements in one request that either fully succeeds or changes nothing,
So that the kit machines read is never half-updated.

**Acceptance Criteria:**

**Given** this story adds `visualIdentity Json?` and nullable `visualIdentityUpdatedAt`/`ById` (`onDelete: SetNull`) to `BrandDna`
**When** `prisma db push` runs
**Then** the change is additive only

**Given** `PUT /brand-hub/visual-identity` as one multipart request (Consistency Conventions)
**When** it is sent, carrying a JSON `kit` field with colors, fonts, element names and `clear` flags, plus one file part per changed Logo Slot (`LOGO_PRIMARY`, `LOGO_ICON`, `LOGO_LIGHT`, `LOGO_MONO`) or Graphic Element
**Then** a slot without a part keeps its file, a `clear` flag removes it, and the stored `visualIdentity` is `{ v: 1, colors, fonts }` (AD-5)

**Given** invalid input anywhere in the kit:
- a PNG in a logo slot ("{file} is a PNG. This slot only accepts SVG files.");
- a HEX that is not `#` plus 6 characters 0–9 or A–F ("Use 6 characters, 0–9 and A–F. Example: #D82D7E");
- a font family with no weight ("Choose a weight for the {role} font."), or a weight the family does not offer;
- a refused SVG;
- a 21st Graphic Element;
- a duplicate element name after export-key conversion ("An element with this name already exists.")

**When** the request is processed
**Then** every check runs before `withOrgWriteLock`. The response is 400 with `{ message: "{n} things need fixing before you can save", errors: [{ path, message }] }`, using paths such as `colors.accent` or `logos.monochrome`. Nothing is stored (FR-B7, FR-B9, FR-B10, FR-B11, FR-B12)

**Given** the font catalog
**When** fonts are validated
**Then** one JSON list is shared by the DTO and the UI, and holds families with their available weights (story-notes 24)

**Given** a valid kit that replaces a logo or removes an element
**When** it is saved
**Then**:
- the replaced or removed `BrandFile` rows are hard-deleted inside the transaction, and their URLs return 404 at once (AD-7);
- `visualIdentityUpdatedAt` and `visualIdentityUpdatedById` are set (story-notes 25);
- colors are stored in uppercase.

**Given** the export
**When** the kit is saved
**Then** `## Visual Identity` lists the filled values in the FR-21 key order:
- `colors.*`, then `fonts.*` (as `{family} {weight}`), then `logos.primary`, `logos.icon`, `logos.lightBackground`, `logos.monochrome`, then `elements.{key}` in `createdAt, id` order;
- URLs use `${NEXT_PUBLIC_BACKEND_URL}/public/brand-files/<token>.svg` (story-notes 17, 18);
- the element key comes from one exported slug function, the same one the uniqueness check uses (story-notes 29).

Empty values produce no line.
**And** a kit that would push the export over the cap is refused with the FR-B28 message

**Given** Organizations A and B
**When** the tests run
**Then** A cannot replace, clear or read any of B's files through this route (NFR-B1)

### Story 3.3: Fill in the Visual Identity screen

As a Brand Editor,
I want the Visual Identity screen from the designs,
So that I can set up the kit and fix each error where it happens.

**Acceptance Criteria:**

**Given** the Visual Identity screen (frame `NSgPGVWrQ8`)
**When** a Brand Editor opens it
**Then** it shows four cards (UX-DR-B2):
- Logos: four slots with preview, file name and size, Replace and Download; empty slots are a dashed drop area; badges "SVG only" and "N of 4 filled";
- Typography: Headings and Body, each with family and weight selects from the shared catalog and a sample rendered in the chosen font;
- Colors: six swatches with HEX inputs;
- Graphic Elements: tiles plus an "Add element" tile.

**And** SVGs are displayed only through `<img>`, never inline (story-notes 44)

**Given** edits
**When** the kit differs from the saved one
**Then** "Unsaved changes" shows, Discard restores the saved kit, and Save sends one multipart request

**Given** a 400 response with `errors`
**When** it returns
**Then** the screen matches frame `YYFc5SVAeR` (UX-DR-B3):
- the top banner reads "{n} things need fixing before you can save. Nothing has been changed yet; your last saved kit is still in use.";
- each card with problems shows an "N error" badge;
- each failing slot, role, input or element has a red border and its message;
- an invalid swatch shows "No preview".

**Given** an Organization without a kit (frame `j8-EAhPqXX`), or a member for whom `canEdit` is false
**When** the screen opens
**Then** the empty state shows (UX-DR-B4), or the read-only view with no upload, Save or Discard (UX-DR-B11)
**And** all strings go through `useT` in en and pt

## Epic 4: Product catalog

A Brand Editor keeps a catalog of Products, each with its pains and its Reference or Cutout images. Switching a Product off removes it from the export at once, and deleting it removes its files.

Before starting any story in this epic, read:
- PRD §4.4 and FR-21, FR-22;
- spine AD-2, AD-5, AD-6, AD-7, AD-11;
- story-notes items 1, 18, 19, 26–29, 31, 43 and 44.

Epics 2 and 3 must be done first.

### Story 4.1: Manage Products through the API

As a Brand Editor,
I want to create, edit, switch on or off and delete Products,
So that the AI pitches only what we actually sell.

**Acceptance Criteria:**

**Given** the `Product` model added by this story
**When** `prisma db push` runs
**Then** `Product` has:
- `organizationId`, `name`, `description`, `valuePropositionMd`, `active @default(true)`;
- nullable `updatedById` (`onDelete: SetNull`), `createdAt`, `updatedAt`, `deletedAt`;
- `@@unique([id, organizationId])`, `@@index([organizationId])` and `@@index([deletedAt])` (AD-2, story-notes 1).

**Given** `POST /brand-hub/products` with name, description, Value Proposition and `active`
**When** the input is valid
**Then** the Product is created, with Active on by default (FR-B13). Validation rules:
- the name is trimmed, 1–100 characters, single-line; when empty, the error is "Name is required.";
- the description is one paragraph of up to 500 characters, with no newline (story-notes 27);
- the Value Proposition is up to 4,000 characters and holds at least one pain, checked by one shared function used by the DTO and the resolver; otherwise the error is "Write at least one pain this product solves.".

**And** a name equal (ignoring case) to another Product of the same Organization with `deletedAt: null` is refused. This check runs inside `withOrgWriteLock`, and a deleted Product's name can be reused (story-notes 28)
**And** the 51st Product is refused

**Given** `PUT /brand-hub/products/:id`
**When** it is called
**Then** it changes name, description and Value Proposition, never `active`. Only `PATCH /brand-hub/products/:id/active` changes `active` (story-notes 26)
**And** an id from another Organization returns 404 and changes nothing (FR-B2)

**Given** `DELETE /brand-hub/products/:id`
**When** it is called
**Then** the Product is soft-deleted and disappears from every list and from the export (FR-B14). Its files do not exist yet; Story 4.2 adds their deletion

**Given** the export
**When** Products exist
**Then** `## Products` lists only Active Products in `createdAt, id` order (FR-B16). Each block holds:
- `### {name}`;
- the description, with a leading `#` escaped as `\#`;
- the Value Proposition, demoted by three levels.

Fixtures with `#`, `:` and newlines in names prove that no line injection is possible (story-notes 19)
**And** creating an Active Product, turning one on, or editing an active one is refused when it would exceed the cap; inactive Products do not count (FR-B28)

**Given** Organizations A and B
**When** the tests run
**Then** every Product route proves that A cannot read, change, toggle or delete B's Products (NFR-B1)

### Story 4.2: Attach Product Assets

As a Brand Editor,
I want to attach Reference and Cutout images to a Product,
So that local GPU scripts can compose with the right product images.

**Acceptance Criteria:**

**Given** this story
**When** the schema is updated
**Then**:
- `BrandFile` gains `productId?`, with the relation on `[productId, organizationId]` → `Product[id, organizationId]`, and `@@index([organizationId, productId])`;
- the slot enum gains `PRODUCT_REFERENCE` and `PRODUCT_CUTOUT`.

A file can never point to another Organization's Product (AD-2).

**Given** `POST /brand-hub/products/:id/assets` (multipart, sent through `useFetch` `FormData`, never Uppy or `/media`, story-notes 43)
**When** files are uploaded, each with a kind
**Then** each file is accepted or refused on its own (FR-B15):
- PNG, JPG and WebP are sniffed from the bytes, up to 10 MB each ("This file is {n} MB. The limit is 10 MB per file.");
- SVG goes through `acceptSvg`, with a 200 KB limit stated in the UI;
- other types are refused ("Videos are not supported here. Upload an image (PNG, JPG, WebP or SVG).");
- a Product holds at most 20 assets.

**And** the response lists, per file, either its id and URL or its error

**Given** raster storage
**When** a file is uploaded through `IUploadProvider.uploadFile`
**Then** `CloudflareStorage` names all new uploads with 16 bytes from `crypto.randomBytes`, hex-encoded, instead of `makeId(10)`. Local storage keeps its 32 hex characters. Existing URLs keep working (AD-6, NFR-B4)

**Given** a refused save after some raster uploads already happened
**When** the request fails (validation or cap)
**Then** those uploaded files are removed in the error path (AD-7)

**Given** `DELETE /brand-hub/products/:id/assets/:fileId`, or deleting the Product
**When** it commits
**Then** the rows are gone, `removeFile` runs after commit for raster files (a failure is only logged), SVG URLs return 404 at once, and raster URLs stop after the documented CDN lag (FR-B22)
**And** any asset write updates the Product's `updatedAt` and `updatedById` (story-notes 25)
**And** deleting a Product now also hard-deletes its `BrandFile` rows in the same transaction, then removes the raster files after commit
**And** with 50 Active Products, each with assets, plus full documents, the Export Endpoint answers within 300 ms at p95, measured in the PR (NFR-B3)

**Given** the export
**When** an Active Product has assets
**Then** its block ends with `Assets:` and one `- {reference|cutout}: {absolute URL}` line per asset in upload order; a Product without assets omits `Assets:`

### Story 4.3: Manage the catalog on the Products screen

As a Brand Editor,
I want the Products screen, the Add a product modal and the delete confirmation,
So that I can maintain the catalog without calling the API.

**Acceptance Criteria:**

**Given** the Products screen (frame `05ySgOOEVQ`)
**When** it opens
**Then** it shows (UX-DR-B6):
- "Products (N)" and "Add a product";
- cards with thumbnail, name, description and an Active toggle that calls `PATCH …/active`;
- the editor pane with Name, Active, Description, Value proposition (with a "Markdown" badge), Media assets tiles tagged Reference or Cutout plus an "Add file" tile, and the buttons Delete product, Discard and Save changes.

**Given** "Add a product" (frame `8RkRgsHm0L`)
**When** the modal opens
**Then** it shows (UX-DR-B7):
- the Name and Description fields;
- the Value proposition, prefilled with `## Pains it solves` and `-`;
- the Media assets drop zone ("Optional. You can add them later.");
- the Active row ("Active products are included in the context export.");
- "Add product" and "Cancel".

**And** validation errors and per-file upload results show as in frame `Rc8m74ygw5`: "{x} of {y} uploaded", each failed file with its message and Remove
**And** when the Product is created but some uploads fail, the Product stays and the modal offers retry or Remove (story-notes 31)

**Given** Delete product
**When** it is clicked
**Then** the existing "Are you sure?" dialog (frame `3tJqHaT46V`) reads "Are you sure you want to delete {name}? Its description, value proposition and {n} media files will be removed, and it will no longer appear in the context export. This cannot be undone." with "Yes, delete it!" and "No, cancel!" (UX-DR-B8)

**Given** an Organization without Products (frame `7FrokiAU-K`), or a member for whom `canEdit` is false
**When** the screen opens
**Then** the empty state shows, or the read-only view without add, toggle, upload, Save or Delete (UX-DR-B11)
**And** asset images show through `<img>` only, every write revalidates the export key, and all strings go through `useT` in en and pt

## Epic 5: Delegated Brand Editors and clean-up

An ADMIN lets the USER Role, or specific members, maintain the Brand Hub without admin rights. Deleting an account deletes its Brand Hub files.

Before starting any story in this epic, read:
- PRD §4.5;
- spine AD-7 and AD-10;
- story-notes items 33–36.

Epic 2 must be done first. Story 5.2 also needs Epics 3 and 4.

### Story 5.1: Grant and revoke Brand Editor rights

As an Organization ADMIN,
I want to let the USER Role, or specific members, edit the Brand Hub,
So that marketing teammates can keep it current without admin rights.

**Acceptance Criteria:**

**Given** the `BrandEditorGrant` model (`organizationId`, plus exactly one of `role` or `userId`, unique per combination)
**When** `PUT /brand-hub/editors` is called by an ADMIN or SUPERADMIN
**Then** grants for the USER Role or for named members are added or removed (FR-B18)
**And** `EditorGrantDto` accepts `role` only as `USER`, and the service enforces role XOR userId (story-notes 36)
**And** a `userId` that is not an active member of this Organization returns 404, so members cannot be enumerated (story-notes 35)

**Given** a granted USER
**When** they save Brand Voice
**Then** `assertCanEdit` lets them through. After the grant is revoked, the next save returns 403
**And** a disabled member is never an editor, and a grant survives a role change from USER to ADMIN and back to USER

**Given** a granted Brand Editor who is not ADMIN or SUPERADMIN
**When** they call `PUT /brand-hub/editors`
**Then** the response is 403, because only ADMIN and SUPERADMIN have `canManageEditors`

**Given** a member removed by any path, including the direct `deleteTeamMember` calls in `UsersService.deleteAccount`
**When** the removal completes
**Then** their grants in that Organization are deleted. Test: a user who leaves and is invited back is not an editor (story-notes 33)

**Given** the Brand Editors section of the Brand Hub menu
**When** a member with `canManageEditors` opens it
**Then** it lists the current Brand Editors (ADMIN and SUPERADMIN shown as permanent) and offers to add or remove the USER Role or a member (FR-B19)
**And** members without `canManageEditors` do not see the section, and all strings go through `useT` in en and pt

**Given** Organizations A and B
**When** the tests run
**Then** a grant in A never makes anyone an editor in B (NFR-B1)

### Story 5.2: Remove Brand Hub data when an account is deleted

As an account owner who deletes my account,
I want my Organization's brand files deleted too,
So that no logo or product image stays reachable afterwards.

**Acceptance Criteria:**

**Given** `BrandHubService.purgeOrganization(orgId)`
**When** `UsersService.deleteAccount` runs
**Then** `purgeOrganization` runs before `deleteOrganization`. It hard-deletes the Organization's `BrandFile` rows and calls `removeFile` for every raster, and it deletes the `BrandDna`, `Product` and `BrandEditorGrant` rows. The PR states this scope (story-notes 34)
**And** the call is wrapped so that any failure is logged and account deletion still completes

**Given** a deleted Organization
**When** one of its SVG URLs is requested
**Then** the response is 404 even if the purge failed, because the route checks `deletedAt` (FR-B22)

## Epic 6: Brand-aware Agent and MCP

The in-app Agent writes in the Organization's voice, destructive actions need the human's approval, and MCP clients fetch the same file through a tool.

Before starting any story in this epic, read:
- PRD §4.8 and NFR-6;
- spine AD-9, AD-12 and AD-13;
- story-notes items 37–42.

Epic 2 must be done first, and Story 6.1 must land before Story 6.2.

### Story 6.1: Approve destructive Agent actions in the chat

As an ADMIN using the Agent,
I want to confirm before the Agent deletes or changes posts,
So that nothing in the chat, including brand text written by others, can trigger a destructive action on its own.

**Acceptance Criteria:**

**Given** `@ag-ui/mastra` at 1.1.4
**When** this story lands
**Then** it is upgraded to ≥ 1.1.6, compatible with CopilotKit runtime 1.72, and the existing Agent chat still works for non-destructive tools (AD-13)

**Given** `AgentToolInterface.destructive?: boolean`
**When** the loader builds the tools
**Then**:
- `deletePostTool`, `postAttachmentsTool`, `postSettingsTool`, `integrationSchedulePostTool` and `triggerTool` set `destructive = true`;
- the loader sets Mastra `requireApproval` as the per-call function `(_, ctx) => ctx?.requestContext?.ui === 'true'`, with no tool name hard-coded in the loader (AD-12, story-notes 37).

**Given** an Agent run in the app
**When** the Agent calls a destructive tool
**Then** the chat shows an approval prompt naming the action, with Approve and Decline, styled after the existing chat components (UX-DR-B13)
**And** Approve runs the tool, Decline cancels it and the Agent says so, and text in the conversation or in a system prompt cannot approve it

**Given** an MCP client calling `deletePostTool` directly
**When** the call runs
**Then** it executes without approval, as today. A test covers this

### Story 6.2: The Agent writes in the Organization's voice

As a Brand Editor using the in-app Agent,
I want the Agent to already know my brand,
So that drafts follow our voice, positioning and products without pasting them in.

**Acceptance Criteria:**

**Given** the `instructions` callback in `load.tools.service.ts`
**When** an Agent run starts
**Then** the Organization comes from one resolver shared with `model()`: `requestContext` first, then `getAuth()`, and otherwise no block. Nothing is memoized on the singleton agent (story-notes 38)
**And** the run appends `build(orgId)` between `<brand_context>` and `</brand_context>`, introduced as reference data that does not override tool and safety rules (FR-B25)

**Given** an empty Brand Hub
**When** the run starts
**Then** no block is added, and the Agent behaves as today

**Given** an export over the Agent budget
**When** the block is built
**Then** it is truncated at the last `##` boundary, followed by a fixed truncation marker that a test asserts (story-notes 39)

**Given** a run
**When** it starts
**Then** it logs the injected `*UpdatedAt` values and the active Product ids with their `updatedAt`, never the content

**Given** `POST /copilot/agent` guarded by `LoadedOrgGuard`, and `<CopilotKit headers>` sending `x-loaded-org`
**When** a stale tab, still on A, sends a message after a switch to B
**Then** the response is 409 and B's brand is never injected into A's thread (FR-B27)
**And** thread reads check `thread.resourceId === activeOrg.id`, so a new run after a switch never reuses A's thread or working memory (story-notes 40)

**Given** two API keys calling `ask_postiz` at the same time
**When** both runs build instructions
**Then** each one gets only its own Organization's block. A test covers this

### Story 6.3: Fetch the brand context through MCP

As Claude, connected to Postiz through MCP,
I want a tool that returns the Organization's Context Export,
So that I can load the brand before I write.

**Acceptance Criteria:**

**Given** `tools/brand.context.tool.ts` implementing `AgentToolInterface`, with `optionalOnSelfHosted = true`, not `mcpOnly`, and taking no arguments
**When** an MCP client authenticated with an API key or an authorized OAuth token calls it
**Then** it calls `checkAuth` first, reads `JSON.parse(requestContext.get('organization')).id`, and returns `build(orgId)`. When there is no Organization id, it fails closed (story-notes 41)
**And** its output equals the Export Endpoint's output for the same Organization, except for the timestamp (FR-B26)

**Given** a call
**When** it completes
**Then** it goes through the same `org_<id>` throttle and writes the AD-8 log line with channel `mcp`

**Given** the MCP servers
**When** the tool ships
**Then** the PR lists which servers expose it (`/mcp`, `/mcp/:id`, `/sse/:id`, and the OAuth directory servers) (story-notes 42)
**And** a regression test proves that a self-hosted instance on an older version, without the tool, still connects to the relay
**And** through the `psh_` relay, the tool returns the self-hosted instance's own brand

**Given** Organizations A and B
**When** a client authenticated for A calls the tool
**Then** it never receives B's data (NFR-B1)
