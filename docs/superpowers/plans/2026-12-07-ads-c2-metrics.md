# Ads (paid media) — Group C2 (metrics and the hard spending limit) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every hour Postiz pulls spend, impressions and clicks of every running campaign from Meta and
Google Ads, shows them (Telemetry tab, list, variant matrix, spending limits), counts the measured
spend against the organization's monthly limit, turns every campaign of the organization off before
the limit is passed, and brings them back on the 1st or as soon as an admin raises the limit.

**Architecture:** The `AdsProvider` contract gains `insights()`, implemented in `MetaAdsProvider` and
`GoogleAdsProvider`; generic code never tests which provider it is. Measured numbers live in a new
`AdMetricHour` model (campaign × platform × variant × UTC hour, overwritten on every pull). One
infinite Temporal workflow `adsMetricsWorkflow` (new file, started by `InfiniteWorkflowRegister` like
`salesWinBackSweepWorkflow`) runs every hour: pull every deployment, then check every organization's
limit (warn, cut, release) and re-request the sync of campaigns whose platforms are not in the wanted
state. Limit events are stored as `AdAlert` rows; C4 delivers them (Telegram, in-app).

**Tech Stack:** NestJS, Prisma (`db push`), Temporal (`nestjs-temporal-core`, `@temporalio/workflow`),
Meta Marketing API v25.0 and Google Ads REST API v26 over plain `fetch` (no new npm package),
`dayjs` + its `utc` / `timezone` plugins (already a dependency), Vite React, Tailwind 3, SWR +
`useFetch`, vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-ads-design.md` §2 (anti-goals), §6, §7.3, §7.5, §9, §10
(read first). The C1 plan `docs/superpowers/plans/2026-12-06-ads-c1-platforms.md` holds the
conventions kept here; C1 is on `dev` (`97cd9a23`). API research notes for Tasks 2-3 are copied into
those tasks.

## Global Constraints

- Everything in the Group A, B and C1 Global Constraints still binds: CLAUDE.md layers (DTO →
  Controller → Service → Repository), no raw SQL (use Prisma `groupBy` / `aggregate`), one SWR call
  per hook, no `--color-custom*`, **no new npm packages**, `t('ads_<key>', 'English')` keys in
  `libraries/react-shared-libraries/src/translation/locales/en/translation.json`, admin-only access
  (`AdsRepository.adminOrgs`, 404 otherwise), money in integer minor units of the org's
  `adsCurrency`, tests `npx -y pnpm@10.6.1 exec vitest run --config vitest.config.ts <path>`, lint
  gate = `tsc --noEmit -p <project>` + prettier.
- **Never** return or log a token or the `AdAccount` row; every read of `AdAccount` uses a `select`.
- Generic code (services, repositories, workflow, frontend) never names Meta or Google behaviour.
  Platform values (API fields, action types, time-zone lookups) live only in the provider files.
- **A number is shown only when Postiz measured it** (spec §2 anti-goal). Purchases and ROAS stay "—"
  in C2 with the caption "Purchases appear once a sales source is connected" (C3 confirms them).
  The platforms' own purchase claims are stored (`claimedPurchases`) and never shown in C2.
- **Spend is never dropped**: a row the provider cannot tie to a variant is stored with
  `variantCode = ''` (the platform total) and still counts toward the limit.
- Months are calendar months in the **server time zone**, as in §7.5 (`new Date(y, m, 1)`); hours
  are stored as UTC instants (`AdMetricHour.hour` = start of the hour in UTC).
- Orchestrator: no existing workflow file or activity signature changes. `adsMetricsWorkflow` and
  its activities are new (new methods on `AdsActivity`; existing methods untouched). Adding a start
  call to `libraries/nestjs-libraries/src/temporal/infinite.workflow.register.ts` is allowed (not a
  workflow file).
- Every provider HTTP call is a `fetch` that specs stub with `vi.stubGlobal('fetch', fetchMock)` (+
  `vi.unstubAllGlobals()`); no spec reaches the network. Real QA waits for credentials.
- Visual source: Doop canvas `qgnn0tOIMN`, page `1NcZxoESI9`: #4 `0AKWrLLbhe` (Telemetry), #18
  `XmyOq9KCqw` (mobile Telemetry), #23 `aW_Ti5phMV` (limit reached), #1 `e7OXvZuuYW` / #17
  `lonbdl_g3k` (list KPIs), #2 `2dr2bKAD7c` / #28 `W9noCswunu` (variant matrix), #22 `XESAMZfhGf` /
  #33 `fd-RM3OfdQ` (limits). Read with the Doop MCP (`get_frame` with `expand_components: true`,
  `get_frame_screenshot`, agent_name `"Claude"`), read-only. Copy strings verbatim from the frames
  except where a ruling below replaces them.
- Commit after each task, message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`;
  each task also updates `docs/superpowers/ads-status.md` (C2 task table, "Checks still to do").

