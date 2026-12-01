---
title: Rubric review — Brand Hub architecture spine
target: ../ARCHITECTURE-SPINE.md
inputs:
  - ../../../prds/prd-brand-hub-2026-12-01/prd.md
  - ../../../prds/prd-brand-hub-2026-12-01/addendum.md
  - CLAUDE.md
  - codebase scan (dev branch, 2026-12-01)
date: 2026-12-01
verdict: needs-revision
---

# Rubric review: Brand Hub architecture spine

## Verdict

The spine has the right structure. It names the real seams (one Markdown builder, organizationId-first repository, separate file storage, the export auth path, stale-tab guard, editor rule in one place) and it mostly follows the codebase (the `signatures` layering, `database.module.ts` registration, `GetOrgFromRequest`, `requestContext` organization, `optionalOnSelfHosted`, the throttler guards, `prisma db push`).

It is **not ready to hand to epics and stories yet**. Several Rules either cannot be enforced as written against the actual code (AD-6 SVG "changed" check, AD-8 header refusal placement, AD-11 transaction, AD-2 tests), or leave open the main contract between frontend and backend stories (app routes, the Visual Identity save shape, the export preview payload, the error shape). Nothing found leaks data across tenants as designed. The highest risks are stories that diverge, and Rules that fail on real input.

**Counts:** critical 0 · high 7 · medium 12 · low 10

## Checklist summary

| Check | Result |
|---|---|
| Fixes the real divergence points and misses none | Partial. It misses the app API contract, the transaction mechanism, the `proposed` change-set shape, the error shape, the owner of the slug and word-count functions, and the test harness (H3, H4, H6, M10). |
| Every AD Rule is enforceable and prevents its divergence | Partial. AD-6, AD-8, AD-11 and AD-12 have Rules that do not do what their "Prevents" line says against the current code (H1, H2, H3, H7). |
| Nothing under Deferred lets two units diverge | Fails for tier gating (M5). Partial for the frontend breakdown, because SWR keys are not named (L9). |
| Ratifies the brownfield code and CLAUDE.md | Mostly. Exceptions: a hard-coded tool-name list in generic code (H7, CLAUDE.md genericity rule), the first `$transaction` in the repo with no pattern given (H3), a missing CORS change (H5), and member removal paths it does not name (M2). |
| Covers every FR/NFR, including quiet requirements | Mostly. NFR-10 and NFR-8 (MCP side) are bound but have no Rule (M9). Quiet requirements are listed in the section at the end of this review. |
| Every dimension at this altitude is decided, deferred or open | Partial. Missing: CORS, rollout order, test infrastructure, MCP_ONLY asset reachability, purge scope (H5, H6, M8, M11). |

---

## Findings

### HIGH

#### H1. AD-8: the `x-postiz-org` / `x-postiz-include-deleted` refusal sits in the controller, but the middleware acts on those headers first
- **Location:** AD-8, Rule 3 ("The controller returns 400 when `x-postiz-org` or `x-postiz-include-deleted` is present").
- **Problem:** `PublicAuthMiddleware.use` (`apps/backend/src/services/auth/public.auth.middleware.ts:68-104`) handles `x-postiz-org` before any controller runs:
  - an OAuth token or a non-super-admin key gets **403** `Unauthorized`;
  - a super-admin key with an unknown org gets **404**;
  - a super-admin key with a valid org **swaps `req.org`** to the other Organization and logs an override.

  So FR-20 ("refused with 400, whatever the key") fails for most keys. For a super-admin key, the override has already run, and the controller's 400 is the only thing standing between the caller and another tenant's export. The refusal works only if every story keeps that check, and a test written against a normal key would see 403, so one story could "fix" it in a way another breaks.
- **Fix:** Put the refusal ahead of the override. Either:
  - (a) make the middleware skip override handling and return 400 for this route, using a route allow-list or a metadata flag read in the middleware; or
  - (b) add a small `RefuseTenantOverrideMiddleware` that `public.api.module.ts` applies to `PublicContextController` **before** `PublicAuthMiddleware`.

  State which one, and add a Rule that the export controller never reads `req.authOrgId` or `req.includeDeleted`.

