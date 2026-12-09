---
title: 'Fetch the Context Export from the public API'
type: 'feature'
created: '2026-12-01'
status: 'done'
followup_review_recommended: false
baseline_revision: '9f26e9d8272af8b4da7f80f1fa92eeb582ea84b1'
route: 'dispatch'
review_loop_iteration: 0
deferred:
  - summary: >-
      The Bearer change to the shared PublicAuthMiddleware is only covered by test:brand-hub, which no CI step runs.
    evidence: |-
      No workflow in .github/workflows runs vitest; the regression block in public.context.spec.ts is the only guard for bare credentials on every public route.
    location: >-
      apps/backend/src/services/auth/public.auth.middleware.ts:25
    severity: medium
  - summary: >-
      Credential guessing on the public API is not rate limited, because PublicAuthMiddleware rejects bad keys before any route guard runs.
    evidence: |-
      ThrottlerOrgGuard runs after the middleware, and the global ThrottlerBehindProxyGuard only throttles POST /public/v1/posts; the same holds for every existing public route.
    location: >-
      libraries/nestjs-libraries/src/throttler/throttler.provider.ts
    severity: medium
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '{project-root}/CLAUDE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** M-Core, Claude and local scripts hold an Organization's API key but have no way to fetch its brand context without a Postiz session.

**Approach:**
- Add `GET /public/v1/context/export`, which returns `BrandContextService.build(orgId)` as `text/markdown` for the Organization that owns the credential.
- Put a middleware that refuses tenant-override headers in front of the existing public auth, for this controller only.
- Teach the existing public auth to accept a `Bearer ` prefix on every route.
- Throttle the route per Organization and log each call without its content.

## Boundaries & Constraints

**Always:**
- **Controller.** `PublicContextController`, `@Controller('/public/v1/context')` with `@Get('/export')`, registered in `public.api.module.ts` under the same `MCP_ONLY` ternary.
- **Middleware chain.** A separate `consumer.apply(RefuseTenantOverrideMiddleware, PublicAuthMiddleware).forRoutes(PublicContextController)`. The existing `forRoutes(...authenticatedController)` line stays untouched.
- **`RefuseTenantOverrideMiddleware`.** Returns 400 when `x-postiz-org` or `x-postiz-include-deleted` is present, whatever its value, before `PublicAuthMiddleware` runs.
- **`PublicAuthMiddleware` change.** The only change is to strip a leading `Bearer ` using `extractBearerToken` (case-insensitive, trimmed) before the `pos_` and API-key branches. A bare value keeps today's behavior on every route.
- **Organization.** Always the one returned by `@GetOrgFromRequest()`. The controller returns 401 when that Organization has `deletedAt` set, which closes the gap where `findByAccessToken` returns deleted Organizations for `pos_` tokens. This check lives on this route only.
- **Response.** `200` with headers `Content-Type: text/markdown; charset=utf-8`, `Cache-Control: no-store` and `Vary: Authorization`, and the body `build(orgId)`. With `download=1` it adds `Content-Disposition: attachment; filename="brand-context.md"`. Every other query parameter, `workspaceId` included, is ignored.
- **Throttling.** A new `ThrottlerOrgGuard` in `throttler.provider.ts` (a `ThrottlerGuard` subclass whose tracker is `org_<req.org.id>`), applied with `@UseGuards(ThrottlerOrgGuard)` and `@Throttle({ default: { limit: 60, ttl: 60000 } })`. `forRoot`, `API_LIMIT` and the global guard stay unchanged.
- **Logging.** One `Logger` line per call, with the Organization id, `channel=endpoint`, the status and the byte size. Never the content or the key.

