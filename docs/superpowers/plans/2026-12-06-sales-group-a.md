# Sales — Group A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the Sales module's group A: find businesses (Google Places with the organization's key, CNPJ enrichment), review them with a Fit score, work them on a pipeline with win-back, import CSV, keep an opt-out list, and write sales plans with a reverse funnel and a native mind map. No message leaves Postiz in A.

**Architecture:** A self-contained module like Ads. New Prisma models, two repositories and two services live in `libraries/nestjs-libraries/src/database/prisma/sales/`. Search sources plug in through a decorator registry in `libraries/nestjs-libraries/src/prospect-sources/`, modelled on `3rdparties`. One org-scoped `SalesController` at `/sales` sits behind a `SalesEnabledGuard`. Two new Temporal workflows run in the orchestrator: the search, and a daily win-back sweep. The frontend lives under `/sales` with components in `apps/frontend/src/components/sales/`.

**Tech Stack:** NestJS, Prisma (PostgreSQL, `db push`), Temporal (`nestjs-temporal-core`), Vite React, Tailwind 3, SWR via `useFetch`, vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-sales-design.md` (§5 access, §6 sources, §7 scores, §8 screens, §9 plans, §10 model, §11.1 behaviour). Read it before starting a task.

## Global Constraints

- **Layers and data access:**
  - CLAUDE.md layering: DTO → Controller → Service → Repository. Controllers hold no logic.
  - Prisma only; no raw SQL.
  - Every model and column is additive. A new column on an existing model has a default.
- **Workflows and activities:**
  - Both are new files. Nothing on `origin/main` in `apps/orchestrator` is edited, except adding exports to `workflows/index.ts`, the activity to `app.module.ts`, and a start call to `infinite.workflow.register.ts`.
  - Each activity takes a single object of ids, as `ClippingActivity` does.
- **Name collisions:**
  - Lead sources are `ProspectSource*`, never `SalesSource` (reserved by Ads C).
  - The Prisma model `SalesActivity` is the deal timeline. The orchestrator class is `SalesTasksActivity`, in `apps/orchestrator/src/activities/sales.activity.ts`.
- **Credentials and outbound fetches:**
  - The Google key is encrypted with `AuthService.fixedEncryption` and read with `fixedDecryption`, as `agent.settings.repository.ts` does.
  - The key is never returned to the frontend.
  - Repository writes on `ProspectSourceAccount` and `Organization` use `select: { id: true }`.
  - Every server fetch of a URL that came from Google, a CSV or a user goes through `getSsrfSafeFetch()` from `libraries/nestjs-libraries/src/dtos/webhooks/ssrf.safe.dispatcher.ts`.
- **Access:**
  - Sales is scoped to the current organization (`@GetOrgFromRequest()`).
  - Any role works searches, reviews, deals and plans.
  - Only ADMIN and SUPERADMIN manage the Google key, settings, the opt-out list and deletes. They are checked with an `adminOnly(org)` helper, as in `settings.controller.ts`.
- **Rollout (phase 1):**
  - Sales is enabled when `!process.env.STRIPE_PUBLISHABLE_KEY || org.salesEnabled`.
  - A superadmin turns it on for the current organization.
  - The menu item shows when it is enabled. A superadmin also sees it when it is off, so they can turn it on.
- **Constants:** exported from the top of the service that owns them, as `ads.service.ts` does (`MIN_DAILY_PER_PLATFORM_CENTS`). There is no separate constants file.
  - `prospect.service.ts`:
    - `PLACES_SKUS = { TEXT_SEARCH_PRO: 5000, PLACE_DETAILS_ENTERPRISE: 1000 }` (free monthly caps)
    - `WEBSITE_TIMEOUT_MS = 5000`
    - `WEBSITE_MAX_BYTES = 512_000`
    - `SEARCH_LIMIT_MAX = 60`
    - `SEARCH_STALE_MINUTES = 30`
    - `FIT_POINTS`: the §7 table, verbatim:
      - `no_website 20`
      - `site_down 10`
      - `low_rating 15`
      - `icp_category 20`
      - `in_radius 10`
      - `new_company 10`
      - `has_phone 5`
      - `has_email 10`
  - `sales.service.ts`:
    - `STALE_DAYS`: NEW 7, IN_SEQUENCE 21, REPLIED 3, MEETING 7, QUALIFIED 7, PROPOSAL 10, NEGOTIATION 14
    - `WIN_BACK_DAYS`: PRICE 60, TIMING 90, NO_ANSWER 120, COMPETITOR 180 (from frames S#5 and S#9), NOT_ICP null, OTHER null
    - `READY_FIT = 70`
    - `READY_ENGAGEMENT = 60`
    - `IMPORT_MAX_ROWS = 2000`
- **Doop frames:** canvas `qgnn0tOIMN`, page `FLVImgrnc2`. The frames are the visual source; read them with Doop `get_frame` or screenshots.
  - Desktop:
    - 1 Pipeline `nd8BwuEuRT`
    - 2 Find businesses `0DE7RkVdlS`
    - 2b Passing the free quota `qB9nuHeR4M`
    - 3 Review list `niy_6zsjRN`
    - 4 Company `rbHy_XnzGd`
    - 5 Deal panel `41MDz6f_Ur`
    - 6 Add or import `d0tQJarM01`
    - 7 Sales plans `TmEgq5BtLB`
    - 8 Plan editor `j8xW-6HP9g`
    - 9 Sources and settings `Z3wkTTOd8q`
    - 10 Opt-out list `QDp30Wgoui`
  - Mobile:
    - 18 Pipeline `auyJJbAz6t`
    - 19 Review list `6SFoFLyCZP`
    - 20 Plan outline `oAL0_vnG6S`
    - 21 Find businesses `DR1Lc1dRfX`
    - 22 Company `3DkopX5Jc8`
    - 23 Deal `EXr_ITklUf`
    - 24 Add company `HmeMcJk4J6`
    - 25 Sales plans `zbSyIPHnIA`
    - 26 Sources and settings `66IJjluk4Z`
    - 27 Opt-out list `82PJ3HdWS9`
  - Frames 11–17 belong to groups B and C and are not built here.
  - **When a frame disagrees with the spec or this plan, the spec and this plan win.** Layout and copy still come from the frames. Known cases:
    - Sample numbers differ between S#2 and S#9.
    - S#5 has a "size ME (CNPJ) +13" Fit row.
    - S#9 shows the scraper card, which belongs to B.
    - S#6 links "legal basis" to a balancing test saved in Settings, which belongs to B.
    - S#9 lists stale days for only some stages.
- **Token mapping (Doop → Tailwind):**
  - `--color-bg`→`newBgColor`
  - `--color-surface`→`newBgColorInner`
  - `--color-border`→`newTableBorder`
  - `--color-btn-simple`→`btnSimple`
  - `--color-primary`→`btnPrimary`
  - `--color-text`→`newTextColor`
  - `--color-text-muted`→`textItemBlur`
  - `--color-ai`→`ai`
  - `--color-danger`, `--color-success`, `--color-warning` → the classes already used for those colours in `components/ads`
  - No `--color-custom*`.
  - Mobile below `max-width: 1025px`, read synchronously as `useIsMobile()` in `components/ads` does.
- **Frontend:** translations are `t('sales_<key>', 'English')` in `libraries/react-shared-libraries/src/translation/locales/en/translation.json`. Native components only, with no npm packages, and that includes the mind map and the CSV parser.
- **Tests:** add the globs `libraries/nestjs-libraries/src/database/prisma/sales/**/*.spec.ts`, `libraries/nestjs-libraries/src/prospect-sources/**/*.spec.ts` and `apps/frontend/src/components/sales/**/*.spec.{ts,tsx}` to `vitest.config.ts`.
  - Run with `pnpm exec vitest run --config vitest.config.ts <path>`.
  - DB specs need `DATABASE_URL` to point at a dev database.
  - No spec calls Google or a CNPJ API. Stub with `vi.spyOn` on the provider instance.
- Commit after each task, with the message the task gives, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Two people act on the same thing at once.** Two reps accept the same candidate, or drag the same card. One wins. The other gets 409 and their screen revalidates. No duplicate company, deal or activity is created. (Tasks 5, 6)
2. **A Google key that "works" but cannot search.** The Places API (New) is not enabled, billing is off, or Google's own quota is exceeded mid-search. Saving the key shows Google's reason. A search ends FAILED with that reason, rather than staying RUNNING or saving half-counted usage. (Tasks 2, 4)
3. **A search whose workflow died** (worker restart, Temporal down at start). The page stops polling. A RUNNING search older than `SEARCH_STALE_MINUTES` reads as FAILED ("The search did not finish"). A start that cannot reach Temporal marks the search failed and answers 503. (Task 4)
4. **A CSV exported from Brazilian Excel**: `;` delimiter, UTF-8 BOM, quoted fields with line breaks, phones like `(11) 98765-4321`, CNPJ with punctuation. It parses, maps and dedupes like a clean file. (Tasks 8, 14)
5. **A hostile or broken website in a search result**: redirects to `127.0.0.1`, a 50 MB body, a 30-second response, non-HTML, an invalid TLS certificate. The check returns `ok: false` within 5 s without reading past 512 KB. The search goes on with the next candidate. (Task 4)

---

### Task 1: Schema, repositories and fixture

**Files:**
- Modify: `libraries/nestjs-libraries/src/database/prisma/schema.prisma`
- Create: `libraries/nestjs-libraries/src/database/prisma/sales/prospect.repository.ts`, `sales.repository.ts`, `test/sales.fixture.ts` (modelled on `ads/test/ads.fixture.ts`), `sales.repository.spec.ts`
- Modify: `libraries/nestjs-libraries/src/database/prisma/database.module.ts`, `vitest.config.ts`

**Interfaces:**
- **Schema:** spec §10, finalized as follows.
  - **Enums:**
    - `SalesStage`, `SalesWinBackStage`, `SalesPipeline`, `SalesReview` and `SalesSuppressionKind` as in the spec.
    - `SalesLostReason { PRICE TIMING NO_ANSWER COMPETITOR NOT_ICP OTHER }`
    - `ProspectSearchStatus { RUNNING DONE FAILED }`
    - `ProspectSourceStatus { CONNECTED INVALID }`
  - **`Organization`** gains:
    - `salesEnabled Boolean @default(false)`
    - one back-relation per new model
  - **`ProspectSourceAccount`:**
    - `provider String`
    - `credentials String`
    - `status ProspectSourceStatus`
    - `scraperOptInAt DateTime?`
    - `scraperOptInById String?`
    - `@@unique([organizationId, provider])`
  - **`ProspectUsage`:** as the spec.
  - **`ProspectSearch`:**
    - `provider` is `google`, or `csv` for an import
    - `query Json` holding `{ text, city?, lat?, lng?, radiusKm?, limit, origin?, legalBasis? }`
    - `status ProspectSearchStatus @default(RUNNING)`
    - `found Int @default(0)`
    - `failure String?`
  - **`ProspectCandidate`:**
    - adds `sourceRef String` and `duplicateOfDealId String?`
    - `@@index([organizationId, sourceRef])`
  - **`SalesCompany`:**
    - adds `phoneKey String?` (digits with country code) and `domainKey String?` (lowercase host without `www.`)
    - `@@index([organizationId, phoneKey])` and `@@index([organizationId, domainKey])`
    - `signals Json @default("{}")`
    - `source String`: one of `google|scraper|cnpj|csv|ad|manual`
    - `legalBasis String`: one of `LEGITIMATE_INTEREST|CONSENT|CONTRACT`
  - **`SalesContact`:** as the spec, plus `emailKey String?` and `phoneKey String?` for suppression.
  - **`SalesDeal`:**
    - adds `furthestStage SalesStage @default(NEW)` (feeds the plan's actual counts), `lostReason SalesLostReason?` and `lostNote String?`
    - `winBackOfId String? @unique`, so the sweep is idempotent
    - `@@index([organizationId, pipeline, stage])`
  - **`SalesActivity`:** `kind String`, one of `CREATED|STAGE|NOTE|LOST|WON|WIN_BACK|REOPENED|IMPORTED|REFRESHED|EDITED`.
  - **`SalesSuppression`:** as the spec.
  - **`SalesPlan`:**
    - `period String` (`MONTH|QUARTER`)
    - `rates Json` holding `{ reply, meeting, proposal, won }` in percent
    - `icp Json` holding `{ categories: string[]; city?: string; lat?: number; lng?: number; radiusKm?: number; exclude: string[] }`
    - `markdown String @default("")`
  - **New `SalesSettings`** *(builder call, not in the spec sketch)*:
    - `organizationId @unique`
    - `currency String @default("BRL")`
    - `readyFit Int @default(70)`
    - `readyEngagement Int @default(60)`
    - `staleDays Json @default("{}")`
    - `winBackDays Json @default("{}")`
    - `skuLimits Json @default("{}")`
    - Empty Json means the constants apply.
  - **All models:** `organizationId` relation, `createdAt`, `updatedAt`, and `deletedAt` where the spec has it.
- **`ProspectRepository`:** every method takes `orgId` first and filters by it.
  - **Source accounts:**
    - `getAccount(orgId, provider): Promise<{ id; status; credentials } | null>`
    - `saveAccount(orgId, provider, encrypted, status): Promise<{ id }>`
    - `deleteAccount(orgId, provider): Promise<void>`
    - `accounts(orgId): Promise<{ provider; status; updatedAt }[]>`. Never includes credentials.
  - **Usage:**
    - `usage(orgId, month): Promise<{ provider; sku; count }[]>`
    - `addUsage(orgId, provider, month, lines: { sku; count }[]): Promise<void>`: an upsert with `increment`
  - **Searches:**
    - `createSearch(orgId, userId, { planId?; query; provider }): Promise<{ id }>`
    - `getSearch(orgId, id)`
    - `listSearches(orgId, take = 20)`
    - `updateSearch(id, data)`
  - **Candidates:**
    - `createCandidates(orgId, searchId, rows: { sourceRef; raw }[]): Promise<string[]>`
    - `getCandidate(id)`
    - `updateCandidate(id, data)`
    - `candidates(orgId, searchId, show: 'pending' | 'all' | 'discarded')`
    - `discardedRefs(orgId, refs: string[]): Promise<string[]>`
    - `review(orgId, ids, to: 'ACCEPTED' | 'DISCARDED', userId): Promise<string[]>`: an `updateMany` with `where review: PENDING`, then returns the ids it actually changed.
- **`SalesRepository`:**
  - **Companies:**
    - `findCompany(orgId, keys: { placeId?; cnpj?; phoneKey?; domainKey? })`: tries the keys in that order and returns the first live match.
    - `createCompany`, `updateCompany`
    - `getCompany(orgId, id)`: includes live contacts, deals and the last 50 activities
    - `softDeleteCompany`
  - **Contacts:** `createContact`, `getContact`, `softDeleteContact`.
  - **Deals:**
    - `createDeal`
    - `getDeal(orgId, id)`
    - `listDeals(orgId, { pipeline; ownerId?; planId?; minFit? })`
    - `moveDeal(orgId, id, field: 'stage' | 'winBackStage', from, to, data): Promise<boolean>`: an `updateMany` guarded on `field = from`, returning `count === 1`
    - `updateDeal`
    - `lostDealsForWinBack(now, take): Promise<{ id; organizationId; lostReason; stageChangedAt }[]>`: only deals with no win-back row
  - **Activities:** `addActivity(orgId, { dealId?; contactId?; kind; body?; meta?; byId? })`.
  - **Opt-out list:** `suppressed(orgId, kind, hashes): Promise<string[]>`, `addSuppression` (skips a duplicate quietly), `listSuppression(orgId)`.
  - **Plans:**
    - `listPlans`, `getPlan`, `createPlan`, `updatePlan`, `softDeletePlan`
    - `planCounts(orgId, planId, since): Promise<{ furthestStage; stage; _count }[]>`, using `groupBy`
  - **Settings:** `getSettings(orgId)`: an upsert that returns the row. `saveSettings(orgId, data)`.
  - **Members:** `members(orgId): Promise<{ id; name; picture }[]>` (enabled members).
- **Fixture `buildSales(prisma)`:**
  - Two organizations, `a` and `b`, each with an `admin` and a `user`.
  - Helpers `seedPlan`, `seedCompany`, `seedDeal(orgId, { stage?, pipeline?, planId?, lostReason?, stageChangedAt? })`, `cleanup`.

- [ ] **Step 1:** Edit the schema, then run `pnpm prisma-generate` and `pnpm prisma-db-push`. Both must succeed without a data-loss warning.
- [ ] **Step 2:** Write `sales.repository.spec.ts` with these cases:
  - `findCompany matches placeId before cnpj before phone before domain`
  - `findCompany ignores another org and deleted rows`
  - `moveDeal returns false when the stage already changed`
  - `review returns only the ids it changed when two calls race`
  - `addUsage increments the same month row`
  - `saveAccount returns only the id`
  - `accounts never includes credentials`
  - `addSuppression twice keeps one row`
  - `lostDealsForWinBack skips a deal that already has a win-back`

  Run them; expect FAIL.
- [ ] **Step 3:** Implement the repositories, fixture, module registration and the vitest include.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `feat: add the sales models and repositories`.

### Task 2: Prospect source registry, Google Places and CNPJ lookup

**Files:**
- Create in `libraries/nestjs-libraries/src/prospect-sources/`:
  - `prospect.source.interface.ts`
  - `prospect.source.manager.ts`
  - `prospect.source.module.ts`
  - `google/google.places.provider.ts`
  - `cnpj/cnpj.lookup.provider.ts`
  - `prospect.sources.spec.ts`
- Modify: the module that imports `ThirdPartyModule` in the backend and orchestrator apps, so that it also imports `ProspectSourceModule`.

**Interfaces:**
- **Types:**
  - `RawCandidate`: spec §6.1, verbatim.
  - `UsageLine = { sku: string; count: number }`.
- **`ProspectSourceAbstract`:**
  - `checkConnection(apiKey): Promise<{ ok: true } | { ok: false; reason: string }>`
  - Optional methods:
    - `search(apiKey, query: ProspectQuery): Promise<{ candidates: RawCandidate[]; usage: UsageLine[] }>`
    - `details(apiKey, refs: string[]): Promise<{ candidates: RawCandidate[]; usage: UsageLine[] }>`
    - `lookupCnpj(cnpj: string): Promise<Partial<RawCandidate> & { legalName?; cnae?; openedAt?; email? } | null>`
  - `ProspectQuery = { text; city?; lat?; lng?; radiusKm?; limit }`.
- **`@ProspectSource({ identifier, title, needsKey: boolean, roles: ('search' | 'cnpj')[], skus: Record<string, number> })`:**
  - Same Reflect metadata pattern as `@ThirdParty`, with the key `'prospect:source'`.
  - `skus` maps each SKU to its free monthly cap.
- **`ProspectSourceManager`:**
  - `list(): { identifier; title; needsKey; roles; skus }[]`
  - `byRole(role): (params & { instance }) | undefined`
  - `get(identifier)`
  - Generic code picks a provider by role and never by name.
- **`GooglePlacesProvider`:**
  - Identifier `google`, `needsKey: true`, roles `['search']`, `skus: PLACES_SKUS`.
  - `search` uses `POST https://places.googleapis.com/v1/places:searchText` with header `X-Goog-FieldMask` set to `places.id,places.displayName,places.formattedAddress,places.location,places.types,places.businessStatus,nextPageToken`.
    - Use a `locationBias` circle when lat, lng and radius are given.
    - Page until `limit`, up to 3 pages.
    - Usage is `TEXT_SEARCH_PRO` × requests made.
  - `details` uses `GET /v1/places/{id}` with the field mask `id,nationalPhoneNumber,internationalPhoneNumber,websiteUri,rating,userRatingCount`.
    - Usage is `PLACE_DETAILS_ENTERPRISE` × calls made.
    - When a call fails, `details` stops and returns what it has, so it never over-counts.
  - `checkConnection` runs a one-result `searchText` for "padaria" and turns Google's `error.message` into `reason`.
  - **Step 0 of this task:** confirm both field masks against Google's current Places (New) SKU tables. If a field moved to a pricier SKU, change the constant and tell the user in the task report.
