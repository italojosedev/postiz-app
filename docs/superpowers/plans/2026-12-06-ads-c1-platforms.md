# Ads (paid media) — Group C1 (ad platforms) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin connects a Meta and a Google Ads account to an organization, presses **Start** on
an approved campaign, and the campaign really runs on those platforms; Pause, Resume, End, budget
increases and new variants reach the platforms; the Platforms tab shows how the campaign was
translated for each one.

**Architecture:** A generic `AdsProvider` interface (new folder `libraries/nestjs-libraries/src/ads/`)
with `MetaAdsProvider` and `GoogleAdsProvider`, picked by `AdsProviderManager`; generic code never
tests which provider it is. Connections live in a new `AdAccount` model (not `Integration`, so they
never show up as posting channels), tokens encrypted with `EncryptionService`. What runs where lives in
`AdDeployment` (campaign × platform). One idempotent reconcile workflow `adSyncWorkflow` (new file)
brings every platform to the campaign's wanted state (create what is missing, then status and
budget); Start, Pause, Resume, End, approved budget changes and new variants all start it.

**Tech Stack:** NestJS, Prisma (`db push`), Temporal (`nestjs-temporal-core`, `@temporalio/workflow`),
Meta Graph / Marketing API and Google Ads REST API over plain `fetch` (no new npm package), OpenAI
`chat.completions.parse` + `zodResponseFormat`, ioredis, Vite React, Tailwind 3, SWR + `useFetch`,
vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-ads-design.md` §1-§3, §6, §7.1, §9 (read first). Research
behind the rulings below (kept with the plan): Meta Marketing API v25.0 and Google Ads API v26 REST.
Groups A and B are on `dev` (`837ac29c`); their plans hold the conventions kept here.

## Global Constraints

- Everything in the Group A and B Global Constraints still binds: CLAUDE.md layers (DTO → Controller
  → Service → Repository), no raw SQL, one SWR call per hook, no `--color-custom*`, **no new npm
  packages**, `t('ads_<key>', 'English')` keys in
  `libraries/react-shared-libraries/src/translation/locales/en/translation.json`, admin-only access
  (`AdsRepository.adminOrgs`, 404 otherwise), money in minor units of the org's `adsCurrency`, tests
  `npx -y pnpm@10.6.1 exec vitest run --config vitest.config.ts <path>`, lint gate =
  `tsc --noEmit -p <project>` + prettier.
- **Never** return or log an access token, refresh token or the `AdAccount` row: every repository
  read of `AdAccount` uses a `select`; tokens go through `EncryptionService.encrypt/decrypt` only.
- Generic code (services, repository, workflow, frontend) never names Meta or Google behaviour; it
  calls the provider for `platform`. Platform-specific values (API versions, objective names, text
  limits, scopes) live only in the provider files.
- API versions: `META_ADS_API_VERSION = 'v25.0'` (same as `facebook.provider.ts`),
  `GOOGLE_ADS_API_VERSION = 'v26'`. Constants at the top of each provider file.
- Env (added to `.env.example`, commented like the social ones): `META_ADS_APP_ID`,
  `META_ADS_APP_SECRET`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`,
  `GOOGLE_ADS_DEVELOPER_TOKEN`. A provider whose env is missing reports `available() === false` and
  its Connect button reads "Not set up on this server" (disabled); nothing throws at boot.
- OAuth redirect URI: `${FRONTEND_URL}/ads/connect/<platform>` with `<platform>` = `meta` |
  `google-ads`.
- Every provider HTTP call is a `fetch` that specs stub with `vi.stubGlobal('fetch', fetchMock)`
  (+ `vi.unstubAllGlobals()`); no spec reaches the network. Real QA waits for credentials and is
  listed in the PR as "real QA pending".
- Orchestrator: no existing workflow file or activity signature changes. `adSyncWorkflow` and its
  activities are new (added to the existing `AdsActivity` class as new methods; existing methods
  untouched).
- Visual source: Doop canvas `qgnn0tOIMN`, page `1NcZxoESI9`; frames #11 `h3vToiQkGH` (choose the ad
  account), #12 `JSIhzupRnU` (Connections), #32 `bOE0icvecV` (mobile Connections), #3 `GtF5VYNe_k`
  (Platforms tab), #29 `gKbuDZJtBY` (mobile Platforms). Read with the Doop MCP (`get_frame` with
  `expand_components: true`, `get_frame_screenshot`, agent_name `"Claude"`), read-only. Copy strings
  verbatim from the frames.
