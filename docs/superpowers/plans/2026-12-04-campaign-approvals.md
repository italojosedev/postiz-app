# Campaign Approvals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the Approvals screen (mobile swipe deck + desktop queue) where a human approves, boosts, passes or sends for rework the campaigns the AI agent proposes, across every organization they administer.

**Architecture:** Two new Prisma models (`Campaign`, `CampaignVersion`) in `libraries/nestjs-libraries/src/database/prisma/campaigns/` with a repository, a service and DTOs, exposed by `CampaignsController` (`/campaigns`). Approving reuses `PostsService.validatePosts` + `createPost`. The frontend adds `/approvals` with one client component that renders the mobile deck at the `mobile:` breakpoint and the desktop queue above it, both fed by SWR hooks.

**Tech Stack:** NestJS, Prisma 6.5 (`db push`, no migrations), class-validator, Vite React, Tailwind 3, SWR + `useFetch`, vitest (+ jsdom, @testing-library/react).

**Spec:** `docs/superpowers/specs/2026-12-04-campaign-approvals-design.md` (read it first; its section numbers are cited below as "Spec §N").

## Global Constraints

- Read `CLAUDE.md` at the repo root. Its rules bind every task: pnpm only, no raw SQL, DTO >> Controller >> Service >> Repository, one SWR call per hook via `useFetch`, no `--color-custom*`, no new npm packages.
- Visual source of truth: the Doop frames listed in Spec §2. Implementers may read them with the Doop MCP (`get_frame` with `expand_components: true`, `get_frame_screenshot`, agent_name `"Claude"`). Map Doop tokens to the existing Tailwind colours: `--color-bg`→`newBgColor`, `--color-surface`→`newBgColorInner`, `--color-border`→`newTableBorder`, `--color-table-header`→`newTableHeader`, `--color-col`→`newColColor`, `--color-btn-simple`→`btnSimple`, `--color-primary`→`btnPrimary`, `--color-text`→`newTextColor`, `--color-text-muted`→`textItemBlur`, `--color-highlight`→`newTableTextFocused`. Danger `#f97066`, success `#32d583`, warning `#ffac30`: use the existing Tailwind names for them if `tailwind.config.cjs`/`colors.scss` has them, otherwise arbitrary values `text-[#f97066]` etc.
- Schema changes are additive only (production uses `prisma db push`). Run `pnpm prisma-generate` after editing the schema.
- Never return or select `Integration.token`, `refreshToken` or any `User` field other than `id`/`name` in anything this feature returns.
- Money is integer cents everywhere in the API; the UI formats `$50`, `$125.70`.
- Every user-facing string goes through `useT()`: `t('approvals_<key>', 'English default')`; add each key to `libraries/react-shared-libraries/src/translation/locales/en/translation.json`.
- Status enum `CampaignStatus`: `AWAITING REWORKING APPROVED BOOSTED PASSED FAILED`. Pass reasons `CampaignPassReason`: `BUDGET_TOO_HIGH COPY_NOT_GOOD WRONG_BRAND_VOICE`. Channel kinds: `POST POST_AND_AD NEWSLETTER`. Failure problems: `DISCONNECTED INVALID_POST HELD_BACK`.
- Tests run with vitest from the root: `pnpm exec vitest run --config vitest.config.ts <path>`. DB specs need `DATABASE_URL` (from `.env`) and a pushed schema (`pnpm prisma-db-push`).
- Commit after each task with a `feat:` message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A user who is `USER` (not admin), or whose membership is `disabled`, in org B must not see or decide B's campaigns, even with B's campaign id — expect 404 (Task 2, Task 3 tests).
2. Approving when one channel is disconnected must create zero posts and leave a `failure` that names it `DISCONNECTED` and the rest `HELD_BACK` (Task 3 test).
3. Two decisions on the same campaign (double tap, two tabs): the second returns 409 and the UI drops the card and revalidates instead of showing it again (Task 3 test, Task 6 test).
4. A campaign with no video: render shows "No video", nothing enters the render queue, and "What gets made" has no video part (Task 2 test, Task 5 test).
5. A small swipe (under the threshold) or a vertical scroll inside the details sheet must not decide anything; the card springs back (Task 6 test).

---

### Task 1: Schema, repository and test fixture