**Never:**
- No change to the existing public routes beyond the Bearer strip.
- No global `deletedAt` change in `PublicAuthMiddleware` or the OAuth repository.
- No query, header or body parameter that selects the Organization.
- No stale-page guard and no frontend screen (Stories 2.4–2.6).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| API key | `Authorization: <key>` or `Bearer <key>` (any case) | 200 markdown equal to `build(orgId)`, with the three headers | N/A |
| OAuth token | `pos_…` authorized for A, with or without `Bearer ` | 200 with A's export | N/A |
| Bad credential | missing, wrong, rotated key, or revoked token | 401, no content from any Organization | Existing middleware |
| Deleted Organization | key or `pos_` token of an Organization with `deletedAt` set | 401 | Controller check |
| No subscription | billing on, Organization without a subscription | 401, the same as other public routes | Existing middleware |
| Override header | `x-postiz-org` or `x-postiz-include-deleted`, even with a super-admin key | 400; `PublicAuthMiddleware` never runs | New middleware |
| Download | `?download=1&workspaceId=other` | Attachment header added; the export is still the key owner's | N/A |
| Throttle | 61st call within 60 s for one Organization | 429 | Guard |
| Regression | bare key and bare `pos_` token on `/public/v1/is-connected` | Same responses as before the change | N/A |
| Isolation | key of A | The body contains none of B's text | N/A |

**Decisions:**
- NFR-B10: the consent screen gains one translated line (`useT` key `oauth_scope_brand_context`, en and pt), "Read your brand context (voice, positioning and products)", and the endpoint gets an `@ApiOperation` description. Publishing the page on docs.postiz.com is recorded in `deferred-work.md` for the human before launch.
- The spec stays whole (about 2,000 tokens) by the human's choice.

</frozen-after-approval>

## Code Map

