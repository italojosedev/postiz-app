# Ads (paid media) — Group A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the Ads area on local data: list, create, edit, approve, pause, end ad campaigns and set
monthly spending limits per organization, desktop and mobile, with no ad platform integration yet.

**Architecture:** New Prisma models (`AdCampaign`, `AdCopy`, `AdAsset`, `AdVariant`, two
`Organization` columns) in `libraries/nestjs-libraries/src/database/prisma/ads/` with a repository,
a service and DTOs, exposed by `AdsController` (`/ads`). The frontend adds `/ads`, `/ads/new`,
`/ads/[id]`, `/ads/[id]/edit`, `/ads/limits`, each a client component that picks a mobile or desktop
layout at `(max-width: 1025px)`, fed by SWR hooks. Nothing touches the Approvals feature.

**Tech Stack:** NestJS, Prisma (`db push`, no migrations), class-validator, Vite React, Tailwind 3,
SWR + `useFetch`, vitest (+ jsdom, @testing-library/react).

**Spec:** `docs/superpowers/specs/2026-12-04-ads-design.md` (read it first; "Spec §N" below). Group B
(agent drafts, Brand Hub audience and product URL) and group C (integrations) get their own plans.

## Global Constraints

- `CLAUDE.md` binds every task: pnpm only, no raw SQL, DTO >> Controller >> Service >> Repository,
  one SWR call per hook via `useFetch`, no `--color-custom*`, no new npm packages, no frontend
  components from npm.
- Visual source: Doop canvas `qgnn0tOIMN`, page `1NcZxoESI9`; frames #1 `e7OXvZuuYW`, #2 `2dr2bKAD7c`, #5 `PKHoDJzE1W`, #8 `zWkmRSksLc`, #13 `OdAkTZwL-S`,
  #17 `lonbdl_g3k`, #20 `J1Jd9yin1M` (mobile form layout), #22 `XESAMZfhGf`, #28 `W9noCswunu`,
  #31 `FfzVZQLsl5`, #33 `fd-RM3OfdQ`). Read with the Doop MCP (`get_frame` with
  `expand_components: true`, `get_frame_screenshot`, agent_name `"Claude"`). Token mapping as in
  the Approvals plan: `--color-bg`→`newBgColor`, `--color-surface`→`newBgColorInner`,
  `--color-border`→`newTableBorder`, `--color-btn-simple`→`btnSimple`, `--color-primary`→`btnPrimary`,
  `--color-text`→`newTextColor`, `--color-text-muted`→`textItemBlur`, `--color-ai`→ the `ai` colour;
  danger/success/warning as the Approvals components already write them.
- Reuse the Approvals frontend look where the design repeats it (rail tabs with the 4px purple bar,
  org checkboxes, made-by pill, money formatting style). Copy patterns; do not import from
  `components/approvals/` except `campaign.format.ts` types if useful.
- Schema changes are additive (`pnpm prisma-generate`, `pnpm prisma-db-push`). Every new column has
  a default or is nullable.
- Money is integer minor units in the API, always paired with the organization's `adsCurrency`
  (`USD` | `BRL`). The UI formats with `formatAdMoney(cents, currency)` (Task 5).
- Never return raw rows; responses are the view types defined below. Users appear only as
  `{ id, name }`.
- Every user-facing string: `t('ads_<key>', 'English default')`, keys added to
  `libraries/react-shared-libraries/src/translation/locales/en/translation.json`.
- Access: only organizations where the user is ADMIN/SUPERADMIN, not disabled, org not deleted
  (same rule as `CampaignsRepository.deciderOrgIds`). Anything else → 404.
- Statuses used in A: `DRAFT AWAITING_APPROVAL APPROVED PAUSED ENDED` (enum also declares
  `DRAFTING ACTIVE OFF_LIMIT` for B/C). Objectives `SALES LEAD_GENERATION AWARENESS`; platforms
  `META GOOGLE_ADS`; authors `HUMAN AI`; asset kinds `IMAGE VIDEO`.
- Constants (one place, `ads.service.ts`): `MIN_DAILY_PER_PLATFORM_CENTS = 500`,
  `GOOGLE_DESCRIPTION_MAX = 90`, `LANDING_TIMEOUT_MS = 5000`, warn options `[70, 80, 90]`.
- Tests: `pnpm exec vitest run --config vitest.config.ts <path>`; DB specs need `DATABASE_URL` and a
  pushed schema.
