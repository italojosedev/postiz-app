# Epic 1 Context: Create an additional Organization

<!-- Compiled from planning artifacts. Edit freely. Regenerate with compile-epic-context if planning docs change. -->

## Goal

Today an Organization (the tenant that owns every Channel, Post, media file, setting, API key and subscription) is created only at registration or through the partner interface, so a person who works for several companies, brands or clients needs a second account to get a second workspace. This epic lets a logged-in User create an additional Organization from the top-bar switcher. They become its Super Admin, switch into it straight away, and start from zero with separate Channels, team and billing, all under one login. No architecture or UX document exists. The design frames on the Doop canvas and the project rules in `CLAUDE.md` take their place.

## Stories

- Story 1.1: Create an Organization through the API
- Story 1.2: Create an Organization from the switcher
- Story 1.3: Create a second Organization when I have only one

## Requirements & Constraints

- Any logged-in, activated User can create an Organization by sending a name, whatever their Role in the active Organization. `DISABLE_REGISTRATION` does not block this, because that switch only keeps new people out of the instance. Registration itself must still be refused for new people when the switch is on.
- Name rule: a trimmed string of 3 to 128 characters, the same rule as Company at sign-up. Duplicate names are allowed. The browser and the server validate it with the same DTO.
- One write creates the Organization and a `SUPERADMIN`, non-disabled Membership for the caller. The response body is exactly `{ id }`.
- Initial state of the new Organization:
  - a generated encrypted API key
  - no subscription, no Channels, Posts, media, customers, settings or agent settings
  - the default `shortlink`
  - the creator as the only member
  - nothing copied from the Organization the User was in
- No second trial: `allowTrial: false` and `isTrailing: false`. Otherwise every extra Organization would grant a new 7-day trial.
- Abuse limit: 5 creations per User per hour, keyed by User id. A request over the limit gets 429 and creates nothing, and other Users are not affected. There is no cap on the total number of Organizations per User.
- Creating an Organization does not change the active Organization on the server. The frontend switches afterwards.
- Unauthenticated requests are refused like any other authenticated route.
- Existing behaviour must not change for production users. This covers:
  - listing and switching Organizations, and the `showorg` cookie
  - invitations and team removal
  - billing per Organization
  - account deletion, which still removes every Organization where the User is the only `SUPERADMIN`
  - the always-open switcher on the plan screens
- Known consequence: there is no rename or delete, so an Organization created by mistake stays in the switcher until the account is deleted.
- Out of scope:
  - rename, delete or archive of an Organization
  - ownership transfer or Role changes
  - sharing Channels, media, Posts or billing between Organizations
  - copying settings or team from another Organization
  - a description, logo or profile page (`Organization.description` stays unused)
  - per-Tier limits on the number of Organizations
  - changes to registration, invitations, the partner interface or the consent screen
- Several defaults are product-owner assumptions not yet confirmed: no trial, any User may create, `DISABLE_REGISTRATION` does not block, 5 per hour with no cap, onboarding runs. Implement these defaults.

## Technical Decisions

- Backend layering: DTO → Controller → Service → Repository, with no shortcuts. Server logic goes in `libraries/nestjs-libraries`. Use Prisma only, with no raw SQL, no schema change, no new model and no data migration.
- DTO: `CreateOrganizationDto { name }` in `libraries/nestjs-libraries/src/dtos/settings/`.
  - Validators: `IsString`, `MinLength(3)`, `MaxLength(128)`, with the name trimmed before validation.
  - Pattern to copy: `add.team.member.dto.ts`.
  - The frontend `classValidatorResolver` uses this same DTO.
- Route: `POST /user/organizations` in `apps/backend/src/api/routes/users.controller.ts`, next to `GET /user/organizations` and `joinOrg`.
  - It takes no `@CheckPolicies`, because the caller acts on a new Organization, not the active one.
  - The controller is already authenticated.
- Service and repository: `OrganizationService.createOrganization(userId, name)` calls `OrganizationRepository.createOrganization`.
  - Model them on `createOrgAndUser` and `createMaxUser`, but connect the existing User instead of creating one: `users: { create: { role: SUPERADMIN, user: { connect: { id } } } }`.
  - Generate the API key with the same call registration uses: `AuthService.fixedEncryption(makeSecureId(20))`.
