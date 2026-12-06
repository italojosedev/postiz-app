# Ads (paid media) — Group B Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Draft with the AI agent": from a brief and the Brand Hub, a background agent writes the 10
lines of an ad campaign one by one, the page shows them arriving, the person can stop, retry, edit
any line (it becomes theirs) and restore what the agent wrote; plus the Brand Hub audience and the
product landing page the agent reads.

**Architecture:** `POST /ads/draft` creates an `AdCampaign` in `DRAFTING` and starts the new Temporal
workflow `adDraftWorkflow` (new file). Its activities (`AdsActivity`, new file) are thin wrappers over
a new library service `AdsDraftService`, which writes one line per activity call through
`AdsRepository`, guarded by `status = DRAFTING` so a late write after Stop is dropped. LLM calls go
through one new `OpenaiService` method with zod schemas. The frontend polls `GET /ads/:id` with SWR
`refreshInterval` while DRAFTING and renders frames #7, #14, #25 and #20 from the campaign view.

**Tech Stack:** NestJS, Prisma (`db push`), Temporal (`nestjs-temporal-core`, `@temporalio/workflow`),
OpenAI SDK `chat.completions.parse` + `zodResponseFormat`, Vite React, Tailwind 3, SWR + `useFetch`,
vitest (+ jsdom, @testing-library/react).

**Spec:** `docs/superpowers/specs/2026-12-04-ads-design.md` §6 (Brand Hub additions) and §8 (read
both first). Group A's code is on `dev` (`541e6cfe`); its plan
`docs/superpowers/plans/2026-12-04-ads-group-a.md` holds the conventions this plan keeps.

## Global Constraints

- Everything in Group A's Global Constraints still binds (CLAUDE.md layers, no raw SQL, one SWR call
  per hook, no `--color-custom*`, no new npm packages, `t('ads_<key>', 'English')` keys in
  `libraries/react-shared-libraries/src/translation/locales/en/translation.json`, admin-only access
  with 404 otherwise, never raw rows, users only as `{ id, name }`, money in minor units of the org's
  `adsCurrency`, tests via `npx -y pnpm@10.6.1 exec vitest run --config vitest.config.ts <path>`,
  lint gate = `tsc --noEmit -p <project>` + prettier, since ESLint crashes (Ruling T6-a)).
- Visual source: Doop canvas `qgnn0tOIMN`, page `1NcZxoESI9`; frames #5 `PKHoDJzE1W` ("Rewrite with
  AI" / "Write another" on copies), #7 `a3iA7-dBPn` (draft done), #14 `T5C32dOODO` (agent writing),
  #20 `J1Jd9yin1M` (mobile), #25 `72ONs0WE7I` (agent stopped). Read with the Doop MCP (`get_frame`
  with `expand_components: true`, `get_frame_screenshot`, agent_name `"Claude"`), read-only.
- Orchestrator: no existing workflow file or activity signature changes. `adDraftWorkflow` and
  `AdsActivity` are new; once on `origin/main` their parameters are frozen.
- The 10 lines, in this order (`AD_DRAFT_LINES`): `name, objective, dailyBudget, landingUrl, audience,
  platforms, copyShort, copyLong, copyAggressive, assets`. Line numbers shown to people are 1-based.
- Copy names written by the agent: `Short`, `Long`, `Aggressive`. Max lengths: Short 90
  (`GOOGLE_DESCRIPTION_MAX`), Long 600, Aggressive 300. Name max 60.
- Failure reasons (`AdDraftFailureReason`): `NO_AUDIENCE NO_LANDING NO_MEDIA LIMIT_FULL TIMEOUT ERROR`.
- LLM: `OpenaiService` (`libraries/nestjs-libraries/src/openai/openai.service.ts`), same model string
  and call shape as `pickClips` (`openai.chat.completions.parse` + `zodResponseFormat`), options
  `{ timeout: 60000, maxRetries: 0 }`. The brand text comes from
  `BrandContextService.buildForAgent(orgId)` wrapped as data (same preamble idea as
  `LoadToolsService.brandBlock`); the brief is wrapped in `<brief>…</brief>` and also declared data.
- The new Brand Hub fields (`audienceAgeMin`, `audienceAgeMax`, `audienceInterests`,
  `Product.landingUrl`) are **not** added to `loadSnapshot`, the brand context export, the public API
  or MCP tools (spec §6).