- Commit after each task, `feat:` message ending in
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Daily budget typed with a comma or as "25" vs "25.00" in BRL and USD: stored as 2500 in both;
   the minimum check uses the org currency (Task 2 test, Task 8 test).
2. A spending limit of null (never set) must never block approve and the card must read
   "No monthly limit" instead of "$0.00 left" (Task 3 test, Task 6 test).
3. Two admins approving the same campaign at once: one wins, the other gets 409 and the UI reloads
   instead of showing an error page (Task 3 test, Task 9 test).
4. Removing the last asset of an APPROVED campaign in the running edit must be refused (the campaign
   would have zero variants) (Task 4 test).
5. Switching the organization on the form after picking assets clears them, so a campaign can never
   reference another organization's Media (Task 2 test for the server side, Task 8 test for the UI).

---

### Task 1: Schema, repository and fixture

**Files:**
- Modify: `libraries/nestjs-libraries/src/database/prisma/schema.prisma`
- Create: `libraries/nestjs-libraries/src/database/prisma/ads/ads.repository.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/ads/test/ads.fixture.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/ads/ads.repository.spec.ts`
- Modify: `vitest.config.ts` (add `libraries/nestjs-libraries/src/database/prisma/ads/**/*.spec.ts`,
  `apps/frontend/src/components/ads/**/*.spec.ts`, `apps/frontend/src/components/ads/**/*.spec.tsx`)
- Modify: `libraries/nestjs-libraries/src/database/prisma/database.module.ts`

**Interfaces:**
- Produces (Prisma): the enums and models of Spec §6 exactly (`AdCampaign`, `AdCopy`, `AdAsset`,
  `AdVariant`, `AdCurrency`), with relations: `AdCampaign.organization`, `AdCopy/AdAsset/AdVariant
  .adCampaign` (onDelete Cascade), `AdAsset.media` (Media), `AdVariant.copy`/`.asset`,
  `AdCampaign.createdBy`/`approvedBy` (User, onDelete SetNull) and back-relations on `Organization`,
  `User`, `Media`. `Organization`: `adsWarnPercent Int @default(80)`,
  `adsCurrency AdCurrency @default(USD)`.
- Produces in `ads.repository.ts`, class `AdsRepository`:
  - `adminOrgs(userId): Promise<{ id; name; adsCurrency; adsMonthlyLimitCents: number | null; adsWarnPercent }[]>`
  - `create(orgId, userId, data: AdDraftInput): Promise<{ id }>` — campaign + copies + assets in one
    transaction; `trackingKey = 'uc_' + 6 random hex`, retried on unique conflict.
  - `replaceDraft(id, data: AdDraftInput): Promise<void>` — campaign fields; copies/assets rewritten
    (soft-delete removed rows, upsert by id, positions renumbered).
  - `findMany(orgIds, filter: { statuses?: AdCampaignStatus[]; madeBy?: 'AI' | 'HUMAN' }): Promise<AdCampaignRow[]>`
  - `findOne(orgIds, id): Promise<AdCampaignRow | null>` (`deletedAt: null`)
  - `countByStatus(orgIds, madeBy?): Promise<Record<AdCampaignStatus, number>>` and
    `countByAuthor(orgIds): Promise<{ AI: number; HUMAN: number }>`
  - `transition(id, from: AdCampaignStatus[], data: Prisma.AdCampaignUncheckedUpdateManyInput): Promise<boolean>`
    (conditional `updateMany`; false = 409)
  - `createVariants(id, version): Promise<void>` — one row per enabled, non-pending, non-deleted copy
    × asset without a variant; codes continue `v-NN` (two digits) in copy-then-asset position order.
  - `applyPending(id): Promise<void>` / `discardPending(id): Promise<void>`
  - `setToggles(id, copies: {id; enabled}[], assets: {id; enabled}[]): Promise<void>`
  - `committedDailyCents(orgIds, excludeId?): Promise<Record<string, number>>` — Σ `dailyBudgetCents`
    of APPROVED campaigns (ACTIVE in C) per org.
  - `saveLimits(rows: { orgId; limitCents: number | null; warnPercent; currency }[]): Promise<void>`
  - `hasLiveCampaign(orgId): Promise<boolean>` (APPROVED | PAUSED)
  - `orgMedia(orgId, ids: string[]): Promise<{ id; name; path; type; thumbnail }[]>` (`deletedAt: null`)
  - Types exported: `AdDraftInput = { name; objective: AdObjective | null; landingUrl; platforms: AdPlatform[]; audience: AdAudience; dailyBudgetCents; copies: { id?; name; text; author; originalAiText? }[]; assets: { id?; mediaId }[] }`,
    `AdAudience = { ageMin: number | null; ageMax: number | null; interests: { label: string; platformIds?: Partial<Record<AdPlatform, string[]>> }[] }`,
    `AdCampaignRow` = campaign + `organization { id, name, adsCurrency }` + `createdBy { id, name }`
    + `approvedBy { id, name }` + copies + assets (with `media { id, name, path, type, thumbnail }`)
    + variants.