#### H2. AD-6: "refused if sanitizing changed it" rejects almost every real SVG, and the Rule misses part of FR-8
- **Location:** AD-6, SVG bullets.
- **Problem:**
  - `DOMPurify.sanitize` re-serializes the input. It drops the XML prolog, `<!DOCTYPE>`, comments and editor metadata (Inkscape/Illustrator/Figma namespaces), and it normalizes quotes, entities and self-closing tags. A string comparison therefore fails on nearly every file exported from a design tool. Stories will each invent their own "changed" test (string, DOM, or `DOMPurify.removed`), and the logo, Graphic Element and Product Asset upload paths will disagree.
  - FR-8 also requires that **external references** be removed or refused. DOMPurify's SVG profile keeps `href`/`xlink:href` on `<use>` with http(s) URLs, and CSS `url(...)` in `style`. The Rule also refuses `<image>` but not `<feImage>` or CSS `url(data:image/...)` bitmaps.

  The serving CSP blocks these in a browser, but FR-8 is about the stored file, which local GPU and Spine scripts render outside a browser.
- **Fix:**
  - Define the check as: "sanitize with the SVG profile. Refuse if `DOMPurify.removed` contains any element or attribute (or only those outside a whitelist of harmless metadata). Store the sanitized output."
  - Add explicit refusals for `<use>`/`href` that do not start with `#`, for `<feImage>`, and for `url(` in `style` attributes or `<style>` that points outside the document.
  - Put this in one function, `BrandHubService.acceptSvg(buffer)` or a helper beside it, that every SVG entry point calls.

#### H3. AD-11: the serialized-write transaction has no mechanism in this codebase, and `proposed` has no shape
- **Location:** AD-11, plus AD-3's `build(organizationId, proposed?)`.
- **Problem:**
  - The repo has **no `$transaction` call anywhere**. `PrismaTransaction` exists in `prisma.service.ts` but nothing uses it. Repositories hold `PrismaRepository<'model'>.model`, which is the global client. The spine does not say:
    - how the interactive transaction client reaches the repository methods;
    - whether `BrandContextService.build` reads through the transaction client (it must, or it reads on a second pool connection while one is held, which risks pool starvation and leaves the read outside the lock);
    - which layer owns the transaction, given CLAUDE.md's "no shortcuts" layering.

    Each write story (documents, Visual Identity, Product create/edit/toggle/delete, assets, grants) will improvise.
  - "Upsert … takes the row lock": a Prisma `upsert` with an empty `update` may not issue an UPDATE, so it is not guaranteed to lock the row. Under concurrency the non-native upsert path can also raise P2002 on the first insert instead of serializing.
  - `proposed` (the in-memory change set) is the central shape shared by every write story and the builder, and it is not defined.
- **Fix:**
  - Add a Rule: `BrandHubRepository.withOrgLock(organizationId, fn: (tx) => …)` is the only entry point for writes. It runs `prisma.$transaction`, does `upsert` on `BrandDna` with `update: { lockedAt: new Date() }` (or `SELECT … FOR UPDATE` via Prisma `findUnique` after the upsert; avoid raw SQL per CLAUDE.md) and retries once on P2002. Every repository read and write method takes an optional `tx` as its last argument.
  - Define `BrandProposedChange` as a discriminated union (`brandVoice`, `positioning`, `visualIdentity`, `productUpsert`, `productActive`, `productDelete`, `assetAdd`, `assetRemove`, `logoSet`, `elementSet`, …) in `brand.context.service.ts`, and make `build` apply it over the state read through `tx`.