## Review Focus

1. A later pull returns a different number for an hour already stored (late data, corrections):
   the stored row is replaced, never added to (Task 1 test `a pull replaces the hours it returns`).
2. The platform reports spend for an ad Postiz does not know (deleted variant, an ad made by hand
   in the campaign): it is stored under the platform total (`variantCode ''`) and counts toward the
   limit (Task 2 test `an unknown ad still counts`).
3. The limit is reached while pausing one platform fails: the campaign is OFF_LIMIT, the other
   platform is off, a TURN_OFF_FAILED alert is stored once, and the next hour asks for the sync
   again (Task 5 tests).
4. On the 1st, an OFF_LIMIT campaign whose daily budget no longer fits a lowered limit stays
   OFF_LIMIT while the ones that fit come back, oldest first (Task 5 test `the 1st brings back only
   what fits`).
5. An expired account or a platform that keeps failing during a pull: that deployment keeps its last
   numbers and its pull time, the other deployments and the limit check still run, nothing throws out
   of the workflow (Task 4 test `one failing pull never stops the hour`).

## Rulings in this plan (spec gaps decided here, open to correction)

- **C2-1** One model `AdMetricHour` keyed `(adCampaignId, platform, variantCode, hour)`; each pull
  **replaces** the hours it returns (upsert), because both platforms correct recent numbers. Each
  pull reads the **last 3 days** in the account's time zone up to now, which covers Google's
  reporting delay and Meta's late corrections; nothing older is re-read.
- **C2-2** Google Search runs one responsive search ad for every variant (C1-6), so Google numbers
  cannot be split by variant: they are stored with `variantCode ''` and the By variant table shows
  them as one row "Google Search · written from every copy". Meta numbers are per ad, and each Meta
  ad is one variant (`externalIds.ads[code]`).
- **C2-3** Clicks are **link clicks** (Meta `inline_link_clicks`, Google `metrics.clicks`) so CPC
  means the same on both platforms. CPC = spend ÷ clicks, "—" with 0 clicks.
- **C2-4** **The cut happens before the limit, not after it.** Measured spend arrives late (one pull
  an hour, and the platforms report with a delay), so an organization is turned off when
  `spent + 2 × (Σ daily budgets of its ACTIVE campaigns ÷ 24) ≥ limit`, i.e. when two more hours at
  the current budgets would reach the limit. The cut covers every ACTIVE campaign and every APPROVED
  campaign that has deployments; they become OFF_LIMIT (`offLimitAt` = now) and their platforms are
  paused through the C1 sync. Campaigns never started are not touched (Start re-checks the limit).
  Frame #23's "$3.20 went over" line shows only when measured spend later passes the limit.
- **C2-5** No platform-side spend cap in C2 (`setSpendCap` of spec §9 is dropped): Google Search has no
  lifetime cap for a campaign with a daily budget, and a per-campaign cap on Meta cannot express one
  limit shared by every campaign of an organization. The margin of C2-4 is the protection.
- **C2-6** Release: on the first hourly check of a new month, and right after an admin saves the
  limits, OFF_LIMIT campaigns of that organization come back one by one, oldest `startedAt` first,
  while each still fits (§7.5 math with the new spend); the ones that do not fit stay OFF_LIMIT. Coming
  back = status APPROVED, deployments PENDING, sync requested (the C1 Resume path; `finish` makes them
  ACTIVE).
- **C2-7** OFF_LIMIT lifecycle: no Resume (409 "It comes back when the spending limit allows it.");
  Pause → PAUSED (it then stays off at the next release); End allowed; running edits allowed (as
  PAUSED). OFF_LIMIT ranks after ACTIVE in the list and gets the rail tab "Off, limit reached". It
  is not in the committed budget (it is off); release re-checks it.
- **C2-8** Alerts are stored, not delivered (delivery is C4): `AdAlert` with kind `LIMIT_WARNING`
  (spent ≥ `adsWarnPercent` % of the limit), `LIMIT_REACHED` (the cut ran) and `TURN_OFF_FAILED` (a
  deployment of an off campaign is FAILED). Each has a unique `key` so it is written once:
  `limit-warning:<orgId>:<yyyy-mm>:<limitCents>`, `limit-reached:<orgId>:<yyyy-mm>:<limitCents>`,
  `turn-off-failed:<deploymentId>:<offLimitAt ISO>` — only for OFF_LIMIT campaigns (the limit's own
  failure); a Pause or End that keeps failing is re-requested by C2-9 and alerted in C4. A raised
  limit gets new alerts.
- **C2-9** Reconcile (closes the C1 Known open item): every hour, after the limit check, a campaign
  that should be off (PAUSED, ENDED, OFF_LIMIT) with a deployment FAILED, or any campaign with a
  deployment PENDING for more than 15 minutes, gets `AdsSyncService.request(id)` again. Ended
  campaigns are reconciled for 3 days after `endedAt`.