- Produces `createAdsOrgs()` fixture modelled on `brand-hub/test/two-orgs.fixture.ts` (orgs `a`, `b`
  with `admin`, `user`, `disabledAdmin`), plus `seedMedia(orgId, type)` and
  `seedCampaign(orgId, overrides?)`, and `cleanup()`.

- [ ] **Step 1:** Edit the schema; run `pnpm prisma-generate` and `pnpm prisma-db-push`. Expected:
  both succeed without a data-loss warning.
- [ ] **Step 2:** Write `ads.repository.spec.ts`: `adminOrgs excludes USER and disabled memberships`;
  `create writes copies and assets in order and a uc_ tracking key`; `replaceDraft soft-deletes a
  removed copy`; `findOne returns null for another org's campaign id`; `transition returns false
  when the status already changed`; `createVariants makes copies × assets codes v-01..v-06 for 3 × 2`;
  `createVariants after adding a copy continues at v-07 and skips disabled ones`;
  `committedDailyCents sums APPROVED only`. Run; expect FAIL.
- [ ] **Step 3:** Implement the repository, fixture, module registration, vitest include.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `feat: add ad campaign models and repository`.

### Task 2: Service — drafts, list, views, validation

**Files:**
- Create: `libraries/nestjs-libraries/src/database/prisma/ads/ads.service.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/ads/ads.service.spec.ts`
- Create: `libraries/nestjs-libraries/src/dtos/ads/ad.campaign.dto.ts`
- Modify: `database.module.ts`

**Interfaces:**
- Consumes: `AdsRepository` (Task 1); `getSsrfSafeDispatcher()` from
  `libraries/nestjs-libraries/src/dtos/webhooks/ssrf.safe.dispatcher.ts`.
- Produces DTOs: `AdDraftDto { organizationId; name (≤120, may be empty); objective?; landingUrl (≤2000, may be empty); platforms: AdPlatform[] (unique); audience: AdAudienceDto { ageMin? 13..65; ageMax? 13..65 ≥ ageMin; interests (≤20, label 1..60) }; dailyBudgetCents (int ≥0 ≤ 10_000_000); copies: AdCopyDto[] (≤10; name 1..40, text 1..2000, id?); assets: { id?; mediaId }[] (≤10) }`;
  `AdListQueryDto { status?: comma list; orgs?: comma list; madeBy?: 'AI'|'HUMAN' }`;
  `AdLandingDto { url }`. Brand Hub DTO idioms (`@Transform(trim)`, nested `@ValidateNested @Type`).
- Produces `AdCampaignView` (exported from `ads.service.ts`), the only shape returned:
  `{ id; organization: { id; name }; currency: 'USD'|'BRL'; name; objective; status; trackingKey; landingUrl; platforms; audience: AdAudience; dailyBudgetCents; pendingDailyBudgetCents: number|null; version; createdByAi; createdBy: {id;name}|null; editedBy: {id;name}[]; approvedBy: {id;name}|null; approvedAt; startedAt; endedAt; createdAt; copies: { id; name; text; author; authorName: string|null; originalAiText; enabled; pending; locked: boolean }[]; assets: { id; label; mediaId; name; path; thumbnail; kind; enabled; pending }[]; variants: { id; code; copyId; assetId }[]; hasPendingChanges: boolean }`
  (`locked` = the copy has a variant row; `label` = "Video A"/"Image B" from kind + position letter).