#### H4. The app API contract between frontend and backend stories is not fixed
- **Location:** Design Paradigm table; AD-3 ("renders the string returned by `GET /brand-hub/export`"); AD-11 ("uploads before it"); Consistency Conventions → Errors.
- **Problem:** This is the main divergence point between frontend and backend stories, and the spine names only two routes. Open questions:
  1. **Visual Identity save shape.** FR-12 makes the whole kit, logos and elements included, all-or-nothing ("one invalid HEX and one PNG logo → 2 things need fixing, stored kit unchanged"). Is it one multipart `PUT /brand-hub/visual-identity` carrying the JSON and every changed file? Or per-slot upload endpoints? Per-slot endpoints would break FR-12, because a logo would be stored while the HEX is invalid.
  2. **Product create with assets.** The modal sends optional assets on create, and FR-15 makes each file succeed or fail on its own. Is that one request per file after the Product exists, or a single create?
  3. **Shape of `GET /brand-hub/export`.** The Context Export screen needs the Markdown, its size, the approximate tokens, and the "Included" checklist counts ("94 words", "3 logos · 2 fonts · 6 colors · 5 elements", "2 of 3 active", inactive Products named). The editors also need "current export size" and the 80% warning (FR-28). If the response is a bare string, the frontend has to recompute counts, which breaks AD-3's single-author idea.
  4. **Error shape for multiple fields.** FR-12 needs the server to return *every* failing field, so the UI can mark each one in place and show the count. The Errors convention ("HttpException with a user-facing message") gives one message only.
- **Fix:** Add an "App API" table listing each route with its method, DTO, response type and guards (`@RequireLoadedOrg`, `assertCanEdit`). Fix `GET /brand-hub/export` as `{ markdown, size, approxTokens, included: {...} }`, with all of it computed by `BrandContextService`. Decide that the VI save is a single multipart request. Define the validation error body as `{ message, errors: [{ path, message }] }`, consistent with Nest `ValidationPipe` output.

#### H5. AD-9: the new `x-loaded-org` header is blocked by CORS, and the rollout order is not stated
- **Location:** AD-9; Structural Seed → Deployment and operations.
- **Problem:**
  - `apps/backend/src/main.ts:28-37` has an explicit `allowedHeaders` list (`showorg`, `impersonate`, `x-postiz-org`, …). Without `x-loaded-org` in that list, every cross-origin preflight from the frontend fails. That breaks every request, because the spine adds the header in the global fetch layer, not only on Brand Hub routes.
  - The copilot runtime also uses its own `copilotCors()` (`copilot.controller.ts`), which needs the same header.
  - Uploads that use Uppy (`media.component.tsx`, `new.uploader.tsx`) bypass `customFetch` and would hit 409.
  - Open tabs holding the old bundle will get 409 on every Agent message after the backend deploys.
- **Fix:**
  - Add a Rule: add `x-loaded-org` to `allowedHeaders` in `main.ts` and in `copilotCors()`.
  - Brand Hub uploads go through `useFetch` with `FormData`, never through Uppy.
  - Add a deployment line: frontend and backend ship together (same image). An old tab sees the FR-27 message and reloads, which is the accepted behavior.

#### H6. AD-2 requires two-Organization tests on every read path, but the repo has no test harness
- **Location:** AD-2, Rule 3; NFR-1.
- **Problem:** There are **zero** `*.spec.ts` or `*.test.ts` files under `apps/` and `libraries/`. There is a root `jest.config.ts` but no database test setup. "Every read path has a test that seeds two Organizations" is not enforceable until someone decides:
  - real Postgres or a mocked `PrismaService`;
  - where the tests live;
  - how they run in CI;
  - how `marked` (ESM-only at 16.x) is transformed under ts-jest.

  Each story would choose differently, and some would quietly skip the test.
- **Fix:** Add an AD (or a Deployment/Operations entry) that fixes the harness. For example: jest integration tests in `libraries/nestjs-libraries/src/database/prisma/brand-hub/__tests__/` against a Postgres started by `docker compose`, with `prisma db push` run in `globalSetup`, invoked by `pnpm test` from the root. Assign creating the harness to the first story of the epic. Also list the read paths that must be covered: the app GETs, the export endpoint, the Agent instructions, the MCP tool, and the file-serving route.