- Credentials safety: `Organization` holds `apiKey` and `paymentId`. The write uses `select: { id: true }`, and the controller never returns the raw row.
- Rate limiting: no existing guard fits. The global guard only covers public post and comment routes, and `ThrottlerRealIpGuard` counts by IP address.
  - Add a route-level guard whose tracker is the User id, beside `ThrottlerRealIpGuard` in `libraries/nestjs-libraries/src/throttler/throttler.provider.ts`.
  - Apply it with `@UseGuards(...)` and `@Throttle({ default: { limit: 5, ttl: 3600000 } })`, as the Farcaster routes in `auth.controller.ts` do.
- Frontend data:
  - Fetch with `useFetch`. Any SWR hook is one call per hook and must comply with `react-hooks/rules-of-hooks`.
  - Write native components only, with nothing installed from npm.
  - Use Tailwind 3 with the project tokens and no `--color-custom*`.
- Form pattern: `react-hook-form` with `classValidatorResolver(CreateOrganizationDto)`, and a warning toast showing the server message on refusal, as `AddMember` in `teams.component.tsx` does.
- After creation:
  1. Call the existing `POST /user/change-org` with the new id. Add no new cookie logic.
  2. Set `window.location.href` to `/launches?onboarding=true`, or to `/analytics?onboarding=true` when `isGeneral` from `useVariables` is false. This is the same rule as `layout.context.tsx`, so the existing onboarding runs.
  3. With billing enabled the new Organization is on Tier `FREE`, so the existing plan screen shows first.
- `billingEnabled` comes from `useVariables`. The active Organization's name comes from the switcher's own data.
- Translations: every new string goes through `useT` with a key and an English default, with entries in the en and pt `translation.json` files under `libraries/react-shared-libraries/src/translation/locales/`.
- New code mirrors nearby code (`AddMember`, `createOrgAndUser`, `joinOrg`). Add no new pure-logic files. Run lint from the repository root with pnpm.
- The PR follows `.github/PULL_REQUEST_TEMPLATE.md` and has a `# QA` section of numbered checkbox steps.

## UX & Interaction Patterns

All designs are on the Doop canvas page https://doop.design/c/qgnn0tOIMN?page=hPEBVu7THb.

- **Switcher entry (frame `aTMRkXiYqA`).** The menu ends with a separator line across it, then a row with a small primary square holding a plus icon and the label "Create organization" in semibold, with a hover background. The row opens the create modal through `useModals`. The row appears only in the top bar, never in the always-open `asOpenSelect` placements on the plan screens.
- **Single Organization (frame `kdN9sUmQNf`).** The top-bar switcher now renders with one Organization. It shows the name and icon, and on hover a muted line "{name} is your only organization", the separator, then the create row.
  - On the plan screens, the always-open switcher still renders nothing for a single Organization.
  - The menu keeps opening on hover.
  - On the mobile layout the name is hidden, and the menu must still be reachable from the icon.
  - While the list loads the switcher shows nothing, with no layout jump for Users who already had it.
- **Create modal (frame `u5eni_TVkr`):**
  - title "Create Organization" with a close icon
  - muted subtitle "A separate workspace for another company, brand or client."
  - the shared `Input` labelled "Organization name"
  - a bordered box of check-marked statements, in this order:
    1. "It starts empty, with its own channels, posts, media and team members."
    2. "Billing is separate from {active name}. You choose a plan for it after creating it." (only when `billingEnabled` is true)
    3. "You become its Super Admin and switch to it right away."
  - a primary "Create Organization" button taking the remaining width, with an outline "Cancel" button beside it
- **Validation (frame `khEZSIWlfi`).** On an invalid name the field border turns to the danger colour, "The organization name must have between 3 and 128 characters" shows under it, the submit button is disabled and no request is sent.
- **Server refusal (validation or rate limit).** A warning toast shows the server message. The modal stays open with the typed name, and the active Organization does not change.
- **Cancel or close.** The modal closes and nothing is created.

## Cross-Story Dependencies

- Story 1.1 (endpoint and `CreateOrganizationDto`) must land first. Story 1.2 imports the DTO for browser validation and calls the endpoint.
- Story 1.3 reuses the create row and modal from Story 1.2. It changes only the single-Organization rendering of `organization.selector.tsx`: it removes the `data?.length === 1` early return and the `data?.length > 1` menu condition for the top bar, and keeps them for `asOpenSelect`.
- The epic depends on existing systems that must not change: `POST /user/change-org` and the `showorg` resolution in the auth middleware, the onboarding modal flow, the billing plan screen (`FirstBillingComponent`) for Tier `FREE`, and account deletion.