- Commit after each task, message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`;
  each task also updates `docs/superpowers/ads-status.md` (C1 row and "Checks still to do").

## Review Focus

1. A Meta or Google call fails half-way through creating a campaign (e.g. the ad set was created, the
   creative failed): the retry does not create a second campaign or ad set; ids already created are
   reused (Task 6 test `retries reuse the ids already created`, Task 7 same for Google).
2. The platform says the token is expired or revoked during a sync: the account turns EXPIRED with
   the date, the deployment shows "Access expired", the campaign status is not changed, and nothing
   throws out of the workflow (Task 8 test `an expired account stops its platform only`).
3. Start on a campaign whose only selected platform has no connected account, or whose budget no
   longer fits this month's limit: 409 with the failing checks, nothing is sent anywhere, status stays
   APPROVED (Task 8 tests).
4. Disconnect while a campaign runs on that account: the campaign is paused there first; if pausing
   fails the account is kept and the person is told why; if it was the campaign's only platform the
   campaign becomes PAUSED (Task 4 + Task 8 tests).
5. A Google text over its limit or a video asset: it is left out with a reason shown on the Platforms
   tab, never truncated, never sent; if fewer than the platform's minimum texts remain, that platform
   fails with `NOT_ENOUGH_TEXT` and the other platform still runs (Task 7 tests).

## Rulings in this plan (spec gaps decided here, open to correction)

- **C1-1** Connections are a new `AdAccount` model, not `Integration` rows: `getIntegrationsList`
  has no type filter and would list ad accounts as posting channels. Tokens encrypted with
  `EncryptionService` (the legacy `AuthService.fixedEncryption` is not used).
- **C1-2** Own OAuth routes under `/ads/accounts` (authenticated; the person is signed in when the
  platform redirects back), state in Redis: `ads-auth:<state>` = `{ userId, platform, reconnectId }`
  for 15 min; after the callback the encrypted tokens wait under `ads-auth-token:<state>` for 15 min
  until the person picks the account (#11).
- **C1-3** One idempotent `sync` per provider instead of separate deploy/pause/resume/setBudget
  methods (spec §9 lists them): it creates what is missing and then sets status and budget, so a
  retry after any failure converges. `insights` and `setSpendCap` come in C2.
- **C1-4** Meta needs a Facebook Page to speak as (`object_story_spec.page_id` is mandatory). The
  #11 modal gains a "Facebook Page" select when the person manages more than one Page; with none,
  Meta cannot be connected ("Meta needs a Facebook Page to run ads"). Generic: a provider's
  `accounts()` returns `pages` (empty for Google) and the modal shows the select when it is not empty.
- **C1-5** Meta objectives: AWARENESS → `OUTCOME_AWARENESS` (REACH); SALES → `OUTCOME_SALES` with the
  ad account's first pixel (`promoted_object { pixel_id, custom_event_type: PURCHASE }`);
  LEAD_GENERATION → `OUTCOME_LEADS` with that pixel (`custom_event_type: LEAD`). An account with no
  pixel runs SALES and LEAD_GENERATION as `OUTCOME_TRAFFIC` (LANDING_PAGE_VIEWS); the Platforms tab
  shows the native objective actually used. Purchases and leads are confirmed by the gateway / lead
  source (C3) either way.
- **C1-6** Google runs a **Search** campaign with one responsive search ad, bidding Maximize Clicks
  (`targetSpend`), not Performance Max as frame #3 shows: Performance Max needs a logo, square and
  landscape images and conversion tracking that most organizations will not have on day one. The
  Platforms tab reads "Sales → Search". Images and videos are left out on Google ("Google Search runs
  text only"). Performance Max can be added later as a second native type.
- **C1-7** Google texts are written by the agent at the first sync (`OpenaiService.shortAdTexts`):
  up to 5 headlines (30 characters at most) and 4 descriptions (90 at most) from the campaign's
  enabled copies, stored on the deployment. A text over its limit is kept and marked left out (never
  truncated), as in #3. Fewer than 3 headlines or 2 descriptions → Google fails `NOT_ENOUGH_TEXT`.
- **C1-8** Budget share: the daily budget is split equally across the platforms that run, remainder
  cents to the first platform in `AdPlatform` order (META first). Frame #3's 60/40 is sample data.
- **C1-9** Where the ads run: `AdAccount.country` (ISO 3166-1 alpha-2) = Meta `business_country_code`;
  for Google (no country on the customer) `BR` when the account currency is BRL, else `US`. Shown
  read-only in #11 ("Ads run in Brazil"). A Meta account without a country cannot be picked.
- **C1-10** Interests: Meta resolves each interest label with `/search?type=adinterest` (best match,
  max 1 id per label) at the first sync and stores the ids in the deployment (`interests`); labels
  with no match are left out and listed. Google Search does not target interests ("Not used on
  Google Search").
- **C1-11** Lifecycle: Start keeps the campaign APPROVED until a platform reports it is running, then
  ACTIVE (anti-goal: never "Active" while running nowhere). Pause/End write the status at once and the
  sync turns the platforms off; End pauses on the platforms (nothing deleted, results stay). Resume →
  ACTIVE when the campaign has deployments, else APPROVED. ACTIVE counts wherever APPROVED counted
  (running count, committed budget, Pause/End allowed).
- **C1-12** Accounts reachable only through a Google manager (MCC) are not listed in C1
  (`login-customer-id` unset); only accounts the person reaches directly. Google accounts with no
  APPROVED billing setup are shown "payment not verified" and can still be picked (card billing may
  not expose one); Meta accounts with no `funding_source` cannot be picked (#11).
- **C1-13** An account in another currency than the org's `adsCurrency` is shown disabled "Uses BRL,
  this organization uses USD" (spec §6).
- **C1-14** Frame #10 (empty state with sales/lead steps) and the Sales sources / Lead sources
  sections of #12 and #32 come with C3; "New campaign" gating too. C1 builds the Ad accounts section.
- **C1-15** The 60-day Meta token: `tokenExpiresAt` is stored; the warning before expiry is an alert
  (`CONNECTION_EXPIRED`) in C4. Expiry discovered by a failing call turns the account EXPIRED now.

## File Structure

- Create `libraries/nestjs-libraries/src/ads/providers/ads.provider.interface.ts` — `AdsProvider`,
  its input/output types and the two error classes.
- Create `libraries/nestjs-libraries/src/ads/providers/meta.ads.provider.ts`,
  `google.ads.provider.ts`, `ads.provider.manager.ts` (+ `*.spec.ts` next to each).
- Create `libraries/nestjs-libraries/src/database/prisma/ads/ads.accounts.repository.ts`,
  `ads.accounts.service.ts`, `ads.sync.service.ts` (+ specs).
- Create `libraries/nestjs-libraries/src/dtos/ads/ad.account.dto.ts`.
- Create `apps/backend/src/api/routes/ads.accounts.controller.ts` (registered in `api.module.ts`
  `authenticatedController`).
- Create `apps/orchestrator/src/workflows/ads.sync.workflow.ts`; modify `activities/ads.activity.ts`
  (new methods only) and `workflows/index.ts`.
- Modify `schema.prisma`, `ads.service.ts`, `ads.repository.ts`, `database.module.ts`,
  `openai.service.ts`, `ads/test/ads.fixture.ts`, `vitest.config.ts`, `.env.example`.
- Frontend: create `apps/frontend/src/app/(app)/(site)/ads/connections/page.tsx`,
  `apps/frontend/src/app/(app)/(site)/ads/connect/[platform]/page.tsx`,
  `apps/frontend/src/components/ads/connections/{connections.tsx, mobile.connections.tsx,
  choose.account.tsx, connect.callback.tsx}`,
  `apps/frontend/src/components/ads/detail/platforms.tab.tsx` (+ specs); modify `ads.hooks.ts`,
  `ads.detail.tsx`, `mobile.ads.detail.tsx`, `ads.rail.tsx`, `ads.list.tsx`, `mobile.ads.list.tsx`,
  `form/form.aside.tsx`, `ads.status.tsx`.

---

### Task 1: Data model, provider contract and manager

**Files:**
- Modify: `libraries/nestjs-libraries/src/database/prisma/schema.prisma`
- Create: `libraries/nestjs-libraries/src/ads/providers/ads.provider.interface.ts`,
  `ads.provider.manager.ts`, `ads.provider.manager.spec.ts`
- Modify: `vitest.config.ts` (add `'libraries/nestjs-libraries/src/ads/**/*.spec.ts'`),
  `libraries/nestjs-libraries/src/database/prisma/ads/test/ads.fixture.ts` (cleanup deletes
  `adDeployment` then `adAccount` before campaigns/orgs; `seedAccount(orgId, platform, over?)`
  helper), `.env.example`

**Interfaces:**
- Produces (schema):

```prisma
enum AdAccountStatus { CONNECTED EXPIRED }
enum AdSyncStatus    { PENDING SYNCED FAILED }