- Commit after each task, `feat:` message ending in
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Stop pressed while a line's LLM call is in flight: the late result is not written, the status
   stays DRAFT and no failure appears (Task 3 test `drops a line that arrives after Stop`).
2. "Draft again" after the person edited Copy · Short and the landing page: those two lines, their
   text and "Edited by" stay; every AI line is rewritten (Task 3 test `keeps human lines`).
3. A brief with no amount, or with an amount above what the spending limit leaves: the budget is
   lowered to fit, never above; if not even the minimum fits the line fails `LIMIT_FULL` (Task 3 tests).
4. Temporal not reachable when Draft is pressed: the campaign is DRAFT with failure `ERROR` at line 1
   and the page shows #25 instead of spinning forever (Task 4 test `fails line 1 when Temporal is down`).
5. Leaving the page mid-draft: the campaign is in the Draft tab and its count with the "Drafting" pill;
   opening it polls again; polling stops once it is DRAFT (Task 4 counts test, Task 6 hook test).

## Rulings in this plan (spec gaps decided here, open to correction)

- **B-1** `draftLines` is an object `{ startedAt, sources, lines[] }`, not the bare array of spec §8,
  so the "The agent read" chips survive a reload. No production rows exist (Ads is not on main).
- **B-2** Deterministic lines (platforms, assets, landing page from the brief or product, budget
  defaults) store a `note` code instead of English rationale; the frontend translates it. LLM lines
  store the agent's `rationale` text.
- **B-3** Platforms: with no ad accounts before C, the agent picks both `META` and `GOOGLE_ADS`
  (note `PLATFORMS_ALL`).
- **B-4** The product is picked once at the start (`adDraftStart`) and used by the landing page and
  assets lines. Product files are not `Media` rows (`BrandFile` has no `mediaId`): the assets line
  takes `Media` rows whose `path` equals a product file's `publicUrl` first, then the newest Media; 2
  files at most.
- **B-5** No amount in the brief → the minimum for both platforms (2 × `MIN_DAILY_PER_PLATFORM_CENTS`,
  note `BUDGET_MINIMUM`). Over the limit → lowered to `maxDailyCents` floored to a whole unit (note
  `BUDGET_LOWERED`); below the minimum → `LIMIT_FULL`.
- **B-6** Audience: ages clamped inside the Brand Hub range; up to 6 interests of ≤ 40 characters; if
  none of them is in the Brand Hub list, the Brand Hub list is used.
- **B-7** Copy writing is `POST /ads/copies/write` (body carries `organizationId` and the form's
  context) instead of `/ads/:id/copies/write`, so it works on an unsaved form. A copy is saved as AI
  only while `text === originalAiText`; otherwise HUMAN. Cost if wrong: someone can paste agent text
  and keep the AI mark (it is a label, not a permission).
- **B-8** Provenance is decided on the server in `update()`: a line whose value differs from what is
  stored becomes HUMAN with `editedById`; a line set back to `originalAi` becomes AI again (Restore).
  The editor is added to `editedByIds` once.
- **B-9** "Click a line to change it" switches to "Write it yourself" and focuses that field
  (`id="ads-field-<key>"`); the AI view reads the form's local values, so unsaved edits already show
  "Edited by you", and Restore is a local change saved by "Save draft".
- **B-10** The segment shows on `/ads/new` and on campaigns with `createdByAi`; a manual campaign
  never gets AI mode (Draft again would overwrite human lines that have no provenance).
- **B-11** The Brand Hub audience is a new tab `audience` (`/brand?tab=audience`) next to Positioning,
  since Brand Voice and Positioning are separate tabs in code. "Open the Brand Hub" links there.
- **B-12** The Draft tab and its count include DRAFTING; the list ranks DRAFTING with DRAFT.

---

### Task 1: Brand Hub audience and product landing page (backend)

**Files:**
- Modify: `libraries/nestjs-libraries/src/database/prisma/schema.prisma` (`BrandDna`: `audienceAgeMin Int?`,
  `audienceAgeMax Int?`, `audienceInterests String[] @default([])`; `Product`: `landingUrl String?`)
