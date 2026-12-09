---
name: 'Brand Hub'
type: architecture-spine
purpose: build-substrate
altitude: feature
paradigm: 'layered (Controller → Service → Repository) inside the existing NestJS modular monolith'
scope: 'Brand Hub slice of Postiz: Brand DNA, Products, Brand Files, Brand Editor Rule, Context Export (endpoint, preview, Agent, MCP)'
status: final
created: '2026-12-01'
updated: '2026-12-01'
binds: [FR-1, FR-2, FR-3, FR-4, FR-5, FR-6, FR-7, FR-8, FR-9, FR-10, FR-11, FR-12, FR-13, FR-14, FR-15, FR-16, FR-17, FR-18, FR-19, FR-20, FR-21, FR-22, FR-23, FR-24, FR-25, FR-26, FR-27, FR-28, NFR-1, NFR-2, NFR-3, NFR-4, NFR-5, NFR-6, NFR-7, NFR-8, NFR-9, NFR-10]
sources:
  - _bmad-output/planning-artifacts/prds/prd-brand-hub-2026-12-01/prd.md
  - _bmad-output/planning-artifacts/prds/prd-brand-hub-2026-12-01/addendum.md
  - CLAUDE.md
companions: []
---

# Architecture Spine — Brand Hub

## Design Paradigm

The Brand Hub uses the **layered** pattern Postiz already uses, with the `signatures` feature as the template.

| Layer | Lives in |
| --- | --- |
| DTO (class-validator, shared with the frontend resolver) | `libraries/nestjs-libraries/src/dtos/brand-hub/` |
| Controller: app API | `apps/backend/src/api/routes/brand-hub.controller.ts` |
| Controller: public API | `apps/backend/src/public-api/routes/v1/public.context.controller.ts` |
| Controller: SVG file serving | `apps/backend/src/api/routes/brand-files.controller.ts`, at `/public/brand-files`, registered in **both** the normal and the `MCP_ONLY` controller lists of `api.module.ts` |
| Service, Repository, `BrandContextService`, `BrandSnapshot` | `libraries/nestjs-libraries/src/database/prisma/brand-hub/` |
| SVG acceptance (`acceptSvg`) | `libraries/helpers/src/utils/`, beside `sanitize.post.content.ts` |
| Agent and MCP | `libraries/nestjs-libraries/src/chat/` (`load.tools.service.ts`, `agent.tool.interface.ts`, `tools/brand.context.tool.ts`) |
| Frontend | route `apps/frontend/src/app/(app)/(site)/brand/`, components `apps/frontend/src/components/brand-hub/`, nav item in `top.menu.tsx` |

```mermaid
flowchart LR
  FE[Frontend /brand] -->|useFetch + x-loaded-org| C1[BrandHubController]
  EXT[M-Core / scripts / OAuth apps] -->|API key or pos_ token| MW[RefuseTenantOverride then PublicAuth]
  MW --> C2[PublicContextController]
  AG[POST /copilot/agent] --> MA[Mastra instructions]
  MCP[MCP server] --> T[brand.context.tool]
  C1 --> S[BrandHubService]
  C2 --> B[BrandContextService]
  MA --> B
  T --> B
  S --> B
  S --> R[BrandHubRepository]
  B --> R
  S --> U[IUploadProvider]
  R --> DB[(Prisma / Postgres)]
```

Dependencies point only left to right. Controllers, tools and `BrandContextService` never call Prisma; only `BrandHubRepository` does. `BrandContextService` never writes.

## Invariants & Rules

### AD-1 — Layered, mirroring `signatures` [ADOPTED]
- **Binds:** all
- **Prevents:** stories putting logic in controllers, or reaching Prisma from controllers, services or tools.
- **Rule:**
  - The path is DTO → Controller → Service → Repository, with no shortcut.
  - Server logic lives in `libraries/nestjs-libraries`.
  - Services and the repository are registered in `database.module.ts`. Controllers are registered in `api.module.ts`, except the export controller, which goes in `public.api.module.ts`.
  - Prisma only, never raw SQL.