#### H7. AD-12: the approval list is hard-coded, incomplete and unverified
- **Location:** AD-12, Approval bullet.
- **Problem:**
  - FR-25 says *every* tool that deletes or changes existing data needs confirmation. The spine names four tools. It leaves out `triggerTool` (`integration.trigger.tool.ts`, annotated `destructiveHint: true`), and it does nothing to cover tools added later.
  - It adds `integrationSchedulePostTool`, which creates rather than changes data. That changes today's scheduling flow for every existing Agent user (an extra approval click), which CLAUDE.md asks to treat carefully.
  - A list of tool names in generic code goes against CLAUDE.md's genericity rule.
  - Approval support is unverified:
    - `@ag-ui/mastra`, which `copilot.controller.ts` uses through `MastraAgent.getLocalAgents`, contains no reference to `requireApproval`, so a suspended tool call may never reach the CopilotKit UI and the run could hang.
    - MCP tools are the **same** `createTool` objects (`start.mcp.ts` uses `agent.listTools()`). The claim that "Direct MCP tool calls are unchanged" depends on how Mastra's MCP server treats `requireApproval`. At approval time the predicate sees no `ui` key, because `checkAuth` sets it later, inside `execute`.

  The Deferred item ("How the CopilotKit UI renders approval prompts") hides this feasibility risk.
- **Fix:**
  - Add `requiresHumanApproval?: boolean` to `AgentToolInterface`, set it on each tool that mutates existing data, and have `LoadToolsService` wrap those tools with `requireApproval: (_, ctx) => ctx?.requestContext?.ui === 'true'`.
  - Decide explicitly whether scheduling is included, and justify the change for existing users.
  - Tag the AG-UI and MCP behavior `[ASSUMPTION]` and make it a spike in the first Agent story. Name a fallback: a `confirm` boolean input that the tool refuses unless it matches a confirmation the UI sends outside the model.

### MEDIUM

#### M1. AD-2 and AD-6 conflict: the public file route looks files up by `token` alone
- **Location:** AD-2 Rule 1 ("Every Brand Hub repository method takes `organizationId` as its first argument"); AD-6 Serving.
- **Problem:** `GET /public/brand-files/:token` has no Organization, so the repository method behind it has to break AD-2. One story will add a hidden `organizationId`-free method, another will argue against it. A file whose Organization is soft-deleted but whose purge failed (AD-7 logs and continues) would also still be served.
- **Fix:** Add a named exception: `BrandHubRepository.findFileByToken(token)` is the only method without `organizationId`. It filters `organization: { deletedAt: null }` and selects only `contentType`, `svgContent` and `storagePath`.

#### M2. AD-10: "removing a member deletes that member's grants in the same service path" misses some removal paths
- **Location:** AD-10, last bullet; FR-18.
- **Problem:** Members are removed through `OrganizationService.deleteTeamMember` (settings) **and** directly through `OrganizationRepository.deleteTeamMember` in `UsersService.deleteAccount` (two calls, `users.service.ts:132,144`). A story that edits only the settings path leaves grants in place. Joana is then an editor again if she is re-invited, which FR-18 forbids.
- **Fix:** Delete grants inside `OrganizationRepository.deleteTeamMember`, or make `assertCanEdit` ignore grants created before the current `UserOrganization.createdAt`. Name every call site in the Rule.

#### M3. FR-28 cap semantics are not fixed
- **Location:** AD-11 step 2 ("refuse with 400 if the result is over 60,000 characters").
- **Problem:**
  - The PRD caps at "60,000 characters **plus the header lines**". The spine measures the whole result, so the Organization name length counts.
  - "Characters" can be read three ways: JS `length` (UTF-16 units), code points, or bytes. Emoji make these differ between frontend and backend.
  - An export can exceed the cap without any Brand Hub write: an Organization rename, or a change of `NEXT_PUBLIC_BACKEND_URL` that lengthens every asset URL. Once over, the Rule refuses **every** write, including the deletes and shortenings that would fix it.
- **Fix:** Define `size = [...body].length` (code points) of the export, excluding the title and `Generated` lines. Refuse only when the new size is over the cap **and** larger than the current size. Expose the same function to the frontend through the export payload (H4).