**Files:**
- Modify: `libraries/nestjs-libraries/src/database/prisma/schema.prisma` (new models + enums; `Organization`: `adsMonthlyLimitCents Int?` and `campaigns Campaign[]`; `User`: back-relation for `decidedBy`)
- Create: `libraries/nestjs-libraries/src/database/prisma/campaigns/campaigns.repository.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/campaigns/test/campaigns.fixture.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/campaigns/campaigns.repository.spec.ts`
- Modify: `vitest.config.ts` (add `libraries/nestjs-libraries/src/database/prisma/campaigns/**/*.spec.ts`, `apps/frontend/src/components/approvals/**/*.spec.ts`, `apps/frontend/src/components/approvals/**/*.spec.tsx`)
- Modify: `libraries/nestjs-libraries/src/database/prisma/database.module.ts` (provide + export `CampaignsRepository`)

**Interfaces:**
- Produces (Prisma): models exactly as Spec §3. `Campaign`: `id uuid, organizationId, name, status CampaignStatus @default(AWAITING), publishDate DateTime, currentVersion Int @default(1), passReason CampaignPassReason?, reworkNote String?` (the pending note while REWORKING), `decidedAt DateTime?, decidedById String?` (User, onDelete SetNull), `failure Json?, postGroup String?, renderQueuedAt DateTime?, renderPriority Int @default(0), renderedAt DateTime?, createdAt, updatedAt, deletedAt DateTime?`, `versions CampaignVersion[]`, indexes on `organizationId`, `status`, `deletedAt`, `decidedAt`. `CampaignVersion`: `id uuid, campaignId, version Int, copy String, imagePrompt String?, imageUrl String?, budgetCents Int, videoSeconds Int?, renderMinutes Int?, channels Json, changes Json?, reworkNote String?, createdAt`, `@@unique([campaignId, version])`.
- Produces (TS) in `campaigns.repository.ts`, class `CampaignsRepository` (constructor: `PrismaRepository<'campaign'>`, `PrismaRepository<'campaignVersion'>`, `PrismaRepository<'userOrganization'>`, `PrismaRepository<'integration'>`, `PrismaRepository<'organization'>`, `PrismaTransaction`):
  - `deciderOrgIds(userId: string): Promise<{ id: string; name: string }[]>` — orgs where role ADMIN/SUPERADMIN, not disabled, org not deleted.
  - `createCampaign(orgId: string, data: { name: string; publishDate: Date; version: CampaignVersionInput }): Promise<{ id: string }>` — campaign + version 1 in one transaction.
  - `addVersion(id: string, version: number, data: CampaignVersionInput & { reworkNote: string | null }): Promise<void>` — writes the version, sets `currentVersion`, `status AWAITING`, clears `reworkNote`, in one transaction.
  - `findMany(orgIds: string[], statuses: CampaignStatus[]): Promise<CampaignRow[]>` and `findOne(orgIds: string[], id: string): Promise<CampaignRow | null>` — `deletedAt: null`; `CampaignRow` = campaign + `organization {id,name}` + its current version.
  - `findDecided(orgIds: string[], from: Date, to: Date): Promise<CampaignRow[]>`.
  - `countByStatus(orgIds: string[]): Promise<Record<CampaignStatus, number>>`.
  - `transition(id: string, from: CampaignStatus[], data: Prisma.CampaignUpdateInput): Promise<boolean>` — conditional `updateMany` on `id` + `status in from`; returns false when 0 rows changed (the 409 path).
  - `channelIntegrations(orgId: string, ids: string[]): Promise<{ id; name; picture; providerIdentifier; disabled; refreshNeeded; deletedAt }[]>` — `select` only those fields.
  - `spentThisMonth(orgIds: string[], monthStart: Date): Promise<Record<string, number>>` and `monthlyLimits(orgIds: string[]): Promise<Record<string, number | null>>`.
  - `renderQueue(orgId: string): Promise<{ id: string }[]>` — ordered `renderPriority desc, renderQueuedAt asc`, `renderQueuedAt not null`, `renderedAt null`.
  - `CampaignVersionInput` type exported from the same file: `{ copy; imagePrompt?; imageUrl?; budgetCents; videoSeconds?; renderMinutes?; channels: CampaignChannel[]; changes?: CampaignChange[] }`, with `CampaignChannel = { integrationId: string; kind: 'POST' | 'POST_AND_AD' | 'NEWSLETTER'; time: string }` and `CampaignChange = { label: string; from: string; to: string }`.