- Create: `libraries/nestjs-libraries/src/dtos/brand-hub/brand.audience.dto.ts`
- Modify: `libraries/nestjs-libraries/src/dtos/brand-hub/product.dto.ts`
- Modify: `brand-hub.repository.ts`, `brand-hub.service.ts` (same folder `database/prisma/brand-hub/`)
- Modify: `apps/backend/src/api/routes/brand-hub.controller.ts`
- Test: `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.audience.spec.ts`

**Interfaces:**
- Produces: `PUT /brand-hub/audience` with `BrandAudienceDto { ageMin: number|null; ageMax: number|null;
  interests: string[] }`; `GET /brand-hub` gains `audience: { ageMin, ageMax, interests }`;
  products (`GET /brand-hub/products`, `toProduct`) gain `landingUrl: string|null`;
  `ProductDto.landingUrl?: string|null`.

- [ ] **Step 1: Grep consumers** of `getBrandDna`, `productSelect`, `toProduct`, `ProductDto` (frontend,
  public API, MCP/chat tools, orchestrator). Confirm the new fields reach only `GET /brand-hub` and
  `GET /brand-hub/products`; note any other consumer in the report.
- [ ] **Step 2: Write the failing tests** in `brand.audience.spec.ts` (pattern: `brand.products.spec.ts`):
  `saves and returns the audience` (`{ageMin:18, ageMax:24, interests:['Students','Game development']}`
  → `GET` returns it), `rejects ageMin > ageMax` (400), `rejects 21 interests and an interest of 41
  chars`, `trims and dedupes interests case-insensitively`, `refuses a non-editor` (same rule as
  `saveBrandVoice`), `saves a product landingUrl and clears it with null`, `rejects an http:// landingUrl`,
  `keeps landingUrl when an update omits it`, `does not put audience or landingUrl in the export`
  (`BrandContextService.build` output contains neither `Students` nor the URL).
- [ ] **Step 3: Run them** — FAIL (unknown route / column).
- [ ] **Step 4: Implement.** Ages: same bounds as the `AdAudienceDto` ages in
  `libraries/nestjs-libraries/src/dtos/ads/ad.campaign.dto.ts`; both null or both set. Interests: max
  20, each 1–40 chars after trim. `landingUrl`: `@IsUrl({ protocols: ['https'], require_protocol: true })`,
  max 2048, `''` → null. Service `saveAudience(orgId, userId, body)` follows `saveBrandVoice` (assert
  edit, `withOrgWriteLock`, repo write with `select: { id: true }`, return `getBrandDna`).
- [ ] **Step 5:** `npx -y pnpm@10.6.1 run prisma-generate`, `prisma-db-push`, run the spec plus the
  whole `brand-hub` folder — PASS.
- [ ] **Step 6: Commit** `feat: add the brand audience and the product landing page`.

### Task 2: Brand Hub audience tab and product landing page (frontend)

**Files:**
- Create: `apps/frontend/src/components/brand-hub/brand.audience.tsx`
- Modify: `brand-hub.component.tsx` (tab `audience`, label `t('brand_audience_tab','Audience')`, after
  `positioning`), `brand-hub.hooks.ts` (types), `brand.products.tsx` (`AddProductModal`, `ProductEditor`)
- Test: `apps/frontend/src/components/brand-hub/brand.audience.spec.tsx`

**Interfaces:**
- Consumes: Task 1 endpoints. Produces: the route `/brand?tab=audience` (Task 6 links to it).

- [ ] **Step 1: Write the failing tests:** `shows the saved ages and interests`, `adds an interest with
  Enter and removes it with its ×`, `saves through PUT /brand-hub/audience`, `blocks save when only one
  age is filled`, `is read-only without edit permission`, `reports dirty state to the tab guard`
  (`onDirtyChange(true)` after a change); in `brand.products.spec.tsx`: `sends landingUrl on save`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** with the look of `BrandDocumentEditor` (same card, header, save button,
  permissions via `useBrandPermissions`, `onDirtyChange` contract). Interests are chips like the Ads
  audience chips. Product form gets a "Landing page" input under the description.
- [ ] **Step 4: Run** the brand-hub frontend specs — PASS. tsc + prettier clean.
- [ ] **Step 5: Commit** `feat: edit the brand audience and the product landing page`.