#### M4. AD-11 creates a `BrandDna` row on writes that are not Brand DNA writes
- **Location:** AD-11 step 1; FR-1.
- **Problem:**
  - Creating a Product upserts `BrandDna`, but FR-1 says the record is created "the first time a Brand Editor saves any of its **three parts**".
  - Several units then need to define "empty" separately: the screens' empty states, FR-25 ("empty Brand Hub → no brand block"), the export ("only title and Generated"), and SM-1 adoption ("at least one Brand DNA part saved").
  - If some read row existence and others read content, they diverge.
- **Fix:** Rename the lock row (for example `BrandHubLock`), or state that row existence means nothing. Then add one `BrandContextService.isEmpty(orgId)` / `partsSaved` that every unit uses.

#### M5. Tier gating is deferred, but deciding it changes more than one place
- **Location:** Deferred, "Tier gating".
- **Problem:** The spine calls it "one `@CheckPolicies` section on the Brand Hub controller". Gating, however, would also decide:
  - whether `/public/v1/context/export` and the MCP tool still return context for a downgraded Organization;
  - whether the Agent keeps injecting it (the Agent is already gated by `Sections.AI`);
  - whether the left-nav item is hidden;
  - how the frontend handles 402.

  Stories built before the decision will diverge on all of these.
- **Fix:** Either decide now (recommended: no gating in v1), or state the rule that applies once a gate exists: "a gate applies to app writes only; the export, MCP and Agent reads stay available", or the opposite. Name the `Sections` value.

#### M6. AD-8: stripping `Bearer ` on all routes changes existing authentication, and an existing helper already does this
- **Location:** AD-8, Middleware change.
- **Problem:**
  - NFR-4 says "No change to existing public API routes, their authentication". The PRD only requires the bare key to keep working, so accepting `Bearer` on every public route is a scope widening that the PRD did not sign off.
  - `extractBearerToken` already exists (`libraries/nestjs-libraries/src/chat/oauth-types.ts:125`). It matches case-insensitively and trims, while the spine says `Bearer ` with that exact case. Two implementations would differ.
- **Fix:** Reuse `extractBearerToken` (falling back to the raw header). Either limit stripping to the export route, or record that the PRD owner accepted the all-routes change as a deliberate NFR-4 exception.

#### M7. AD-6 raster serving uses a provider capability that does not exist
- **Location:** AD-6, Raster and Serving; Deployment ("On R2, deleted raster files may stay cached at the CDN edge").
- **Problem:**
  - `IUploadProvider` has no read-stream method. `readFile` is optional, returns a string, and only Cloudflare implements it. `LocalStorage` serves files statically under `FRONTEND_URL/uploads`.
  - The "additive caller-supplied key" method is not named. `writeFile(fileName, body: string, …)` already exists but takes a string.
  - If files are served through the backend, the R2 CDN lag statement does not apply. Only the raw bucket URL would be cached, and that URL is also public at a CSPRNG key.
  - A raster uploaded "before the transaction" is orphaned when the transaction refuses (for example on the cap).
- **Fix:**
  - Name the additions: `uploadWithKey(key, buffer, contentType)` and `openReadStream(key)` (or fetch-and-pipe from the public URL, following `public.controller.ts /stream`), implemented in both `LocalStorage` and `CloudflareStorage`.
  - Add: "on transaction failure, `removeFile` the just-uploaded key".
  - Restate the propagation-delay note for each provider.

#### M8. MCP_ONLY deployments: the asset URLs from the MCP tool point at a route that is not mounted
- **Location:** Deployment ("When `MCP_ONLY` is set … the MCP Brand Context tool still works there").
- **Problem:** With `MCP_ONLY`, `api.module.ts` does not mount `PublicController`, so `/public/brand-files/:token` returns 404 on that instance. The tool's Markdown would hold dead URLs unless `NEXT_PUBLIC_BACKEND_URL` routes to a full backend.
- **Fix:** Either mount the brand-file route in the MCP_ONLY controller list, or state the deployment requirement that `NEXT_PUBLIC_BACKEND_URL` on an MCP_ONLY node points at a full backend.