- **C2-10** What is pulled: deployments whose stored state has a platform campaign id
  (`provider.insights` returns `[]` otherwise), of campaigns that are not ENDED, or ENDED less than 3
  days ago. A deployment on an EXPIRED or deleted account is skipped (its spend is unknown; the
  CONNECTION_EXPIRED alert is C4, listed as a Known open item).
- **C2-11** Range picker values: `today`, `7d` (default, "Last 7 days"), `30d`, `month` ("This
  month"); ranges end now and start at local midnight of the first day (server time zone).
- **C2-12** The list's Spend tile shows one amount per currency when the selected organizations use
  different currencies ("$40.00 · R$ 120,00"); the Spend column of a row uses its campaign's currency.
- **C2-13** Telemetry in C2 = frames #4 / #18 without the ROAS alert, the Stripe panel and the ROAS
  chart (all three need confirmed revenue: C3). Header line: "Pulled from {{platforms}} every hour.
  Last pull {{ago}}." ("Not pulled yet" before the first pull).
- **C2-14** The list banner and rail card of #23 show for an organization with a `LIMIT_REACHED` alert
  this month that still has OFF_LIMIT campaigns; "See what ran" selects the "Off, limit reached" tab,
  "Raise the limit" opens `/ads/limits`.

## File Structure

- Modify `libraries/nestjs-libraries/src/database/prisma/schema.prisma` (AdMetricHour, AdAlert,
  AdAlertKind, `AdCampaign.offLimitAt`, `AdDeployment.metricsPulledAt`, relations).
- Modify `libraries/nestjs-libraries/src/ads/providers/ads.provider.interface.ts` (`insights`,
  `AdsInsightsInput`, `AdsInsightHour`), `meta.ads.provider.ts`, `google.ads.provider.ts` (+ specs).
- Create `libraries/nestjs-libraries/src/database/prisma/ads/ads.metrics.repository.ts`,
  `ads.metrics.service.ts`, `ads.limit.service.ts` (+ specs); modify `ads.repository.ts`,
  `ads.service.ts`, `ads.sync.service.ts` (wanted state only if needed), `database.module.ts`,
  `ads/test/ads.fixture.ts`.
- Modify `libraries/nestjs-libraries/src/dtos/ads/ad.campaign.dto.ts` (range query DTO).
- Modify `apps/backend/src/api/routes/ads.controller.ts` (metrics, summary, limits through
  `AdsLimitService`).
- Create `apps/orchestrator/src/workflows/ads.metrics.workflow.ts`; modify
  `apps/orchestrator/src/activities/ads.activity.ts` (new methods only), `workflows/index.ts`,
  `libraries/nestjs-libraries/src/temporal/infinite.workflow.register.ts`.
- Frontend: create `apps/frontend/src/components/ads/detail/telemetry.tab.tsx` (+ spec),
  `apps/frontend/src/components/ads/list/limit.banner.tsx`; modify `ads.hooks.ts`, `ads.detail.tsx`,
  `mobile.ads.detail.tsx`, `variants.matrix.tsx`, `ads.list.tsx`, `mobile.ads.list.tsx`,
  `ads.table.tsx`, `ads.rail.tsx`, `limits/ads.limits.tsx`, `spend.limit.tsx`, `ads.status.tsx`.

---

### Task 1: Data model, provider contract and the metrics repository

**Files:** Modify `schema.prisma`, `ads.provider.interface.ts`, `ads/test/ads.fixture.ts`; create
`ads.metrics.repository.ts`, `ads.metrics.repository.spec.ts`; modify `database.module.ts`.

**Interfaces:**
- Prisma (additive):
  ```prisma
  enum AdAlertKind { LIMIT_WARNING  LIMIT_REACHED  TURN_OFF_FAILED }

  model AdMetricHour {
    id               String     @id @default(uuid())
    organizationId   String
    adCampaignId     String
    platform         AdPlatform
    variantCode      String     // '' = the platform total (no variant)
    hour             DateTime   // start of the hour, UTC
    spendCents       Int
    impressions      Int
    clicks           Int
    claimedPurchases Int
    updatedAt        DateTime   @updatedAt
    adCampaign       AdCampaign @relation(fields: [adCampaignId], references: [id], onDelete: Cascade)
    @@unique([adCampaignId, platform, variantCode, hour])
    @@index([organizationId, hour])
  }

  model AdAlert {
    id             String      @id @default(uuid())
    organizationId String
    adCampaignId   String?
    kind           AdAlertKind
    key            String      @unique
    data           Json        @default("{}")
    createdAt      DateTime    @default(now())
    @@index([organizationId, kind, createdAt])
  }
  ```
  `AdCampaign.offLimitAt DateTime?`, `AdCampaign.metrics AdMetricHour[]`,
  `AdDeployment.metricsPulledAt DateTime?`.
- `ads.provider.interface.ts`:
  ```ts
  export interface AdsInsightHour {
    hour: Date;            // UTC start of the hour
    variantCode: string;   // '' when the platform cannot tie it to one variant
    spendCents: number;
    impressions: number;
    clicks: number;
    claimedPurchases: number;
  }
  export interface AdsInsightsInput {
    account: AdsSyncInput['account'];
    state: AdsSyncState;   // what the sync stored for this deployment
    days: number;          // read this many days back, in the account's time zone, up to now
  }
  // on AdsProvider:
  insights(input: AdsInsightsInput): Promise<AdsInsightHour[]>;
  ```
  Errors as in `sync`: `AdsAuthExpiredError`, `AdsSyncError('RATE_LIMITED' | 'ERROR')`.
- `AdsMetricsRepository` (new, `@Injectable`, `PrismaRepository<'adMetricHour'>` like the others):
  - `saveHours(campaignId: string, organizationId: string, platform: AdPlatform, hours: AdsInsightHour[]): Promise<void>`
    — one transaction of upserts on the unique key (replaces values).
  - `spent(orgIds: string[], from: Date, to: Date): Promise<Record<string, number>>` — Σ `spendCents`
    by organization (`groupBy`), hours `>= from` and `< to`.
  - `campaignTotals(campaignIds: string[], from: Date, to: Date): Promise<Record<string, { spendCents: number; impressions: number; clicks: number }>>`.
  - `campaignBreakdown(campaignId: string, from: Date, to: Date): Promise<{ platform: AdPlatform; variantCode: string; spendCents: number; impressions: number; clicks: number }[]>`.
  - `pulled(deploymentId: string, at: Date)` — sets `metricsPulledAt`.
- Fixture: `seedMetricHour(campaign, { platform, variantCode, hour, spendCents, impressions?, clicks? })`.
- Both stub providers used by existing specs gain `insights: vi.fn().mockResolvedValue([])` so the
  existing specs keep compiling.

- [ ] **Step 1: Failing tests** in `ads.metrics.repository.spec.ts` (real DB, two-orgs fixture):
  `a pull replaces the hours it returns` (save 100 cents for 10:00, save 130 for 10:00 → one row,
  130); `spent counts only the organization and the range` (org A 10:00 = 500, 23:00 of the day before
  `from` = 900, org B 10:00 = 700 → A 500, B 700); `the platform total counts in spent`
  (`variantCode ''` 300 + `'v-01'` 200 → 500); `campaignBreakdown groups by platform and variant`.
- [ ] **Step 2: Run** `npx -y pnpm@10.6.1 run prisma-db-push` then the spec → FAIL.
- [ ] **Step 3: Implement** the schema, types, repository, fixture helper, provider stubs; register
  `AdsMetricsRepository` in `database.module.ts`.
- [ ] **Step 4: Run** the spec and every `ads/**` spec → PASS.
- [ ] **Step 5: Commit** `feat: store hourly ad metrics and the limit alerts`.

### Task 2: MetaAdsProvider — insights

**Files:** Modify `meta.ads.provider.ts`, `meta.ads.provider.spec.ts`.

**Interfaces:** Consumes Task 1 types. Produces `MetaAdsProvider.insights(input)`.

API (Meta docs; real QA pending):
- Account time zone: `GET /act_{account.externalId}?fields=timezone_name` (IANA name, e.g.
  `America/Sao_Paulo`). Days = the last `days` dates in that zone ending today:
  `since` = today − (days − 1), `until` = today.
- Results: `GET /{externalIds.campaignId}/insights` through the existing `_graph` helper with
  `level=ad`, `breakdowns=hourly_stats_aggregated_by_advertiser_time_zone`, `time_increment=1`,
  `time_range={"since":"YYYY-MM-DD","until":"YYYY-MM-DD"}`,
  `fields=ad_id,spend,impressions,inline_link_clicks,actions`, `limit=500`; follow `paging.next` until
  absent. Each row: `date_start` (local date), `hourly_stats_aggregated_by_advertiser_time_zone`
  (`"HH:00:00 - HH:59:59"`), `spend` (decimal string in the account currency → cents with
  `Math.round(Number(spend) * 100)`), `impressions`, `inline_link_clicks` (strings; missing → 0),
  `actions` (array of `{ action_type, value }`; claimed purchases = the value of
  `offsite_conversion.fb_pixel_purchase`, else 0).
- Hour → UTC with `dayjs.tz(`${date_start} ${HH}:00`, timezone).utc()` (`dayjs/plugin/utc` and
  `dayjs/plugin/timezone`, extended once at the top of the file).
- `ad_id` → `variantCode` through the inverse of `externalIds.ads`; unknown → `''`. Rows of the same
  (hour, code) are summed before returning.
- Errors: the existing `_graph` mapping (190 → `AdsAuthExpiredError`; `META_RATE_LIMIT_CODES` →
  `RATE_LIMITED`; also add 4, 613, 80000, 80003, 80004, 80014 to `META_RATE_LIMIT_CODES` if missing).
- No `externalIds.campaignId` → return `[]` without any call.

- [ ] **Step 1: Failing tests** (fetch stub): `insights reads the campaign per ad and hour`
  (request URL has `level=ad`, the hourly breakdown, `time_range` of 3 days in the account time zone;
  `spend "12.34"` → 1234 cents; the ad id of `externalIds.ads['v-02']` → `variantCode 'v-02'`;
  hour `"14:00:00 - 14:59:59"` on `2026-12-05` in `America/Sao_Paulo` → `2026-12-05T17:00:00.000Z`);
  `an unknown ad still counts` (ad id not in `externalIds.ads` → `variantCode ''`);
  `claimed purchases come from the pixel purchase action`; `pages are followed` (`paging.next`);
  `no campaign id reads nothing` (no fetch, `[]`); `an expired token throws AdsAuthExpiredError`;
  `a rate limit throws RATE_LIMITED`; `a half-hour time zone keeps its offset` (`Asia/Kolkata`,
  `"09:00:00 - 09:59:59"` on `2026-12-05` → `2026-12-05T03:30:00.000Z`).
- [ ] **Step 2-4: FAIL → implement → PASS** (the whole provider spec).
- [ ] **Step 5: Commit** `feat: read hourly results from Meta`.

### Task 3: GoogleAdsProvider — insights

**Files:** Modify `google.ads.provider.ts`, `google.ads.provider.spec.ts`.

**Interfaces:** Consumes Task 1 types. Produces `GoogleAdsProvider.insights(input)`; every row has
`variantCode ''` (C2-2).

API (Google Ads docs; real QA pending):
- Customer time zone: `POST customers/{account.externalId}/googleAds:search` through the existing
  `_ads` helper (it sends the developer token and the bearer token from `_access(refreshToken)`) with
  `{ query: "SELECT customer.time_zone FROM customer" }`.
- Results: the same endpoint with
  `SELECT segments.date, segments.hour, metrics.cost_micros, metrics.impressions, metrics.clicks,
  metrics.conversions FROM campaign WHERE campaign.resource_name = '<externalIds.campaign>' AND
  segments.date BETWEEN '<since>' AND '<until>'` (`since` / `until` as in Task 2, in the customer time
  zone); follow `nextPageToken` (body `{ query, pageToken }`) until absent; never send `pageSize`.
  Rows: `results[].segments.date` (`YYYY-MM-DD`), `segments.hour` (0-23), `metrics.costMicros`,
  `metrics.impressions`, `metrics.clicks` (int64 as strings in REST JSON), `metrics.conversions`
  (double). Cents = `Math.round(Number(costMicros) / 10000)`; claimed purchases =
  `Math.round(conversions)`.
- Hour → UTC with `dayjs.tz` as in Task 2.
- Errors: the existing `_ads` / `_access` mapping (`invalid_grant`, `OAUTH_TOKEN_INVALID` →
  `AdsAuthExpiredError`; `RESOURCE_EXHAUSTED` / `RESOURCE_TEMPORARILY_EXHAUSTED` / 429 →
  `RATE_LIMITED`; add the missing ones).
- Unverified in the docs, to check in real QA: `segments.hour` selectable `FROM campaign` (commonly
  used); listed under "Checks still to do".
- No `externalIds.campaign` → return `[]` without any call.

- [ ] **Step 1: Failing tests** (fetch stub): `insights reads the campaign per date and hour` (one
  `googleAds:search` with the GAQL below filtered on `externalIds.campaign`, dates of the last 3 days
  in the customer time zone; `cost_micros "12340000"` → 1234 cents (round half up); date
  `2026-12-05` hour `14` in `America/Sao_Paulo` → `2026-12-05T17:00:00.000Z`; `variantCode ''`);
  `conversions are rounded into claimed purchases` (`2.6` → 3); `pages are followed`
  (`nextPageToken`); `no campaign reads nothing`; `a revoked token throws AdsAuthExpiredError`;
  `RESOURCE_EXHAUSTED throws RATE_LIMITED`.
- [ ] **Step 2-4: FAIL → implement → PASS**.
- [ ] **Step 5: Commit** `feat: read hourly results from Google Ads`.

### Task 4: The hourly pull and the metrics workflow

**Files:** Create `ads.metrics.service.ts`, `ads.metrics.service.spec.ts`,
`apps/orchestrator/src/workflows/ads.metrics.workflow.ts`; modify `ads.activity.ts` (new methods),
`workflows/index.ts`, `infinite.workflow.register.ts`, `ads.repository.ts`, `database.module.ts`.

**Interfaces:**
- `AdsRepository.metricsTargets(endedSince: Date): Promise<string[]>` — deployment ids of C2-10
  (campaign not deleted, status ≠ ENDED or `endedAt >= endedSince`, account not deleted and
  CONNECTED).
- `AdsMetricsService`:
  - `targets(): Promise<string[]>` → `metricsTargets(now − 3 days)`.
  - `pull(deploymentId: string): Promise<'pulled' | 'skipped' | 'expired'>` — loads the deployment,
    `forSync(account)`; account gone / not CONNECTED → `'skipped'`; `provider.insights({ account,
    state, days: 3 })` → `saveHours` + `pulled(now)`; `AdsAuthExpiredError` → account
    `markExpired`, `'expired'` (no throw); `AdsSyncError` `RATE_LIMITED` / `ERROR` → rethrown (Temporal
    retries); the stored hours and `metricsPulledAt` stay as they were.
- Activities on `AdsActivity` (new methods, injected `AdsMetricsService`): `adMetricsTargets()`,
  `adMetricsPull(deploymentId: string)`. Task 5 adds `adLimitOrgs()`, `adLimitCheck(orgId: string)`
  and `adReconcile()` and their steps in the workflow (the file is new on this branch, so it may
  still change).
- Workflow `adsMetricsWorkflow()` in the new file, modelled on `sales.win.back.sweep.workflow.ts`:
  ```
  loop:
    ids = adMetricsTargets()                      (1 min, 3 attempts)
    for each chunk of 5 ids: allSettled(adMetricsPull(id))   (2 min, 3 attempts, 30 s, ×2)
    orgs = adLimitOrgs(); allSettled(orgs.map(adLimitCheck)) (1 min, 3 attempts)   ← Task 5
    adReconcile().catch(() => undefined)          (2 min, 3 attempts)               ← Task 5
    sleep('1 hour')
    continueAsNew after 24 loops or historyLength > 1000
  ```
  Every step is wrapped so a failure never ends the loop. Registered in `InfiniteWorkflowRegister`
  (`workflowId: 'ads-metrics'`, `taskQueue: 'main'`, same try/catch as the others).

- [ ] **Step 1: Failing tests** (real DB, provider stubs): `pull stores the hours and the pull time`;
  `an expired account stops its pull only` (account EXPIRED, `'expired'`, no throw, hours untouched);
  `one failing pull never stops the hour` (provider throws `ERROR` → rethrown by `pull`; the other
  deployment's pull still stores) ; `targets skip ended campaigns after 3 days and deleted accounts`;
  `a deployment with nothing created reads nothing` (provider called, `[]`, pull time set).
- [ ] **Step 2-4: FAIL → implement → PASS**; `tsc --noEmit -p apps/orchestrator/tsconfig.json` shows
  no new error.
- [ ] **Step 5: Commit** `feat: pull ad results every hour`.

### Task 5: The hard limit, release, alerts and reconcile

**Files:** Create `ads.limit.service.ts`, `ads.limit.service.spec.ts`; modify `ads.service.ts`,
`ads.repository.ts`, `ads.controller.ts` (`PUT /ads/limits` → `AdsLimitService.saveLimits`),
`database.module.ts`.

**Interfaces:**
- `AdsService` changes:
  - `_limitViews`: `spentCents` = `AdsMetricsRepository.spent(orgIds, monthStart, nextMonthStart)`;
    `AdLimitView` gains `reached: { at: string; limitCents: number; offCount: number } | null` (the
    newest `LIMIT_REACHED` alert of this month while the org has OFF_LIMIT campaigns) and
    `activeDailyCents` (Σ daily budgets of ACTIVE campaigns).
  - OFF_LIMIT lifecycle (C2-7): `RUNNING` gains OFF_LIMIT; `pause` from OFF_LIMIT → PAUSED; `end`
    from OFF_LIMIT; `resume` from OFF_LIMIT → 409 "It comes back when the spending limit allows it.";
    `STATUS_RANK` gets OFF_LIMIT right after ACTIVE; `committedDailyCents` unchanged (APPROVED +
    ACTIVE only).
- `AdsRepository`: `cutForLimit(orgId: string, at: Date): Promise<string[]>` (one transaction:
  ACTIVE campaigns and APPROVED ones with deployments → OFF_LIMIT, `offLimitAt = at`, their deployments
  → PENDING; returns the ids); `offLimit(orgId): Promise<{ id; dailyBudgetCents; startedAt }[]>`
  (oldest `startedAt` first); `release(id: string)` (OFF_LIMIT → APPROVED guarded, deployments →
  PENDING, `offLimitAt = null`); `saveAlert(alert: { organizationId; adCampaignId?; kind; key; data })`
  (`create`, a unique-key conflict is ignored → returns `false`); `limitOrgs(): Promise<string[]>`
  (orgs with a limit and at least one campaign with deployments, or OFF_LIMIT);
  `toReconcile(pendingBefore: Date, endedSince: Date): Promise<string[]>` (C2-9);
  `failedWhileOff(orgId): Promise<{ deploymentId; campaignId; platform; offLimitAt: Date }[]>`
  (FAILED deployments of OFF_LIMIT campaigns).
- `AdsLimitService` (depends on `AdsService`, `AdsRepository`, `AdsMetricsRepository`,
  `AdsSyncService`; nothing depends on it except the controller and the activity):
  - `check(orgId: string): Promise<'ok' | 'warned' | 'cut' | 'released'>` — reads `limitView(orgId)`;
    no limit → release everything OFF_LIMIT (`'released'` when any came back) else `'ok'`; a new month
    (any OFF_LIMIT campaign with `offLimitAt` before this month's start) → `release(orgId)`;
    `spent + 2 × activeDailyCents / 24 ≥ limit` (C2-4) → `cutForLimit` + `request(id)` for each +
    `LIMIT_REACHED` alert (`data { limitCents, spentCents, campaigns: n }`) → `'cut'`;
    `spent ≥ warnPercent % of limit` → `LIMIT_WARNING` alert → `'warned'`; then TURN_OFF_FAILED
    alerts for `failedWhileOff()` of this org.
  - `release(orgId: string): Promise<number>` — C2-6: for each OFF_LIMIT campaign (oldest first),
    `fits(limitView, daily)` → `release(id)` + `request(id)`, recomputing the view after each.
  - `saveLimits(userId, body: AdLimitsDto)` → `AdsService.saveLimits` then `release` for each row's
    org; returns the fresh `limits`.
  - `reconcile(): Promise<number>` → `request(id)` for every `toReconcile(now − 15 min, now − 3 days)`.

- [ ] **Step 1: Failing tests** (real DB, sync stub that records `request` calls; clock with
  `vi.setSystemTime`): `spent is the measured spend of the month` (hours of last month not counted);
  `two hours before the limit turns the organization off` (limit 10000, spent 9000, ACTIVE daily
  12000 → 2 × 500 = 1000 → 10000 ≥ 10000 → OFF_LIMIT, `offLimitAt`, deployments PENDING, request
  called, one LIMIT_REACHED alert; a second `check` writes no second alert); `a never started
  campaign is not cut`; `the warning is written once a month` (80 % → one LIMIT_WARNING);
  `raising the limit brings campaigns back` (saveLimits with room → APPROVED, request called);
  `the 1st brings back only what fits` (two OFF_LIMIT, limit fits one → oldest back, other stays);
  `no limit releases everything`; `a failed turn-off is alerted once` (OFF_LIMIT campaign with a
  FAILED deployment → one TURN_OFF_FAILED alert across two checks); `reconcile asks again for stuck
  and failed-off campaigns` (PENDING 20 min → requested; PENDING 5 min → not; PAUSED with FAILED →
  requested; ENDED 4 days ago → not); `resume from OFF_LIMIT is refused`; `pause from OFF_LIMIT is
  PAUSED and stays off at the release`; `the limit view reports the cut` (`reached.offCount`).
- [ ] **Step 2-4: FAIL → implement → PASS** (+ every `ads/**` spec; fill the three activities of
  Task 4): add the three activities to `AdsActivity` (injected `AdsLimitService`) and their steps to
  `adsMetricsWorkflow`.
- [ ] **Step 5: Commit** `feat: turn campaigns off before the spending limit and bring them back`.

### Task 6: Metrics API

**Files:** Modify `ad.campaign.dto.ts`, `ads.metrics.service.ts`, `ads.service.ts` (list rows),
`ads.controller.ts`, `ads.metrics.service.spec.ts`.

**Interfaces:**
- `AdRangeQueryDto { range?: 'today' | '7d' | '30d' | 'month' }` (`@IsIn`, default `7d`);
  `AdListQueryDto` gains the same optional `range`.
- `GET /ads/:id/metrics?range=` → `AdMetricsView`:
  ```ts
  interface AdMetricsNumbers { spendCents: number; impressions: number; clicks: number; cpcCents: number | null }
  interface AdMetricsView {
    currency: AdCurrency;
    range: { from: string; to: string };
    pulledAt: string | null;               // newest metricsPulledAt of the campaign's deployments
    platforms: AdPlatform[];               // the deployments' platforms, for the header line
    totals: AdMetricsNumbers;
    byPlatform: (AdMetricsNumbers & { platform: AdPlatform; nativeType: string })[];
    byVariant: (AdMetricsNumbers & { platform: AdPlatform; code: string; copyName: string | null; assetLabel: string | null })[];
  }
  ```
  `byVariant` has one row per (platform, code) with spend or impressions; the `''` row carries
  `code ''` and null names (the screen labels it, C2-2 / Review Focus 2).
- `GET /ads?…&range=`: each `AdCampaignView` in the list gains `metrics: AdMetricsNumbers | null`
  (null when the campaign has no deployment); `GET /ads/summary?orgs=&range=` →
  `{ spend: { currency: AdCurrency; cents: number }[]; activeVariants: number }` (C2-12). Declare
  `@Get('/summary')` **above** `@Get('/:id')` in `ads.controller.ts`, or `/:id` swallows it.
- Variant matrix: `GET /ads/:id/metrics` is reused (byVariant).

- [ ] **Step 1: Failing tests**: `metrics sums the range per platform and variant`; `CPC is spend
  over clicks and null with no clicks`; `the platform total is its own row`; `another organization's
  campaign is 404`; `the list carries the range spend of each campaign`; `the summary splits
  currencies` (USD org + BRL org).
- [ ] **Step 2-4: FAIL → implement → PASS**.
- [ ] **Step 5: Commit** `feat: serve ad results by campaign, platform and variant`.

### Task 7: Telemetry tab (frontend, #4 / #18)

**Files:** Create `apps/frontend/src/components/ads/detail/telemetry.tab.tsx`,
`telemetry.tab.spec.tsx`; modify `ads.hooks.ts` (`useAdMetrics(id, range)`), `ads.detail.tsx`,
`mobile.ads.detail.tsx`, `variants.matrix.tsx`, translations.

**Interfaces:** Consumes `GET /ads/:id/metrics`. Tab key `'TELEMETRY'` next to VARIANTS / PLATFORMS,
shown when the campaign has deployments. Range select with C2-11 values (default 7d). Tiles: Spend,
Impressions, CPC, Purchases ("—"), ROAS ("—") with the Global Constraints caption; By platform and By
variant tables per #4 (Purchases / ROAS columns "—"); the `''` Google row reads "Google Search ·
written from every copy" with variant "—"; mobile per #18 (2 × 2 tiles, tables with Spend / ROAS).
`formatAdMoney` for money. Variant matrix cells (#2 / #28): Spend and CPC from `byVariant` (Meta
rows; a variant's cell sums its rows), Purchases and ROAS "—"; before any deployment "No results yet"
stays.

- [ ] **Step 1: Failing tests**: `telemetry shows spend, impressions and CPC`; `purchases and ROAS
  wait for a sales source`; `the header says when it was last pulled` ("Last pull 12 minutes ago" /
  "Not pulled yet"); `the Google total row is labelled`; `changing the range refetches`; `the matrix
  shows spend per variant`.
- [ ] **Step 2-4: FAIL → implement → PASS**.
- [ ] **Step 5: Commit** `feat: show ad results on the Telemetry tab`.

### Task 8: List results, the limit reached state and OFF_LIMIT on screen (frontend, #1 / #17 / #23)

**Files:** Create `apps/frontend/src/components/ads/list/limit.banner.tsx`; modify `ads.hooks.ts`
(`useAdSummary(orgIds, range)`), `ads.list.tsx`, `mobile.ads.list.tsx`, `ads.table.tsx`,
`ads.rail.tsx`, `ads.detail.tsx` (OFF_LIMIT header), `limits/ads.limits.tsx`, `spend.limit.tsx`,
`ads.list.spec.tsx`, `ads.limits.spec.tsx`, translations.

**Interfaces:** Range picker on the list (C2-11) drives `useAdCampaigns` and `useAdSummary`; Spend
tile from `summary.spend` (C2-12); Purchases / ROAS tiles "—"; Spend column from `metrics`; rail tab
OFF_LIMIT "Off, limit reached" with its count; banner + rail SpendLimit card per #23 from
`useAdLimits` `reached` (C2-14), copy from #23 with real values ("{{org}} reached its spending limit",
"{{limit}} for {{month}} was reached {{when}}. Postiz turned off {{n}} campaigns on {{platforms}}.
They come back on {{resetsOn}}, or as soon as an admin raises the limit."; the "went over" line only
when `spentCents > limitCents`); footer line of #23 under the table while an org is at its limit.
Detail header for OFF_LIMIT: actions Pause and End, no Resume, reason "Turned off by the spending
limit. It comes back on {{resetsOn}} or when an admin raises the limit."; the C1 "Turning off…" states
also apply to OFF_LIMIT. Limits page: bar and "left this month" use the measured spend (no code change
beyond `reached` note "Reached on {{when}}").

- [ ] **Step 1: Failing tests**: `the list shows the range spend per campaign`; `the spend tile
  splits currencies`; `the banner shows when an organization reached its limit` (and the two buttons
  route); `the off-limit tab lists OFF_LIMIT campaigns`; `an OFF_LIMIT campaign offers Pause and End,
  not Resume`; `the limits page says when the limit was reached`.
- [ ] **Step 2-4: FAIL → implement → PASS** (+ every `components/ads/**` spec).
- [ ] **Step 5: Commit** `feat: show results on the campaign list and the limit reached state`.