model AdAccount {
  id             String          @id @default(uuid())
  organizationId String
  platform       AdPlatform
  externalId     String          // Meta "act_1042…", Google customer id "4821234930"
  name           String
  currency       AdCurrency
  country        String          // ISO 3166-1 alpha-2 (C1-9)
  pageId         String?         // the Page the ads speak as (C1-4)
  pageName       String?
  fundingOk      Boolean?        // null = cannot verify
  userName       String          // who signed in on the platform
  accessToken    String          // EncryptionService
  refreshToken   String?         // EncryptionService
  tokenExpiresAt DateTime?
  status         AdAccountStatus @default(CONNECTED)
  expiredAt      DateTime?
  connectedById  String
  connectedAt    DateTime        @default(now())
  updatedAt      DateTime        @updatedAt
  deletedAt      DateTime?
  organization   Organization    @relation(fields: [organizationId], references: [id])
  connectedBy    User            @relation(fields: [connectedById], references: [id])
  deployments    AdDeployment[]
  @@index([organizationId])
  @@index([deletedAt])
}

model AdDeployment {
  id               String       @id @default(uuid())
  adCampaignId     String
  adAccountId      String
  platform         AdPlatform
  dailyBudgetCents Int
  nativeType       String       @default("")   // "OUTCOME_SALES", "OUTCOME_TRAFFIC", "SEARCH"
  externalIds      Json         @default("{}") // provider-owned shape, opaque to generic code
  texts            Json         @default("[]") // AdDeployedText[]
  interests        Json         @default("[]") // AdDeployedInterest[]
  syncStatus       AdSyncStatus @default(PENDING)
  syncError        String?      // AdSyncErrorReason
  syncedAt         DateTime?
  createdAt        DateTime     @default(now())
  updatedAt        DateTime     @updatedAt
  adCampaign       AdCampaign   @relation(fields: [adCampaignId], references: [id], onDelete: Cascade)
  adAccount        AdAccount    @relation(fields: [adAccountId], references: [id])
  @@unique([adCampaignId, platform])
}
```

  (`Organization.adAccounts`, `User.adAccounts`, `AdCampaign.deployments` back-relations.)
- Produces (`ads.provider.interface.ts`):

```ts
export type AdWantedStatus = 'ACTIVE' | 'PAUSED';
export type AdSyncErrorReason =
  | 'ACCOUNT_EXPIRED' | 'NOT_ENOUGH_TEXT' | 'NO_ASSET' | 'REJECTED' | 'RATE_LIMITED' | 'ERROR';