### AD-2 — The Organization is part of every key, every write and every join
- **Binds:** FR-2, NFR-1, every repository method, the schema
- **Prevents:** a Product, BrandFile or grant being read, created, connected or included across tenants.
- **Rule:**
  - Every repository method takes `organizationId` as its first argument.
  - Every Prisma `where`, `create`, `connect` and nested `include`/`select` filters by it, together with `deletedAt: null` where the model has that column.
  - The schema enforces it too:
    - `Product` has `@@unique([id, organizationId])`;
    - `BrandFile.product` relates on `[productId, organizationId]` → `Product[id, organizationId]`, so a file cannot point to another tenant's Product.
  - The Organization comes only from `@GetOrgFromRequest()` on the server, or from `requestContext.get('organization')` in the Agent and MCP. It never comes from a body, query or path parameter.
  - Every read path has an AD-14 test that seeds two Organizations and asserts that B's data never appears in A's output.

### AD-3 — One snapshot type, one renderer
- **Binds:** FR-21, FR-23, FR-25, FR-26, FR-28
- **Prevents:** the endpoint, preview, Agent, MCP and size cap each printing or measuring a different file, and write stories each inventing their own proposed state.
- **Rule:**
  - `BrandSnapshot`, in `brand-hub/brand.snapshot.ts`, is the only in-memory shape of an Organization's brand. It holds the Organization name, the three Brand DNA parts, and the Active Products in FR-16 order with their files.
  - `BrandHubRepository.loadSnapshot(orgId, tx?)` is the only way to build one from the database.
  - `BrandContextService.render(snapshot): string` is pure. It returns the FR-21 Markdown, with the `Generated` line taken from an injected clock.
  - `build(orgId)` is `render(loadSnapshot(orgId))`. No other code formats brand Markdown.
  - Writes apply their change to a loaded snapshot in memory, then call `render` to check FR-28.
  - The Context Export screen, the Export Endpoint, the Agent and the MCP tool all call `build`.

### AD-4 — Markdown is handled with `marked`, never with regex
- **Binds:** FR-4, FR-21, NFR-5
- **Prevents:** a hand-written heading scanner that diverges on Setext headings, code fences or tables, and a preview that treats Markdown differently from the export.
- **Rule:**
  - `render` demotes headings by walking the top-level tokens of `marked.lexer`:
    - each `heading` token is rewritten as `#` repeated min(depth + n, 6) times, followed by its text, so Setext headings become ATX;
    - every other token is emitted from its own `raw`, unchanged, so code fences are untouched.
  - Headings inside block quotes or lists are not top-level tokens, so they stay as typed. `[ASSUMPTION]`
  - The frontend preview renders with `marked`, then passes the HTML through `isomorphic-dompurify` before inserting it.
  - Stored text is never transformed (FR-6).

### AD-5 — Data model
- **Binds:** FR-1, FR-3, FR-7–FR-19, FR-22
- **Prevents:** file URLs scattered inside JSON with no owner to delete them, and stories inventing different shapes for the same entity.
- **Rule:**
  - `BrandDna` — one per Organization (`organizationId @unique`):
    - `brandVoiceMd`, `positioningMd`;
    - `visualIdentity Json` holding **only colors and fonts**: `{ v: 1, colors: {primary…text}, fonts: {headings:{family,weight}, body:{…}} }`;
    - `revision Int` (AD-11);
    - per-part `brandVoiceUpdatedAt/ById`, `positioningUpdatedAt/ById`, `visualIdentityUpdatedAt/ById`.
  - `Product`: `organizationId`, `name`, `description`, `valuePropositionMd`, `active`, `updatedById`, `createdAt`, `updatedAt`, `deletedAt`, and `@@unique([id, organizationId])`.
  - `BrandFile` — every Brand Hub file:
    - `organizationId`, `productId?`;
    - `slot`, an enum: `LOGO_PRIMARY`, `LOGO_ICON`, `LOGO_LIGHT`, `LOGO_MONO`, `ELEMENT`, `PRODUCT_REFERENCE`, `PRODUCT_CUTOUT`;
    - `name`, `contentType`, `createdAt`;
    - for SVG: `svgToken?` (unique) and `svgContent?`;
    - for raster: `storagePath?` and `publicUrl?`;
    - no `deletedAt`, because rows are hard-deleted (AD-7).
  - `BrandEditorGrant`: `organizationId` and exactly one of `role` or `userId`, unique per combination.
  - Models are PascalCase, columns camelCase, ids `String @id @default(uuid())`, and there is no `@@map`.
  - Schema changes are additive only and applied by the existing `prisma db push`. `Organization` and `User` gain back-relations only.

