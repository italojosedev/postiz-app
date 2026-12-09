---
review: reality-check
target: ../ARCHITECTURE-SPINE.md
date: 2026-12-01
lens: "Every committed decision was verified against the web, the existing project or the installed packages, not asserted from training data"
verdict: "The Stack versions are accurate, but two load-bearing decisions (the 'refuse if sanitizing changed it' SVG rule and Mastra approval through the installed CopilotKit/AG-UI bridge) fail when tested against the real packages, and several others rest on project facts the spine did not check."
counts: { critical: 2, high: 3, medium: 5, low: 4 }
---

# Reality-check review: Brand Hub Architecture Spine

Method: I compared each claim with root `package.json`, `pnpm-lock.yaml` and the hoisted `node_modules` (`.npmrc` has `node-linker=hoisted`), read the type definitions and dist code of the packages involved, ran small Node probes against the installed `isomorphic-dompurify` and `marked`, and ran `npm view` / `npm pack` against the registry on 2026-12-01.

## Stack table: what was confirmed

| Spine says | Installed (node_modules) | Declared (package.json) | Latest on npm | Status |
| --- | --- | --- | --- | --- |
| NestJS core 11.2.7 | 11.2.7 | `11.2.7` | not checked | OK |
| Prisma / @prisma/client 6.5.0 | 6.5.0 | `6.5.0` (+ `pnpm dlx prisma@6.5.0 db push`) | not checked | OK |
| @nestjs/throttler ^6.5.0 | 6.5.0 | `^6.5.0` | 6.8.0 | OK |
| @mastra/core 1.67.0 | 1.67.0 | `^1.67.0` | 1.86.0 | OK |
| isomorphic-dompurify 3.10.0 (dompurify 3.4.17) | 3.10.0 / 3.4.17 | `^3.10.0` | 4.9.0 / 3.5.0 | OK (a major behind, see L-1) |
| marked 16.4.2 (transitive) | 16.4.2 hoisted (via mermaid and streamdown); 12.0.2 nested under `@copilotkit/web-inspector` | not declared | 18.4.0 | OK, see L-2 |
| class-validator ^0.14.1 | 0.14.4 | `^0.14.1` | not checked | OK |
| React 19.2.4 | 19.2.4 | `19.2.4` | not checked | OK |
| Vite ^8.3.5 | 8.3.5 | `^8.3.5` | not checked | OK |
| *(missing)* @copilotkit/* | 1.72.0 | `1.72.0` | runtime 1.91.0 | **Not listed, but AD-9 and AD-12 depend on it** |
| *(missing)* @ag-ui/mastra | 1.1.4 | `^1.1.4` | 2.1.0 | **Not listed, and it blocks AD-12 (C-2)** |
| *(missing)* @mastra/mcp | 1.18.0 | `^1.18.0` | not checked | Not listed (AD-12 MCP tool) |
| *(missing)* Node | 22.23.4 (Dockerfile, `engines`) | — | — | Not listed. It matters for `marked` (ESM-only) |

Every pinned version matches the repo. The gaps are the packages the spine depends on but does not list.

---

## Critical

### C-1: "Refuse if sanitizing changed it" refuses nearly every real SVG
- **Location:** AD-6, SVG bullet ("It is refused if sanitizing changed it ...").
- **Evidence:** I ran a probe with the installed `isomorphic-dompurify` 3.10.0 and `{ USE_PROFILES: { svg: true, svgFilters: true } }`. DOMPurify parses as HTML and re-serializes, so the output string differs from the input even when nothing unsafe was removed:
  - A minimal SVG with a self-closing `<path .../>` comes back as `<path ...></path>`, so it is "changed". This is how Figma, Illustrator and most optimizers write SVG.
  - An `<?xml ...?>` declaration and `<!-- Generator: Adobe Illustrator -->` comments are dropped, so it is "changed".
  - Inkscape `sodipodi:*` / `inkscape:*` elements and attributes are removed, so it is "changed".
  - `<use xlink:href="#id">` is **removed** by the SVG profile (verified: `DOMPurify.removed` lists `use`). Logos that reuse symbols lose shapes, so they are "changed".
  - Only an input that is already in DOMPurify's own serialized form (`<path ...></path>`, no prolog) came back identical.
  - String equality therefore refuses almost every logo a user would upload. The rule is not workable as written.
- **Fix:**
  - Decide on what DOMPurify actually removed, not on string equality. `DOMPurify.removed` works through the isomorphic wrapper. It always holds one wrapper `BODY` entry, which must be ignored. Refuse when any other element or attribute was removed (`script`, `on*`, `javascript:` href, `foreignObject`, `use`).
  - Store the **sanitized output** as `svgContent`.
  - Say whether `<use>` with an internal `#fragment` should be allowed through `ADD_TAGS`, or refused with a clear message.
  - Optionally use `PARSER_MEDIA_TYPE: 'application/xhtml+xml'` to keep XML semantics, and pin that choice in the spine.
  - Keep the explicit `<image>` refusal: the probe confirmed DOMPurify **keeps** `<image href="https://...">` under the SVG profile, so that check is needed.

### C-2: Mastra `requireApproval` is silently dropped by the installed `@ag-ui/mastra` 1.1.4 bridge, which would break scheduling and deleting through the Agent
- **Location:** AD-12 "Approval"; Deferred bullet "How the CopilotKit UI renders approval prompts".
- **Evidence:**
  - `@mastra/core` 1.67.0 supports `requireApproval` (`dist/tools/types.d.ts:559`). When a call is gated, it emits a `tool-call-approval` chunk and suspends the run (`dist/agent-Dk0N0Nlg.js:27227`). It resumes through `approveToolCall` / `declineToolCall`, or `resume` with `{ approved }`.
  - `apps/backend/src/api/routes/copilot.controller.ts` bridges the Agent to CopilotKit through `MastraAgent.getLocalAgents` from `@ag-ui/mastra`. The installed 1.1.4 dist handles `tool-call-suspended` only. It contains **no** `tool-call-approval` handling (grep: 0 matches).
  - `@ag-ui/mastra` 1.1.6 and 2.x do handle `tool-call-approval`, mapping it to an interrupt like `tool-call-suspended`:
    - 1.1.6 has peer `@copilotkit/runtime ^1.60.1`, which is compatible with the installed 1.72.0.
    - 2.x requires `@copilotkit/runtime ^1.76.0`.
  - With the spine as written, the first `integrationSchedulePostTool` or `deletePostTool` call in an Agent chat suspends, and the UI never sees a prompt. That is a regression in production behaviour, not a deferrable UI detail.
- **Fix:**
  - Add `@ag-ui/mastra >= 1.1.6` (lockfile bump; `^1.1.4` already allows it) to the Stack table and AD-12.
  - Move "render and answer the approval interrupt in `agent.chat.tsx`" out of Deferred and into AD-12 as a requirement that ships with the flag.
  - Verify end to end that approve and decline resume the run through `resumeStream` with `{ approved: true|false }`.

## High

### H-1: The `x-loaded-org` header is not in the backend CORS allow-list
- **Location:** AD-9.
- **Evidence:**
  - `apps/backend/src/main.ts:28-37` lists the request headers that are allowed explicitly: `Content-Type, Authorization, auth, showorg, impersonate, x-postiz-org, x-postiz-include-deleted, x-copilotkit-runtime-client-gql-version`.
  - AD-9 adds `x-loaded-org` to **every** request from the shared fetch layer and to the CopilotKit client.
  - Where the frontend and backend are on different origins, the browser preflight will reject every request (not only Brand Hub ones). That breaks the whole app.
  - On the positive side, the `[ASSUMPTION: CopilotKit runtime client accepts custom headers]` is **confirmed**: `@copilotkit/react-core` 1.72.0 `<CopilotKit headers?: Record<string,string> | (() => Record<string,string>)>`.
- **Fix:**
  - Add `x-loaded-org` to `allowedHeaders` in `main.ts`.
  - Check that `copilotCors()` in `copilot.controller.ts`, which writes its own CORS headers, does not need it as well.
  - Remove the `[ASSUMPTION]` tag and cite the prop.

### H-2: `IUploadProvider` has no binary read, no keyed binary write, and the storage is already public
- **Location:** AD-6 "Raster" and "Serving"; Deployment note on the R2 CDN lag.
- **Evidence** (`libraries/nestjs-libraries/src/upload/`):
  - The required methods are `uploadSimple`, `uploadFile` and `uploadStream`. All of them choose their own key with `makeId` (Cloudflare), or `Math.random` hex under `/YYYY/MM/DD` (Local).
  - The optional `writeFile(fileName, body: string, ...)` and `readFile(fileName): Promise<string>` take a caller-supplied key, but only for **text**. They exist **only on `CloudflareStorage`**: `LocalStorage` implements neither.
  - Nothing streams binary back. "Raster is streamed from the provider" therefore needs a new interface method on both providers, not just "an additive way to accept a caller-supplied key".
  - `CloudflareStorage.removeFile` deletes `filePath.split('/').pop()`. A key containing `/` (for example `brand/<org>/<token>.png`) would delete the wrong object, or nothing.
  - Both backends are publicly readable:
    - R2 uploads use `ACL: 'public-read'` and `publicUrl()`.
    - Local files are served at `FRONTEND_URL/uploads/...`.
    - So the object is reachable without the token route, and it is not covered by the AD-6 CSP or `nosniff` headers. The 404-after-delete guarantee depends only on the key being unguessable.
  - The R2 "CDN edge lag" note only applies if public bucket URLs are handed out. AD-6 says they are not, so the note contradicts the serving rule.
- **Fix:**
  - Specify the provider additions: a keyed binary put, for example `uploadBuffer(key, buffer, mime)`, and a binary read stream, for example `readStream(key)`, implemented in **both** `LocalStorage` and `CloudflareStorage`.
  - Require flat keys made from `crypto.randomBytes`, with no `/`.
  - State explicitly that the public provider URL exists. Either accept that and keep keys unguessable, or decide on a non-public prefix.
  - Remove or reword the CDN-lag note.

### H-3: AD-2 requires tests, but the repo has no working test harness
- **Location:** AD-2 ("Every read path has a test that seeds two Organizations").
- **Evidence:**
  - `git ls-files` finds **no** `*.spec.ts` / `*.test.ts` files.
  - Root `jest.config.ts` calls `getJestProjects()` from `@nx/jest`, which is **not installed** (`node_modules/@nx` is absent).
  - `package.json` `test` runs `jest` 29, which cannot `require()` the ESM-only `marked` 16 that AD-4 introduces, unless it is transformed or mocked.
  - `@vitest/*` 4.1.12 is installed, but nothing is configured for it.
  - The rule that guards tenant isolation therefore cannot be met with the current project, and the spine does not choose a runner.
- **Fix:**
  - Add a test-harness decision: runner (Vitest is already a devDependency), database strategy for "seeds two Organizations" (real Postgres, or Prisma mocks via `jest-mock-extended` 4, which is installed), and the location of the config.
  - Or downgrade the rule to a review checklist item, saying so explicitly.

## Medium

### M-1: The `requireApproval` form must be a per-call function reading a plain-object context, because the tool instances are shared with MCP
- **Location:** AD-12 "Approval".
- **Evidence:**
  - `load.tools.service.ts` builds tools once (`p.run()`).
  - `start.mcp.ts:72-76` hands **the same instances** (`agent.listTools()`) to `MCPServer`. A literal `requireApproval: true` would travel to MCP calls too.
  - Mastra 1.67 accepts `requireApproval: (input, ctx?: { requestContext?: Record<string, unknown> }) => boolean`. Here `requestContext` is a **plain object**, not the `RequestContext` with `.get()`.
  - `copilot.controller.ts:93` sets `ui = 'true'`. `auth.context.ts` `checkAuth` sets `ui = 'false'` for MCP, but only inside `execute`, which runs after approval is evaluated.
- **Fix:** write the rule as `requireApproval: (_, ctx) => ctx?.requestContext?.ui === 'true'`, and note that MCP stays ungated because `ui` is absent or `'false'` there.

### M-2: The MCP tool must call `checkAuth`, and `organization` is a JSON string
- **Location:** AD-2 (Organization from `requestContext.get('organization')`); AD-12 MCP tool.
- **Evidence:**
  - On the MCP path, `organization` is only placed into `requestContext` by `checkAuth(inputData, context)` (`chat/auth.context.ts`), which every existing tool calls first (for example `delete.post.tool.ts`).
  - The value is `JSON.stringify(org)`, read as `JSON.parse(...).id`.
  - In the `instructions` callback, `load.tools.service.ts` uses `(organization && JSON.parse(organization).id) || getAuth()?.id`, because `organization` can be absent there.
- **Fix:**
  - AD-12 should state "call `checkAuth` first, then `JSON.parse(requestContext.get('organization')).id`".
  - The injection in `instructions` should use the same fallback to `getAuth()`, or state that injection is Agent-only.

### M-3: The `marked` heading walk needs a re-serialization rule and nested tokens
- **Location:** AD-4.
- **Evidence:** probe on the installed 16.4.2:
  - `marked.lexer` and the named `lexer` both exist.
  - A Setext heading lexes to `heading` with `depth: 1`, and fenced code is a `code` token whose `#` lines stay inside it, as the spine says.
  - Concatenating every top-level `token.raw` reproduces the source byte for byte.
  - Two things the spine leaves open:
    - marked has **no Markdown serializer**, so "rewrites heading tokens" must mean "rebuild the string from `raw` and substitute a new `#` line for the heading tokens".
    - Headings inside `blockquote` and `list` tokens are **children** (`> # quoted` comes back as `blockquote.tokens[0].type === 'heading'`). Stories will diverge on whether they are demoted.
  - Demoting an `h6`, or anything where `depth + offset > 6`, needs a clamp.
- **Fix:** add one line each: rebuild from `raw`; top-level only (or recursive, but chosen); clamp at 6.

### M-4: The AD-11 row lock depends on Prisma choosing a native upsert
- **Location:** AD-11, step 1 ("Upsert ... this takes the row lock").
- **Evidence:**
  - Prisma 6.5 sends `INSERT ... ON CONFLICT DO UPDATE` only when the query meets its native-upsert conditions (a single unique field in `where`, no nested writes, and so on). Otherwise it does a read followed by a create or update with no lock, where two concurrent first saves raise P2002.
  - A no-op `update: {}` risks not locking the existing row at all.
  - The spine forbids raw SQL, so `SELECT ... FOR UPDATE` is unavailable.
  - The repo does have the pattern: `PrismaTransaction` exists (`prisma.service.ts:34`) and is used by the users, subscription and clipping repositories.
- **Fix:**
  - Require that the upsert's `update` writes a real column, for example `updatedAt: new Date()`, so Postgres takes the row lock on conflict.
  - Require `where: { organizationId }` with no nested writes.
  - Retry once on P2002.
  - Confirm with Prisma query logging during the story.

### M-5: The 400 for `x-postiz-org` is mostly unreachable, because the middleware answers first
- **Location:** AD-8 ("The controller returns 400 when `x-postiz-org` or `x-postiz-include-deleted` is present").
- **Evidence:**
  - `apps/backend/src/services/auth/public.auth.middleware.ts` already handles `x-postiz-org`:
    - It returns **403** for OAuth tokens and for organizations that are not super-admin, before the controller runs.
    - For super-admin keys it **switches `req.org`** to the target organization.
  - The controller only gets to return 400 in the super-admin case. QA steps and tests written to "expect 400" will fail for ordinary keys.
  - Separately, the new controller must be added to `authenticatedController` in `public.api.module.ts`, because `forRoutes(...authenticatedController)` is how the middleware is bound.
- **Fix:** state the real outcomes (403 from the middleware for ordinary keys, 400 from the controller for a super-admin override), or reject the header in the middleware for this route.

## Low

### L-1: Pick a dedicated DOMPurify instance and note the shared-hook state
- **Location:** AD-4, AD-6.
- **Evidence:**
  - `libraries/helpers/src/utils/sanitize.post.content.ts` registers a global `uponSanitizeElement` hook on the **default** `isomorphic-dompurify` instance.
  - `DOMPurify.removed` is also per-instance mutable state.
  - The wrapper supports `DOMPurify(window)` to create a fresh instance (`dist/index.js` proxy `apply`).
  - isomorphic-dompurify 4.x is current upstream, while 3.10.0 is installed. That is fine to keep, but it should be a stated choice.
- **Fix:** use a module-local instance for SVG sanitizing, and keep 3.10.0 deliberately.

### L-2: `marked` 16 is ESM-only; record the runtime dependency
- **Location:** Stack table, AD-4.
- **Evidence:**
  - `node_modules/marked/package.json` has `"type": "module"` and no `require` export.
  - The backend compiles to CommonJS (`apps/backend/tsconfig.build.json`). It works only because Node 22.23.4 supports `require(esm)`, and `apps/backend` `start` already passes `--experimental-require-module`.
  - I confirmed `require('marked').lexer` is a function at runtime.
  - The latest version is 18.4.0. Pinning 16.4.2 to match the transitive copy is reasonable.
- **Fix:** add "Node 22.23.4 (`require(esm)`)" to the Stack table, and pin `marked` to exactly `16.4.2` when promoting it, so the frontend and backend resolve the same copy.

### L-3: `NEXT_PUBLIC_BACKEND_URL` is correct, but there is an override variable
- **Location:** AD-6 export URL.
- **Evidence:**
  - The backend already uses `process.env.NEXT_PUBLIC_BACKEND_URL` for public callback and issuer URLs (`apple.provider.ts`, `oauth.service.ts`, many places in `start.mcp.ts`), so the choice is consistent.
  - However, `start.mcp.ts:99` prefers `NEXT_PUBLIC_OVERRIDE_BACKEND_URL || NEXT_PUBLIC_BACKEND_URL` for URLs handed to external hosts.
- **Fix:** state which one export URLs use. The override is the closer match for links consumed outside the app.

### L-4: The throttler decision is confirmed; record the interaction with the global guard
- **Location:** AD-8.
- **Evidence:**
  - `@nestjs/throttler` 6.5.0 `ThrottlerGuard` exposes `protected getTracker(req): Promise<string>` (`dist/throttler.guard.d.ts:19`).
  - Three subclasses that override it already exist in `throttler.provider.ts`.
  - `@Throttle({ default: { limit, ttl } })` with `ttl` in ms is the existing usage (`auth.controller.ts:304`), and the global throttler in `app.module.ts` is unnamed, which means `default`.
  - `req.org` is set by `PublicAuthMiddleware` before guards run.
  - The global `APP_GUARD` `ThrottlerBehindProxyGuard` will also read the `@Throttle` override, but it returns `true` for anything other than `POST /public/v1/posts`, so it does not double-count.
- **Fix:** none needed. Optionally add one sentence recording this.

---

## Claims verified with no issue
- `prisma db push` at startup: `pm2-run` calls `prisma-db-push`, which runs `pnpm dlx prisma@6.5.0 db push`.
- `MCP_ONLY` disables the public API controllers: `public.api.module.ts` `controllers: process.env.MCP_ONLY ? [] : [...]`.
- `UsersService.deleteAccount` exists and is the right hook point (`users.service.ts:123`). Note that it removes team members through `_organizationRepository.deleteTeamMember` directly. AD-10's "removing a member deletes grants in the same service path" must cover that repository call as well, not only the team-settings route.
- `AgentToolInterface` has `optionalOnSelfHosted` and `mcpOnly` exactly as AD-12 uses them.
- `user.orgId` exists in the frontend user context (`user.context.tsx`), and `custom.fetch.func.ts` already merges extra headers.
- Raster type sniffing from bytes is the existing pattern (`file-type` `fileTypeFromBuffer` in both providers; `image/webp` is allowed).