- `apps/backend/src/public-api/public.api.module.ts` -- `authenticatedController` at L15, controllers ternary at L18, `configure` at L35-37.
- `apps/backend/src/services/auth/public.auth.middleware.ts` -- the header is read at L24-25, `pos_` branch at L32-49, API key at L51, subscription check at L60-64, `x-postiz-org` override at L75-103.
- `libraries/nestjs-libraries/src/chat/oauth-types.ts:125` -- `extractBearerToken`, to reuse.
- `libraries/nestjs-libraries/src/database/prisma/oauth/oauth.repository.ts:231-260` -- `findByAccessToken` has no `deletedAt` filter (the reason for the controller check).
- `apps/backend/src/public-api/routes/v1/public.integrations.controller.ts:67-68, 254-255` -- controller style: `@ApiTags('Public API')`, `@GetOrgFromRequest()`.
- `apps/backend/src/api/routes/clipping.widget.controller.ts:14` -- `@Header` style; `@Res()` with `setHeader` in `posts.controller.ts:265-267` (needed for the conditional `Content-Disposition`).
- `libraries/nestjs-libraries/src/throttler/throttler.provider.ts` -- `ThrottlerUserGuard` (L55-67) is the pattern for `ThrottlerOrgGuard`; usage in `oauth.controller.ts:81-82`; `forRoot` in `apps/backend/src/app.module.ts:35-43` stays unchanged.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts:134` -- `build(organizationId)`.
- `apps/frontend/src/components/oauth/authorize.component.tsx` ~L258-266 -- the hardcoded permission `<li>` list; `useT` comes from `@gitroom/react/translation/get.transation.service.client` (example in `apps/frontend/src/components/public-api/public.component.tsx:491-494`).

## Tasks & Acceptance

**Execution:**
- [x] `apps/backend/src/services/auth/refuse.tenant.override.middleware.ts` -- the new middleware, which returns 400 with "This endpoint does not accept organization overrides." when either header is present.
- [x] `apps/backend/src/services/auth/public.auth.middleware.ts` -- strip `Bearer ` with `extractBearerToken`, falling back to the raw value when it is not Bearer.
- [x] `libraries/nestjs-libraries/src/throttler/throttler.provider.ts` -- add `ThrottlerOrgGuard`.
- [x] `apps/backend/src/public-api/routes/v1/public.context.controller.ts` -- the route: deleted-Organization 401, headers, optional `Content-Disposition`, log line.
- [x] `apps/backend/src/public-api/public.api.module.ts` -- register the controller and its middleware chain.
- [x] `apps/frontend/src/components/oauth/authorize.component.tsx` -- add the brand-context `<li>` through `useT`, keeping the other lines as they are.
- [x] `libraries/react-shared-libraries/src/translation/locales/{en,pt}/translation.json` -- add `oauth_scope_brand_context`.
- [x] `libraries/nestjs-libraries/src/database/prisma/brand-hub/public.context.spec.ts` -- cover every matrix row. Build a minimal Nest app (`@nestjs/testing` plus `supertest`, if installed; otherwise call the middlewares and the controller directly) against the fixture Organizations.

**Acceptance Criteria:**
- Given `pnpm test:brand-hub`, when it runs, then every earlier spec and the new one pass.
- Given `MCP_ONLY` set, when the backend boots, then the export route is not registered, and nothing else changes.

## Implementation Notes

- No `supertest` in `node_modules`, and Vitest (esbuild) emits no decorator metadata, so `public.context.spec.ts` runs the chain by hand: `RefuseTenantOverrideMiddleware` -> `PublicAuthMiddleware` (real `OrganizationService`/`OAuthService` on the fixture DB) -> `PublicContextController.exportContext`, with a fake response. A thrown `HttpException` is mapped as Nest's filter would.
- The throttle row instantiates `ThrottlerOrgGuard` with the in-memory `ThrottlerStorageService` and the controller's real `@Throttle` metadata; the `MCP_ONLY` criterion is checked by re-importing `public.api.module.ts` and reading its `controllers` metadata.
- The deleted-Organization 401 throws `HttpException({ msg }, 401)` (same style as `public.integrations.controller.ts`) after logging; a 429 is raised by the guard before the controller, so it has no log line.
- Under `MCP_ONLY` the new `forRoutes(PublicContextController)` still binds the middlewares to the unregistered path, exactly as the existing `authenticatedController` line already does.

## Spec Change Log

## Review Triage Log

### 2026-12-01 — Review pass
- verdicts: 26 findings — high 0, medium 5, low 13, false 8, maybe-false 0
- findings:
  - `[medium]` `[patch]` (verification-gap) Nothing tests that `PublicApiModule.configure()` wires `RefuseTenantOverrideMiddleware` before `PublicAuthMiddleware` on the export route; `call()` hardcodes the order — added a `configure(fakeConsumer)` test asserting both `apply`/`forRoutes` pairs.
  - `[medium]` `[defer]` (verification-gap) The Bearer change to the shared `PublicAuthMiddleware` is only guarded by `test:brand-hub`, which no CI step runs — pre-existing CI gap already in `deferred-work.md`; added to the spec's `deferred` list noting it now guards shared auth.
  - `[low]` `[reject]` (verification-gap) `Bearer pos_…` on existing routes is pinned only indirectly — intended by the intent ("on every route"), and the middleware is the same object the export tests exercise with Bearer; no extra branch to cover.
  - `[false]` `[reject]` (intent) The deleted-Organization API-key row is satisfied by the middleware, not the controller — `getOrgByApiKey` filters `deletedAt: null`, so the outcome (401) matches the matrix; the controller check covers the `pos_` path the intent names.
  - `[low]` `[reject]` (intent) Only handler-reached calls are logged (reading R4(b)) — refused 400/401 calls carry no Organization id, which the intent's log line requires, and logging inside `PublicAuthMiddleware` is excluded by "the only change is to strip Bearer"; grouped with the blind/edge logging findings.
  - `[medium]` `[patch]` (intent) Tests exercise classes, not the Nest HTTP pipeline — grouped with the wiring finding: the `configure()` test now pins the wiring; the HTTP surface is covered by the curl end-to-end check of the run.
  - `[low]` `[reject]` (blind) Existing OAuth grants gain brand-context read without re-consent — Postiz OAuth has no scopes; every `pos_` token already has full write access to the Organization (posts, integrations), so read of the brand context is a subset; the intent settled NFR-B10 with the consent line only.
  - `[false]` `[reject]` (blind) Deleted-Organization check belongs in the shared middleware — the intent says "This check lives on this route only" and forbids a global `deletedAt` change; the global gap is already in `deferred-work.md`.
  - `[low]` `[reject]` (blind) `"Bearer "` with nothing after it is looked up as a literal key — the lookup fails and returns 401 "Invalid API key" instead of "No API Key found"; same status, wording only, and fixing it adds a branch to shared auth.
  - `[medium]` `[defer]` (blind) Credential guessing on the route is not rate limited because middleware 401s run before the guard — the same holds for every existing public route (pre-existing); deferred.
  - `[low]` `[reject]` (blind) `ThrottlerOrgGuard` duplicates the IP fallback and the fallback is dead on this route — mirrors `ThrottlerUserGuard` deliberately (pattern consistency); the fallback is a safe default if the guard is reused without the middleware.
  - `[low]` `[reject]` (blind) `download` has no DTO — the route reads one optional flag; other public GET routes also read single `@Query` values; a repeated `download` simply returns inline, a negligible edge.
  - `[low]` `[reject]` (blind) Refused requests (400, 401, 429) are not logged — see the intent R4 row: no Organization id before auth, and auth middleware changes are excluded; 429 has the Organization but is raised by the shared guard type, adding a filter/interceptor is more surface than the defect warrants.
  - `[false]` `[reject]` (blind) Translations only in en and pt — the intent's decision names en and pt; other locales fall back to the English default like other new keys.
  - `[low]` `[reject]` (blind) Swagger lacks `@ApiQuery`/`@ApiProduces` and says "products" before products exist — the description text is the intent's own wording (products arrive in Epic 4); other public routes carry no `@ApiQuery` either.
  - `[low]` `[reject]` (blind) The spec file lives in the library while importing backend code — `vitest.config.ts` only includes `brand-hub/**/*.spec.ts`, and the fixture lives there; moving it means new test infrastructure.
  - `[medium]` `[patch]` (blind) Tests never run the real Nest pipeline — same root cause as the verification-gap wiring finding; patched together with it.
  - `[low]` `[reject]` (blind) No SDK or external docs update — external docs are deferred by the intent (NFR-B10); the SDK wraps posting, not every route.
  - `[low]` `[patch]` (edge) A rejected `build()` leaves no log line — wrapped the build in try/catch that logs `status=500 bytes=0` and rethrows, with a test.
  - `[low]` `[reject]` (edge) Refused requests before the controller are not logged — grouped with the blind logging row; same reason.
  - `[false]` `[reject]` (edge) IP fallback branch is dead so guessing is never rate limited — grouped with the rate-limit defer; the dead branch claim is the duplication row.
  - `[false]` `[reject]` (edge) Literal `"Bearer"` header sent to the DB lookup — same as the blind `"Bearer "` row; outcome is still 401.
  - `[false]` `[reject]` (edge) A bare credential with surrounding whitespace fails while the Bearer form is trimmed — the intent requires bare values to keep today's behavior exactly, which never trimmed.
  - `[low]` `[patch]` (edge) `ThrottlerStorageService` instances in tests are never shut down — each test now calls `onApplicationShutdown()`.
  - `[false]` `[reject]` (edge) Repeated `download` arrives as an array and is ignored — `?download=1&download=1` is not a contract the intent defines; the export is still the right Organization's, only inline.
  - `[false]` `[reject]` (edge, claim) "log each call" not met — the Boundaries define the line as carrying the Organization id, which refused calls do not have; handled calls including the new 500 are logged.

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all specs pass.
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: no new errors (7 already exist elsewhere).

**Manual checks (if no CLI):**
- With the backend running, `curl -H "Authorization: Bearer <key>" localhost:3000/public/v1/context/export` returns the Markdown. Adding `-H "x-postiz-org: x"` returns 400.

## Auto Run Result

Status: done

**Summary:** `GET /public/v1/context/export` returns `BrandContextService.build(orgId)` as `text/markdown` for the Organization that owns the API key or `pos_` token. A dedicated middleware refuses `x-postiz-org` and `x-postiz-include-deleted` with 400 before public auth runs. `PublicAuthMiddleware` now accepts a `Bearer ` prefix on every public route, and bare credentials behave as before. A deleted Organization gets 401. The route is throttled to 60 calls per minute per Organization (`ThrottlerOrgGuard`) and logs one content-free line per handled call. The OAuth consent screen gains a translated brand-context line.

**Files changed:**
- `apps/backend/src/public-api/routes/v1/public.context.controller.ts`: new export route, with the deleted-org 401, the headers, `download=1`, the 500 log line and Swagger text.
- `apps/backend/src/services/auth/refuse.tenant.override.middleware.ts`: new middleware that returns 400 on the tenant-override headers.
- `apps/backend/src/services/auth/public.auth.middleware.ts`: strips `Bearer ` with `extractBearerToken`.
- `apps/backend/src/public-api/public.api.module.ts`: registers the controller under `MCP_ONLY`, with its own middleware chain.
- `libraries/nestjs-libraries/src/throttler/throttler.provider.ts`: new `ThrottlerOrgGuard`, keyed `org_<id>`.
- `apps/frontend/src/components/oauth/authorize.component.tsx`, plus the `en` and `pt` `translation.json` files: the consent line `oauth_scope_brand_context`.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/public.context.spec.ts`: 38 tests covering every matrix row, the module wiring, `MCP_ONLY`, the logs and the throttle.