### Task 3: Draft service — writes one line at a time

**Files:**
- Create: `libraries/nestjs-libraries/src/database/prisma/ads/ads.draft.service.ts`
- Modify: `ads.repository.ts`, `ads.service.ts` (export the limit lookup used by `_decide` as
  `limitView(orgId): Promise<AdLimitView>` if it is not public yet), `database.module.ts` (provide and
  export `AdsDraftService` like `AdsService`)
- Modify: `libraries/nestjs-libraries/src/openai/openai.service.ts`
- Test: `libraries/nestjs-libraries/src/database/prisma/ads/ads.draft.spec.ts` (OpenaiService mocked)

**Interfaces:**
- Produces (exported from `ads.draft.service.ts`):
  ```ts
  export type AdDraftLineKey = 'name'|'objective'|'dailyBudget'|'landingUrl'|'audience'|'platforms'
    |'copyShort'|'copyLong'|'copyAggressive'|'assets';
  export const AD_DRAFT_LINES: AdDraftLineKey[]; // the order in Global Constraints
  export type AdDraftFailureReason = 'NO_AUDIENCE'|'NO_LANDING'|'NO_MEDIA'|'LIMIT_FULL'|'TIMEOUT'|'ERROR';
  export type AdDraftNote = 'BRIEF_URL'|'PRODUCT_URL'|'PLATFORMS_ALL'|'ASSETS_PRODUCT'|'ASSETS_NEWEST'
    |'BUDGET_MINIMUM'|'BUDGET_LOWERED';
  export interface AdDraftLine { key: AdDraftLineKey; author: 'AI'|'HUMAN'; value: unknown;
    originalAi: unknown; rationale: string; note: AdDraftNote|null; editedById: string|null; copyId?: string }
  export interface AdDraftSources { brandVoice: boolean; positioning: boolean;
    productId: string|null; productName: string|null; mediaCount: number|null }
  export interface AdDraftState { startedAt: string; sources: AdDraftSources; lines: AdDraftLine[] }
  export interface AdDraftFailure { line: number; key: AdDraftLineKey; reason: AdDraftFailureReason }
  export type AdDraftStep = 'written'|'skipped'|'stopped'|'failed';
  class AdsDraftService {
    start(campaignId: string): Promise<'started'|'stopped'>;          // sources, product pick
    writeLine(campaignId: string, key: AdDraftLineKey): Promise<AdDraftStep>;
    finish(campaignId: string): Promise<void>;                         // DRAFTING → DRAFT
    fail(campaignId: string, key: AdDraftLineKey, reason: AdDraftFailureReason): Promise<void>;
  }
  ```
  Line values: `name` string, `objective` AdObjective, `dailyBudget` cents, `landingUrl` string,
  `audience` AdAudience, `platforms` AdPlatform[], copy lines the copy text (row id in `copyId`),
  `assets` mediaId[].
- `OpenaiService.draftAdLine<K extends AdLlmKind>(kind: K, context: string, instruction: string)`
  with `AdLlmKind = 'product'|'name'|'objective'|'budget'|'landing'|'audience'|'copy'` and one zod
  schema per kind (`product {productId|null}`, `name {value ≤60, rationale}`, `objective {value enum,
  rationale}`, `budget {amount number|null (major units), rationale}`, `audience {ageMin, ageMax,
  interests string[], rationale}`, `copy {text, rationale}`; `landing` is not an LLM kind if the brief
  has an `https://` URL).
- Repository: `writeDraftLine(id, line: AdDraftLine, columns): Promise<boolean>` (one transaction:
  re-read, `updateMany` where `status: DRAFTING` and the read `updatedAt`, plus copy/asset rows for
  copy and assets lines; false = not DRAFTING any more), `draftSources(orgId)` (BrandDna audience
  and md presence, active products `{id, name, valuePropositionMd, landingUrl, files.publicUrl}`),
  `mediaByPaths(orgId, paths)`.