- **`CnpjLookupProvider`:**
  - Identifier `cnpj`, `needsKey: false`, roles `['cnpj']`, `skus: {}`.
  - It uses BrasilAPI `GET https://brasilapi.com.br/api/cnpj/v1/{cnpj}` (free, no key), through `getSsrfSafeFetch()` with a 5 s timeout. A 404 or 400 returns `null`.
  - The response maps to:
    - `legalName` ← `razao_social`
    - `cnae` ← `cnae_fiscal`
    - `openedAt` ← `data_inicio_atividade`
    - `phone` ← `ddd_telefone_1`
    - `email`
    - `city` ← `municipio`
  - Partner fields (`qsa`) are never read.
  - Static helpers live on the class: no new pure-logic file.
    - `CnpjLookupProvider.normalize(text): string | null`: uppercase, with `.`, `/` and `-` removed. Returns the value when it is 14 characters (12 alphanumeric + 2 digits) and both check digits are valid.
    - `CnpjLookupProvider.extract(html): string | null`: the first valid CNPJ in the text. The pattern accepts punctuated and plain forms.
  - The check-digit rule (Receita, valid for alphanumeric CNPJs):
    - Each character's value is its ASCII code minus 48.
    - Weights are 2..9 from the right, cycling.
    - DV = 11 − (sum mod 11), or 0 when the remainder is below 2.
    - Compute it for 12 characters, then again for 13.

