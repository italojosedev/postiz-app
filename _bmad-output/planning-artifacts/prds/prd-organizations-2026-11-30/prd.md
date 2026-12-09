---
title: "PRD — Organizations"
status: final
implementation_status: "partial: sections 4 and 5 built, section 6 not started"
created: 2026-11-30
updated: 2026-12-01
baseline: ../prd-postiz-app-2026-11-30/prd.md
baseline_branch: dev (545bcb60)
design_canvas: https://doop.design/c/qgnn0tOIMN
audience: coding agents
---

# PRD — Organizations

## 0. Purpose and how to use this document

This PRD describes the Organizations module of this Postiz fork, screen by screen, from the designs on the Doop canvas. It has two parts:

- **Built** (sections 4 and 5): how a person gets into an Organization, works inside one, and how the team is managed. Every screen here exists in code. Do not rebuild or duplicate it; extend it.
- **To build** (section 6): creating an additional Organization from inside the app.

How to use it:

1. Find the screen you are touching in section 3 and open its frame on the canvas.
2. Read its requirements. A requirement marked **Built** names the code that implements it. A requirement marked **New** has no code yet.
3. Before writing code, read baseline sections 5 (reuse map) and 6 (project rules). `CLAUDE.md` applies in full.

Conventions:

- Terms (Organization, User, Membership, Role, Tier, Policy, Channel, member, admin, operator) are defined in the baseline PRD, section 3.
- `FE/` = `apps/frontend/src/`, `BE/` = `apps/backend/src/`, `LIB/` = `libraries/nestjs-libraries/src/`.
- `FR-n` is a baseline requirement, already built. `FR-On` is a requirement of this PRD.
- `[ASSUMPTION]` marks a default the product owner has not confirmed; all are listed in section 9. Implement the default unless section 9 says otherwise.
- Facts were read from the code on branch `dev`. Nothing was executed.
- Where a frame and the code disagree on a built screen, the code is the reference.

## 1. What an Organization is

The Organization is the tenant. Every Channel, Post, media file, setting, API key and subscription belongs to exactly one. A User can be a member of several, with a different Role in each, and acts inside one at a time: the active Organization.

Problem this module solves: one login for people who work for several companies, brands or clients, with full separation of data and billing between them.

Gap today: an Organization is born only at registration or through the partner interface (FR-89). A User cannot create a second one without a second account. Section 6 closes that gap.

## 2. Users and journeys

- **UJ-O1. Daniel registers and gets his Organization.** He signs up with email, password and company name "Acme Studio". The account and the Organization are created together and he is its Super Admin. He activates by email, then the onboarding offers to connect Channels, connect an AI agent and watch the tutorial.
- **UJ-O2. Daniel invites Marta.** In Settings > Teams he adds her email with Role Admin. She opens the link, signs in or registers, and Acme Studio appears in her switcher.
- **UJ-O3. Marta switches Organization.** She hovers the Organization name in the top bar, clicks "Northwind Agency (Admin)", and the app reloads inside it.
- **UJ-O4. Daniel authorizes an external app.** The consent screen names the Organization that will be granted access: the active one.
- **UJ-O5. Daniel creates a second Organization (new).** From the switcher he clicks "Create organization", types "Brightside Bakery", and lands inside it as Super Admin.

## 3. Screen map

Canvas: https://doop.design/c/qgnn0tOIMN

Page "Auth & Organizations": https://doop.design/c/qgnn0tOIMN?page=vNMZGgk4vV

| Frame | Frame id | State | Requirements | Matches code |
|---|---|---|---|---|
| Auth — Sign In | `70mmRlETOK` | Built | FR-O-B1 | Yes |
| Auth — Sign Up (Company creates the organization) | `8q7jEIE9R9` | Built | FR-O-B2, B3 | Yes |
| Auth — Forgot Password | `HdGkWkSMU0` | Built | FR-O-B4 | Yes |
| Auth — Activate your account | `OVUyTmLgrK` | Built | FR-O-B5 | Yes |
| Organizations — Switcher open (top bar) | `pfTbxYmZjL` | Built | FR-O-B6, B7 | Yes |
| Organizations — Settings · Teams · Add Member | `ZuEDZzcUKl` | Built | FR-O-B8 to B11 | Yes |
| Onboarding — Step 1 · Connect Channels | `ShlGW-0WAy` | Built | FR-O-B12 | Yes |
| Onboarding — Step 2 · Connect Agents | `-Ys52aIdAy` | Built | FR-O-B12 | Yes, after fixing the button label to "Continue / Skip" |
| Onboarding — Step 3 · Watch Tutorial | `f7RaaHoNAm` | Built | FR-O-B12 | Yes |
| OAuth — Authorize app (consent) | `Jy7hIMPEl7` | Built | FR-O-B13 | Yes |
| Public post preview — /p/[id] | `brKZOVX1bX` | Built | Outside this module (FR-66); no Organization behaviour | Yes |