#### M9. NFR-10 and the MCP half of NFR-8 are bound but have no Rule
- **Location:** AD-12 Binds (NFR-10); AD-8 Logging (endpoint only).
- **Problem:**
  - NFR-10 requires the OAuth consent screen and the API docs to list brand context before launch. No AD, convention or deployment item carries this, so no story will own it.
  - NFR-8 also requires that MCP Brand Context calls be logged with organization id, status and size. AD-12 only logs Agent runs.
- **Fix:** Add both to AD-12, naming the consent screen component file and the docs location, and make them a launch gate.

#### M10. Several helper functions shared across stories have no named owner
- **Location:** AD-3, AD-4, Consistency Conventions.
- **Problem:** Some logic is used by more than one story and must be identical everywhere:
  - the FR-21 element-key slug (`elements.{key}`), which FR-11's uniqueness check must also use;
  - the FR-13 "Value Proposition holds only headings" check, which runs in both the DTO and the frontend resolver;
  - word counting, used by the FR-4 footer and the FR-23 checklist;
  - the case-insensitive Product name uniqueness check, which must run inside the AD-11 lock.

  Without a named owner these will be written two or three times.
- **Fix:** Add a convention: these live as exported functions next to `brand.context.service.ts` (or in a small helper under `libraries/helpers` if the frontend needs them). DTOs and the builder import them. Product name uniqueness is checked inside `withOrgLock`.

#### M11. Deleted-Organization behavior and purge scope are not defined
- **Location:** AD-7 (`purgeOrganization`), AD-8.
- **Problem:**
  - `OAuthRepository.findByAccessToken` does not filter `organization.deletedAt`, so a `pos_` token of a deleted Organization still authenticates on the public API. FR-20 only says that a deleted Organization's *key* returns 401, but the export would still answer.
  - The spine does not say whether `purgeOrganization` hard-deletes `BrandDna`, `Product` and `BrandEditorGrant` rows, or only files. Brand text could remain readable through the token.
- **Fix:** In AD-8, have the export controller (or the middleware, scoped) return 401 when `org.deletedAt` is set. In AD-7, list what the purge does: files and their rows; the text rows are hard-deleted or kept, decided explicitly.

#### M12. FR-27: no single place handles the 409
- **Location:** AD-9.
- **Problem:** The spine fixes how the server refuses but not where the frontend shows "Your active organization changed. Reload to continue." Each editor (Brand Voice, Positioning, Visual Identity, Products, Editors, Agent chat) could handle it differently, or not at all.
- **Fix:** Add: the `useFetch` provider's `afterRequest` intercepts 409 with a `stale-org` marker (a response header such as `reload-org: true`) and shows a single toast or modal. The Agent chat gets the same treatment.

### LOW

#### L1. Asset URLs have no file extension, unlike the consumer reference example
- **Location:** AD-6 (`/public/brand-files/<token>`); addendum example (`…a7.svg`, `…b3.png`).
- **Problem:** The addendum is "the reference for consumers line for line". Scripts that guess the type from the extension will treat the spine's URLs differently from the example.
- **Fix:** Use `/public/brand-files/<token>.<ext>`, or note that the example's URLs are illustrative.

#### L2. Ordering ties are not broken
- **Location:** FR-16 and FR-21 (Products by creation, assets by upload order, elements by order added); AD-5 (`createdAt` only).
- **Problem:** Multi-file uploads can share a `createdAt`, and uuid ids do not break the tie deterministically. Replacing a Graphic Element creates a new row, which moves it to the end.
- **Fix:** Order by `createdAt, id`. State that a replace keeps the original `createdAt`, or accept the move and document it.

#### L3. Attribution has no fallback
- **Location:** Consistency Conventions → Responses ("display name only").
- **Problem:** `User.name` can be null, and deleted users have hashed names (`users.repository.ts:193-201`). FR-3 forbids showing an email address, so two screens could fall back differently.
- **Fix:** Use a single fallback string, for example "a former member" or "Unknown".

