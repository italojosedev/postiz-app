# Epic 2 Context: Brand context that machines can read

<!-- Compiled from planning artifacts. Edit freely. Regenerate with compile-epic-context if planning docs change. -->

## Goal

A Brand Editor writes the Organization's Brand Voice and Positioning once, as Markdown. M-Core, Claude and local scripts then fetch them as one deterministic Markdown file from `GET /public/v1/context/export`, scoped to the Organization that owns the credential, and the Context Export screen shows exactly what they receive. The epic also lays the foundation Epics 3–6 extend: the Vitest harness, the `BrandDna` schema, the snapshot and renderer, the per-Organization write lock and size cap, the stale-page guard, and read-only access for non-editors.

## Stories

- Story 2.1: Save the Brand Voice and the Positioning through the API
- Story 2.2: Build the Context Export and enforce its size cap
- Story 2.3: Fetch the Context Export from the public API
- Story 2.4: Refuse writes from a stale tab
- Story 2.5: Edit the Brand Voice and the Positioning in the Brand Hub
- Story 2.6: See and copy what the machines receive

## Requirements & Constraints

- **Tenant isolation is critical.** The Organization comes only from the session or credential, never from a body, query or path parameter. Every read and write path gets a two-Organization test proving B's data never reaches A. No cache key spans Organizations.
- **One Brand DNA per Organization**, created on the first save of any part; concurrent first saves still yield one row. "Empty" = all part columns null, via one shared helper.
- **Documents:** up to 20,000 characters each (400 with the limit stated, nothing changes). Stored byte-identical. Saving one part never writes another part's columns. Concurrent saves are last-write-wins with no error (state it in the PR).
- **Attribution:** save time plus display name only (never email); `null` when the User is gone, shown as "a former member".
- **Editors:** ADMIN/SUPERADMIN with an active (not disabled) membership. Others get 403 on writes and a read-only UI; reads need membership only.
- **Export format is a public contract:** `# {Org name, cut to 100 chars}: brand context`, `Generated {ISO-8601 UTC, seconds, Z}`, `## Brand Voice`, `## Positioning` (later epics append sections). UTF-8, LF, one blank line between blocks, one trailing newline. Empty sections omitted; nothing saved → title and `Generated` only. Same data → output differs only in `Generated`. User headings demoted two levels (max `######`), Setext → ATX, code fences and tables unchanged; no user text can yield a `#`/`##` line outside code. Fixed headings stay English. The addendum example is the reference.
- **Size cap 60,000 characters:** size = code points of the body excluding title and `Generated`, from one exported helper. A write is refused (400, stating current size and cap) only if the new size exceeds the cap *and* is larger than the current size. UIs show the server's size and warn above 80%; the client never computes it.
- **Export Endpoint:** API key or OAuth `pos_` token, bare or `Bearer `. 401 for missing/wrong/rotated/revoked credentials or a deleted Organization (including a `pos_` token of one). No subscription → same refusal as the rest of the public API. 400 when `x-postiz-org` or `x-postiz-include-deleted` is present, even for a super-admin key. 200 `text/markdown; charset=utf-8`, `Cache-Control: no-store`, `Vary: Authorization`; `?download=1` adds `Content-Disposition: attachment; filename="brand-context.md"`; other query params ignored. 60 req/min per Organization, then 429. p95 ≤ 300 ms.
- **Logging:** Organization id, channel (`endpoint`), status, byte size — never content, never keys. No brand content in Sentry breadcrumbs or request-body capture.
- **No breakage:** a bare key and bare `pos_` token on `/public/v1/posts` behave as before (regression test). Schema is additive via `prisma db push`, no data migration.
- **Responses** never include the API key or Organization fields other than name, nor raw Prisma rows; writes use a minimal `select`.
- **Launch gate:** the OAuth consent component and public API docs state that authorized apps can read brand context.

## Technical Decisions