- Produces `AdCheck = { key: 'name'|'objective'|'platforms'|'budget'|'landing'|'variants'|'google_length'|'platform_connected'; ok: boolean; blocking: boolean; params?: Record<string, string|number> }`.
- Produces on `AdsService`:
  - `organizations(userId)` → `adminOrgs`
  - `list(userId, query: AdListQueryDto): Promise<AdCampaignView[]>` (order: AWAITING_APPROVAL,
    APPROVED, PAUSED, DRAFT, ENDED, then `updatedAt desc`)
  - `counts(userId, orgs?, madeBy?): Promise<{ status: Record<AdCampaignStatus, number>; madeBy: { AI: number; HUMAN: number } }>`
  - `get(userId, id)`, `create(userId, body)`, `update(userId, id, body)` (DRAFT / AWAITING_APPROVAL
    only; editing an AWAITING one returns it to DRAFT) → `AdCampaignView`
  - `checks(view: AdCampaignView, landing: boolean): Promise<AdCheck[]>` — Spec §7.4 table; budget
    minimum = `MIN_DAILY_PER_PLATFORM_CENTS × platforms.length`; `google_length` warning counts
    copies over 90 characters when GOOGLE_ADS is chosen; `platform_connected` is a non-blocking
    warning for every platform in A.
  - `checkLanding(url): Promise<{ ok: boolean; status: number | null }>` — https only, GET with the
    SSRF-safe dispatcher, `LANDING_TIMEOUT_MS`, ok on 2xx/3xx; errors → `{ ok: false, status: null }`.
  - `send(userId, id): Promise<{ ok: true; campaign } | { ok: false; checks: AdCheck[]; campaign }>`
    — saves nothing new; DRAFT → AWAITING_APPROVAL only when no blocking check fails.
  - every `assets[].mediaId` must belong to `organizationId` (else 400 "This file is not in the
    media of the organization."); `organizationId` must be one of the user's admin orgs (else 404).

- [ ] **Step 1:** Write `ads.service.spec.ts` (fixture, landing check stubbed via `vi.spyOn(service, 'checkLanding')`):
  `create stores a HUMAN draft with the user as createdBy`; `a USER of org B gets 404 on get`;
  `list filters by status and madeBy`; `counts returns per status and per author`;
  `update of an AWAITING campaign returns it to DRAFT`; `create rejects a media of another org`;
  `send with an empty name returns ok false with the name check failing and keeps DRAFT`;
  `send with $2.00 and two platforms fails the budget check with min 1000`;
  `send with a BRL org uses the same 500 minimum per platform`;
  `send with a 404 landing fails landing`; `send with 3 copies and 0 assets fails variants`;
  `send with a 95-character copy and Google passes with a google_length warning`;
  `send when everything is valid moves to AWAITING_APPROVAL`;
  `checkLanding refuses http and private addresses`. DTO: `AdDraftDto rejects ageMax below ageMin`,
  `AdDraftDto rejects duplicate platforms`. Run; expect FAIL.
- [ ] **Step 2:** Implement the DTOs and service.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: save, list and check ad campaign drafts`.

### Task 3: Service — approve, pause, resume, end, limits

**Files:**
- Modify: `ads.service.ts`, `ad.campaign.dto.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/ads/ads.transitions.spec.ts`

**Interfaces:**
- Produces `AdLimitView = { organization: { id; name }; currency; limitCents: number | null; warnPercent: number; spentCents: number; committedDailyCents: number; runningCount: number; daysLeft: number; resetsOn: string /* ISO date of the 1st of next month */; currencyLocked: boolean }`.
- Produces on `AdsService`:
  - `limits(userId, orgs?): Promise<AdLimitView[]>` — Spec §7.5; `spentCents = 0` in A;
    `daysLeft` counts today; server time zone.
  - `fits(limit: AdLimitView, newDailyCents: number, excludeCurrent = 0): { fits: boolean; maxDailyCents: number | null }`
    (`null` limit → `{ fits: true, maxDailyCents: null }`; formula Spec §7.5, floor).
  - `saveLimits(userId, body: AdLimitsDto)` — `AdLimitsDto { rows: { organizationId; limitCents: number|null (≥0); warnPercent: 70|80|90; currency: 'USD'|'BRL' }[] }`;
    currency change refused (400 "The currency can change only while no campaign is approved or
    running.") when `hasLiveCampaign`.
  - `approve(userId, id)`: AWAITING_APPROVAL → APPROVED; re-runs blocking checks (409-free: returns
    `{ ok: false, checks }`); refuses with `{ ok: false, reason: 'OVER_LIMIT', maxDailyCents }` when
    it does not fit; else `transition` (claim first), `createVariants(id, version)`,
    `approvedAt/approvedById/startedAt = now`. Lost race → 409.
  - `backToDraft(userId, id)` (AWAITING_APPROVAL → DRAFT), `pause` (APPROVED → PAUSED), `resume`
    (PAUSED → APPROVED, limit re-checked like approve), `end` (APPROVED|PAUSED → ENDED, `endedAt`).
    All → `AdCampaignView`; wrong status → 409.

- [ ] **Step 1:** Write `ads.transitions.spec.ts`: `approve moves to APPROVED and creates 6 variants
  for 3 × 2`; `approve over the limit returns OVER_LIMIT with maxDailyCents floor((limit −
  committed) / daysLeft)`; `approve with a null limit never blocks`; `second approve is 409 and
  variants are created once`; `pause, resume and end follow the status rules (409 otherwise)`;
  `resume re-checks the limit`; `limits shows committed daily from APPROVED only and spent 0`;
  `saveLimits refuses a currency change with an APPROVED campaign`; `saveLimits for an org the user
  does not administer is 404`; `fits with 600.00 limit, 412.60 spent, 40/day committed, 2 days left,
  25/day new → fits, max 53.70`. Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run Tasks 2–3 specs; expect PASS.
- [ ] **Step 4:** Commit `feat: approve, pause and end ad campaigns within the spending limit`.

### Task 4: Service — running edit (pending changes)

**Files:**
- Modify: `ads.service.ts`, `ads.repository.ts`, `ad.campaign.dto.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/ads/ads.running.spec.ts`

**Interfaces:**
- Produces `AdRunningEditDto { dailyBudgetCents; copies: { id?; name; text; enabled }[]; assets: { id?; mediaId; enabled }[]; audience: AdAudienceDto }` (no objective, no landing page).
- Produces on `AdsService`:
  - `saveRunning(userId, id, body): Promise<{ campaign: AdCampaignView; applied: string[]; pending: string[] }>`
    for APPROVED|PAUSED. Right away: toggles, budget decrease, audience. Pending: budget increase
    (`pendingDailyBudgetCents`), new copies/assets (`pending: true`). Refused (400): changing the text
    of a `locked` copy ("Text that already ran cannot be rewritten; add a new copy instead."), or
    leaving zero enabled copies or zero enabled assets ("At least one copy and one asset must stay
    on.").
  - `approveChanges(userId, id)` — limit check on the pending budget (OVER_LIMIT like approve),
    `applyPending`, `createVariants`; `discardChanges(userId, id)` — `discardPending`.

- [ ] **Step 1:** Write `ads.running.spec.ts`: `turning a copy off applies right away`; `a budget
  decrease applies right away`; `a budget increase is pending and the campaign keeps the old budget`;
  `a new copy is pending and gets v-07, v-08 after approveChanges`; `rewriting a locked copy is 400`;
  `turning every asset off is 400`; `approveChanges over the limit returns OVER_LIMIT`;
  `discardChanges removes pending copies and the pending budget`. Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run all ads specs; expect PASS.
- [ ] **Step 4:** Commit `feat: edit a running ad campaign with pending changes`.

### Task 5: Controller and media list

**Files:**
- Create: `apps/backend/src/api/routes/ads.controller.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/ads/ads.controller.spec.ts`
- Modify: `apps/backend/src/api/api.module.ts` (add to `authenticatedController`)
- Modify: `ads.service.ts` (`media(userId, orgId, page): Promise<{ pages; results: { id; name; path; type; thumbnail }[] }>`
  — admin check, then `MediaService.getMedia(orgId, page)` mapped to those fields)

**Interfaces:**
- Produces `@ApiTags('Ads') @Controller('/ads') AdsController`, routes exactly as Spec §7.6 plus:
  `GET /ads/media?org&page`, `GET /ads/:id/checks`, `PUT /ads/:id/running`,
  `POST /ads/:id/changes/approve`, `POST /ads/:id/changes/discard`, `PUT /ads/limits`.
  `@GetUserFromRequest()` everywhere (orgs come from the body/query, checked by the service); no
  logic in the controller; static routes (`/organizations`, `/counts`, `/limits`, `/media`,
  `/check-landing`) declared before `/:id`.

- [ ] **Step 1:** Write the spec in the style of `campaigns.controller.spec.ts`: `routes and methods
  match`; `static routes are declared before :id`; `list rejects an unknown status`;
  `saveLimits rejects warnPercent 75`. Run; expect FAIL.
- [ ] **Step 2:** Implement and register.
- [ ] **Step 3:** Run; expect PASS. Run the backend type check used by the Approvals plan
  (`pnpm exec tsc -p apps/backend/tsconfig.app.json --noEmit`); expect no errors in new files.
- [ ] **Step 4:** Commit `feat: expose ad campaigns over the API`.

### Task 6: Frontend foundation — routes, menu, hooks, shared pieces

**Files:**
- Create: `apps/frontend/src/app/(app)/(site)/ads/page.tsx`, `ads/new/page.tsx`,
  `ads/[id]/page.tsx`, `ads/[id]/edit/page.tsx`, `ads/limits/page.tsx` (shape of `approvals/page.tsx`,
  title "Ads")
- Create: `apps/frontend/src/components/ads/ads.hooks.ts`, `ads.format.ts`, `made.by.tsx`,
  `spend.limit.tsx`, `ads.status.tsx`, `ads.shared.spec.tsx`
- Modify: `apps/frontend/src/components/layout/top.menu.tsx` (item `ads`, path `/ads`,
  `role: ['ADMIN', 'SUPERADMIN']`, between Media and Approvals, megaphone icon from the Doop
  `SideMenu` component)
- Modify: translations

**Interfaces:**
- Produces in `ads.hooks.ts` (types copied from Tasks 2–3, one SWR hook each):
  `useAdOrganizations()`, `useAdCampaigns(filter: { status: AdCampaignStatus | 'ALL'; orgIds: string[] | null; madeBy: 'AI'|'HUMAN'|null })`,
  `useAdCounts(orgIds, madeBy)`, `useAdCampaign(id)`, `useAdLimits(orgIds)`,
  `useAdMedia(orgId, page)`, and `useAdActions()` returning
  `{ create, update, send, approve, backToDraft, pause, resume, end, saveRunning, approveChanges, discardChanges, saveLimits, checkLanding }`,
  each resolving to `{ ok: true; data } | { ok: false; status: number; body?: unknown }`.
- Produces in `ads.format.ts`: `formatAdMoney(cents, currency)` (`2500,'USD'`→`$25.00`,
  `4000,'USD',{whole:true}`→`$40`, `2500,'BRL'`→`R$ 25,00`, via `Intl.NumberFormat`);
  `parseAdMoney(text, currency): number | null` (`"25"`, `"25.00"`, `"25,00"`, `"R$ 1.234,56"` → cents);
  `variantCount(copies, assets)`; `assetLabel(kind, index)`.
- Produces `MadeBy({ by: 'ai'|'human'; name })` (Doop `MadeBy`: pink sparkle pill / grey person pill),
  `SpendLimit({ limit: AdLimitView; addDailyCents: number; excludeDailyCents?: number })` (Doop
  `SpendLimit`: title "Spending limit", org, "$left left this month", bar grey = spent % and
  purple = projected add %, the note sentence of Spec §7.5 and #5, red `over` state, and
  "No monthly limit" when `limitCents` is null), `AdStatus({ status, hasPendingChanges })` (dot +
  label: Draft, Awaiting approval, "Approved · not live", Paused, Ended).
- Produces `AdsLayout` helper: `useIsMobile()` reading `(max-width: 1025px)` synchronously as in
  `approvals.component.tsx`.

- [ ] **Step 1:** Write `ads.shared.spec.tsx`: the `formatAdMoney`/`parseAdMoney` cases above;
  `SpendLimit shows No monthly limit for a null limit`; `SpendLimit turns red when the add does not
  fit and states the most that fits`; `MadeBy renders the AI sparkle for by=ai`. Run; expect FAIL.
- [ ] **Step 2:** Implement files, menu item, translations; pages render placeholders.
- [ ] **Step 3:** Run; expect PASS. `pnpm lint` (root); no new errors.
- [ ] **Step 4:** Commit `feat: add the ads routes, menu and shared pieces`.

### Task 7: Campaign list — desktop (#1) and mobile (#17)

**Files:**
- Create: `apps/frontend/src/components/ads/list/ads.list.tsx`, `ads.rail.tsx`, `ads.table.tsx`,
  `mobile.ads.list.tsx`, `ads.list.spec.tsx`

**Interfaces:**
- Consumes: Task 6 hooks and pieces.
- Desktop: rail with tabs All / Draft / Awaiting approval / Approved / Paused / Ended (counts),
  Organizations checkboxes (all checked by default), Made by checkboxes AI agent / People with
  counts, footer "Results appear once an ad account is connected." and a "Spending limits" link;
  header "Campaigns" + #1 subtitle + "New campaign"; KPI tiles (Spend "—", Purchases "—", ROAS "—",
  Active variants = variants of APPROVED campaigns); table rows of Spec §7.3 (Spend/ROAS "—").
  Row click → `/ads/{id}`. No campaigns at all → "No campaigns yet" + "New campaign".
- Mobile (#17): header logo, "Ads", org chip dropdown, "⋯" menu (Spending limits), round "+";
  2×2 tiles; horizontally scrollable tabs; cards (name, version chip, status, org, MadeBy,
  platform icons, Daily / Spend / ROAS).

- [ ] **Step 1:** Write `ads.list.spec.tsx` (hooks mocked): `tabs pass the status filter`;
  `unchecking an organization removes it from the filter`; `People unchecked filters madeBy AI`;
  `a row click navigates to /ads/{id}`; `spend and ROAS read — and the Active variants tile counts
  approved variants`; `mobile renders cards and the + goes to /ads/new`. Run; expect FAIL.
- [ ] **Step 2:** Implement and mount in `/ads`.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: list ad campaigns`.

### Task 8: Create / edit draft form (#5, #8; mobile on #20's layout)

**Files:**
- Create: `apps/frontend/src/components/ads/form/ads.form.tsx`, `strategy.card.tsx`,
  `variants.card.tsx`, `audience.modal.tsx`, `ads.media.picker.tsx`, `form.aside.tsx`,
  `mobile.ads.form.tsx`, `ads.form.spec.tsx`

**Interfaces:**
- Consumes: Task 6 hooks; `useModals` (`components/layout/new-modal`) for the audience modal and the
  media picker.
- State: one local form object shaped like `AdDraftDto`; "Save draft" → `create`/`update` (always);
  "Send for approval" → save then `send`; failures render #8: the danger banner "{n} things to fix
  before this can be sent for approval" + "Your draft was saved as it is.", field errors with #8's
  copy, red counter, checks list with ✗/⚠/✓.
- Live aside: `SpendLimit` (from `useAdLimits([orgId])`, `addDailyCents` = budget), Summary (variants,
  daily, per variant = daily ÷ variants hidden at 0, platforms, made by, "Written by the AI agent:
  n of N copies"), "Before it goes out" from the same rules as the server (landing via
  `checkLanding`, debounced 600 ms), Tracking link preview with `{campaign id}` / `{variant id}`
  placeholders until saved, footer text of Spec §7.3.
- Organization select change → clears assets after a confirm when assets exist.
- Media picker: grid of `useAdMedia(orgId, page)` (images and videos), multi-select, "Add".
- `/ads/new` and `/ads/[id]/edit` for DRAFT/AWAITING_APPROVAL use this form; for APPROVED/PAUSED the
  edit route renders Task 10's screen.

- [ ] **Step 1:** Write `ads.form.spec.tsx`: `variants counter shows 3 × 2 = 6`; `per variant shows
  $4.17 for $25.00 over 6`; `Send with errors shows the banner with 4 things and keeps the page`;
  `Save draft with an empty name saves`; `changing the organization clears picked assets after
  confirm`; `budget input accepts "25,00" for a BRL org`; `the Google warning appears for a
  95-character copy with Google checked`. Run; expect FAIL.
- [ ] **Step 2:** Implement desktop and mobile.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: create and edit ad campaign drafts`.

### Task 9: Campaign detail — Variants (#2, #28) and actions

**Files:**
- Create: `apps/frontend/src/components/ads/detail/ads.detail.tsx`, `variants.matrix.tsx`,
  `mobile.ads.detail.tsx`, `ads.detail.spec.tsx`

**Interfaces:**
- Header: "‹ Campaigns", name, version chip, org, MadeBy (+ "edited by"), platform icons, `AdStatus`;
  actions by status — AWAITING_APPROVAL: Approve (primary) + Back to draft; APPROVED: Pause, Edit,
  End; PAUSED: Resume, Edit, End; DRAFT: Edit; plus "Approve changes" / "Discard changes" when
  `hasPendingChanges`. End uses `deleteDialog` ("End this campaign? It cannot be started again.").
  Approve `OVER_LIMIT` → toast "This budget does not fit the spending limit. The most that fits is
  {max} a day."; 409 → revalidate.
- Summary cards Objective / Daily budget ("$40, all platforms") / Audience. A single "Variants" tab
  (Segment). Matrix copies × assets; cells: code (or "—" before approval), "No results yet",
  dimmed "Paused" when the copy or asset is off. AWAITING_APPROVAL shows `SpendLimit` beside it.
  Mobile groups by copy (#28) with a sticky footer for the actions.

- [ ] **Step 1:** Write `ads.detail.spec.tsx`: `awaiting campaign shows Approve and Back to draft`;
  `approve OVER_LIMIT shows the max-fits toast`; `approve 409 revalidates`; `End asks for
  confirmation`; `matrix renders 6 cells with v-01..v-06 for an approved 3 × 2`; `a disabled copy
  dims its row`. Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: show an ad campaign and decide it`.

### Task 10: Edit a running campaign (#13, #31)

**Files:**
- Create: `apps/frontend/src/components/ads/running/running.edit.tsx`, `mobile.running.edit.tsx`,
  `running.edit.spec.tsx`

**Interfaces:**
- Consumes: `saveRunning` (Task 4 result `{ applied, pending }`).
- Layout of #13: running banner ("This campaign is approved" variant of the copy in A: "It stays
  approved while you edit. Pausing takes effect when you save; anything that adds spend or new text
  waits for approval first."), Variants card with toggles (copy rows show their variant codes,
  locked text read-only, new copies editable with Remove), Strategy card (budget with the over-limit
  error "Was {old}. Over the spending limit: the most that fits this month is {max} a day.",
  audience editable, objective and landing page locked with #13's copy, "Duplicate as V2" hidden in
  A), aside `SpendLimit` (`excludeDailyCents` = current budget), "What happens when you save" with
  Right away / After approval items and Undo (local), button "Save and send for approval" when
  anything is pending, else "Save".