- [ ] **Step 1:** Write `prospect.sources.spec.ts` with these cases:
  - `normalize accepts 11.222.333/0001-81`
  - `normalize accepts the alphanumeric example 12.ABC.345/01DE-35`
  - `normalize rejects a wrong check digit`
  - `extract finds the CNPJ in a footer "CNPJ: 11.222.333/0001-81" and ignores a phone number`
  - `manager.byRole('search') returns google`
  - `google search sends the field mask and counts one TEXT_SEARCH_PRO per page` (global `fetch` stubbed)
  - `google details stops at the first failure and counts only successful calls`
  - `checkConnection returns Google's message for a 403 PERMISSION_DENIED`
  - `cnpj lookup never returns partner data` (stubbed response with `qsa`)

  Before trusting the alphanumeric example, confirm it against Receita's published specification. Run; expect FAIL.
- [ ] **Step 2:** Implement and register the module.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: add prospect sources with Google Places and CNPJ lookup`.

### Task 3: Prospect service: key, usage, estimate, settings

**Files:**
- Create: `libraries/nestjs-libraries/src/database/prisma/sales/prospect.service.ts`, `prospect.service.spec.ts`
- Create: `libraries/nestjs-libraries/src/dtos/sales/sales.settings.dto.ts`, `prospect.search.dto.ts`
- Modify: `database.module.ts`

**Interfaces:**
- **DTOs:**
  - `SalesGoogleKeyDto { apiKey (1..200, trimmed) }`
  - `SalesSettingsDto`:
    - `currency: 'BRL' | 'USD'`
    - `readyFit` and `readyEngagement`: 0..100
    - `staleDays: Partial<Record<open stage, 1..365>>`
    - `winBackDays: Partial<Record<SalesLostReason, number | null>>` (1..730)
    - `skuLimits: Partial<Record<sku, 0..1_000_000>>`
  - `ProspectEstimateDto { limit 1..SEARCH_LIMIT_MAX }`
  - `ProspectSearchDto`:
    - `text` (1..120)
    - `city?` (≤120)
    - `lat?`, `lng?`, `radiusKm?` (1..50)
    - `limit`
    - `planId?`
    - `confirm?: 'continue_on_key'`
- **Types:**
  - `SalesSourcesView = { google: { connected: boolean; status: 'CONNECTED' | 'INVALID' | null; updatedAt: string | null }; usage: UsageMeterView[] }`
  - `UsageMeterView = { sku; label; used; freeCap; hardLimit; state: 'ok' | 'near' | 'full' }`
    - `near` is at least 80% of the lower of `freeCap` and `hardLimit`.
    - `full` is when `used` has reached `hardLimit`.
- **`ProspectService` methods:**
  - **Key:**
    - `sources(orgId): Promise<SalesSourcesView>`
    - `saveGoogleKey(orgId, apiKey): Promise<{ ok: true } | { ok: false; reason }>`: tests the key first, then encrypts and saves it as `CONNECTED`.
    - `removeGoogleKey(orgId)`
  - **Settings:**
    - `settings(orgId)`: the stored values merged over the constants
    - `saveSettings(orgId, dto)`
  - **Estimate and limits:**
    - `estimate(orgId, limit): Promise<{ lines: { sku; needed; used; freeCap; hardLimit }[]; passesFree: boolean; passesHard: boolean; noKey: boolean }>`
      - `needed`: `TEXT_SEARCH_PRO` = ceil(limit / 20), `PLACE_DETAILS_ENTERPRISE` = limit
      - `hardLimit` = `skuLimits[sku] ?? freeCap`
      - The month is `YYYY-MM` in server time.
    - `assertWithinHard(orgId, provider, sku, count): Promise<number>`: returns how many calls may still be made this month (0 or more).
- Admin checks happen in the controller (Task 10), not here.

- [ ] **Step 1:** Write `prospect.service.spec.ts` (fixture; provider stubbed) with these cases:
  - `saveGoogleKey with a failing check returns the reason and stores nothing`
  - `saveGoogleKey stores an encrypted value that is not the key`
  - `sources never exposes the key`
  - `estimate for 60 with 950 Enterprise used passes free (needs 60, 50 left)`
  - `estimate for 20 with 0 used does not pass free`
  - `estimate passesHard when skuLimits.PLACE_DETAILS_ENTERPRISE is 1000 and 990 are used`
  - `estimate says noKey when no account exists`
  - `usage meter is near at 800 of 1000 and full at the hard limit`
  - `settings merge constants under stored values`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: connect a Google key and count prospect usage`.

### Task 4: Search workflow, website check, dedupe and Fit

**Files:**
- Modify: `prospect.service.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/sales/prospect.search.spec.ts`
- Create: `apps/orchestrator/src/activities/sales.activity.ts`, `apps/orchestrator/src/workflows/sales.prospect.search.workflow.ts`
- Modify: `apps/orchestrator/src/workflows/index.ts` (export), `apps/orchestrator/src/app.module.ts` (activity)