**Review findings:** 26 findings.
- 4 patched, as 3 fixes. A `configure()` wiring test, which also covers the "tests never run the Nest pipeline" finding. A 500 log line when `build()` fails. Shutdown of the throttler storage in tests.
- 2 deferred to the `deferred` frontmatter list. CI does not run `test:brand-hub`, which now also guards shared auth. Credential guessing on the public API is not rate limited, which predates this story.
- 20 rejected, each with its reason in the triage log above. The main ones:
  - The OAuth scope exposure: Postiz OAuth has no scopes, and the human-approved matrix has `pos_` tokens read the export.
  - The deleted-org check being in the controller, which the intent requires.
  - Logging of refused calls: they carry no Organization id, and the intent allows no other change to auth.
  - Translations in en and pt only, which the intent decided.
  - Other low-value nits.

**Follow-up review recommended:** false. The patched entries were 2 medium, from one shared root cause (wiring test), plus 2 low; no high. The only medium patch adds test coverage and changes no behavior.

**Verification:**
- `vitest run --config vitest.config.ts`: 3 files, 93 tests pass.
- `tsc` on the backend: the same 7 errors as before, all in untouched files.
- The `code-review` skill (medium) and a pattern-check subagent found nothing in this story to change; their in-scope findings are all mandated by the frozen intent.
- End-to-end with the backend on port 3100, because another backend process already held port 3000:
  - The route is mapped.
  - Without a key: 401 "No API Key found".
  - A wrong bare key and a wrong Bearer key: 401 "Invalid API key".
  - A wrong `Bearer pos_` token: 401 "Invalid OAuth token".
  - `x-postiz-org`: 400.
  - `x-postiz-include-deleted: false`: 400.
  - `is-connected` keeps its bare-key responses.
  - The authenticated 200 and 429 rows were not exercised over HTTP, because reading an API key from the dev database was denied. The unit specs cover them.

**Residual risks:**
- Bearer acceptance now applies to every public route, as the intent asks.
- OAuth apps authorized before this change can read the brand context.
- 429 and middleware refusals leave no export log line.
- Under `MCP_ONLY`, the middlewares stay bound to the unregistered path, the same as the existing line.