- [ ] **Step 1: Write the failing tests** (fixture from `test/ads.fixture.ts`, a DRAFTING campaign
  with a brief; `OpenaiService.draftAdLine` stubbed per kind):
  `writes the 10 lines in order and finishes as DRAFT`; `marks every line and copy AI with
  originalAi equal to value`; `takes the landing page from an https URL in the brief without the LLM`
  (note `BRIEF_URL`); `takes the product landingUrl` (note `PRODUCT_URL`); `fails NO_LANDING at line 4
  without URL or product URL`; `fails NO_AUDIENCE at line 5 when the Brand Hub has no audience`;
  `clamps audience ages to the Brand Hub range`; `falls back to the Brand Hub interests`;
  `uses the minimum when the brief has no amount` (2 × 500 = 1000, `BUDGET_MINIMUM`);
  `lowers the budget to fit the limit` (limit with `maxDailyCents` 1750 → 1700, `BUDGET_LOWERED`);
  `fails LIMIT_FULL when the minimum does not fit`; `picks product media first, then the newest, 2 at
  most`; `fails NO_MEDIA with an empty Media`; `drops a line that arrives after Stop` (status set to
  DRAFT before `writeLine` resolves → returns `stopped`, row unchanged); `keeps human lines` (a line
  with author HUMAN and a copy with author HUMAN → `skipped`, untouched); `fail() stores {line,key,reason}
  and sets DRAFT`; `maps an OpenAI timeout to TIMEOUT and any other error to ERROR` (writeLine catches,
  calls `fail`, returns `failed`, never throws).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Context for every LLM call: brand block, `<brief>`, the picked product
  (name + value proposition, 1500 chars max), the lines already written, the currency and, for the
  budget, the room left. Copy lines: `instruction` names the kind (short ≤ 90 / long ≤ 600 / aggressive
  ≤ 300) and the other copies so they differ; a result over the max is a failed line (`ERROR`), never
  truncated.
- [ ] **Step 4: Run** the spec and the whole `ads` folder — PASS.
- [ ] **Step 5: Commit** `feat: the agent writes an ad campaign line by line`.

### Task 4: Workflow, activities and the draft endpoints

**Files:**
- Create: `apps/orchestrator/src/workflows/ads.draft.workflow.ts`, `apps/orchestrator/src/activities/ads.activity.ts`
- Modify: `apps/orchestrator/src/workflows/index.ts`, `apps/orchestrator/src/app.module.ts` (activities array)
- Modify: `ads.service.ts`, `ads.repository.ts` (`createDrafting`, DRAFTING in counts/list), `dtos/ads/ad.campaign.dto.ts`,
  `apps/backend/src/api/routes/ads.controller.ts`
- Test: `libraries/nestjs-libraries/src/database/prisma/ads/ads.draft.flow.spec.ts` (Temporal client mocked),
  `apps/orchestrator/src/workflows/ads.draft.workflow.spec.ts` only if the repo already tests workflows
  (otherwise none; say so in the report)

**Interfaces:**
- Workflow: `adDraftWorkflow({ campaignId, from }: { campaignId: string; from: number })`, workflowId
  `ad_draft_${campaignId}`, taskQueue `main`, search attribute `organizationId` (as
  `MediaService.startGenerateVideo`). Body: if `from === 1` → `adDraftStart`; then for each key from
  `AD_DRAFT_LINES[from-1]` call `adDraftLine`; stop on `stopped`/`failed`; at the end `adDraftFinish`.
  An activity error (timeout, crash) → `adDraftFail(campaignId, key, 'TIMEOUT')`.
- Activities (`AdsActivity`, `@Activity()`, each `@ActivityMethod()` one-line delegation to
  `AdsDraftService`): `adDraftStart(campaignId: string)`, `adDraftLine(campaignId: string, key: string)`,
  `adDraftFinish(campaignId: string)`, `adDraftFail(campaignId: string, key: string, reason: string)`.
  proxyActivities: `startToCloseTimeout: '3 minutes'`, `retry: { maximumAttempts: 1 }`.
- Endpoints (static routes before `/:id`):
  - `POST /ads/draft` `AdDraftStartDto { organizationId; brief (1–2000 chars) }` → `AdCampaignView`
    (DRAFTING, `createdByAi: true`, `createdById: null`, `brief` stored).
  - `POST /ads/:id/draft/stop` → view (terminate `ad_draft_${id}` ignoring "not found"; DRAFTING →
    DRAFT; already DRAFT → same view, 200).
  - `POST /ads/:id/draft/retry` → view (needs DRAFT with `draftFailure`; restarts from `failure.line`).
  - `POST /ads/:id/draft/again` `AdRedraftDto { brief }` → view (needs DRAFT and `createdByAi`;
    clears failure, from 1; human lines are skipped by Task 3).
  - Wrong status → 409; not admin → 404.