**Interfaces:**
- **`ProspectService.startSearch(org, userId, dto): Promise<{ id } | { ok: false; reason: 'NO_KEY' | 'PASSES_FREE' | 'HARD_LIMIT'; estimate }>`**
  - `PASSES_FREE` is returned unless `confirm === 'continue_on_key'`. `HARD_LIMIT` is returned even when it is.
  - The search is created first, then `clippingWorkflow`-style `client.workflow.start('salesProspectSearchWorkflow', { workflowId: 'sales_search_' + id, taskQueue: 'main', args: [{ searchId }], typedSearchAttributes: organizationId })`.
  - If the start fails, the search is marked `FAILED` ("Could not start the search") and the method throws a 503.
- **Workflow steps** (`ProspectService`, called by activities with one object each):
  - `runSearch({ searchId }): Promise<{ candidateIds: string[] }>`
    1. Call the provider's `search`, capped by `assertWithinHard`.
    2. Record usage.
    3. Drop refs in `discardedRefs`.
    4. Create the candidates.
  - `enrichCandidate({ candidateId }): Promise<void>`
    1. Call `details` for one ref, capped by the hard limit; record usage.
    2. Run `checkWebsite`.
    3. Run `lookupCnpj` when `checkWebsite` found a CNPJ.
    4. Match an existing company with `findCompany`. A match with a live deal sets `duplicateOfDealId`.
    5. Compute `fitFor`.
    6. Save `raw`, `fitScore` and `fitParts`.
  - `finishSearch({ searchId })`: status `DONE`, `found`, `finishedAt`
  - `failSearch({ searchId, reason })`
- **`checkWebsite(url): Promise<{ ok: boolean; https: boolean; status: number | null; cnpj: string | null }>`**
  - Only `http:` and `https:` URLs are fetched, with `getSsrfSafeFetch()` and `AbortSignal.timeout(WEBSITE_TIMEOUT_MS)`.
  - The body is read as a stream up to `WEBSITE_MAX_BYTES`, then the stream is cancelled.
  - `cnpj` comes from `CnpjLookupProvider.extract` on HTML only.
  - Any error gives `{ ok: false, https: url starts with https, status: null, cnpj: null }`.
- **`fitFor(company: RawCandidate & { signals }, plan: SalesPlan | null, ctx: { customer: boolean; suppressed: boolean }): { score: number; parts: { key; points }[]; disqualified: 'closed' | 'out_of_icp' | 'customer' | 'suppressed' | null }`**
  - Uses the §7 table and `FIT_POINTS`. The score is capped at 100.
  - `icp_category` and `in_radius` only count with a plan.
    - A category matches when it appears in `plan.icp.categories`; compare in lowercase.
    - "In radius" uses the haversine distance against `icp.radiusKm`, or a city equality when there is no centre.
  - `closed` is `businessStatus` `CLOSED_PERMANENTLY`. `out_of_icp` is a category in `icp.exclude`. Either sets the score to 0.
  - `customer` means the company has a WON deal.
- **`signals`** stored on the company:
  - `{ noWebsite, siteDown, notHttps, rating, reviewsCount, openedMonthsAgo, hasPhone, hasEmail }`
  - SignalChip renders these.
- **`SalesTasksActivity`** has the `@ActivityMethod()`s `searchProspects`, `enrichProspect`, `finishProspectSearch` and `failProspectSearch`. Each maps one-to-one to the steps above.
- **`salesProspectSearchWorkflow({ searchId })`:**
  - Calls `searchProspects`, then `enrichProspect` for each id, 5 at a time, then `finishProspectSearch`.
  - Retry policy: 3 attempts with backoff 2 and 10 s.
  - A failed enrich leaves that candidate with its raw data and `fitParts: []`. The search still finishes.
  - A failed search calls `failProspectSearch` with the error message, truncated with `truncateForTemporal`.
- **`getSearch(orgId, id)`** returns `{ id; status; found; enriched; failure; query; planId; createdAt }`.
  - A `RUNNING` search older than `SEARCH_STALE_MINUTES` is marked `FAILED` ("The search did not finish") when read.

- [ ] **Step 1:** Write `prospect.search.spec.ts` (fixture; provider stubbed, `fetch` stubbed for the website check, Temporal client stubbed with `vi.fn`). Cases:
  - **Starting a search:**
    - `startSearch over the free cap without confirm returns PASSES_FREE and creates no search`
    - `startSearch with continue_on_key over the hard limit returns HARD_LIMIT`
    - `startSearch starts the workflow with id sales_search_{id}`
    - `startSearch marks FAILED and throws 503 when Temporal is down`
  - **Search and enrichment:**
    - `runSearch skips a place discarded in an earlier search`
    - `runSearch with Google answering 429 on page 2 records one TEXT_SEARCH_PRO and fails the search with Google's message`
    - `enrichCandidate finds the CNPJ in the homepage and fills legalName and openedAt`
    - `enrichCandidate marks a place already in the pipeline as duplicateOfDealId`
  - **Fit:**
    - `fitFor without a plan gives 0 for icp rows and sums no_website 20 + low_rating 15 + has_phone 5 = 40`
    - `fitFor with a plan adds icp_category 20 and in_radius 10`
    - `fitFor of a CLOSED_PERMANENTLY place is 0 with disqualified closed`
  - **Website check:**
    - `checkWebsite refuses a redirect to 127.0.0.1`
    - `checkWebsite stops after 512 KB`
    - `checkWebsite times out at 5 s` (fake timers)
  - **Reading a search:**
    - `getSearch marks a 31-minute RUNNING search FAILED`

  Run; expect FAIL.
- [ ] **Step 2:** Implement the service methods, the activity, the workflow and the exports.
- [ ] **Step 3:** Run; expect PASS. Run `pnpm exec tsc -p apps/orchestrator/tsconfig.app.json --noEmit` and expect no errors in new files.
- [ ] **Step 4:** Commit `feat: run prospect searches as a workflow with website check and Fit`.

### Task 5: Review: accept and discard

**Files:**
- Modify: `prospect.service.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/sales/sales.service.ts` (only what accept needs now: `createFromCandidate`), `prospect.review.spec.ts`
- Create DTO: `libraries/nestjs-libraries/src/dtos/sales/prospect.review.dto.ts`

**Interfaces:**
- **DTOs:**
  - `ProspectAcceptDto { ids: string[] (1..100, unique); planId? }`
  - `ProspectDiscardDto { ids; reason? (≤200) }`
- **`ProspectService.candidates(orgId, searchId, show)`** returns `CandidateView[]`, ordered: the not disqualified by Fit (descending), then the disqualified.
  - `CandidateView = { id; name; address; city; categories; rating; reviewsCount; phone; website; email; contactName; signals; fitScore; fitParts; disqualified; review; duplicateOfDealId; source: 'google' | 'csv' }`
- **`ProspectService.accept(org, userId, dto): Promise<{ accepted: string[]; skipped: string[] }>`**
  1. Claims the ids with `review(..., 'ACCEPTED')`.
  2. For each claimed id, calls `SalesService.createFromCandidate(orgId, userId, candidate, planId)`.
     - That reuses or creates the `SalesCompany`. Its `source` is the search's provider (`google` or `csv`), with `sourceRef`, `sourceFetchedAt`, and `legalBasis` from `query.legalBasis` (`LEGITIMATE_INTEREST` by default).
     - It creates a contact when the candidate has a phone or e-mail.
     - It creates a `SalesDeal` with `pipeline NEW_BUSINESS`, `stage NEW` and the plan's Fit, owned by `userId`.
     - It writes the activity `CREATED`.
  3. Ids that were not claimed (raced or already reviewed) go in `skipped`.
  4. A suppressed phone, e-mail or domain gives a company and deal, but no contact for that value.
- **`ProspectService.discard(org, userId, dto): Promise<{ discarded: string[] }>`**