#### L4. NFR-5 says "HTML disabled"; AD-4 says "render HTML, then sanitize"
- **Location:** AD-4, frontend bullet.
- **Problem:** With the AD-4 approach, raw HTML in a document renders in the preview (sanitized), but it appears as literal text in the export and to models. The preview then differs from what a model reads, and the NFR wording is not met.
- **Fix:** Configure `marked` to escape HTML tokens (a `renderer.html` that returns escaped text), and keep DOMPurify as defense in depth.

#### L5. New user-facing limits and messages are not in the PRD
- **Location:** AD-6 (200 KB SVG limit).
- **Problem:** The 200 KB SVG limit (Product Asset SVGs included, where FR-15 says 10 MB) is new, and the spine gives no message for it. There is also no message for an SVG refused for script, event handlers or external references; FR-8 gives only the bitmap message.
- **Fix:** Add the messages to the conventions, or send them back to the PRD as a change.

#### L6. "Exactly one of role or userId" cannot be enforced by the schema
- **Location:** AD-5, `BrandEditorGrant`.
- **Problem:** Prisma `db push` cannot express a CHECK constraint. Also, ADMIN and SUPERADMIN grants are meaningless, because those roles are always editors.
- **Fix:** Enforce in `EditorGrantDto` and the service: `role ∈ {USER}` XOR `userId`.

#### L7. No indexes are specified
- **Location:** AD-5.
- **Problem:** NFR-3 (300 ms p95 with 50 Products) depends on indexes.
- **Fix:** Mirror `Signatures`: `@@index([organizationId])` and `@@index([deletedAt])` on `Product`, and `@@index([organizationId, productId])` on `BrandFile`.

#### L8. `marked` 16.4.2 is ESM-only and the backend builds to CommonJS
- **Location:** Stack.
- **Problem:** At runtime this relies on Node 22's `require(esm)`; the engines field pins 22.23.4, so it works. Jest needs `transformIgnorePatterns` for `marked`.
- **Fix:** Note both in the Stack row.

#### L9. Small contract gaps
- **Location:** AD-8, Deferred, AD-3.
- **Problem:**
  - AD-8 omits the exact `Content-Disposition` filename (`brand-context.md`, from FR-20).
  - The Deferred "frontend breakdown" depends on "SWR keys", but none are named.
  - AD-3 calls the builder "pure over its inputs" while it reads the database.
- **Fix:** Add the filename. Name the SWR keys (`brand-hub-dna`, `brand-hub-products`, `brand-hub-export`, `brand-hub-permissions`) and the revalidation rule: every write revalidates `brand-hub-export`. Reword AD-3 as "deterministic over the database state plus `proposed` plus one clock read".

#### L10. Public file route and rollout notes
- **Location:** AD-6 Serving; Deployment.
- **Problem:** `/public/brand-files/:token` has no throttle, so it can be used to pull bandwidth through the backend.
- **Fix:** Consider `ThrottlerRealIpGuard` with a high limit. Also document that open tabs from before the deploy will see the FR-27 message on their first write.

---

## Quiet PRD requirements with no AD or convention (two stories could implement them differently)