- Produces (fixture) `createCampaignOrgs(): Promise<{ prisma; repository; a: FixtureOrg; b: FixtureOrg; integrations: { a: { x: string; meta: string; mail: string } }; seedCampaign(orgId, overrides?) ; cleanup }>`, modelled on `brand-hub/test/two-orgs.fixture.ts` (same `FixtureOrg` shape: `admin`, `user`, `disabledAdmin`). Integrations created with fake tokens.

- [ ] **Step 1:** Add models/enums/columns to the schema; run `pnpm prisma-generate` and `pnpm prisma-db-push`. Expected: both succeed, no data-loss warning.
- [ ] **Step 2:** Write `campaigns.repository.spec.ts` with: `deciderOrgIds excludes USER and disabled memberships`; `createCampaign writes version 1 and AWAITING`; `addVersion bumps currentVersion to 2 and returns to AWAITING`; `transition returns false when the status already changed`; `findOne returns null for another org's campaign id`; `renderQueue orders boosted first, then by queue time`; `channelIntegrations never selects token`. Run it; expect FAIL (no repository).
- [ ] **Step 3:** Implement `CampaignsRepository`, the fixture and module registration.
- [ ] **Step 4:** Run the spec; expect PASS.
- [ ] **Step 5:** Commit `feat: add campaign models and repository`.

### Task 2: Campaign service — create, version, list, pass, rework, summary

**Files:**
- Create: `libraries/nestjs-libraries/src/database/prisma/campaigns/campaigns.service.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/campaigns/campaigns.service.spec.ts`
- Create: `libraries/nestjs-libraries/src/dtos/campaigns/campaign.dto.ts`
- Modify: `database.module.ts` (provide + export `CampaignsService`)

**Interfaces:**
- Consumes: `CampaignsRepository` (Task 1).
- Produces in `campaign.dto.ts`: `CreateCampaignDto { name (1..120); publishDate (ISO date string); version: CampaignVersionDto }`; `CampaignVersionDto { copy (1..5000); imagePrompt? (≤2000); imageUrl? (URL); budgetCents (int ≥0); videoSeconds? (int ≥1); renderMinutes? (int ≥1); channels: CampaignChannelDto[] (1..20); changes?: CampaignChangeDto[] }`; `PassCampaignDto { reason: CampaignPassReason }`; `ReworkCampaignDto { note (trimmed, 1..2000) }`; `ApproveCampaignDto { excludeIntegrationIds?: string[] }`; `CampaignListQueryDto { status: string (comma list of CampaignStatus); orgs?: string (comma list) }`; `CampaignSummaryQueryDto { from; to; orgs? }`. Use the Brand Hub DTO idioms (`@Transform(trim)`, nested `@ValidateNested @Type`).
- Produces `CampaignView` (exported from `campaigns.service.ts`), the only shape the API returns:
  `{ id; organization: {id; name}; name; status; publishDate: string; version: number; copy; imagePrompt: string|null; imageUrl: string|null; budgetCents: number; videoSeconds: number|null; renderMinutes: number|null; channels: {integrationId; name; picture: string|null; providerIdentifier; kind; time}[]; changes: CampaignChange[]; reworkNote: string|null; passReason: CampaignPassReason|null; decidedAt: string|null; failure: CampaignFailure|null; remainingCents: number|null; renderPosition: number|null }` where `CampaignFailure = { at: string; channels: { integrationId: string; problem: 'DISCONNECTED'|'INVALID_POST'|'HELD_BACK' }[] }`.
- Produces on `CampaignsService`:
  - `organizations(userId): Promise<{id; name}[]>`
  - `list(userId, statuses: CampaignStatus[], orgIds?: string[]): Promise<CampaignView[]>` — order Spec §4 rule 9.
  - `counts(userId, orgIds?): Promise<Record<CampaignStatus, number>>`
  - `summary(userId, from: Date, to: Date, orgIds?): Promise<CampaignView[]>`
  - `create(orgId, body: CreateCampaignDto): Promise<CampaignView>`; `addVersion(orgId, id, body: CampaignVersionDto): Promise<CampaignView>` (409 unless REWORKING; 404 if not in orgId; the new version's `reworkNote` = campaign's pending note).
  - `pass(userId, id, body: PassCampaignDto)`, `rework(userId, id, body: ReworkCampaignDto)`: `Promise<CampaignView>`; both from `AWAITING|FAILED` only (409 otherwise, via `transition`), set `decidedAt`, `decidedById`.
  - `orgIds` passed by a caller are intersected with `deciderOrgIds`; an id outside it is ignored. Unknown/forbidden campaign id → `NotFoundException`.
  - `remainingCents` per Spec §3 "Spending limit" (`null` when no limit); `renderPosition` per Spec §4 rule 6 (`null` when not queued).