- [ ] **Step 1:** Write `prospect.review.spec.ts` with these cases:
  - `accept creates company, contact and a NEW deal owned by the reviewer`
  - `accept of a duplicate links the existing company and creates no second company`
  - `two concurrent accepts of the same id create one deal` (`Promise.all`)
  - `accept with a planId stores the plan's Fit on the deal`
  - `accept of a csv candidate stores source csv, the origin as sourceRef and the import's legal basis`
  - `discard records who and the reason`
  - `candidates of org B's search are 404 for org A`
  - `a suppressed e-mail is not stored as a contact`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: accept or discard prospect candidates`.

### Task 6: Pipeline, deals, companies and contacts

**Files:**
- Modify: `sales.service.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/sales/sales.pipeline.spec.ts`, DTO `libraries/nestjs-libraries/src/dtos/sales/sales.deal.dto.ts`

**Interfaces:**
- **DTOs:**
  - `SalesDealQueryDto { pipeline: 'NEW_BUSINESS' | 'WIN_BACK'; owner?; plan?; minFit? 0..100 }`
  - `SalesDealUpdateDto { valueCents? (int ≥0); ownerId?; nextAction? (≤200); nextActionAt?; planId? (nullable) }`
  - `SalesStageDto`:
    - `from` and `to`: `SalesStage` or `SalesWinBackStage`, matching the deal's pipeline
    - `lostReason?: SalesLostReason`: required when `to` is `LOST`
    - `lostNote?` (≤500)
  - `SalesNoteDto { body 1..5000 }`
  - `SalesManualDto`:
    - `company`: `{ name 1..160; website?; phone?; city?; cnpj? }`
    - `contact?`: `{ name?; role?; email?; phone? }`
    - `planId?`, `valueCents?`
    - `source: 'manual'`
    - `legalBasis`
- **`DealView`:**
  - `{ id; pipeline; stage; winBackStage; valueCents; currency; owner: { id; name; picture }; company: { id; name; city; signals }; contact: { id; name; email; phone } | null; plan: { id; name } | null; fitScore; fitParts; engagement; nextAction; nextActionAt; stageChangedAt; stale: boolean; ready: boolean; lostReason; lostNote; winBackOf: { id } | null; reopenedFrom: { id } | null }`
  - `stale` is true when the days since `stageChangedAt` exceed the settings `staleDays[stage]`.
  - `ready` is `fitScore >= readyFit && engagement >= readyEngagement`.
- **`SalesService` methods:**
  - **Reading:**
    - `deals(orgId, query): Promise<DealView[]>`
    - `deal(orgId, id): Promise<DealView & { activities }>`
    - `members(orgId)`
    - `company(orgId, id)`: the company with each field's origin (`source`, `sourceFetchedAt`), contacts with consent state, deals and the timeline.
  - **Writing:**
    - `updateDeal(orgId, userId, id, dto)`: changing `planId` recomputes Fit through `ProspectService.fitFor` (inject `ProspectService`), and each change writes an `EDITED` activity.
    - `moveStage(orgId, userId, id, dto)`:
      - Uses `moveDeal` on the deal's own field.
      - A lost race returns 409. WON and LOST are terminal (409 "This deal is closed").
      - Sets `stageChangedAt` and `furthestStage = max(furthestStage, to)` in NEW → … → WON order.
      - Writes a `STAGE`, `WON` or `LOST` activity with `meta { from, to }`.
    - `addNote(orgId, userId, id, dto)`
    - `createManual(orgId, userId, dto)`: dedupes through `findCompany`, then creates the company, contact and deal.
  - **Refreshing:**
    - `refreshCompany(orgId, userId, id)`: website check and CNPJ enrichment, then recomputes the company's signals and its live deals' Fit. Writes a `REFRESHED` activity.
    - `setCnpj(orgId, id, cnpj)`: 400 "This CNPJ is not valid." unless `normalize` accepts it.
  - **Deleting (LGPD):**
    - `deleteCompany(orgId, userId, id)` and `deleteContact(orgId, userId, id)`.
    - Both soft-delete, then add the e-mail, phone and (for a company) the domain to the opt-out list with reason "Deleted on request".

- [ ] **Step 1:** Write `sales.pipeline.spec.ts` with these cases:
  - **Moving stages:**
    - `moveStage NEW → MEETING sets furthestStage MEETING and writes a STAGE activity`
    - `moving back to REPLIED keeps furthestStage MEETING`
    - `moveStage with a stale from returns 409`
    - `two concurrent moves create one activity`
    - `LOST without a reason is 400`
    - `a LOST deal cannot move (409)`
  - **Deal state:**
    - `deals marks stale after 7 days in NEW`
    - `ready is true at Fit 84 Engagement 60`
    - `changing planId recomputes Fit`
  - **Manual add:**
    - `createManual with an existing domain reuses the company`
  - **Deleting:**
    - `deleteContact adds e-mail and phone hashes to the opt-out list and keeps a masked hint`
  - **Another organization's data:**
    - `deal of org B is 404 for org A`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run all sales specs; expect PASS.
- [ ] **Step 4:** Commit `feat: work deals on the sales pipeline`.

### Task 7: Win-back sweep and reopen

**Files:**
- Modify: `sales.service.ts`, `apps/orchestrator/src/activities/sales.activity.ts`
- Create: `apps/orchestrator/src/workflows/sales.win.back.sweep.workflow.ts`, `libraries/nestjs-libraries/src/database/prisma/sales/sales.winback.spec.ts`
- Modify: `workflows/index.ts`, `libraries/nestjs-libraries/src/temporal/infinite.workflow.register.ts`
  - Add a second `start('salesWinBackSweepWorkflow', { workflowId: 'sales-win-back-sweep', taskQueue: 'main' })` inside the same `RUN_CRON` block, with its own try/catch.

**Interfaces:**
- **`SalesService.sweepWinBack(now = new Date()): Promise<{ created: number }>`**
  - Works in batches of 500.
  - For each lost deal where `stageChangedAt + winBackDays[reason]` (settings, else constant; `null` means never) is at most `now`:
    1. Creates a deal with `pipeline WIN_BACK`, `winBackStage ELIGIBLE`, `winBackOfId`, the same company, contact, owner, plan and value, and `stageChangedAt now`.
    2. Writes a `WIN_BACK` activity on both deals.
  - A unique-constraint error on `winBackOfId` is skipped, so the sweep can run twice.
- **`SalesService.addToWinBack(orgId, userId, dealId)`:** for a WON deal (a churned customer), creates the same win-back deal by hand. Returns 409 when one exists.
- **`SalesService.reopen(orgId, userId, winBackDealId)`:**
  1. Moves the win-back deal to `REOPENED` with the guard.
  2. Creates a deal with `pipeline NEW_BUSINESS`, `stage NEW` and `reopenedFromId`.
  3. Writes a `REOPENED` activity.
  4. Returns the new deal's `DealView`.
- The LOST original is never written.
- **`SalesTasksActivity.sweepSalesWinBack({})`** maps to `sweepWinBack()`.
- **`salesWinBackSweepWorkflow()`** has the same shape as `missingPostWorkflow`:
  - It sweeps, sleeps `'1 day'` and loops.
  - It calls `continueAsNew` after 30 loops or when `historyLength > 1000`.
  - Start-to-close timeout 10 minutes, 3 attempts.

- [ ] **Step 1:** Write `sales.winback.spec.ts` with these cases:
  - `a PRICE loss 61 days ago creates one ELIGIBLE win-back deal`
  - `a PRICE loss 59 days ago creates none`
  - `NOT_ICP never creates one`
  - `running the sweep twice creates one`
  - `the LOST deal is unchanged after the sweep`
  - `reopen creates a NEW deal with reopenedFromId and moves the win-back deal to REOPENED`
  - `settings winBackDays PRICE 30 wins over the constant`
  - `addToWinBack of a LOST deal is 409`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS. Run the orchestrator type check; expect no new errors.
- [ ] **Step 4:** Commit `feat: sweep lost deals into win-back`.

### Task 8: Opt-out list and CSV import

**Files:**
- Modify: `sales.service.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/sales/sales.import.spec.ts`, DTO `libraries/nestjs-libraries/src/dtos/sales/sales.import.dto.ts`

**Interfaces:**
- **Normalization** (private methods of `SalesService`):
  - **E-mail:** trimmed and lowercased.
  - **Phone:** digits only.
    - A 10- or 11-digit number gets the prefix `55`.
    - Fewer than 10 digits is invalid.
  - **Domain:** the host, lowercased, without `www.`.
  - **Hash:** `createHash('sha256').update(kind + ':' + value).digest('hex')`.
  - **Hint:**
    - E-mail: `j***@acme.com.br`
    - Phone: `+55 11 ****-4321`
    - Domain: shown in full.
- **`SalesSuppressionDto { kind: 'EMAIL' | 'PHONE' | 'DOMAIN'; value (1..320); reason (1..200) }`**
- **`SalesService` opt-out methods:**
  - `suppression(orgId): Promise<{ id; kind; valueHint; reason; by: { name } | null; at }[]>`
  - `addSuppression(orgId, userId, dto)`: 400 when the value does not normalize. Never deletes.
- **`SalesImportDto`:**
  - `source: 'csv'`
  - `origin` (1..200): where the list came from, shown as the company's `sourceRef`
  - `legalBasis` (required)
  - `planId?`
  - `rows: { company; website?; phone?; email?; city?; cnpj?; contactName?; role? }[]` (1..`IMPORT_MAX_ROWS`)
- **`SalesService.previewImport(orgId, dto): Promise<{ rows: { index; status: 'new' | 'existing' | 'suppressed' | 'invalid'; reason? }[]; counts }>`**
  - Makes no writes.
  - `invalid` means one of these:
    - no company name;
    - a CNPJ that fails the check digit;
    - an e-mail without `@` and a domain.
  - `existing` means `findCompany` matches the row.
- **`SalesService.import(orgId, userId, dto): Promise<{ searchId; added; contactsAdded; suppressed; invalid }>`**
  - Imported rows land in a review list, as frame S#6 says ("a person still accepts each one"):
    - A `ProspectSearch` is created with `provider 'csv'`, `status DONE`, `query { text: origin, origin, legalBasis }` and the plan.
    - Each `new` row becomes one candidate, with `sourceRef = 'csv:' + sha256(name + domain + phone)`, raw data from the row and Fit from `ProspectService.fitFor`.
  - An `existing` row adds its contact to the matched company when that contact is not there yet and not suppressed ("Already in Sales, contact added"). It creates no candidate.
  - Suppressed and invalid rows are skipped and counted.

- [ ] **Step 1:** Write `sales.import.spec.ts` with these cases:
  - `addSuppression of "  John@ACME.com " stores one hash and hint j***@acme.com`
  - `a phone (11) 98765-4321 and 5511987654321 hash the same`
  - `previewImport marks a row whose e-mail is suppressed`
  - `previewImport marks a row matching an existing domain as existing`
  - `previewImport marks CNPJ 11.222.333/0001-0 invalid`
  - `import without legalBasis is 400`
  - `import of 3 rows (1 new, 1 existing with a new contact, 1 suppressed) returns added 1, contactsAdded 1, suppressed 1 and creates no deal`
  - `import creates a csv search whose candidate shows in candidates(searchId, 'pending')`
  - `suppression list is 404-free but scoped: org B sees none of org A`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: import companies from CSV into a review list and keep an opt-out list`.