- `AdCampaignView` gains `brief: string|null` and `draft: { startedAt; sources; lines: AdDraftLineView[];
  failure: AdDraftFailure|null } | null`, `AdDraftLineView = AdDraftLine & { editedBy: {id,name}|null }`;
  copy lines read author, `editedBy` (`authorId`) and `originalAi` (`originalAiText`) from the `AdCopy` row.
- `EDITABLE` stays `[DRAFT, AWAITING_APPROVAL]` (DRAFTING cannot be saved or sent); `STATUS_RANK`
  ranks DRAFTING with DRAFT; filter `DRAFT` matches `[DRAFT, DRAFTING]`; `counts.status.DRAFT`
  includes DRAFTING.

- [ ] **Step 1: Write the failing tests:** `creates a DRAFTING AI campaign and starts adDraftWorkflow
  with from 1`; `fails line 1 when Temporal is down` (no raw client → DRAFT, failure `{line:1,
  key:'name', reason:'ERROR'}`, 200 with the view); `stop terminates and returns DRAFT`; `stop on a DRAFT
  campaign is a no-op`; `retry starts from the failed line`; `retry without a failure is 409`;
  `again stores the new brief and starts from 1`; `again on a manual campaign is 409`; `update and send
  refuse DRAFTING with 409`; `the Draft tab and count include DRAFTING`; `the view carries the draft
  lines with editedBy names`; `a non-admin gets 404 on every draft route`; and a workflow unit test
  with stubbed activities if the repo has a pattern for it.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**, then run the ads specs and `tsc --noEmit` for backend and orchestrator — PASS.
- [ ] **Step 4: Commit** `feat: start, stop and retry the agent draft of an ad campaign`.

### Task 5: Line provenance on save and the copy writer endpoint

**Files:**
- Modify: `ads.service.ts` (`update`, `_input`, new `writeCopy`), `ads.repository.ts` (`replaceDraft`),
  `dtos/ads/ad.campaign.dto.ts`, `ads.controller.ts`
- Test: `libraries/nestjs-libraries/src/database/prisma/ads/ads.provenance.spec.ts`

**Interfaces:**
- `update()` applies Ruling B-8 to `draft.lines` and the copy rows in the same transaction as the
  save. Copy input gains optional `author?: 'AI'` and `originalAiText?: string` (Ruling B-7).
- `POST /ads/copies/write` `AdCopyWriteDto { organizationId; name (≤40); rewrite?: string (≤600);
  context: { name?, objective?, landingUrl?, interests?: string[], otherCopies: string[] (≤10) } }`
  → `{ name, text, author: 'AI', originalAiText }` (not saved). Admin check as every write; LLM kind
  `copy`; timeout → 504 with `{ reason: 'TIMEOUT' }`.

- [ ] **Step 1: Write the failing tests:** `editing an AI line makes it HUMAN with editedById and adds
  the editor once`; `saving an unchanged AI line keeps it AI`; `restoring originalAi makes it AI again`;
  `editing an AI copy makes it HUMAN and keeps originalAiText`; `restoring an AI copy text makes it AI`;
  `a new copy with author AI and text === originalAiText is saved as AI`; `a new copy whose text differs
  from originalAiText is HUMAN`; `a manual campaign (no draft) saves exactly as before` (Group A specs
  stay green); `writeCopy returns an AI copy and saves nothing`; `writeCopy for a non-admin org is 404`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** the whole ads folder — PASS.
- [ ] **Step 5: Commit** `feat: keep who wrote each line of an AI ad draft`.

### Task 6: AI mode on desktop (#7, #14, #25)

**Files:**
- Create: `apps/frontend/src/components/ads/form/ai/brief.card.tsx`, `ai/draft.lines.tsx`,
  `ai/draft.failure.tsx`, `ai/draft.line.value.tsx` (renders a value per key)