- [ ] **Step 1:** Write `campaigns.service.spec.ts` (DB fixture from Task 1): `list hides org B campaigns from a USER of B`; `list orders FAILED before AWAITING, then by publishDate`; `pass requires AWAITING or FAILED (409 on PASSED)`; `rework stores the note and moves to REWORKING`; `addVersion writes v2 with the previous note and returns AWAITING`; `addVersion on AWAITING is 409`; `remainingCents is limit minus approved budgets, boosted counted twice`; `remainingCents is null without a limit`; `a campaign without video has renderPosition null`; `summary returns only campaigns decided between from and to`; DTO tests: `ReworkCampaignDto rejects whitespace-only note`, `CampaignVersionDto rejects 0 channels`. Run; expect FAIL.
- [ ] **Step 2:** Implement the DTOs and service.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: decide, version and list campaigns`.

### Task 3: Approve and Boost

**Files:**
- Modify: `libraries/nestjs-libraries/src/database/prisma/campaigns/campaigns.service.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/campaigns/campaigns.approve.spec.ts`

**Interfaces:**
- Consumes: `PostsService.validatePosts(orgId, …)` and `PostsService.createPost(orgId, body: CreatePostDto, 'WEB')` (`libraries/nestjs-libraries/src/database/prisma/posts/posts.service.ts`); `toMedia` and the post-building shape of `libraries/nestjs-libraries/src/chat/tools/integration.schedule.post.ts` (settings `{ __type: providerIdentifier }`, `value: [{ content, id: makeId(10), delay: 0, image }]`). Inject `PostsService` into `CampaignsService` (check `database.module.ts` for a circular-import risk; if Nest needs it, use `forwardRef`).
- Produces: `approve(userId, id, body: ApproveCampaignDto, boost: boolean): Promise<CampaignView>`.
  Order of operations (Spec §4 rules 2-6): load (404) → status must be AWAITING|FAILED (409) → channels minus `excludeIntegrationIds` (400 if empty) → integration check (`DISCONNECTED` when missing, deleted, `disabled` or `refreshNeeded`) → `validatePosts` (`INVALID_POST`) → on any problem: `transition` to FAILED with `failure`, return the view (HTTP 200; the UI reads `status: 'FAILED'`) → else `createPost` with `type: 'schedule'`, `date = publishDate` with each channel's `time`, one shared `group = makeId(10)`, content = copy split on blank lines into `<p>…</p>` (HTML-escaped) → `transition` to APPROVED/BOOSTED with `postGroup`, `decidedAt`, `decidedById`, `failure: null`, and when `videoSeconds` is set `renderQueuedAt: now`, `renderPriority: boost ? 1 : 0`. The `transition` happens BEFORE `createPost` (claim first, from `AWAITING|FAILED`) so a double tap cannot schedule twice; if `createPost` throws, transition back to FAILED with every channel `HELD_BACK` and rethrow as 502.

- [ ] **Step 1:** Write `campaigns.approve.spec.ts` with a fake `PostsService` (`{ validatePosts: vi.fn(), createPost: vi.fn() }`): `approve schedules one post per channel with one shared group`; `approve with a disabled X fails with X DISCONNECTED, others HELD_BACK, and createPost not called`; `approve with refreshNeeded counts as DISCONNECTED`; `invalid post from validatePosts fails as INVALID_POST`; `excludeIntegrationIds skips X and approves the rest`; `excluding every channel is 400`; `boost sets BOOSTED and renderPriority 1`; `approve without video does not queue a render`; `second approve on the same campaign is 409 and createPost runs once`; `approve from FAILED retries and clears failure`; `createPost throwing leaves FAILED with all HELD_BACK`; `a USER of the org gets 404`. Run; expect FAIL.
- [ ] **Step 2:** Implement `approve`.
- [ ] **Step 3:** Run this spec and Task 2's; expect PASS.
- [ ] **Step 4:** Commit `feat: approve and boost campaigns`.

### Task 4: Controller

**Files:**
- Create: `apps/backend/src/api/routes/campaigns.controller.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/campaigns/campaigns.controller.spec.ts`
- Modify: `apps/backend/src/api/api.module.ts` (add to `authenticatedController`)

**Interfaces:**
- Consumes: `CampaignsService` (Tasks 2-3), DTOs (Task 2).
- Produces `@ApiTags('Campaigns') @Controller('/campaigns') CampaignsController`:
  - `GET /organizations` → `organizations(user.id)`
  - `GET /` (`CampaignListQueryDto`) → `list`
  - `GET /counts` (`orgs?`) → `counts`
  - `GET /summary` (`CampaignSummaryQueryDto`) → `summary`
  - `POST /` `@RequireLoadedOrg()` (`CreateCampaignDto`) → `create(org.id, body)`
  - `POST /:id/versions` `@RequireLoadedOrg()` (`CampaignVersionDto`) → `addVersion(org.id, id, body)`
  - `POST /:id/approve` (`ApproveCampaignDto`) → `approve(user.id, id, body, false)`; `POST /:id/boost` → `approve(…, true)`
  - `POST /:id/pass` (`PassCampaignDto`), `POST /:id/rework` (`ReworkCampaignDto`)
  Use `@GetOrgFromRequest()` / `@GetUserFromRequest()` as in `brand-hub.controller.ts`. No logic in the controller.

- [ ] **Step 1:** Write the spec in the style of `brand-hub/brand.products.spec.ts` (metadata + `ValidationPipe`): `routes and methods match the table above`; `create and versions carry the loaded-org guard, decisions do not`; `pass rejects an unknown reason`; `list rejects an unknown status`. Run; expect FAIL.
- [ ] **Step 2:** Implement and register.
- [ ] **Step 3:** Run; expect PASS. Run `pnpm exec tsc -p apps/backend/tsconfig.app.json --noEmit` (or the backend's build target if that config differs); expect no errors in new files.
- [ ] **Step 4:** Commit `feat: expose campaign approvals over the API`.

### Task 5: Frontend foundation — route, menu, hooks, card

**Files:**
- Create: `apps/frontend/src/app/(app)/(site)/approvals/page.tsx` (same shape as `brand/page.tsx`, title "Approvals")
- Create: `apps/frontend/src/components/approvals/approvals.hooks.ts`
- Create: `apps/frontend/src/components/approvals/approvals.component.tsx`
- Create: `apps/frontend/src/components/approvals/campaign.card.tsx`
- Create: `apps/frontend/src/components/approvals/campaign.format.ts`
- Create: `apps/frontend/src/components/approvals/campaign.card.spec.tsx`
- Modify: `apps/frontend/src/components/layout/top.menu.tsx` (item `approvals`, path `/approvals`, `role: ['ADMIN', 'SUPERADMIN']`, placed before Brand, icon = the check-in-square from Doop `SideMenu`)
- Modify: `libraries/react-shared-libraries/src/translation/locales/en/translation.json`

**Interfaces:**
- Consumes: the API of Task 4; `CampaignView` (copy the interface into `approvals.hooks.ts`, frontend does not import backend code).
- Produces in `approvals.hooks.ts` (one SWR hook each, CLAUDE.md pattern): `useApprovalOrganizations()`, `useCampaigns(statuses: CampaignStatus[], orgIds: string[] | null)`, `useCampaignCounts(orgIds)`, `useCampaignSummary(orgIds)` (today in the browser timezone), and `useCampaignDecision()` returning `{ approve(id, excludeIntegrationIds?), boost(id, excludeIntegrationIds?), pass(id, reason), rework(id, note) }`, each resolving to `{ ok: true; campaign: CampaignView } | { ok: false; status: number }`.
- Produces in `campaign.format.ts`: `formatMoney(cents: number): string` (`5000`→`$50`, `12570`→`$125.70`), `formatRender(minutes: number|null): string` (`null`→`No video`, `45`→`45 min`, `120`→`2 h`, `70`→`1 h 10`), `whatGetsMade(c: CampaignView): string` (`3 posts · 1 image · 1 video, 20 s`; omit absent parts), `channelLabels(c)` (`X · Meta · E-mail`).
- Produces `CampaignCard({ campaign, statusLabel?: string })`: Doop component `CampaignCard` (frame `wocCFtJ30z`) — media with org chip and status chip ("Version N" when `version > 1`), two vitals (budget with "of $X left this month" only when `remainingCents !== null`; render), channel icons + labels, copy clamped to 4 lines, "What gets made", date line, "Details" link (prop `onDetails`). When `version > 1` it shows `CampaignChanges` (amber box of frame `Sxvmiwi0aV`: "Changed from version {n-1}, after your note", rows `label  ~~from~~ to`, "See note" opening the note). Fills its container.
- Produces `ApprovalsComponent`: picks `MobileApprovals` (Task 6) under `useMediaQuery('(max-width: 1025px)')`, else `DesktopApprovals` (Task 8); for this task both are placeholders rendering `CampaignCard` for the first queued campaign.

- [ ] **Step 1:** Write `campaign.card.spec.tsx` (jsdom, `useT` mocked as in `agents/agent.approval.spec.tsx`): `formatMoney/formatRender/whatGetsMade cases above`; `card hides the "left this month" line when remainingCents is null`; `card shows "Version 2" and the changes box for version 2`; `card shows "No video" for renderMinutes null`. Run; expect FAIL.
- [ ] **Step 2:** Implement files, menu item, translations.
- [ ] **Step 3:** Run; expect PASS. Run `pnpm lint` (root); expect no new errors in touched files.
- [ ] **Step 4:** Commit `feat: add the approvals route and campaign card`.

### Task 6: Mobile deck — swipe, stamps, decisions, toasts

**Files:**
- Create: `apps/frontend/src/components/approvals/mobile/mobile.approvals.tsx`
- Create: `apps/frontend/src/components/approvals/mobile/use.swipe.ts`
- Create: `apps/frontend/src/components/approvals/mobile/approval.toast.tsx`
- Create: `apps/frontend/src/components/approvals/mobile/mobile.approvals.spec.tsx`

**Interfaces:**
- Consumes: hooks + `CampaignCard` (Task 5); sheets of Task 7 (`PassSheet`, `ReworkSheet`, `DetailsSheet`) — build this task with those three as props-compatible stubs if Task 7 is not merged yet; Task 7 replaces them.
- Produces `useSwipe(onRelease: (dir: 'left'|'right'|'up'|'down') => void)` returning `{ bind (pointer handlers for the card), dx, dy, dir: dir|null, dragging }`. Threshold: 96px on the dominant axis; below it, release springs back and calls nothing. Uses pointer events only (no library).
- Screens: frames 1, 2, 3, 6, 8 start, 9, 11, 12 of Spec §2. While dragging, the card rotates `dx/20` degrees and shows the stamp (APPROVE green / BOOST ×2 pink / PASS red / REWORK amber) and the matching action button grows with "Release to approve|boost"; on boost drag the preview box shows `$budget → $budget×2` and the video-render line (`#{renderPosition ?? 'next'} in queue → First in queue`, hidden without video). Buttons do the same as gestures. Header row: org filter chip (dropdown of `useApprovalOrganizations`, "All organizations") and "{n} left" chip.
- Decisions: right → `approve`; up → `boost`; left → open `PassSheet`; down → open `ReworkSheet`. Result handling: `ok` and status APPROVED/BOOSTED → green toast "Approved · {org} {name}" + "{n} posts are on the calendar for {date}." (+ " The video render is #{renderPosition} in the local queue." when queued); `ok` and FAILED → red toast of frame 11 with "Try again" (approve again), "Approve without {channel}" (exclude the DISCONNECTED ones; label uses the first one's name) and "Skip for now" (moves the card to the end of the local deck); 409 → drop the card and revalidate; rework → amber toast "Sent for rework · {org} {name}" / "The agent is writing a new version from your note.". Toasts are a local component (top of the deck, as in the frames), not the global toaster.
- When the deck is empty render `MobileSummary` (Task 7).

- [ ] **Step 1:** Write `mobile.approvals.spec.tsx` (mock the hooks): `a 40px drag releases without deciding`; `a 120px right drag calls approve`; `an up drag calls boost`; `a left drag opens the pass sheet without calling pass`; `a FAILED result shows Try again and Approve without X`; `Approve without X calls approve with X's integration id`; `a 409 removes the card and revalidates`. Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: decide campaigns by swiping on mobile`.

### Task 7: Mobile sheets and empty state

**Files:**
- Create: `apps/frontend/src/components/approvals/mobile/pass.sheet.tsx`, `rework.sheet.tsx`, `details.sheet.tsx`, `mobile.summary.tsx`
- Create: `apps/frontend/src/components/approvals/mobile/mobile.sheets.spec.tsx`

**Interfaces:**
- Consumes: `BottomSheet` from `apps/frontend/src/components/ui/bottom.sheet.component.tsx` (reuse it; extend its props only if a frame needs it); hooks of Task 5.
- Produces `PassSheet({ campaign, onPick(reason), onUndo })` — frame `Q0HEYT-FX0`: "Why are you passing?", "Pick one. The agent reads it before planning the next round.", three rows ($ icon "Budget is too high", lines icon "The copy is not good", chat icon "Wrong brand voice"), "Undo, put the card back".
- Produces `ReworkSheet({ campaign, onSend(note), onCancel })` — frame `PUVEXLG3Hy`: "What should be changed?", textarea autofocus, max 2000, "Send for rework" disabled while the trimmed note is empty, "Cancel, put the card back".
- Produces `DetailsSheet({ campaign, onClose, onDecide(dir) })` — frame `6Upth7e_jd`: title, "{org} · {date}", Copy (full, whitespace preserved), Image prompt (mono box), Channels (icon, name, "{kind label} · {time}" with Post / Post and ad / Newsletter), Cost ("Meta Ads budget  $50  $100 with Boost", "Local render, 1 video of 20 s  45 min" only with video), and the four round action buttons.
- Produces `MobileSummary({ orgIds })` — frame `dmQ7fX7uwl`: check badge, "All caught up", "No campaigns are waiting for you." (Spec §5), four counters Approved/Boosted/Reworked/Passed from `useCampaignSummary`, "Decided today" rows (name, "{org} · {money} · {render}" or "{org} · version {n+1} is being prepared" for REWORKING or "{org} · {pass reason label}" for PASSED) with status pills, "Open the calendar" button linking to `/launches`.

- [ ] **Step 1:** Write `mobile.sheets.spec.tsx`: `pass sheet calls onPick with BUDGET_TOO_HIGH`; `rework sheet keeps Send disabled for whitespace`; `details sheet shows "$100 with Boost" for a $50 budget`; `details sheet hides the render line without video`; `summary counts each status once and labels a passed row with its reason`. Run; expect FAIL.
- [ ] **Step 2:** Implement; wire into `mobile.approvals.tsx` (replace Task 6 stubs).
- [ ] **Step 3:** Run this spec and Task 6's; expect PASS.
- [ ] **Step 4:** Commit `feat: add pass, rework and details sheets`.

### Task 8: Desktop queue

**Files:**
- Create: `apps/frontend/src/components/approvals/desktop/desktop.approvals.tsx`, `approvals.rail.tsx`, `campaign.table.tsx`, `campaign.panel.tsx`
- Create: `apps/frontend/src/components/approvals/desktop/desktop.approvals.spec.tsx`

**Interfaces:**
- Consumes: hooks + `CampaignCard` pieces (`CampaignChanges`, format helpers) of Task 5; `PassSheet` / `ReworkSheet` content of Task 7 rendered in a modal via `useModals` (`components/layout/new-modal`) instead of a bottom sheet.
- Produces the layout of frames `1iq5zesu6X` and `hAsOBXelDX` inside the content area of the app shell:
  - Rail (260px): tabs Awaiting approval / Reworking / Approved / Boosted / Passed / Failed with counts from `useCampaignCounts` (selected tab has the purple 4px bar, Failed count red when > 0); "Organizations" checkboxes from `useApprovalOrganizations` (all checked by default; filter passed to every hook).
  - Middle: "{Tab} ({n})", hint "Arrow keys decide the selected campaign" on decidable tabs, table columns Campaign (thumb, name, "Version N" amber pill when > 1, "{org} · {date}"), Budget ("$20" + "of $187.40 left" when known), Render, Channels (icons) — Failed tab replaces Channels with Problem pill ("Not scheduled" red; the amber "Render waiting" pill is added in Task 9). Selected row has the purple border (red on Failed).
  - Right panel: image with org chip and "Version N" chip, title, "{date} · {what gets made}", vitals, `CampaignChanges`, Copy, Image prompt (mono); footer buttons Pass ← / Rework ↓ / Boost ×2 ↑ / Approve →. On a FAILED campaign: red box "Could not approve this campaign" / "You approved it at {time}, but nothing was scheduled and no budget was spent." with per-channel rows (X icon + "Channel disconnected" / "Post is not valid", minus icon + "Held back"), and buttons "Try again", "Approve without {name}", "Reconnect {name}" (links to `/launches`).
  - Keyboard: ←/↓/↑/→ trigger Pass/Rework/Boost/Approve on the selected campaign when focus is not in an input; after a decision the next row is selected.

- [ ] **Step 1:** Write `desktop.approvals.spec.tsx`: `tabs show counts and switch the status filter`; `unchecking an organization removes it from the hook filter`; `ArrowRight approves the selected campaign and selects the next`; `ArrowLeft opens the pass modal`; `arrow keys do nothing while typing in an input`; `a FAILED campaign shows Approve without X and Reconnect X`. Run; expect FAIL.
- [ ] **Step 2:** Implement and replace the Task 5 placeholder.
- [ ] **Step 3:** Run all approvals specs; expect PASS. Run `pnpm lint`; expect no new errors.
- [ ] **Step 4:** Commit `feat: add the desktop approvals queue`.

### Task 9: Render worker contract (approved by the user on 2026-12-04, public API exposure included)

The render-worker UI (frame `Ii3HnyrAdd`, the desktop "local render worker is offline" banner and the "Render waiting" problem pill) needs a worker that reports in. The worker is an external process authenticated with the organization's public API key.

**Files:**
- Modify: `schema.prisma` (model `CampaignRenderWorker { id uuid; organizationId String @unique; lastSeenAt DateTime; organization relation }`, back-relation on `Organization`)
- Modify: `campaigns.repository.ts`, `campaigns.service.ts`, `campaign.dto.ts`
- Create: `apps/backend/src/public-api/routes/v1/public.campaigns.controller.ts` (follow the existing public controllers in that folder for auth: `@GetOrgFromRequest()` populated by `PublicAuthMiddleware`); register it where the other public controllers are registered.
- Create: `libraries/nestjs-libraries/src/database/prisma/campaigns/campaigns.render.spec.ts`
- Modify: frontend `approvals.hooks.ts`, `mobile.approvals.tsx`, `approval.toast.tsx`, `desktop.approvals.tsx`, `campaign.table.tsx`, `campaign.panel.tsx`, translations

**Interfaces:**
- Produces on `CampaignsService`: `heartbeat(orgId): Promise<void>` (upsert `lastSeenAt = now`); `renderQueue(orgId): Promise<{ id: string; name: string; imagePrompt: string|null; imageUrl: string|null; videoSeconds: number; priority: number }[]>` (queue order of Spec §4 rule 6; only these fields); `markRendered(orgId, id): Promise<void>` (404 when not in the org's queue; sets `renderedAt`).
- Produces public routes: `POST /public/v1/campaigns/render-worker/heartbeat`, `GET /public/v1/campaigns/render-queue`, `POST /public/v1/campaigns/:id/rendered`.
- `CampaignView` gains `workerLastSeenAt: string | null` (the campaign's org worker) and `renderWaiting: boolean` (= has a video, approved/boosted, `renderedAt` null, and the worker is missing or `lastSeenAt` older than 10 minutes). `GET /campaigns/counts` is unchanged; `FAILED` tab additionally lists APPROVED/BOOSTED campaigns with `renderWaiting` (Problem pill "Render waiting", amber).
- UI: mobile, after an approve/boost whose result has `renderWaiting`, show the amber toast of frame `Ii3HnyrAdd` instead of the green one: "Approved, but the video is not queued", "{org} {name}: the local render worker has not checked in for {N} minutes." (or "has never checked in." when null), checklist "{n} posts scheduled for {date}" (green check) / "Video render waiting for the worker" (amber), buttons "Check again" (revalidate the campaign list) and "Dismiss", footnote "The posts that need the video will not go out until it is rendered." Desktop Failed tab: the banner "The local render worker is offline. It last checked in {N} minutes ago. {k} video(s) waiting; approvals still schedule the posts." with "Check again", shown when any listed campaign has `renderWaiting`.

- [ ] **Step 1:** Write `campaigns.render.spec.ts`: `heartbeat creates then updates lastSeenAt`; `renderQueue returns boosted first and never returns copy-less extra fields`; `renderQueue of org A never contains org B campaigns`; `markRendered on another org's campaign is 404`; `renderWaiting is true with no worker, false after a fresh heartbeat, true again after 11 minutes`. Add frontend cases to the existing approvals specs: `approve with renderWaiting shows the amber worker toast`; `Failed tab shows the worker banner and the Render waiting pill`. Run; expect FAIL.
- [ ] **Step 2:** Implement backend, public controller and UI.
- [ ] **Step 3:** Run all campaigns and approvals specs; expect PASS.
- [ ] **Step 4:** Commit `feat: let a local render worker report in`.

---

## Execution notes for the controller
- Work in a worktree on branch `feat/campaign-approvals` created from `dev`.
- After Task 8, per CLAUDE.md, dispatch one agent to compare the new code against existing patterns (Brand Hub backend, `launches`/`brand-hub` frontend) and flag anything that looks foreign.