### Task 9: Sales plans

**Files:**
- Modify: `sales.service.ts`
- Create: `libraries/nestjs-libraries/src/database/prisma/sales/sales.plans.spec.ts`, DTO `libraries/nestjs-libraries/src/dtos/sales/sales.plan.dto.ts`

**Interfaces:**
- **`SalesPlanDto`:**
  - `name` (1..120)
  - `preset?`: one of `digital_services|digital_products|physical_services|physical_products|marketing_creative|saas`
  - `goalCents?`, `ticketCents?`: int ≥ 0
  - `currency`
  - `period: 'MONTH' | 'QUARTER'`
  - `cycleDays?` (1..365)
  - `rates`: `{ reply; meeting; proposal; won }`, each 1..100
  - `icp: { categories (≤30, 1..60 each); city?; lat?; lng?; radiusKm? 1..50; exclude (≤30) }`
  - `markdown` (≤50_000)
- **`PlanView`:**
  - All the fields above, plus `id`, `updatedAt` and `actual: { contacts; replies; meetings; proposals; won }`.
  - The actual counts cover deals of this plan created since the start of the current month or quarter.
  - `replies` counts `furthestStage` at REPLIED or later. `meetings` counts MEETING or later. `proposals` counts PROPOSAL or later. `won` counts stage WON.
- **`SalesService` methods:**
  - `plans(orgId)`, `plan(orgId, id)`
  - `createPlan(orgId, userId, dto)`, `updatePlan(orgId, id, dto)`
  - `deletePlan(orgId, id)`: a soft delete. Deals keep `planId`, and the plan reads as "Deleted plan".
- The reverse funnel is computed only on the frontend (Task 15). The server returns rates and actual counts.