- Modify: `ads.hooks.ts` (types; `useAdCampaign` with `refreshInterval: (d) => d?.status === 'DRAFTING'
  ? 2000 : 0`; `useAdActions` gains `draft`, `stopDraft`, `retryDraft`, `draftAgain`), `form/ads.form.tsx`
  (segment, mode state, remount key), `form/form.aside.tsx` (Drafted by / Edited by rows, "How it will
  be marked" card, skeletons and "You can leave this page" while DRAFTING), `apps/frontend/src/app/(app)/(site)/ads/[id]/edit/page.tsx`
  routing (DRAFTING opens the form)
- Test: `apps/frontend/src/components/ads/form/ai/draft.lines.spec.tsx`, `ads.hooks.spec.tsx`

**Interfaces:**
- Segment `Write it yourself | Draft with the AI agent` (Ruling B-10), copy from #7.
- `AdsEditRoute` renders `<AdsForm key={`${id}:${status === 'DRAFTING' ? 'drafting' : 'ready'}`} />`
  so the form re-seeds from the server when drafting ends.
- After `draft()` resolves, `router.replace('/ads/<id>/edit')`.
- Line states: done (value, rationale or translated note, MadeBy pill), current (spinner + activity
  text per key, e.g. audience → "Reading the Brand Hub profile of {{org}}"), waiting (skeleton), failed
  (red "Could not be written" + reason text + "Write it here"), not written ("Not written"/"Not picked").
- Failure banner #25: "The agent stopped at line {{n}} of 10", text per reason, buttons Continue by
  hand (switch to manual), Open the Brand Hub (`/brand?tab=audience` for NO_AUDIENCE, `/brand?tab=products`
  for NO_LANDING, `/media` for NO_MEDIA; hidden for others), Try again (`retryDraft`).
- Header: `CampaignMadeBy` pills; progress "{{n}} of 10 lines" with the pink bar; Stop.
- Edit a line → Ruling B-9; "The agent wrote: “…” Restore" under HUMAN lines with an AI original.
- "The agent read" chips from `draft.sources` ("Media, next" dashed while the assets line is pending).

- [ ] **Step 1: Write the failing tests:** `polls while DRAFTING and stops after` (hook);
  `renders 4 done, 1 current, 5 waiting with "4 of 10 lines"`; `Stop calls stopDraft`; `shows the
  failure banner with the right Brand Hub link per reason`; `Try again calls retryDraft`; `a line
  differing from the server shows Edited by you and Restore puts the agent text back`; `clicking a line
  switches to Write it yourself and focuses ads-field-<key>`; `Save and Send are disabled while
  DRAFTING`; `a manual campaign shows no segment`; every `!ok` shows a toast and 409 revalidates
  (Group A action contract).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** against the frames (read #7, #14, #25 first).
- [ ] **Step 4: Run** the ads frontend specs — PASS; tsc + prettier clean.
- [ ] **Step 5: Commit** `feat: draft an ad campaign with the AI agent`.

### Task 7: Rewrite with AI, Write another, and mobile (#5, #20)

**Files:**
- Modify: `form/variants.card.tsx` ("Rewrite with AI" on a HUMAN copy, "Write another" adds an AI
  copy, as placed in #5), `ads.hooks.ts` (`writeCopy` action), `form/mobile.ads.form.tsx` (segment,
  brief card, draft lines, failure banner, aside content stacked as in #20)
- Test: `apps/frontend/src/components/ads/form/variants.card.spec.tsx` (create if absent),
  `form/ai/mobile.draft.spec.tsx`

**Interfaces:**
- Consumes `POST /ads/copies/write` (Task 5). The returned copy enters the form state with
  `author: 'AI'` and `originalAiText`; a rewrite replaces the text of that copy and keeps its name.
  While the call runs the button shows a spinner and the copy is read-only.

- [ ] **Step 1: Write the failing tests:** `Write another adds an AI copy named by the agent`;
  `Rewrite with AI replaces the text and marks it AI`; `a 504 shows the timeout toast and keeps the
  text`; `mobile shows the segment, brief, lines and the failure banner`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS; tsc + prettier clean.
- [ ] **Step 5: Commit** `feat: write ad copies with the AI agent and draft on mobile`.

---

After Task 7: run the whole vitest suite, the final whole-branch review, then the pattern-comparison
agent required by CLAUDE.md, and hand the branch to the user before Group C.