export interface AdDeployedText { kind: 'HEADLINE' | 'DESCRIPTION'; text: string; max: number; sent: boolean; reason: 'TOO_LONG' | null }
export interface AdDeployedInterest { label: string; ids: string[] }
export interface AdsAuth { accessToken: string; refreshToken: string | null; expiresAt: Date | null; userName: string }
export interface AdsRemoteAccount { externalId: string; name: string; currency: string; country: string | null; fundingOk: boolean | null }
export interface AdsRemotePage { id: string; name: string }
export interface AdsSyncVariant { code: string; copyName: string; copyText: string; asset: { kind: 'IMAGE' | 'VIDEO'; url: string; name: string } }
export interface AdsSyncState { nativeType: string; externalIds: Record<string, unknown>; texts: AdDeployedText[]; interests: AdDeployedInterest[] }
export interface AdsSyncInput {
  account: { externalId: string; accessToken: string; refreshToken: string | null; country: string; pageId: string | null };
  campaign: { name: string; objective: 'SALES' | 'LEAD_GENERATION' | 'AWARENESS'; trackingKey: string; landingUrl: string;
              ageMin: number; ageMax: number; interests: string[]; wanted: AdWantedStatus };
  dailyBudgetCents: number; currency: 'USD' | 'BRL';
  variants: AdsSyncVariant[];            // enabled, non-pending; empty when wanted = PAUSED is enough
  state: AdsSyncState;                   // what an earlier sync stored ({} / [] the first time)
  save(state: AdsSyncState): Promise<void>; // called after every remote object is created
}
export interface AdsProvider {
  platform: AdPlatform;
  available(): boolean;
  authUrl(state: string): string;
  authenticate(code: string): Promise<AdsAuth>;
  accounts(auth: AdsAuth): Promise<{ accounts: AdsRemoteAccount[]; pages: AdsRemotePage[] }>;
  sync(input: AdsSyncInput): Promise<AdsSyncState>;
}
export class AdsAuthExpiredError extends Error {}
export class AdsSyncError extends Error { constructor(public reason: AdSyncErrorReason, message: string) }
```

- Produces (`ads.provider.manager.ts`): `@Injectable() AdsProviderManager` with
  `get(platform: AdPlatform): AdsProvider` and `list(): AdsProvider[]`; constructor takes
  `MetaAdsProvider` and `GoogleAdsProvider` (Tasks 2-3 create them; in this task create both classes
  as `@Injectable()` stubs whose `available()` returns `false` and whose other methods throw
  `new Error('Not built yet')`). Tracking URL helper in the interface file:
  `adTrackingUrl(landingUrl: string, source: 'meta' | 'google', trackingKey: string, code: string): string`
  — adds `utm_source`, `utm_campaign=<trackingKey>`, `utm_content=<code>` keeping existing query
  params (frame #3 format).

- [ ] **Step 1: Write failing tests** (`ads.provider.manager.spec.ts`):
  `get returns the provider of each platform` (META → meta stub, GOOGLE_ADS → google stub);
  `adTrackingUrl adds the three utm params` (`https://gamelo.dev/engine` →
  `https://gamelo.dev/engine?utm_source=meta&utm_campaign=uc_8f3a21&utm_content=v-01`);
  `adTrackingUrl keeps an existing query` (`…/engine?ref=x` keeps `ref=x` first);
  and in `ads.repository.spec.ts`-style fixture use: `seedAccount creates a CONNECTED account`.
- [ ] **Step 2: Run them, expect FAIL.**
- [ ] **Step 3: Schema, `npx -y pnpm@10.6.1 run prisma-generate` + `prisma-db-push`, interface,
  manager, stubs, fixture, vitest glob, env lines.**
- [ ] **Step 4: Run the tests and the whole ads folder, expect PASS.**
- [ ] **Step 5: Commit** `feat: add ad accounts, deployments and the ads provider contract`.

### Task 2: MetaAdsProvider — sign in and list accounts

**Files:** Modify `libraries/nestjs-libraries/src/ads/providers/meta.ads.provider.ts`; Create
`meta.ads.provider.spec.ts`.

**Interfaces:** Consumes Task 1 types. Produces `available/authUrl/authenticate/accounts` for META.

- `available()`: `META_ADS_APP_ID` and `META_ADS_APP_SECRET` set.
- `authUrl(state)`: `https://www.facebook.com/v25.0/dialog/oauth?client_id=…&redirect_uri=${FRONTEND_URL}/ads/connect/meta&state=…&scope=ads_management,ads_read,pages_show_list,business_management`.
- `authenticate(code)`: `GET /v25.0/oauth/access_token` (code → short token), then
  `grant_type=fb_exchange_token` (long-lived; `expiresAt = now + expires_in s`), then `GET /me?fields=name`.
  `refreshToken: null`.
- `accounts(auth)`: `GET /me/adaccounts?fields=account_id,name,currency,account_status,business_country_code,funding_source&limit=100`
  — keep `account_status === 1` only; `externalId = 'act_' + account_id`; `fundingOk = !!funding_source`;
  `country = business_country_code ?? null`. Pages: `GET /me/accounts?fields=id,name&limit=100`.
- Errors: a Graph error with `code === 190` → `AdsAuthExpiredError`; any other non-2xx →
  `AdsSyncError('ERROR', message)`; codes `4, 17, 613, 80004` → `AdsSyncError('RATE_LIMITED', …)`.
  One private `_graph(path, token, init?)` helper does the fetch + error mapping for every call.

- [ ] **Step 1: Failing tests** (stubbed fetch, assert URLs and results): `authUrl has the ads scopes
  and the redirect`; `authenticate exchanges for a long-lived token and reads the name`
  (expiresAt ≈ now + 5184000 s, userName "Lena Park"); `accounts keeps active accounts with currency,
  country and funding` (an account_status 2 row is dropped; one without funding_source →
  `fundingOk: false`); `accounts lists the Pages`; `a 190 error is AdsAuthExpiredError`;
  `a 17 error is RATE_LIMITED`; `available is false without the env`.