| PRD source | Requirement | Risk | Where to carry it |
|---|---|---|---|
| FR-27 | Exact message "Your active organization changed. Reload to continue." and who shows it | Each screen handles 409 its own way | M12 |
| FR-12 | "{n} things need fixing before you can save", with every field marked, server-side too | One-message errors cannot mark fields | H4 error shape |
| FR-28 | Message "states the current size and the cap"; 80% warning on the editors | Editors compute size themselves | H4, M3 |
| FR-11 | "An element with this name already exists.", based on the export key | Slug implemented twice | M10 |
| FR-13 | Name 1–100 trimmed, unique case-insensitive; description 500, single paragraph (newlines?); VP 4,000; 50 Products; "Write at least one pain…" | Description newlines break the FR-21 "one paragraph" rule | M10; add "description rejects newlines" to the DTO |
| FR-15 | Per-file outcome "{x} of {y} uploaded"; 20 assets; 10 MB message; "Videos are not supported here…" | Single batch request versus one request per file | H4 |
| FR-7 | "{file} is a PNG. This slot only accepts SVG files." | Client-only versus server message | H4 error shape |
| FR-9 | "Choose a weight for the {role} font."; weights limited to those the family offers (needs the catalog data at the server) | Server cannot check weights while the catalog is deferred | Deferred font catalog: state that the catalog is a JSON file shared by the DTO and the UI |
| FR-3 | Never an email; name only | Null or deleted names | L3 |
| FR-20 | `Content-Disposition` filename `brand-context.md`; query parameters other than `download` ignored | Small | L9 |
| FR-21 | A description line starting `#` escaped as `\#`; Setext rewritten; `######` floor | Covered by AD-4 only for headings | AD-4: add the description escape |
| FR-25 | Framing text, the "truncated" marker, `*UpdatedAt` logging (Products too?) | The truncation marker text is a consumer-visible string | AD-12: fix the marker string |
| FR-24 | curl uses a key placeholder | Frontend only, one story | — |
| NFR-10 | Consent screen and docs list brand context before launch | No owner | M9 |
| NFR-8 | MCP call logging | Not in AD-12 | M9 |

## FR/NFR coverage

| Requirement | Carried by | Gap |
|---|---|---|
| FR-1 | AD-5, AD-11 | M4 (row created by Product writes) |
| FR-2, NFR-1 | AD-2 | M1 (token route), H6 (tests) |
| FR-3 | AD-5, Responses | L3 |
| FR-4 to FR-6 | AD-4, AD-11 | L4 |
| FR-7, FR-8 | AD-6 | H2 |
| FR-9, FR-10 | AD-5, Persisted formats | font catalog data location |
| FR-11 | AD-5, AD-6 | M10 |
| FR-12 | AD-11 | H4 (save shape, error shape) |
| FR-13 to FR-16 | AD-5, AD-7 | H4, L2, M10 |
| FR-17 to FR-19 | AD-10 | M2 |
| FR-20 | AD-8 | H1, M6, M11 |
| FR-21 | AD-3, AD-4 | L1 |
| FR-22 | AD-6, AD-7 | M7, M8 |
| FR-23, FR-24 | AD-3 | H4 (payload) |
| FR-25, FR-26 | AD-12 | H7, M9 |
| FR-27 | AD-9 | H5, M12 |
| FR-28 | AD-11 | H3, M3 |
| NFR-2 | Responses convention | OK |
| NFR-3 | none | L7 |
| NFR-4 | AD-5, AD-8 | M6 |
| NFR-5 | AD-4, AD-6 | H2, L4 |
| NFR-6 | AD-12 | H7 |
| NFR-7 | Frontend data convention | OK |
| NFR-8 | AD-8 | M9 (MCP) |
| NFR-9 | AD-1 | OK |
| NFR-10 | AD-12 (Binds only) | M9 |

## What the spine gets right (keep)

- It mirrors `signatures` and registers in `database.module.ts`, `api.module.ts` and `public.api.module.ts`. The `organizationId`-first repository; Organization taken only from `GetOrgFromRequest` or `requestContext` (which matches how tools read `requestContext.get('organization')` after `checkAuth`).
- A single Markdown author (`BrandContextService`) with no cache, used by the endpoint, the preview, the Agent and MCP.
- Files are kept out of `Media`, tokens come from a CSPRNG, and the serving route sets nosniff and a sandboxing CSP.
- `ThrottlerOrgGuard` sits beside the existing `ThrottlerRealIpGuard` and `ThrottlerUserGuard` and uses the Redis-backed throttler storage.
- `optionalOnSelfHosted = true` on the MCP tool, matching `post.analytics.tool.ts`, which protects the relay.
- Additive schema through the existing `prisma db push`, with no new service, queue, workflow or environment variable.