### AD-6 — How files are accepted, stored and served
- **Binds:** FR-7, FR-8, FR-11, FR-15, FR-22, NFR-5
- **Prevents:** SVGs that carry script, SVGs served from the app origin, guessable file names, and one story using Media while another does not.
- **Rule:**
  - Brand Hub files never go through `MediaService` or the `Media` table.
  - **SVG** — `acceptSvg(text)` is the only acceptance path:
    - it runs `isomorphic-dompurify` with the SVG profile;
    - it refuses the file when `DOMPurify.removed` lists anything other than the wrapper `BODY` entry;
    - it also refuses `<image>`, `<feImage>`, `foreignObject`, any `href`/`xlink:href` that does not start with `#`, any CSS `url(` that is not `#…`, and any file over 200 KB;
    - it returns the sanitized output, which is what `svgContent` stores.
  - `svgToken` is 32 bytes from `crypto.randomBytes`, encoded as base64url. The export URL is `${NEXT_PUBLIC_BACKEND_URL}/public/brand-files/<svgToken>.svg`, always built from `NEXT_PUBLIC_BACKEND_URL` and never from `NEXT_PUBLIC_OVERRIDE_BACKEND_URL`.
  - **Raster** — PNG, JPG or WebP, at most 10 MB, with the type sniffed from the bytes:
    - it is uploaded through `IUploadProvider.uploadFile`;
    - the returned path and URL are stored in `storagePath` and `publicUrl`, and the export lists `publicUrl`;
    - `CloudflareStorage` switches from `makeId(10)` to 16 bytes from `crypto.randomBytes`, hex-encoded, for **all** new uploads. Local storage already generates 32 hex characters.
    - Existing URLs are unaffected, and the provider interface does not change.
  - **SVG serving** — `GET /public/brand-files/:token.svg` needs no auth and is throttled by IP with `ThrottlerRealIpGuard`:
    - it returns 404 when the token is unknown or the owning Organization has `deletedAt` set;
    - otherwise it returns `svgContent` with `Content-Type: image/svg+xml`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` and `Cache-Control: public, max-age=300`.

### AD-7 — Deleting content deletes its files
- **Binds:** FR-14, FR-22
- **Prevents:** files that stay reachable after the UI says they were removed, and files orphaned by a refused save.
- **Rule:**
  - These actions hard-delete the affected `BrandFile` rows inside the write transaction:
    - removing a Product Asset;
    - replacing or clearing a Logo Slot;
    - replacing or removing a Graphic Element;
    - soft-deleting a Product.
  - After commit, the service calls `removeFile(storagePath)` for the raster rows. A failure is logged and does not undo the deletion.
  - When a save is refused (by validation or FR-28), the raster files uploaded for it are removed in that request's error path.
  - `UsersService.deleteAccount` calls `BrandHubService.purgeOrganization(orgId)` before `deleteOrganization`. The call is wrapped so that a failure is logged and never blocks account deletion.
  - Deleted SVGs stop resolving at once, because the route checks the database. Deleted raster files may stay cached at the CDN edge for the provider's cache TTL. That is the documented lag of FR-22.

### AD-8 — Export route and authentication
- **Binds:** FR-20, NFR-2, NFR-4, NFR-8
- **Prevents:** the export honoring tenant overrides (the middleware swaps `req.org` before any controller runs), a `Bearer` change that alters other routes, and caches that mix tenants.
- **Rule:**
  - `GET /public/v1/context/export` is handled by `PublicContextController` in `public.api.module.ts`.
  - For this controller only, the module applies `RefuseTenantOverrideMiddleware` and then `PublicAuthMiddleware`, in that order. The first returns 400 when `x-postiz-org` or `x-postiz-include-deleted` is present.
  - `PublicAuthMiddleware` gets one additive change for all routes: it strips a leading `Bearer ` before the existing `pos_` or API key lookup. A bare value behaves exactly as today.
  - Response headers:
    - always `Content-Type: text/markdown; charset=utf-8`, `Cache-Control: no-store` and `Vary: Authorization`;
    - with `download=1`, also `Content-Disposition: attachment; filename="brand-context.md"`.
  - `ThrottlerOrgGuard` — a `ThrottlerGuard` subclass in `throttler.provider.ts`, keyed `org_<id>` — applies `@Throttle({ default: { limit: 60, ttl: 60000 } })`.
  - Every Export Endpoint and MCP Brand Context call logs the Organization id, the channel (`endpoint` or `mcp`), the status and the byte size. It never logs the content.

### AD-9 — Stale page guard through `x-loaded-org`
- **Binds:** FR-27
- **Prevents:** a tab still showing Organization A writing into B. The `showorg` cookie is shared across tabs, and `mutate('/user/self')` refreshes `user.orgId` in a stale tab.
- **Rule:**
  - **Frontend:**
    - the id is captured **once**, at app bootstrap, from the first `/user/self` response, into a module-level value that no later fetch or `mutate` overwrites;
    - `custom.fetch.func.ts` sends it as `x-loaded-org`, and so does `<CopilotKit headers>`.
  - **CORS:** `x-loaded-org` is added to `allowedHeaders` in `apps/backend/src/main.ts` and in `copilotCors()`.
  - **Server:** `LoadedOrgGuard` (decorator `@RequireLoadedOrg()`) guards every Brand Hub mutation and `POST /copilot/agent`. If the header is missing or differs from `req.org.id`, it returns 409 with the FR-27 message.
  - The header is a precondition only. It never selects the Organization.

### AD-10 — Who may edit is decided in one place
- **Binds:** FR-17, FR-18, FR-19
- **Prevents:** stories reading the role from `req.org.users[0]`, whose shape differs on the public API, and grants that outlive their membership.
- **Rule:**
  - `BrandHubService.assertCanEdit(organizationId, userId)` makes the decision and throws 403 when the user cannot edit.
  - A user can edit when they have an active (not `disabled`) `UserOrganization` and at least one of: an ADMIN or SUPERADMIN role, a grant for their role, or a grant for their user id. A grant without an active membership counts for nothing.
  - Every mutation calls it.
  - `GET /brand-hub/permissions` returns `{ canEdit, canManageEditors }`. Only ADMIN and SUPERADMIN get `canManageEditors`.
  - Reads need membership only. `@CheckPolicies` is not used for Brand Editor logic.
  - Removing a member deletes their grants in the same service path.

### AD-11 — Writes are serialized per Organization, and the cap is checked before writing
- **Binds:** FR-1, FR-12, FR-28
- **Prevents:** two concurrent first saves creating two `BrandDna` rows, two concurrent writes passing the cap together, and an unclear owner for the transaction.
- **Rule:**
  - `BrandHubRepository.withOrgWriteLock(orgId, fn)` is the only transaction entry point. Inside one `prisma.$transaction`, it:
    1. upserts the `BrandDna` row;
    2. runs `update … { revision: { increment: 1 } }` on it, which takes the row lock;
    3. calls `fn(tx)`.
  - Inside `fn`, the service:
    1. loads the snapshot with `tx`;
    2. applies the change in memory;
    3. calls `BrandContextService.render` and refuses with 400 if the output is over 60,000 characters;
    4. writes through repository methods that take `tx`.
  - DTO validation and every Visual Identity check run before `withOrgWriteLock`, so an invalid kit never takes the lock (all or nothing, FR-12).
  - Storage provider calls stay outside the transaction: uploads happen before it, and removals after commit (AD-7).

### AD-12 — Agent injection and MCP tool
- **Binds:** FR-25, FR-26, NFR-6, NFR-10
- **Prevents:** brand text reaching the Agent from any source other than the renderer, destructive tools running on injected text, tool names hard-coded in generic code, and the relay breaking older self-hosted instances.
- **Rule:**
  - **Injection:** the `instructions` callback in `load.tools.service.ts`:
    - reads `requestContext.get('organization')` and calls `BrandContextService.build`;
    - appends the result between `<brand_context>` and `</brand_context>`, with the FR-25 framing;
    - truncates at the last `##` boundary if the result is over budget;
    - appends nothing when the Brand Hub is empty.
  - **Destructive tools:**
    - `AgentToolInterface` gains `destructive?: boolean`. When `requestContext 'ui' === 'true'`, the loader sets Mastra `requireApproval: true` on every destructive tool. Direct MCP tool calls are unchanged.
    - `deletePostTool`, `postAttachmentsTool`, `postSettingsTool`, `integrationSchedulePostTool` and `triggerTool` set `destructive = true`, and so must every future tool that deletes or changes existing data.
  - **Logging:** each Agent run logs the `*UpdatedAt` values it injected, never the content.
  - **MCP tool:** `tools/brand.context.tool.ts` implements `AgentToolInterface` with `optionalOnSelfHosted = true`. It is not `mcpOnly`, takes no arguments, and reads the Organization from `requestContext`.