- [ ] **Step 1:** Write `sales.plans.spec.ts` with these cases:
  - `createPlan stores rates and icp`
  - `rates of 0 are 400`
  - `actual counts a deal at MEETING as a contact, a reply and a meeting`
  - `actual counts a LOST deal whose furthestStage was PROPOSAL as a proposal`
  - `actual ignores deals created before the period`
  - `deletePlan keeps the deal's planId`
  - `plan of org B is 404 for org A`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: save sales plans with actual counts`.

### Task 10: Controller, guard and rollout flag

**Files:**
- Create: `apps/backend/src/api/routes/sales.controller.ts`, `apps/backend/src/services/auth/sales.enabled.guard.ts`, `libraries/nestjs-libraries/src/database/prisma/sales/sales.controller.spec.ts`
- Modify: `apps/backend/src/api/api.module.ts` (add to `authenticatedController`)
- Modify: `apps/backend/src/api/routes/admin.controller.ts`
- Modify: `organization.service.ts` / `organization.repository.ts`: `setSalesEnabled(orgId, enabled): Promise<{ id }>`
- Modify: `apps/backend/src/api/routes/users.controller.ts` (`/user/self` gains `salesEnabled`)
- Modify: `apps/frontend/src/components/layout/user.context.tsx` (type)

**Interfaces:**
- **`SalesEnabledGuard`** reads `request.org`. It passes when `!process.env.STRIPE_PUBLISHABLE_KEY || org.salesEnabled`, and otherwise throws 403 `{ msg: 'Sales is not enabled for this organization.' }`.
- **`@ApiTags('Sales') @Controller('/sales') @UseGuards(SalesEnabledGuard) SalesController`**
  - Uses `@GetOrgFromRequest()` and `@GetUserFromRequest()`.
  - Calls `adminOnly(org)` on the admin routes, marked (A) below.
  - Declares static routes before `/:id`.
  - Routes:
    - **Sources and settings:**
      - `GET /sources`
      - `PUT /sources/google` (A)
      - `DELETE /sources/google` (A)
      - `GET /settings`
      - `PUT /settings` (A)
    - **Searches and candidates:**
      - `POST /searches/estimate`
      - `POST /searches`
      - `GET /searches`
      - `GET /searches/:id`
      - `GET /searches/:id/candidates?show=`
      - `POST /candidates/accept`
      - `POST /candidates/discard`
    - **Deals:**
      - `GET /members`
      - `GET /deals`
      - `POST /deals` (manual)
      - `GET /deals/:id`
      - `PUT /deals/:id`
      - `POST /deals/:id/stage`
      - `POST /deals/:id/notes`
      - `POST /deals/:id/win-back`
      - `POST /deals/:id/reopen`
    - **Companies and contacts:**
      - `GET /companies/:id`
      - `POST /companies/:id/refresh`
      - `PUT /companies/:id/cnpj`
      - `DELETE /companies/:id` (A)
      - `DELETE /contacts/:id` (A)
    - **Import:** `POST /import/preview`, `POST /import`.
    - **Opt-out list:** `GET /suppression` (A), `POST /suppression` (A).
    - **Plans:**
      - `GET /plans`
      - `POST /plans`
      - `GET /plans/:id`
      - `PUT /plans/:id`
      - `DELETE /plans/:id`
- **`AdminController`** gains `PUT /admin/sales` with body `{ enabled: boolean }`.
  - It acts on the current organization (`@GetOrgFromRequest()`), after `assertSuperAdmin`.
  - It sits outside the guard, so a superadmin can turn Sales on.
- **`/user/self`** gains `salesEnabled: !process.env.STRIPE_PUBLISHABLE_KEY || !!organization?.salesEnabled`. This is a boolean the client already gets for its own organization, so it exposes no new data.

- [ ] **Step 1:** Write the spec in the style of `ads.controller.spec.ts`:
  - `routes and methods match the list`
  - `static routes are declared before :id`
  - `the guard refuses an org with salesEnabled false when billing is on`
  - `the guard passes when STRIPE_PUBLISHABLE_KEY is empty`
  - `PUT /sources/google is refused for a USER`
  - `SalesStageDto rejects LOST without lostReason`
  - `SalesImportDto rejects 2001 rows`

  Run; expect FAIL.
- [ ] **Step 2:** Implement and register.
- [ ] **Step 3:** Run; expect PASS. `pnpm exec tsc -p apps/backend/tsconfig.app.json --noEmit` should show no errors in new files.
- [ ] **Step 4:** Commit `feat: expose sales over the API behind the rollout flag`.

### Task 11: Frontend foundation: routes, menu, hooks, shared pieces

**Files:**
- Create pages in `apps/frontend/src/app/(app)/(site)/sales/`, each shaped like `ads/page.tsx` with the title "Sales":
  - `page.tsx` (pipeline)
  - `win-back/page.tsx`
  - `search/page.tsx`
  - `search/[id]/page.tsx`
  - `companies/[id]/page.tsx`
  - `add/page.tsx`
  - `plans/page.tsx`
  - `plans/[id]/page.tsx`
  - `settings/page.tsx`
  - `settings/opt-outs/page.tsx`
- Create in `apps/frontend/src/components/sales/`:
  - `sales.hooks.ts`
  - `sales.format.ts`
  - `sales.layout.tsx`
  - `sales.nav.tsx`
  - `score.chip.tsx`
  - `signal.chip.tsx`
  - `source.badge.tsx`
  - `consent.badge.tsx`
  - `usage.meter.tsx`
  - `kpi.tsx`
  - `sales.disabled.tsx`
  - `sales.shared.spec.tsx`
- Modify: `apps/frontend/src/components/layout/top.menu.tsx`
  - Add the item `sales`, path `/sales`, all three roles, after Ads, with the icon from the Doop `SideMenu` "sales" item.
  - Set `hide: !user?.salesEnabled && !user?.admin`.
- Modify: translations.

**Interfaces:**
- **`sales.hooks.ts`:** one SWR hook per fetch, typed with the views from Tasks 3–9.
  - **Hooks:**
    - `useSalesSources()`, `useSalesSettings()`, `useSalesMembers()`
    - `useSalesDeals(filter)`, `useSalesDeal(id)`
    - `useSalesSearches()`
    - `useSalesSearch(id)`: polls with `refreshInterval` 2000 while RUNNING, and 0 otherwise
    - `useSalesCandidates(id, show)`
    - `useSalesCompany(id)`
    - `useSalesPlans()`, `useSalesPlan(id)`
    - `useSalesSuppression()`
  - **`useSalesActions()`** returns every POST, PUT and DELETE above, each resolving to `{ ok: true; data } | { ok: false; status; body? }`. It is the same shape as `useAdActions`.
- **`sales.format.ts`:**
  - `formatSalesMoney(cents, currency)`: reuse `formatAdMoney` by importing it, not copying it.
  - `reverseFunnel(goalCents, ticketCents, rates, period): { won; proposals; meetings; replies; contacts; perWeek }`
    - Each step is `ceil(next / (rate / 100))`.
    - Weeks are 4 for MONTH and 13 for QUARTER.
    - `perWeek = ceil(contacts / weeks)`.
  - `fitTone(score)`: `high` (70 or more), `mid` (40 or more), `low`, and `off` when disqualified.
  - `daysIn(date)`.
- **Components:** each draws its Doop component with Tailwind.
  - `ScoreChip({ kind: 'fit' | 'eng'; value; tone; parts? })`: shows the "Why this score" popover when it has parts. Without a plan, the popover says "ICP rows score 0 without a plan."
  - `SignalChip`
  - `SourceBadge`
  - `ConsentBadge`
  - `UsageMeter({ meter: UsageMeterView })`
  - `Kpi`
  - `SalesNav({ active })`: tabs Pipeline, Win-back, Find businesses, Review, Plans and Settings. The B tabs are not rendered in A. It has a `children` slot for filters.
  - `SalesLayout`: the desktop two-column layout with `SalesNav`, and a single column on mobile.
- **`SalesDisabled`:**
  - Rendered by `SalesLayout` when the API answers 403 or `user.salesEnabled` is false.
  - A superadmin sees "Sales is off for this organization" and a "Turn on Sales" button, which calls `PUT /admin/sales` and then revalidates the user.
  - Everyone else sees "Sales is not available for this organization yet."

- [ ] **Step 1:** Write `sales.shared.spec.tsx` with these cases:
  - `reverseFunnel for 15,000.00 goal, 3,000.00 ticket, rates reply 10 meeting 50 proposal 35 won 50, MONTH gives 5 ← 10 ← 29 ← 58 ← 580 and 145 a week` (the numbers of mobile frame 20)
  - `fitTone 70 is high and 69 is mid`
  - `ScoreChip shows the ICP note without a plan`
  - `UsageMeter renders the full state in danger colour`
  - `SalesDisabled shows the button only to a superadmin`

  Run; expect FAIL.
- [ ] **Step 2:** Implement the files, the menu item and translations. The pages render `SalesLayout` with placeholders.
- [ ] **Step 3:** Run; expect PASS. `pnpm lint` (root) should show no new errors.
- [ ] **Step 4:** Commit `feat: add the sales routes, menu and shared pieces`.

### Task 12: Pipeline board and deal panel (S#1, S#5; mobile 18, 23)

**Files:**
- Create in `apps/frontend/src/components/sales/pipeline/`:
  - `pipeline.board.tsx`
  - `stage.column.tsx`
  - `deal.card.tsx`
  - `lost.reason.modal.tsx`
  - `mobile.pipeline.tsx`
  - `pipeline.spec.tsx`
- Create in `apps/frontend/src/components/sales/deal/`:
  - `deal.panel.tsx`
  - `mobile.deal.tsx`
  - `deal.spec.tsx`

**Interfaces:**
- **Board:**
  - Columns are in `SalesStage` order. Each header has the name, the count and "max {n} days".
  - Cards follow Doop `DealCard`: company, value, contact, Fit and Engagement chips, next action, days in stage, owner. They have amber `stale` and `ready` states.
  - Native HTML5 drag-and-drop between columns calls `moveStage({ from, to })`.
    - A drop on LOST opens `LostReasonModal`, with the reasons and their win-back days and an optional note.
    - A 409 shows the toast "Someone moved this deal first." and revalidates.
  - The header has KPIs: Open deals, Pipeline value, Ready for a call, Stale.
  - The `SalesNav` filters are Owner, Plan and Min Fit, driven by the query.
  - The `/sales/win-back` route renders the same board with `SalesWinBackStage` columns, and a "Reopen" action on REENGAGED cards.
  - With no deals at all, the board shows the empty state of S#1 with the "Find businesses" CTA.
- **Deal panel:** a side panel on desktop, a full screen on mobile.
  - It shows the stage select, value input (`parseAdMoney`), owner select, next action and date, plan select (which shows the new Fit after saving), notes and the timeline.
  - A LOST deal shows its reason. A won deal shows "Add to win-back".
  - A win-back deal shows "Win-back of {link}". A reopened deal shows "Reopened from {link}".
- **Mobile pipeline (18):** stage tabs that scroll sideways, with a card list. A card's swipe action is "Move to" with the next stage.

- [ ] **Step 1:** Write `pipeline.spec.tsx` and `deal.spec.tsx` (hooks mocked) with these cases:
  - `dropping on Meeting calls moveStage NEW → MEETING`
  - `dropping on Lost opens the reason modal and sends the reason`
  - `a 409 shows the toast and revalidates`
  - `stale cards render the amber edge`
  - `the empty pipeline shows Find businesses`
  - `owner filter is passed to useSalesDeals`
  - `changing the plan in the panel calls updateDeal with planId`
  - `a LOST deal panel shows no stage select`
  - `mobile renders tabs and Move to`

  Run; expect FAIL.
- [ ] **Step 2:** Implement desktop and mobile.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: show the sales pipeline and deal panel`.

### Task 13: Find businesses and review list (S#2, 2b, S#3; mobile 19, 21)

**Files:**
- Create in `apps/frontend/src/components/sales/search/`:
  - `search.form.tsx`
  - `quota.dialog.tsx`
  - `search.progress.tsx`
  - `review.list.tsx`
  - `candidate.row.tsx`
  - `mobile.search.tsx`
  - `mobile.review.tsx`
  - `search.spec.tsx`