- [ ] **Step 1:** Write `running.edit.spec.tsx`: `turning Urgent off lists it under Right away`;
  `raising the budget lists it under After approval and shows the over-limit error with the max`;
  `adding a copy lists it under After approval`; `Undo restores the toggle`; `a locked copy's text
  is not editable`. Run; expect FAIL.
- [ ] **Step 2:** Implement desktop and mobile; route from `/ads/[id]/edit` by status.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: edit a running ad campaign`.

### Task 11: Spending limits (#22, #33)

**Files:**
- Create: `apps/frontend/src/components/ads/limits/ads.limits.tsx`, `mobile.ads.limits.tsx`,
  `limit.sheet.tsx`, `ads.limits.spec.tsx`

**Interfaces:**
- Desktop (#22): "‹ Campaigns", "Spending limits", subtitle with the current month and reset date;
  one row per org (name, "{n} campaigns running, {daily} a day", Monthly limit money input, Currency
  select USD/BRL disabled with a tooltip when `currencyLocked`, bar with "{spent} spent, {pct}%" and
  "Past the {warn}% warning" amber past the threshold / "Fits until {reset}", "{left} left this
  month" or "No monthly limit"), "Warn before the limit" select 70/80/90 applied to every row,
  "How the limit works" aside with #22's four points, "Save limits" → `saveLimits` (one call).
- Mobile (#33): `SpendLimit` cards; tap opens `LimitSheet` (`BottomSheet` from
  `components/ui/bottom.sheet.component.tsx`) with limit, currency and warning; Save in the sheet.

- [ ] **Step 1:** Write `ads.limits.spec.tsx`: `an empty limit saves as null and shows No monthly
  limit`; `90% spent with an 80% warning shows the amber warning`; `the currency select is disabled
  when locked`; `Save sends every row in one call`; `mobile tap opens the sheet and saving updates
  that org only`. Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run all ads specs; expect PASS. `pnpm lint`; no new errors.
- [ ] **Step 4:** Commit `feat: set monthly ad spending limits`.

---

## Execution notes for the controller
- Work in a worktree on branch `feat/ads-group-a` created from `dev`.
- After Task 11, per CLAUDE.md, dispatch one agent to compare the new code with existing patterns
  (the Approvals backend and frontend, Brand Hub) and flag anything that looks foreign.
- Then hand the branch to the user before starting the Group B plan.