### AD-13 — The Agent's approval path is upgraded first
- **Binds:** FR-25
- **Prevents:** Agent runs that stop silently because the installed bridge, `@ag-ui/mastra` 1.1.4, ignores Mastra's approval event.
- **Rule:**
  - One story upgrades `@ag-ui/mastra` to ≥ 1.1.6, which handles the event with CopilotKit runtime 1.72, and adds the approve and decline prompt to the existing Agent chat UI.
  - That story lands before the brand-injection story.
  - Until it ships, no tool sets `destructive` and the brand block is not injected.

### AD-14 — A minimal Vitest harness owns the isolation tests
- **Binds:** NFR-1, AD-2
- **Prevents:** isolation tests with nowhere to run, and each story improvising its own setup. Today the repo has no spec files, the Jest setup is broken, and Jest cannot load the ESM-only `marked` 16.
- **Rule:**
  - The first Brand Hub story adds:
    - a Vitest config scoped to `libraries/nestjs-libraries/src/database/prisma/brand-hub/**/*.spec.ts` and `libraries/helpers/src/utils/accept.svg.spec.ts`;
    - a root `pnpm` script that runs it.
  - Every later story adds its two-Organization tests there.
  - Repository tests run against a real Postgres database chosen by `DATABASE_URL`. `render` and `acceptSvg` are tested without a database.