- [ ] **Step 2: Run, expect FAIL.** - [ ] **Step 3: Implement.** - [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat: sign in to Meta and list its ad accounts`.

### Task 3: GoogleAdsProvider — sign in and list accounts

**Files:** Modify `google.ads.provider.ts`; Create `google.ads.provider.spec.ts`.

- `available()`: `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN` set.
- `authUrl(state)`: `https://accounts.google.com/o/oauth2/v2/auth` with
  `scope=https://www.googleapis.com/auth/adwords openid profile`, `access_type=offline`,
  `prompt=consent`, `response_type=code`, redirect `${FRONTEND_URL}/ads/connect/google-ads`.
- `authenticate(code)`: `POST https://oauth2.googleapis.com/token` (authorization_code) → access +
  refresh token; `GET https://openidconnect.googleapis.com/v1/userinfo` → `name`. No refresh token
  in the answer → `AdsSyncError('ERROR', 'Google did not give offline access')`.
- Every Ads API call: private `_ads(path, auth, body?)` sends `Authorization: Bearer`,
  `developer-token`; before it, a private `_access(refreshToken)` gets a fresh access token
  (`grant_type=refresh_token`); `invalid_grant` or an API error `authenticationError`
  `OAUTH_TOKEN_REVOKED | OAUTH_TOKEN_INVALID | OAUTH_TOKEN_DISABLED` → `AdsAuthExpiredError`;
  `RESOURCE_EXHAUSTED`/429 → `RATE_LIMITED`; other errors → `ERROR` with the `request-id` header in
  the message.
- `accounts(auth)`: `GET /v26/customers:listAccessibleCustomers`, then per id `POST
  /v26/customers/{id}/googleAds:search` with
  `SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.status, customer.manager FROM customer`
  (skip managers and non-ENABLED) and
  `SELECT billing_setup.status FROM billing_setup` (`fundingOk = true` if any APPROVED, else `null`).
  `country` = `BR` for BRL else `US` (C1-9). `pages: []`.

- [ ] **Step 1: Failing tests:** `authUrl asks for offline adwords access`; `authenticate keeps the
  refresh token and the name`; `no refresh token is an error`; `accounts skips managers and disabled
  accounts`; `billing APPROVED is fundingOk true, none is null`; `invalid_grant is AdsAuthExpiredError`;
  `every Ads call carries the developer token`.
- [ ] **Step 2-4: FAIL → implement → PASS.**
- [ ] **Step 5: Commit** `feat: sign in to Google Ads and list its accounts`.

### Task 4: Connect, list and disconnect accounts (backend)

**Files:** Create `ads.accounts.repository.ts`, `ads.accounts.service.ts`,
`ads.accounts.service.spec.ts`, `dtos/ads/ad.account.dto.ts`,
`apps/backend/src/api/routes/ads.accounts.controller.ts`; modify `api.module.ts`,
`database.module.ts`.

**Interfaces:**
- Consumes: `AdsProviderManager`, `EncryptionService`, `ioRedis`, `AdsRepository.adminOrgs(userId)`
  (`ads.repository.ts:279`, the orgs where the user is ADMIN or SUPERADMIN).
- Produces (routes, all `ads.accounts.controller.ts`, prefix `/ads/accounts`; static routes before
  `/:id`):
  - `GET /ads/accounts` → `AdAccountView[]` across the user's admin orgs, newest first.
  - `GET /ads/accounts/platforms` → `{ platform, available }[]`.
  - `POST /ads/accounts/:platform/auth` body `{ reconnectId?: string }` → `{ url }`
    (`:platform` = `meta` | `google-ads`, mapped to `AdPlatform`; unknown → 404).
  - `POST /ads/accounts/:platform/callback` body `AdAccountCallbackDto { code, state }` →
    `AdAccountChoices { userName, reconnectId, accounts: AdAccountChoice[], pages: AdsRemotePage[],
    organizations: { id, name, currency }[] }`.
  - `POST /ads/accounts` body `AdAccountConnectDto { state, externalId, organizationId, pageId? }` →
    `AdAccountView`.
  - `DELETE /ads/accounts/:id` → `AdAccountView[]` (Disconnect, Task 8 wires the turn-off).
- `AdAccountView = { id, platform, externalId (masked: first 8 + " … " + last 4), name,
  organization: { id, name }, currency, country, pageName, connectedBy: { id, name }, connectedAt,
  status, expiredAt, campaigns: { running: number; paused: number } }` — never tokens.
- `AdAccountChoice = AdsRemoteAccount & { selectable: boolean; reason: 'NO_PAYMENT' | 'CURRENCY'
  | 'NO_COUNTRY' | null }` (currency compared per org on the client when the org select changes; the
  server returns the account currency and re-checks on connect).
- Service methods: `authUrl(userId, platform, reconnectId?)`, `callback(userId, platform, code, state)`,
  `connect(userId, body)`, `list(userId)`, `platforms()`, `disconnect(userId, id)`,
  `markExpired(accountId)`, `forSync(accountId): Promise<{ externalId, accessToken, refreshToken,
  country, pageId }>` (decrypted; used only by `AdsSyncService`).
- Rules on `connect`: state belongs to the user (else 404); org is one the user admins (else 404);
  the account is in a fresh `accounts()` answer; `fundingOk !== false`; currency equals the org's
  `adsCurrency`; Meta-like providers (`pages.length > 0` in the callback) need `pageId` from that
  list; another CONNECTED or EXPIRED account for that org + platform → 409 unless it is the
  `reconnectId` with the same `externalId` (then tokens, status CONNECTED, `expiredAt null` are
  updated in place). Redis keys deleted after a connect.

- [ ] **Step 1: Failing tests** (real DB fixture, provider stub via `AdsProviderManager` stub,
  `ioRedis` from the repo — use a unique state per test):
  `the auth url stores the state for 15 minutes`; `callback answers the accounts and the orgs and
  keeps the tokens encrypted` (Redis value starts `enc:v1:` when encryption is on, or is not the raw
  token string either way — assert the raw token never appears in the HTTP answer);
  `connect saves the account and never returns a token` (`JSON.stringify(view)` contains neither
  token); `connect refuses an account without payment, in another currency, or a second account of
  that platform` (409/400 per case); `reconnect updates the same account and clears expired`;
  `a non-admin gets 404 on every route`; `list masks the external id and counts running/paused`.
- [ ] **Step 2-4: FAIL → implement → PASS.**
- [ ] **Step 5: Commit** `feat: connect ad accounts to an organization`.

### Task 5: Connections screens and the connect flow (frontend)

**Files:** Create `app/(app)/(site)/ads/connections/page.tsx`, `ads/connect/[platform]/page.tsx`,
`components/ads/connections/connections.tsx`, `mobile.connections.tsx`, `choose.account.tsx`,
`connect.callback.tsx` (+ `connections.spec.tsx`, `choose.account.spec.tsx`); modify `ads.hooks.ts`,
`list/ads.rail.tsx`, `list/ads.list.tsx`, `list/mobile.ads.list.tsx`, translations.

**Interfaces:** Consumes Task 4 routes. Produces hooks `useAdAccounts()`, `useAdPlatforms()` and
actions `adAccountActions(fetch)` with `auth(platform, reconnectId?)`, `callback(platform, body)`,
`connect(body)`, `disconnect(id)`.

- `/ads/connections` renders #12's **Ad accounts** section only (C1-14): header "Ad accounts", sub,
  primary "Connect an account" (menu: Meta / Google Ads, each disabled with "Not set up on this
  server" when `available` is false), the amber banner per EXPIRED account ("<Platform> of <Org>
  needs to be reconnected" / "Access expired on <date>. …" / "Reconnect"), the table columns of #12
  and the footer sentence about disconnecting. Disconnect uses the app's `deleteDialog` confirm.
  Mobile (#32): rows `name / Platform · Org · campaigns / status`, the "+" opens the same menu.
- Connect: `auth()` → `window.location.href = url`. `/ads/connect/[platform]` (`connect.callback.tsx`)
  reads `code`/`state`, calls `callback`, then shows #11 (`choose.account.tsx`): "Choose a Meta ad
  account" (Google: "Choose a Google Ads account"), the "You signed in to … as <userName>" text, the
  "Connect it to" org select, the radio list (name, masked id, currency, payment note; disabled rows
  with their reason: "no payment method, so it cannot run ads", "Uses BRL, this organization uses
  USD", "no business country set in Meta"), the Page select when `pages.length > 1` (auto-picked when
  1), "Ads run in <country name via Intl.DisplayNames>", the two permission lines, Cancel and
  "Connect <account name>". Success → `/ads/connections`; an error from the callback (denied, state
  expired) shows a short message with a "Back to Connections" link.
- Rail footer (`ads.rail.tsx`): an underlined "Ad accounts" button next to "Spending limits"
  (`onConnections` prop → `/ads/connections`); mobile list header menu gets "Connections".

- [ ] **Step 1: Failing tests:** `lists the accounts with masked id, org, connected by and campaigns`;
  `an expired account shows the banner and Reconnect`; `Disconnect asks before calling the API`;
  `Connect is disabled when the platform is not set up`; `choose: disabled rows show their reason and
  cannot be picked`; `choose: the button names the chosen account and sends org, account and page`;
  `choose: changing the org to one in another currency disables that account`.
- [ ] **Step 2-4: FAIL → implement → PASS.**
- [ ] **Step 5: Commit** `feat: show the ad accounts and connect one`.

### Task 6: MetaAdsProvider — sync

**Files:** Modify `meta.ads.provider.ts`, its spec.

`sync(input)` in this order, skipping every step whose id is already in `input.state.externalIds`
and calling `input.save(state)` after each created object:
1. `nativeType` from C1-5: read the account's pixels (`GET /{act}/adspixels?fields=id&limit=1`) once
   for SALES/LEAD_GENERATION.
2. Interests (C1-10): `GET /search?type=adinterest&q=<label>&limit=1` per label → `state.interests`.
3. Campaign: `POST /{act}/campaigns` `{ name, objective: nativeType, status: 'PAUSED',
   special_ad_categories: [] }` → `externalIds.campaignId`.
4. Ad set: `POST /{act}/adsets` `{ name: "Ages <min> to <max>", campaign_id, daily_budget:
   dailyBudgetCents, billing_event: 'IMPRESSIONS', optimization_goal (REACH | LANDING_PAGE_VIEWS |
   OFFSITE_CONVERSIONS), bid_strategy: 'LOWEST_COST_WITHOUT_CAP', promoted_object (with pixel),
   targeting: { age_min, age_max, geo_locations: { countries: [country] }, flexible_spec:
   [{ interests: [{ id }] }] (only when ids) }, status: 'PAUSED' }` → `externalIds.adSetId`.
5. Per variant not yet in `externalIds.ads[code]`: media → `POST /{act}/adimages` (`url`) →
   `image_hash`, or `POST /{act}/advideos` (`file_url`) → `video_id` (cached per asset url in
   `externalIds.media`); creative `POST /{act}/adcreatives` with `object_story_spec { page_id,
   link_data { message: copyText, link: adTrackingUrl(…,'meta',…), image_hash } }` (video:
   `video_data { video_id, message, call_to_action { type: 'LEARN_MORE', value: { link } } }`);
   ad `POST /{act}/ads` `{ name: code, adset_id, creative: { creative_id }, status: 'PAUSED' }` →
   `externalIds.ads[code]`.
6. Budget: `POST /{adSetId}` `{ daily_budget }` when it differs from `externalIds.budgetCents`.
7. Status: campaign, ad set and every ad `POST /{id}` `{ status: wanted }` (only those that differ
   from `externalIds.status`).
Returns the final state; `texts` stays `[]` for Meta.

- [ ] **Step 1: Failing tests** (fetch stub keyed by URL+method, recording calls):
  `creates campaign, ad set, one creative and one ad per variant, all PAUSED, then activates`;
  `retries reuse the ids already created` (state with campaignId + adSetId → no POST /campaigns or
  /adsets); `uses OUTCOME_TRAFFIC when the account has no pixel` and `OUTCOME_SALES with the pixel`;
  `a new variant adds only its ad`; `a budget change updates only the ad set budget`;
  `wanted PAUSED pauses without creating ads when they exist`; `tracking link has utm_source=meta and
  the variant code`; `an unmatched interest is left out and listed`; `a 190 during sync is
  AdsAuthExpiredError`.
- [ ] **Step 2-4: FAIL → implement → PASS.**
- [ ] **Step 5: Commit** `feat: run a campaign on Meta`.

### Task 7: Google Ads texts and sync

**Files:** Modify `google.ads.provider.ts`, its spec, `openai.service.ts`.

- `OpenaiService.shortAdTexts(copies: { name: string; text: string }[], limits: { headlines: number;
  headlineMax: number; descriptions: number; descriptionMax: number }): Promise<{ headlines: string[];
  descriptions: string[] }>` — same model string and call shape as `draftAdLine`
  (`zodResponseFormat`, `{ timeout: 60000, maxRetries: 0 }`); copies wrapped as data. The provider
  calls it with `{ headlines: 5, headlineMax: 30, descriptions: 4, descriptionMax: 90 }` only when
  `state.texts` is empty, then stores every text with `sent = length <= max`, `reason = 'TOO_LONG'`
  otherwise (C1-7). Sent headlines < 3 or sent descriptions < 2 → `AdsSyncError('NOT_ENOUGH_TEXT')`.
- `sync(input)`: `nativeType = 'SEARCH'`. First time: one `POST /v26/customers/{id}/googleAds:mutate`
  with temporary ids (`-1` budget, `-2` campaign, `-3` ad group): `campaignBudgetOperation`
  (`amountMicros = dailyBudgetCents * 10000`, `deliveryMethod: STANDARD`, `explicitlyShared: false`),
  `campaignOperation` (`advertisingChannelType: SEARCH`, `status: PAUSED`, `targetSpend: {}`,
  `networkSettings { targetGoogleSearch: true, targetSearchNetwork: true }`,
  `containsEuPoliticalAdvertising: DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING`),
  `campaignCriterionOperation` location (`geoTargetConstants/2840` US, `2076` BR — a two-entry map in
  the provider), `adGroupOperation` (`status: ENABLED`, `type: SEARCH_STANDARD`), age criteria
  excluded outside `ageMin..ageMax` (Google's 6 buckets), `adGroupAdOperation` with one
  `responsiveSearchAd` (sent headlines/descriptions, `finalUrls: [adTrackingUrl(…,'google',…,
  first variant code)]`). Resource names from the answer → `externalIds`. Later syncs: budget
  `campaignBudgetOperation.update` with `updateMask: amount_micros` when it differs; status
  `campaignOperation.update` `status: ENABLED | PAUSED` when it differs. Assets: none sent (C1-6);
  `state` records nothing for them, the Platforms tab explains it.

- [ ] **Step 1: Failing tests:** `writes the texts once and keeps over-limit ones as left out`
  (a 34-character headline → `sent: false, reason: 'TOO_LONG'`); `fewer than 3 sendable headlines is
  NOT_ENOUGH_TEXT`; `creates budget, campaign, location, ad group, ages and the ad in one mutate,
  PAUSED`; `budget micros are cents × 10000`; `retries reuse the ids already created`; `a budget
  change updates only the budget`; `wanted ACTIVE enables the campaign`; `the final url carries
  utm_source=google`; `OAUTH_TOKEN_REVOKED is AdsAuthExpiredError`.
- [ ] **Step 2-4: FAIL → implement → PASS.**
- [ ] **Step 5: Commit** `feat: run a campaign on Google Ads search`.

### Task 8: Start, the sync workflow and the lifecycle

**Files:** Create `ads.sync.service.ts`, `ads.sync.service.spec.ts`,
`apps/orchestrator/src/workflows/ads.sync.workflow.ts`; modify `activities/ads.activity.ts` (new
methods only), `workflows/index.ts`, `ads.service.ts`, `ads.repository.ts`,
`ads.accounts.service.ts` (disconnect), `ads.controller.ts`, `database.module.ts`.

**Interfaces:**
- `POST /ads/:id/start` → `AdCampaignView`.
- `AdsSyncService`: `start(userId, id)`, `request(campaignId)` (starts the workflow; used by every
  status/budget/variant change below), `syncPlatform(campaignId, platform): Promise<'synced' |
  'failed' | 'expired' | 'skipped'>` (activity), `finish(campaignId)` (activity),
  `pauseAccount(accountId): Promise<boolean>` (Disconnect).
- Workflow `adSyncWorkflow({ campaignId, platforms }: { campaignId: string; platforms: AdPlatform[] })`,
  workflowId `ad_sync_${campaignId}`, `TERMINATE_EXISTING`, search attribute organizationId;
  activities `adSyncPlatform(campaignId, platform)` (`startToCloseTimeout: '5 minutes'`, retry
  `maximumAttempts: 3`, `initialInterval: '10 seconds'`, `backoffCoefficient: 2`) for each platform
  in order, then `adSyncFinish(campaignId)` (`'1 minute'`, 5 attempts).
- `start`: campaign APPROVED (else 409); `checks()` blocking failures → 409 with checks; limit fits
  this month (`_decide` logic) → else 409 `OVER_LIMIT`; platforms with a CONNECTED account = the
  campaign's `platforms` ∩ connected; empty → 409 `NO_ACCOUNT`; upsert one `AdDeployment` per such
  platform (budget share C1-8, `syncStatus PENDING`); `request()`. Status stays APPROVED.
- `syncPlatform`: loads campaign + deployment + `forSync(account)`; `wanted` = ACTIVE when campaign
  status is APPROVED or ACTIVE, else PAUSED; variants = enabled non-pending copy × asset rows with a
  code; asset url from the Media row `path`; calls `provider.sync` with `save` writing the state;
  success → `SYNCED`, `syncError null`, `syncedAt`; `AdsAuthExpiredError` → account `markExpired`,
  deployment `FAILED` `ACCOUNT_EXPIRED`, returns `'expired'` (no throw); `AdsSyncError` → `FAILED`
  with its reason, rethrows only `RATE_LIMITED`/`ERROR` so Temporal retries; after the last attempt
  the deployment stays FAILED.
- `finish`: APPROVED with ≥ 1 SYNCED deployment → ACTIVE (`transition` guarded on APPROVED).
- Lifecycle changes in `ads.service.ts` (C1-11): `RUNNING` = `[APPROVED, ACTIVE, PAUSED]`;
  committed budget and running count include ACTIVE; pause from APPROVED|ACTIVE; resume → ACTIVE if
  the campaign has deployments else APPROVED; end from APPROVED|ACTIVE|PAUSED; after pause, resume,
  end, `approveChanges` and a copy/asset toggle-on, call `AdsSyncService.request(id)` when the
  campaign has deployments. The `platform_connected` check becomes real: ok when the org has a
  CONNECTED account for that platform (still non-blocking for send/approve).
- Disconnect: `pauseAccount(accountId)` syncs every deployment on that account with wanted PAUSED
  inline; any failure → 409 "Could not turn off <campaign> on <platform>: <reason>. Try again." and the
  account stays; then each campaign whose only SYNCED deployment was there → PAUSED; account
  soft-deleted with both tokens set to `''`.

- [ ] **Step 1: Failing tests** (real DB, provider stubs, Temporal stub as in
  `ads.draft.flow.spec.ts`): `start deploys to connected platforms only and stays APPROVED`;
  `start without any connected account is 409 NO_ACCOUNT`; `start over the limit is 409 and sends
  nothing`; `finish turns ACTIVE once a platform is SYNCED`; `finish keeps APPROVED when every
  platform failed`; `an expired account stops its platform only` (other platform SYNCED, account
  EXPIRED, no throw); `pause and end request a sync with wanted PAUSED`; `resume of a deployed
  campaign is ACTIVE`; `the budget split gives the remainder to Meta` (4001 → 2001 + 2000);
  `disconnect pauses first and refuses when pausing fails`; `disconnect pauses a campaign that ran
  only there`; `ACTIVE counts in the running count and committed budget`.
- [ ] **Step 2-4: FAIL → implement → PASS** (also the existing ads specs).
- [ ] **Step 5: Commit** `feat: start a campaign on its platforms and keep them in sync`.

### Task 9: Start button, Platforms tab and sync states (frontend)

**Files:** Create `components/ads/detail/platforms.tab.tsx`, `platforms.tab.spec.tsx`; modify
`ads.detail.tsx`, `mobile.ads.detail.tsx`, `ads.hooks.ts`, `ads.status.tsx`, `form/form.aside.tsx`,
`ads.service.ts` (view only), translations.

**Interfaces:** The campaign view gains `deployments: AdDeploymentView[]` =
`{ platform, account: { id, name, status }, dailyBudgetCents, nativeType, texts, interests,
syncStatus, syncError, syncedAt }` and `connectedPlatforms: AdPlatform[]` (org's CONNECTED accounts).

- Detail header: APPROVED shows primary **Start** (calls `/ads/:id/start`; 409 shows the failing
  checks with the existing checks list, `NO_ACCOUNT` → "Connect an ad account first" + link to
  `/ads/connections`). The "Nothing runs until…" reason stays until a platform is SYNCED; while any
  deployment is PENDING the header shows "Starting on <platforms>…" and the hook polls every 3 s
  (same `refreshInterval` pattern as DRAFTING).
- Tabs: Variants | **Platforms** (Telemetry comes in C2). Platforms tab = frame #3 / #29: one card per
  deployment — "<Platform>", "$X of the $Y daily budget", sync badge ("In sync" when SYNCED and no
  text left out; "N left out" amber; "Starting…" when PENDING; red "Failed: <reason text>" per
  `AdSyncErrorReason`, "Access expired" with a Reconnect link), objective line
  "<Objective> → <nativeType label>" (labels: `OUTCOME_SALES` "Sales (OUTCOME_SALES)",
  `OUTCOME_TRAFFIC` "Traffic (OUTCOME_TRAFFIC)", `SEARCH` "Search", etc., from the view's
  `nativeType` string), ad set line (Meta-like: "Ages X to Y", budget, "N Meta interests" / left-out
  labels), ads line with variant chips, text lists with counters and the red "N characters too long.
  Not sent to Google." row for `sent: false`, and the "Google Search runs text only" note when assets
  exist. Platforms the campaign selected but has no account for: a dashed card "<Platform> is not
  connected for <org>" with a link to Connections. Tracking links card as in #3 (first variant code,
  "Shown for variant v-01. The last part changes for each of the N variants."). The texts on the
  cards come from data (`nativeType`, `texts`); the frontend does not branch on the platform except
  for its name and icon (existing `PlatformIcons`).
- `form.aside.tsx` `platform_connected` uses the view's `connectedPlatforms`.
- Status labels: ACTIVE "Active"; list tab "Active" counts ACTIVE (rail tabs in `ads.rail.tsx`).

- [ ] **Step 1: Failing tests:** `Start shows on APPROVED and calls start`; `a NO_ACCOUNT answer
  links to Connections`; `the platforms tab shows budget share, objective and variants`; `a left-out
  text shows the red row and the count badge`; `a failed platform shows its reason and an expired one
  a Reconnect link`; `a selected platform without an account shows the dashed card`; `tracking links
  use the first variant code`; `polls while a deployment is PENDING`.
- [ ] **Step 2-4: FAIL → implement → PASS.**
- [ ] **Step 5: Commit** `feat: start a campaign and show how it runs on each platform`.