Page "New features": https://doop.design/c/qgnn0tOIMN?page=hPEBVu7THb

| Frame | Frame id | State | Requirements |
|---|---|---|---|
| New org — 1 · Entry in the organization switcher | `aTMRkXiYqA` | New | FR-O9 |
| New org — 1b · Switcher with a single organization | `kdN9sUmQNf` | New | FR-O10 |
| New org — 2 · Create Organization | `u5eni_TVkr` | New | FR-O1, O2, O11 |
| New org — 3 · Create Organization · Validation error | `khEZSIWlfi` | New | FR-O2 |

## 4. Built: getting into an Organization

- **FR-O-B1. Sign in.** Email and password, or an external identity. Which identity buttons show depends on instance configuration (Google is the one drawn). A User whose account is not activated is told so and can resend the activation email. Links: Sign Up, Forgot password. *Where:* `FE/components/auth/login.tsx`, `POST /auth/login`. Baseline FR-1, FR-2.
- **FR-O-B2. Sign up creates the Organization.** Fields: Email, Password (3 to 64 characters), Company (3 to 128 characters). One write creates the Organization named after Company, the User, and a `SUPERADMIN` Membership, with a generated encrypted API key, `allowTrial: true` and `isTrailing: true`. *Where:* `FE/components/auth/register.tsx`, `POST /auth/register`, `LIB/dtos/auth/create.org.user.dto.ts`, `OrganizationRepository.createOrgAndUser`. Baseline FR-1.
- **FR-O-B3. Registration switch.** With `DISABLE_REGISTRATION=true`, registration is refused once one Organization exists. *Where:* `AuthService.canRegister` in `BE/services/auth/auth.service.ts`. Baseline FR-4.
- **FR-O-B4. Forgot password.** The User enters an email and receives a reset link; the screen then confirms it was sent. *Where:* `FE/components/auth/forgot.tsx`, `forgot-return.tsx`, `POST /auth/forgot`, `POST /auth/forgot-return`. Baseline FR-3.
- **FR-O-B5. Activation.** When an email provider is configured and the User registered with email and password, the account starts inactive and the screen asks them to check their email, with a resend form. Without an email provider, or with an external identity, the account is active at once. *Where:* `FE/components/auth/activate.tsx`, `after.activate.tsx`, `POST /auth/activate`, `POST /auth/resend-activation`.

## 5. Built: working inside an Organization

### 5.1 Active Organization and switcher

- **FR-O-B6. Active Organization.** Each request runs in one Organization: the one named by the `showorg` cookie if the User is a non-disabled member of it; otherwise the first Organization with a subscription; otherwise the first. A `showorg` value the User cannot use is refused and cleared. *Where:* `BE/services/auth/auth.middleware.ts`. Baseline FR-5.
- **FR-O-B7. Switcher.** The top bar shows the active Organization's name. On hover it lists the User's other Organizations, each followed by "(Super-Admin)", "(Admin)" or "(User)". Clicking one calls `POST /user/change-org` and reloads. The switcher renders nothing when the User has exactly one Organization. It also appears, always open, on the plan screens. *Where:* `FE/components/layout/organization.selector.tsx`, `GET /user/organizations`, `POST /user/change-org` in `BE/api/routes/users.controller.ts`.

### 5.2 Team

- **FR-O-B8. Team list.** Settings > Teams lists members as a name taken from the email, and the Role. The tab exists only when the Tier includes `team_members` and the viewer's Role is not `USER`. *Where:* `FE/components/layout/settings.component.tsx`, `FE/components/settings/teams.component.tsx`, `GET /settings/team`. Baseline FR-9.
- **FR-O-B9. Add member.** Modal with Email, Role ("Select Role", User, Admin) and the checkbox "Send invitation via email?". Ticked: the button is "Send Invitation Link" and an email goes out. Unticked: Email disappears, the button is "Copy Link" and the link goes to the clipboard. The link is valid for 2 days. `SUPERADMIN` cannot be granted by invitation. *Where:* `AddMember` in `teams.component.tsx`, `POST /settings/team`, `LIB/dtos/settings/add.team.member.dto.ts`, `OrganizationService.inviteTeamMember`.
- **FR-O-B10. Accept invitation.** Opening the link (`/?org=…`) and signing in or registering adds the Membership. It is refused when the invitation was already used, when the person is already a member, or, with billing enabled, when the Organization is on Tier `STANDARD`. *Where:* `POST /user/join-org`, `OrganizationRepository.addUserToOrg`, `apps/frontend/src/proxy.ts`. Baseline FR-10.
- **FR-O-B11. Remove member.** A "Remove" button shows only on members whose Role is lower than the viewer's; a confirmation dialog precedes the call. *Where:* `DELETE /settings/team/:id`, `OrganizationService.deleteTeamMember`.