- **Layout mirrors `signatures`:** DTOs in `libraries/nestjs-libraries/src/dtos/brand-hub/`; logic in `libraries/nestjs-libraries/src/database/prisma/brand-hub/` (`brand.snapshot.ts`, `brand-hub.repository.ts`, `brand-hub.service.ts`, `brand.context.service.ts`) registered in `database.module.ts`; `brand-hub.controller.ts` in `api.module.ts`; `public-api/routes/v1/public.context.controller.ts` in `public.api.module.ts`. Only the repository calls Prisma; `BrandContextService` never writes.
- **Schema:** `BrandDna` with `organizationId @unique`, `brandVoiceMd?`, `positioningMd?`, `revision Int @default(0)`, nullable `brandVoiceUpdatedAt/ById` and `positioningUpdatedAt/ById` (`onDelete: SetNull` to User). `Organization`/`User` get back-relations only. Visual Identity columns come in Epic 3.
- **Repository:** every method takes `organizationId` first and scopes every where/create/connect/include by it.
- **One snapshot, one renderer:** `loadSnapshot(orgId, tx?)` is the only builder of `BrandSnapshot` (org name via `select: { name: true }`). `render(snapshot)` is pure with an injected clock; `build(orgId) = render(loadSnapshot(orgId))`. Endpoint, screen and cap check (later Agent/MCP) all use it.
- **Markdown via `marked.lexer`, never regex:** top-level `heading` tokens are rewritten as ATX at `min(depth + n, 6)`; other tokens are emitted from `raw`. `marked` becomes a direct dependency pinned to exactly `16.4.2`.
- **Write lock:** `withOrgWriteLock(orgId, fn)` is the only transaction entry: upsert `BrandDna` (`where: { organizationId }`, no nested writes, retry once on P2002), increment `revision` for the row lock, then `fn(tx)` loads the snapshot, applies the change in memory, renders to check the cap, and writes via `tx`. DTO validation runs before the lock.
- **Permissions:** `BrandHubService.assertCanEdit(organizationId, userId)` is the only editor check (403); every mutation calls it. No `@CheckPolicies` for editor logic.
- **App routes:** `GET /brand-hub`; `PUT /brand-hub/brand-voice` and `PUT /brand-hub/positioning` with `{ markdown }`; `GET /brand-hub/export` → `{ markdown, chars, cap, tokensApprox, included }` (word count from one shared helper); `GET /brand-hub/permissions` → `{ canEdit, canManageEditors }`.
- **Errors:** `HttpException` with a user-facing message: 400 validation/cap, 403 non-editor, 404 other tenant, 409 stale page, 429 throttled. Multi-field: `{ message, errors: [{ path, message }] }`.
- **Public auth:** `RefuseTenantOverrideMiddleware` runs before `PublicAuthMiddleware` for the export controller only. `PublicAuthMiddleware` strips `Bearer ` for all routes via `extractBearerToken`, before the `pos_`/key lookup.
- **Throttle:** `ThrottlerOrgGuard` in `throttler.provider.ts`, a separate named throttler keyed `org_<id>` (60/60s); it must not share the `${org.id}_other` bucket or change `API_LIMIT`.
- **Stale guard:** the frontend freezes `orgId` from the first `/user/self` into a module-level value that nothing overwrites; `custom.fetch.func.ts` sends it as `x-loaded-org`. Add the header to CORS in `apps/backend/src/main.ts` and `copilotCors()`. `@RequireLoadedOrg()` (`LoadedOrgGuard`) on every Brand Hub mutation and `GET /brand-hub/export`: missing or mismatched → 409. The header never selects the Organization.
- **Tests:** Vitest 4.1.12 config scoped to `libraries/nestjs-libraries/src/database/prisma/brand-hub/**/*.spec.ts` and `libraries/helpers/src/utils/accept.svg.spec.ts`, root `pnpm` script, real Postgres from `DATABASE_URL`; the two-Organization fixture lives there. `render` runs without a DB.
- **Frontend:** route `apps/frontend/src/app/(app)/(site)/brand/`, components `apps/frontend/src/components/brand-hub/`. One named SWR hook per call via `useFetch`; every save revalidates the export key. Strings via `useT` (en + pt). Preview: `marked` then `isomorphic-dompurify`, so raw HTML never executes.

## UX & Interaction Patterns

- "Brand" nav item between Media and Billing in `top.menu.tsx`, opening `/brand` titled "Brand Hub" with a secondary menu: Visual Identity, Brand Voice, Positioning, Products, Context Export. Not-yet-built entries show their empty state.
- Editors (Doop `BK8gBWRVWi`, `v6gXh7tMOh`; empty `aVMRqSJKPi`, `E4d4VEzm7n`): split Markdown/preview; toolbar H1, H2, B, I plus list (Voice) or table (Positioning); footer with words, characters, server export size (warn > 80%) and "Last saved {date} by {name}". Discard is local; leaving with unsaved changes confirms; a refusal shows a warning toast and keeps the text.
- Read-only when `canEdit` is false: no Save, Discard or toolbar.
- Context Export (`dBEV16TqSJ`): Endpoint card (GET chip, URL, Copy URL, Copy curl with `Authorization: Bearer <YOUR_API_KEY>`, hint "Send your API key as a Bearer token. You can find it under Settings > Agents / Dev."); Included card with section sizes; Preview card with `brand-context.md`, size, approximate tokens, Copy Markdown, Download .md; note that listed URLs are publicly reachable.
- Empty export (`lWVZiPcmJi`): "Write it" / "Set it up" links, "Nothing to export yet", Copy and Download disabled, hint "The endpoint already works. It returns an empty file until a section is filled in."
- One 409 handler in the `useFetch` layer shows "Your active organization changed. Reload to continue." with a reload action; screens never handle 409 themselves.

## Cross-Story Dependencies

- 2.1 provides the harness, fixture, schema, write lock and `assertCanEdit` that every later story uses.
- 2.2 provides `BrandSnapshot`, `render`/`build`, the size helper and `GET /brand-hub/export`, consumed by 2.3, 2.5 and 2.6.
- 2.4 guards the 2.1 mutations and the 2.2 export read; its 409 handler serves 2.5 and 2.6.
- Later epics extend this base: Epic 3 adds Visual Identity, Epic 4 adds Products (and re-measures p95 with 50 Products), Epic 5 adds grants to `assertCanEdit`, Epic 6 reuses `build`, `x-loaded-org` and the `org_<id>` throttle.