**Interfaces:**
- **Search form (S#2):**
  - Fields: what (text, or "Use plan ICP", which fills the text from the plan's categories), where (city), radius select (1, 5, 15, 30, 50 km), limit select (20, 40, 60) and plan select.
  - The source line reads "Google Places · your key".
  - The estimate is debounced 400 ms through `estimate`, with the copy of §6.2 and a `UsageMeter` per SKU.
  - With no key, it shows a link to `/sales/settings` and Search is disabled.
- **Starting the search:**
  - `PASSES_FREE` opens `QuotaDialog` (2b). Its choices are "Continue on my key (Google bills you)" and "Cancel". The "Use the free scraper" choice is not rendered in A.
  - `HARD_LIMIT` shows the dialog with Continue disabled and the text "Your monthly limit for this key is reached. An admin can raise it in Sources."
  - On success it navigates to `/sales/search/{id}`.
- **Review list (S#3):**
  - While RUNNING, `SearchProgress` shows "{enriched} of {found} checked · you can leave this page".
  - FAILED shows the failure and a "Search again" button.
  - **Rows:**
    - Each row has a checkbox, name, address, `SignalChip`s, `ScoreChip` with parts, and Accept / Discard.
    - Rows with `duplicateOfDealId` show "Already in the pipeline" with a link, and have no checkbox.
    - A `csv` search titles the page with the origin and shows a `SourceBadge` CSV. It has no progress bar.
    - Disqualified rows sit in a collapsed group, "{n} not a fit".
  - **Bulk actions:** the bar has "Accept {n}" (with the plan select) and "Discard {n}".
  - When everything is reviewed, it shows "All reviewed" and links to the pipeline.
  - The "Show discarded" toggle switches `show`.
  - Accept results with `skipped` show "{n} were already reviewed by someone else."
- **Mobile (19, 21):** follow the frames. Review rows tap to expand the Fit breakdown.

- [ ] **Step 1:** Write `search.spec.tsx` with these cases:
  - `without a key the Search button is disabled with the settings link`
  - `the estimate text shows 60 of 1,000`
  - `PASSES_FREE opens the dialog and Continue resends with confirm continue_on_key`
  - `HARD_LIMIT disables Continue`
  - `a RUNNING search polls and shows progress`
  - `bulk Accept sends the selected ids and the plan`
  - `a duplicate row has no checkbox`
  - `skipped ids show the someone-else note`
  - `the disqualified group is collapsed`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: find businesses and review them`.

### Task 14: Company detail and add or import (S#4, S#6; mobile 22, 24)

**Files:**
- Create in `apps/frontend/src/components/sales/company/`:
  - `company.detail.tsx`
  - `mobile.company.tsx`
  - `company.spec.tsx`
- Create in `apps/frontend/src/components/sales/add/`:
  - `add.manual.tsx`
  - `import.csv.tsx`
  - `mobile.add.tsx`
  - `add.spec.tsx`

**Interfaces:**
- **Company (S#4):**
  - Header: name, legal name, `ScoreChip` and the signals.
  - Data rows each show a `SourceBadge` and "fetched {date}".
  - A CNPJ field with "Enrich" calls `setCnpj` then `refreshCompany`. "Refresh" calls `refreshCompany` and shows a spinner while it runs.
  - Contacts each show a `ConsentBadge`. Deals link to their panel. The timeline is below.
  - A company whose e-mail, phone or domain is suppressed shows the banner "This company is on the opt-out list. It stays for your records; nothing can be sent." In A that banner is informational.
  - Admins see "Delete (LGPD request)" behind the standard confirmation dialog (`deleteDialog`), with the copy "Delete this company? Its e-mail and phone go on the opt-out list so they are never added again."
- **Add (S#6), manual tab:**
  - Company and contact fields, origin (fixed to "Manual") and a legal basis select (required).
  - On save it calls `createManual`, then opens the deal.
- **Import tab:**
  - A file input reads the file as UTF-8 and strips the BOM.
  - `parseCsv(text): string[][]` lives in `import.csv.tsx`.
    - It follows RFC 4180: quoted fields, `""` escapes and line breaks inside quotes.
    - The delimiter is `;` when the header has more `;` than `,`.
  - Column mapping uses one select per target field, auto-matched by lowercase header names (`empresa|company|nome`, `telefone|phone|whatsapp`, `email|e-mail`, `site|website`, `cidade|city`, `cnpj`).
  - Origin text (required), legal basis (required) and plan (optional).
  - "Preview" calls `previewImport` and shows the rows with status chips and counts ("{n} skipped: on the opt-out list").
  - "Import {n}" calls `import`, then goes to `/sales/search/{searchId}`, the review list of the import.
  - The frontend refuses more than 2,000 rows.
  - Mobile shows only the manual form, with "CSV import is available on a computer."

- [ ] **Step 1:** Write `company.spec.tsx` and `add.spec.tsx` with these cases:
  - `parseCsv reads a semicolon file with BOM, a quoted field with a line break and "" escapes`
  - `mapping auto-selects telefone and e-mail`
  - `Import is disabled without origin or legal basis`
  - `preview shows 1 suppressed skipped`
  - `after import it navigates to the review list of the import`
  - `a suppressed company shows the banner`
  - `Enrich with an invalid CNPJ shows This CNPJ is not valid.`
  - `Delete is hidden for a USER`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: show a company and add or import companies`.

### Task 15: Sales plans, editor and mind map (S#7, S#8; mobile 20, 25)

**Files:**
- Create in `apps/frontend/src/components/sales/plans/`:
  - `plans.list.tsx`
  - `plan.editor.tsx`
  - `funnel.tsx`
  - `mind.map.tsx`
  - `sales.presets.ts`
  - `mobile.plans.tsx`
  - `mobile.plan.outline.tsx`
  - `plans.spec.tsx`

**Interfaces:**
- **`sales.presets.ts`:** `SALES_PRESETS: { id; name; description; icp; rates; markdown }[]`, one per spec §9 preset.
  - The values come from the research report `reports/Prospecção e vendas por segmento.md`.
  - Text goes through `t('sales_preset_<id>_…', …)`.
  - Each markdown starts with "Starting values — replace with your own after 30 days."
- **List (S#7):** plan cards with name, preset, goal, period, and planned vs won. With no plans, it shows the presets gallery, and "Use this preset" calls `createPlan` with the preset filled in.
- **Editor (S#8), left column:**
  - Goal, ticket, period, cycle days, rates per step, and the ICP form (categories chips, city, radius, exclude chips).
  - `Funnel` shows `FunnelStep` rows from `reverseFunnel` plus `actual`.
    - `behind` is when actual is below planned × elapsed share of the period. `ahead` is when it is above planned. Otherwise the row is `even`.
  - It saves on "Save plan".
- **Editor, right column:** the mind map.
  - `markdownToTree(md): { label; line; children }[]` is in `mind.map.tsx`. Headings nest by level, list items nest under the nearest heading and by indent, and other lines are ignored.
  - The tree starts with a root (the plan name) and read-only field branches: Goal, ICP, Funnel and Cadence numbers.
    - Clicking a field branch focuses its form input.
  - Then come the Markdown branches.
    - Clicking one edits that line inline, which replaces the line in the Markdown.
    - Each branch has collapse and expand with a +N count.
  - The tree is laid out with nested flex and SVG connector lines.
  - Desktop has pan and zoom (wheel and drag on the container, CSS transform).
  - A "Markdown" tab shows a plain textarea of the same text.
- **Mobile (20, 25):** list, then the outline view (no pan or zoom), with the funnel summary line "5 won ← 10 proposals ← 29 meetings ← 58 replies ← 580 contacts · 145 / week".

- [ ] **Step 1:** Write `plans.spec.tsx` with these cases:
  - `markdownToTree nests ## under # and list items under their heading`
  - `editing a branch replaces only that line`
  - `collapsing a branch shows +3 for three children`
  - `clicking the ICP field branch focuses the categories input`
  - `Funnel marks meetings behind when 6 of 29 are done halfway through the month`
  - `Use this preset creates a plan with its rates`
  - `the mobile outline renders the funnel line of frame 20`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: write sales plans with a reverse funnel and mind map`.

### Task 16: Sources, settings and opt-out list (S#9, S#10; mobile 26, 27)

**Files:**
- Create in `apps/frontend/src/components/sales/settings/`:
  - `sources.settings.tsx`
  - `opt.out.list.tsx`
  - `mobile.settings.tsx`
  - `mobile.opt.out.tsx`
  - `settings.spec.tsx`

**Interfaces:**
- **Sources (S#9):**
  - **Google key card:**
    - With no key: a field and a "Connect" button that calls `saveGoogleKey`. A failure shows Google's reason under the field.
    - Connected: "Test again" and "Remove", behind a confirmation dialog.
    - Invalid: a red state.
  - **Usage:** one `UsageMeter` per SKU, labelled "counted by Postiz". Below them, the note "Google's free calls belong to your whole Google billing account. Set a quota in Google Cloud too." links to Google Cloud's quotas page.
  - **Limits:** "Monthly limit per SKU", one number per SKU, defaulting to the free cap.
  - **Pipeline:** the "Ready for a call" thresholds (Fit and Engagement), stale days per stage, and win-back days per lost reason ("never" = empty).
  - **Currency.** One "Save settings" button.
  - The scraper card is not rendered in A, because §6.3 belongs to B.
  - A non-admin sees everything read-only, plus "Only an admin can change sources and settings."
- **Opt-out list (S#10):** admin only. Non-admins get "Only an admin can see the opt-out list."
  - A table of kind, masked value, reason, by and date.
  - "Add" opens a form for kind, value and reason.
  - Empty state: "No one has opted out yet."
  - Rows have no delete action.

- [ ] **Step 1:** Write `settings.spec.tsx` with these cases:
  - `Connect with a bad key shows the reason`
  - `the key is never rendered after connecting`
  - `the meter label says counted by Postiz`
  - `an empty win-back field saves null`
  - `a USER sees settings read-only`
  - `the opt-out list has no delete action`
  - `adding an opt-out with an invalid phone shows the error`

  Run; expect FAIL.
- [ ] **Step 2:** Implement desktop and mobile.
- [ ] **Step 3:** Run all sales specs (backend and frontend); expect PASS. `pnpm lint` should show no new errors.
- [ ] **Step 4:** Commit `feat: manage sales sources, settings and the opt-out list`.

---

## Execution notes for the controller

- Work in a worktree on branch `feat/sales-group-a` created from `dev`.
- **Task order:**
  - Backend: tasks 1 → 10, in order.
  - Frontend: task 11 runs after task 10. Tasks 12–16 can follow in any order.
- **After task 16:** per CLAUDE.md, dispatch one agent to compare the new code with existing patterns and flag anything that looks foreign.
  - Backend references: Ads and Clipping (the workflow start and activities), and `3rdparties` (the registry).
  - Frontend references: `components/ads`.
- **Manual check before handing over** (`pnpm dev`):
  1. Turn Sales on as superadmin.
  2. Connect a real Google key.
  3. Run a 20-business search in one city and accept three.
  4. Move one to Lost (price).
  5. Run `sweepWinBack` with the date shifted.
  6. Create a plan from a preset.
- Then hand the branch to the user before starting the Group B plan.