### 5.3 First run and consent

- **FR-O-B12. Onboarding.** After registration or activation the server sends the `onboarding` header and the app opens `/launches?onboarding=true` (`/analytics?onboarding=true` when `isGeneral` is false): a three-step modal. Step 1 connects Channels (button "Continue", or "Continue without channels" when none is connected). Step 2 shows how to connect an AI agent by MCP or CLI (button "Continue / Skip"). Step 3 plays the tutorial (button "Get Started"). *Where:* `FE/components/onboarding/onboarding.modal.tsx`, `FE/components/layout/layout.context.tsx`, `BE/api/routes/auth.controller.ts`.
- **FR-O-B13. Consent names the Organization.** When an external app asks for access, the consent screen lists what it may do and states "Access will be granted to the organization {active Organization}". *Where:* `FE/components/oauth/authorize.component.tsx`. Baseline FR-85.

### 5.4 Other built behaviour with no dedicated frame

- One API key per Organization, visible to admins, rotatable (FR-13).
- Billing, Tier and credits are per Organization (baseline 4.14). With billing enabled, an Organization on Tier `FREE` sees only the plan screen (`FirstBillingComponent`), which allows 0 Channels until a plan is chosen.
- Deleting an account deletes every Organization where the User is the only `SUPERADMIN` and removes the User from the others (FR-7).
- `Organization.description` exists in the schema; nothing reads or writes it.

## 6. To build: create an additional Organization

### 6.1 Create

- **FR-O1. Create endpoint.** A logged-in, activated User can create an Organization by sending a name. The server creates the Organization and a `SUPERADMIN` Membership for the caller in one write. The response contains only the new Organization id.
- **FR-O2. Name validation.** A trimmed string of 3 to 128 characters, the same rule as Company at sign-up. Duplicate names are allowed, as today. Validation runs in the browser with the same DTO (`classValidatorResolver`, as `AddMember` does) and again on the server. The error shows under the field and the submit button is disabled (frame `khEZSIWlfi`).
- **FR-O3. Initial state.** A generated encrypted API key (same call as registration), no subscription, no Channels, Posts, media, customers, settings or agent settings, default `shortlink`, and the creator as the only member. Nothing is copied from the Organization the User was in.
- **FR-O4. No second trial.** `[ASSUMPTION]` Created with `allowTrial: false` and `isTrailing: false`. Otherwise every extra Organization would grant a new 7-day trial.
- **FR-O5. Who may create.** `[ASSUMPTION]` Any activated User, whatever their Role in the active Organization. `DISABLE_REGISTRATION` does not block it: that switch keeps new people out of the instance, and the creator is already inside.
- **FR-O6. Abuse limit.** The endpoint is rate limited by a route-level guard keyed by the User id, added beside `ThrottlerRealIpGuard` in `libraries/nestjs-libraries/src/throttler/throttler.provider.ts` and applied with `@UseGuards` and `@Throttle` as the Farcaster routes in `auth.controller.ts` do. The global guard only acts on public post and comment routes, and `ThrottlerRealIpGuard` counts by IP address, so neither fits as is. `[ASSUMPTION]` 5 creations per User per hour; no cap on the total per User.

### 6.2 After creating

- **FR-O7. Switch at once.** On success the frontend calls the existing `POST /user/change-org` with the new id, as `changeOrg` does in the switcher. No new cookie logic.
- **FR-O8. Landing.** `[ASSUMPTION]` The frontend then opens the onboarding address the app already uses after registration: `/launches?onboarding=true`, or `/analytics?onboarding=true` when `isGeneral` is false (same rule as `FE/components/layout/layout.context.tsx`), so the existing onboarding (FR-O-B12) runs for the empty Organization. With billing enabled the existing plan screen shows first, because the new Organization is on Tier `FREE`; its switcher lets the User go back. No new landing screen.

### 6.3 Switcher changes

- **FR-O9. Entry point.** The top-bar switcher gains a last row, "Create organization", separated from the list by a line (frame `aTMRkXiYqA`). It opens the create modal through `useModals`.
- **FR-O10. Single Organization.** With one Organization the top-bar switcher still renders: the name, and on hover the line "{name} is your only organization" plus the create row (frame `kdN9sUmQNf`). The always-open placements on the plan screens keep today's behaviour and do not show the create row.
- **FR-O11. Create modal.** Title "Create Organization"; subtitle "A separate workspace for another company, brand or client."; one `Input` "Organization name"; three statements; buttons "Create Organization" and "Cancel" (frame `u5eni_TVkr`). The statement "Billing is separate from {active name}. You choose a plan for it after creating it." shows only when `billingEnabled` is true. A server refusal shows a warning toast with the server message, as `AddMember` does.
- **FR-O12. Translations.** Every new string goes through `useT` with a key and an English default, with entries in `libraries/react-shared-libraries/src/translation/locales/en/translation.json` and `…/pt/translation.json`.