```mermaid
flowchart TB
  subgraph Tenant boundary
    O[Organization] --- D[BrandDna 1:1]
    O --- P[Product 1:N]
    O --- F[BrandFile 1:N]
    P ---|productId + organizationId| F
    O --- G[BrandEditorGrant 1:N]
  end
```

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| App API routes | **Brand DNA:** `GET /brand-hub` returns the Brand DNA with attribution. `PUT /brand-hub/brand-voice` and `PUT /brand-hub/positioning` take `{ markdown }`. **Visual Identity:** `PUT /brand-hub/visual-identity` is one multipart request with a JSON `kit` field plus one file part per changed Logo Slot or Graphic Element; a slot with no part keeps its current file, and `clear` flags remove one. **Products:** `GET` and `POST /brand-hub/products`; `PUT` and `DELETE /brand-hub/products/:id`; `PATCH /brand-hub/products/:id/active`; `POST /brand-hub/products/:id/assets` (multipart); `DELETE /brand-hub/products/:id/assets/:fileId`. **Export:** `GET /brand-hub/export` returns `{ markdown, chars, cap, tokensApprox, included }`. **Access:** `GET /brand-hub/permissions`; `GET` and `PUT /brand-hub/editors`. |
| Naming | Files `brand-hub.*.ts`, `brand.context.*.ts`, `brand.snapshot.ts`, `accept.svg.ts`. DTO classes end in `Dto`. PRD Glossary terms are used verbatim in code identifiers. |
| Persisted formats | Colors as uppercase `#RRGGBB`. Font weight as an integer from 100 to 900. `visualIdentity.v = 1`. Markdown exactly as typed. |
| Errors | `HttpException` with a message shown to the user: 400 for validation or the cap, 403 for a non-editor, 404 for anything outside this Organization, 409 for a stale page, 429 for throttling. A refusal that covers several fields uses `{ message, errors: [{ path, message }] }`, where `path` is like `colors.accent` or `logos.monochrome`. `[ASSUMPTION]` The UI messages are the exact strings from the PRD FRs. |
| Responses | Never return a raw Prisma row from a model joined to `Organization` or `User`. Repository writes use `select`. Attribution returns the user's display name only. |
| Frontend data | SWR with one hook per call through `useFetch`. DTOs reused in `classValidatorResolver`. Tailwind tokens, never `--color-custom*`. Strings through `useT`, with en and pt entries. |
| Logging | Organization id, action and sizes only. Never brand content, SVG text or API keys. |

## Stack