### 6.4 Where to build it

| Layer | What | Where | Pattern to copy |
|---|---|---|---|
| DTO | `CreateOrganizationDto { name }`: `IsString`, `MinLength(3)`, `MaxLength(128)` | `LIB/dtos/settings/` | `add.team.member.dto.ts` |
| Controller | `POST /user/organizations` | `BE/api/routes/users.controller.ts` | `joinOrg`, next to `GET /user/organizations` |
| Service | `createOrganization(userId, name)` | `LIB/database/prisma/organizations/organization.service.ts` | `createOrgAndUser` |
| Repository | `organization.create` with `users: { create: { role: SUPERADMIN, user: { connect: { id } } } }` and `select: { id: true }` | `LIB/database/prisma/organizations/organization.repository.ts` | `createOrgAndUser`, `createMaxUser` |
| Frontend | Create row, single-Organization state, modal component | `FE/components/layout/organization.selector.tsx` and a component beside it | `AddMember` in `teams.component.tsx` |

Rules that bite here:

- DTO → Controller → Service → Repository, no shortcut; Prisma only.
- `Organization` holds `apiKey` and `paymentId`: the write uses `select: { id: true }` and the controller returns only the id.
- `UsersController` is already authenticated. The route takes no `@CheckPolicies`: the caller acts on a new Organization, not on the active one.
- `useFetch` for the call; no component from npm; SWR hooks stay one per hook.
- No Prisma schema change and no new model.

### 6.5 Acceptance checks

1. A User with one Organization sees the switcher with the create row; the plan-screen placements are unchanged.
2. A name of 2 or 129 characters is refused in the browser and by the server.
3. A valid name creates one `Organization` and one `UserOrganization` with Role `SUPERADMIN`, `allowTrial` false, `isTrailing` false, an API key set and no `Subscription`.
4. The response body is `{ id }` and nothing else.
5. After creation the active Organization is the new one and `GET /user/organizations` lists both.
6. With billing enabled the new Organization shows the plan screen and checkout offers no trial; the first Organization keeps its subscription.
7. With `STRIPE_PUBLISHABLE_KEY` unset the new Organization opens on the calendar with the onboarding modal, and the billing statement is absent from the create modal.
8. With `DISABLE_REGISTRATION=true` an existing User can still create an Organization and a new person still cannot register.
9. The sixth creation within an hour by the same User is refused.
10. Deleting the account removes both Organizations when the User is their only `SUPERADMIN`.

## 7. Design changes made while writing this PRD

| Frame | Change | Reason |
|---|---|---|
| New org — 2 (`u5eni_TVkr`) | Description field removed | Nothing reads `Organization.description` |
| New org — 2 (`u5eni_TVkr`) | Example name changed to "Brightside Bakery" | The old example already appeared in the switcher list |
| New org — 1b (`kdN9sUmQNf`) | Added | Today the switcher is hidden with one Organization; the create action had no entry point |
| New org — 3 (`khEZSIWlfi`) | Added | The name rule had no error state |
| Onboarding — Step 2 (`-Ys52aIdAy`) | Button label "Continue" → "Continue / Skip" | The code says "Continue / Skip" |

## 8. Non-goals

- Renaming, deleting or archiving an Organization.
- Transferring ownership, changing a member's Role after they joined, or leaving an Organization by oneself. None exists today.
- Sharing Channels, media, Posts or billing between Organizations; one subscription for several Organizations.
- Copying settings or team from an existing Organization.
- An Organization description, logo or profile page.
- A limit on Organizations per Tier.
- Changes to registration, invitations, the partner interface or the consent screen.

## 9. Assumptions and open questions

| # | Question | Default in this PRD |
|---|---|---|
| 1 | Does an additional Organization get a 7-day trial? | No (FR-O4) |
| 2 | May any User create, or only someone who already owns an Organization? | Any activated User (FR-O5) |
| 3 | Should `DISABLE_REGISTRATION` also block creating Organizations? | No (FR-O5) |
| 4 | Is there a cap on Organizations per User? | No cap; 5 per hour (FR-O6) |
| 5 | Should the onboarding run for an additional Organization? | Yes (FR-O8) |
| 6 | Keep an Organization description? | No; the column stays unused |

Known consequence to accept: with no delete (section 8), an Organization created by mistake stays in the User's switcher until the account is deleted.

Carried from the baseline, relevant here: with `STRIPE_PUBLISHABLE_KEY` unset every Policy is granted, so the Teams endpoints accept any member (baseline section 10).