| Name | Version |
| --- | --- |
| NestJS core | 11.2.7 |
| Prisma / @prisma/client | 6.5.0 |
| @nestjs/throttler | ^6.5.0 (installed) |
| @mastra/core | 1.67.0 (installed) |
| @ag-ui/mastra | ≥ 1.1.6 (upgrade from 1.1.4, AD-13) |
| @copilotkit/runtime, @copilotkit/react-core | 1.72.0 |
| isomorphic-dompurify | 3.10.0 (dompurify 3.4.17) |
| marked | 16.4.2 (promote from transitive to direct dependency) |
| class-validator | ^0.14.1 |
| Vitest | 4.1.12 (already a direct devDependency) |
| React | 19.2.4 |
| Vite | ^8.3.5 |

## Structural Seed

```text
libraries/nestjs-libraries/src/
  database/prisma/brand-hub/
    brand.snapshot.ts            # BrandSnapshot type
    brand-hub.repository.ts      # all Prisma access, organizationId-first, withOrgWriteLock, loadSnapshot
    brand-hub.service.ts         # writes, assertCanEdit, files, purgeOrganization
    brand.context.service.ts     # render(snapshot) / build(orgId)
  dtos/brand-hub/                # BrandVoiceDto, PositioningDto, VisualIdentityDto, ProductDto, EditorGrantDto
  chat/agent.tool.interface.ts   # + destructive
  chat/tools/brand.context.tool.ts
  throttler/throttler.provider.ts   # + ThrottlerOrgGuard
  upload/cloudflare.storage.ts      # CSPRNG names
libraries/helpers/src/utils/accept.svg.ts
apps/backend/src/
  main.ts                        # CORS + x-loaded-org
  api/routes/brand-hub.controller.ts
  api/routes/brand-files.controller.ts   # GET /public/brand-files/:token.svg (also mounted under MCP_ONLY)
  public-api/routes/v1/public.context.controller.ts
  services/auth/public.auth.middleware.ts   # Bearer strip
apps/frontend/src/
  app/(app)/(site)/brand/
  components/brand-hub/
```

**Deployment and operations:**
- No new service, queue, Temporal workflow or environment variable is needed.
- The schema reaches every environment through the existing `prisma db push` at startup.
- When `MCP_ONLY` is set, the public API module is off, so the Export Endpoint is unavailable. The MCP Brand Context tool and the SVG route still work.
- The Vitest isolation suite runs locally and in CI, against the database named by `DATABASE_URL`.

## Capability → Architecture Map

| Capability / Area | Lives in | Governed by |
| --- | --- | --- |
| FR-1, FR-3 Brand DNA record and attribution | `BrandHubService`, `BrandDna` | AD-5, AD-11 |
| FR-2, NFR-1 Scoping | repository, schema, tests | AD-2, AD-14 |
| FR-4–FR-6 Markdown documents | `brand-hub.controller`, frontend editors | AD-4, AD-11 |
| FR-7–FR-12 Visual Identity | multipart `PUT /brand-hub/visual-identity`, `acceptSvg` | AD-5, AD-6, AD-11 |
| FR-13–FR-16 Products | `BrandHubService`, `Product`, `BrandFile` | AD-2, AD-5, AD-6, AD-7 |
| FR-17–FR-19 Brand Editor Rule | `assertCanEdit`, `BrandEditorGrant` | AD-10 |
| FR-20 Export Endpoint | `public.context.controller`, middlewares, throttler | AD-8 |
| FR-21, FR-28 Format and cap | `BrandSnapshot`, `BrandContextService.render` | AD-3, AD-4, AD-11 |
| FR-22 Asset URLs | SVG route, provider URLs | AD-6, AD-7 |
| FR-23, FR-24 Export screen | `GET /brand-hub/export`, frontend `context-export` | AD-3 |
| FR-25, FR-26 Agent and MCP | `load.tools.service`, `brand.context.tool` | AD-12, AD-13 |
| FR-27 Stale page guard | fetch bootstrap, CORS, `LoadedOrgGuard` | AD-9 |

## Deferred

- **Agent token budget for the brand block** (PRD open question 2). The number can change without any unit diverging; AD-12 fixes only the truncation rule.
- **Font catalog** (PRD open question 3). It is a data list behind `VisualIdentityDto`.
- **Tier gating** (PRD open question 1). If decided, it is one `@CheckPolicies` section on `BrandHubController`.
- **NFR-10 consent copy and API docs.** The export story owns these copy changes, and no boundary depends on them.
- **Product ordering beyond creation order.** The PRD puts it in v2, so no position column is added now.
- **Frontend component breakdown.** It follows the Doop frames. Units share only the routes in the conventions table and the SWR keys.
