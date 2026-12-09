# Addendum — Brand Hub

## Codebase facts that constrain the design (scan of 2026-12-01)

- **Route prefix.** The backend sets no global prefix and has no `/api/v1` route. The public API is `/public/v1/...` (`apps/backend/src/public-api/routes/v1/public.integrations.controller.ts`), and that module is off when `MCP_ONLY` is set.
- **Auth.** `PublicAuthMiddleware` (`apps/backend/src/services/auth/public.auth.middleware.ts`) reads the raw `Authorization` header without stripping `Bearer `. A `pos_` prefix means an OAuth token; any other value is looked up with `getOrgByApiKey`, and the Organization is placed on `req.org`. With Stripe on and no subscription it returns 401. MCP strips `Bearer ` itself (`start.mcp.ts`).
- **Organization identity.** An Organization has no slug. The API key already identifies it, so a `workspace` query parameter would be redundant with the key.
- **Media.** Uploads accept jpeg, png, gif, webp, avif, bmp, tiff and mp4, with types sniffed from the bytes. Images are limited to 10 MB. SVG is rejected on purpose because of script-injection risk on the app origin. Brand SVGs (logos, Graphic Elements) need their own sanitized storage.
- **Throttling.** GET public routes have no throttle. `ThrottlerBehindProxyGuard` covers only POST posts and comments.
- **Downloads.** No endpoint returns `text/markdown` or `Content-Disposition` today. The streamed media proxy in `public.controller.ts` is the closest pattern.
- **AI context.** No system prompt includes Organization-specific content today. The Mastra agent is built in `chat/load.tools.service.ts`, the MCP server in `chat/start.mcp.ts`, and OpenAI calls are made in `openai/openai.service.ts`. The export would be the first per-Organization context source.
- **Permissions.** Pages use `@CheckPolicies` with `Sections`. `Sections.ADMIN` lets only ADMIN and SUPERADMIN through. The left nav is defined in `apps/frontend/src/components/layout/top.menu.tsx`.
- **Soft delete.** Media, Signatures and AutoPost use the `deletedAt` convention.

## Storage shape proposed in the brief (for architecture)

The brief named these fields. The PRD states capabilities, and the architecture decides the final names and types.

- `BrandDNA`: 1:1 with Organization (unique `organizationId`).
  - `brand_voice_md` (text)
  - `market_positioning_md` (text)
  - `visual_identity_json` (JSONB): `{ logos: {primary, icon, lightBackground, monochrome}, fonts: {headings:{family,weight}, body:{family,weight}}, colors: {primary, secondary, accent, background, surface, text}, elements: [{name, url}] }`
  - last-saved user and time for each part
- `Product`: 1:N with Organization.
  - `name`, `description`, `value_proposition_md`, `active`
  - `media_assets` (the Product Assets): either an array of `{url, kind}` or a relation to stored files
  - `deletedAt`, following the platform convention
- `BrandEditorGrant`: `organizationId`, plus either a `role` or a `userId`. FR-18 uses it.
- Files are physically deleted when the content they belong to is removed (FR-22). Names come from a CSPRNG, not `makeId`, which uses `Math.random()`.
- SVG files cannot go through the existing Media upload, which rejects SVG. They need a separate path that sanitizes them, plus serving headers that block script. Raster Product Assets can reuse the existing upload provider and its 10 MB image limit.

## Context Export example (contract reference for FR-21)

Every slot and role is filled below, so every line format appears. Empty values are left out (FR-21).

```markdown
# Postiz: brand context

Generated 2026-11-29T23:58:12Z

## Brand Voice

### Brand Voice

#### Persona

A senior marketer who also ships code: direct, practical, a little playful.

#### Tone

- Plain words, short sentences.
- Confident, never hype.

#### Never

- "Revolutionary", "game-changing", "unleash".

## Positioning

### Where we compete

#### Category

Social media scheduling for teams and AI agents.

#### Direct competitors

| Competitor | Their angle | Where we win |
|---|---|---|
| Buffer | Simple scheduling | Open source, self-hosted |

## Visual Identity

- colors.primary: #612BD3
- colors.secondary: #FC69FF
- colors.accent: #D82D7E
- colors.background: #0E0E0E
- colors.surface: #1A1919
- colors.text: #FFFFFF
- fonts.headings: Plus Jakarta Sans 600
- fonts.body: Inter 400
- logos.primary: https://api.example.com/public/brand-files/3f9c1e...a7.svg
- logos.icon: https://api.example.com/public/brand-files/b81d04...2e.svg
- logos.lightBackground: https://api.example.com/public/brand-files/77ae90...c1.svg
- logos.monochrome: https://api.example.com/public/brand-files/0c5f3b...9d.svg
- elements.card-stack: https://api.example.com/public/brand-files/e2a8c7...41.svg
- elements.sparkle: https://api.example.com/public/brand-files/9b03fd...16.svg

## Products

### Postiz Cloud

The hosted version of Postiz: schedule posts to 28+ channels from one calendar, with team roles, analytics and AI built in.

##### Pains it solves

- Posting by hand to every network, every day.
- Clients and teammates approving posts over chat.

##### Why it wins

- One calendar for 28+ channels, set up in minutes.

Assets:
- reference: https://uploads.example.com/products/5d1e0a...b3.png
- cutout: https://api.example.com/public/brand-files/a90f2c...6e.svg

### Postiz Agent

MCP server and CLI for AI agents.

##### Pains it solves

- Agents cannot schedule posts without a human copying text.
```

Notes:
- The Value Proposition was written with `##` headings, so it shows as `#####` (demoted by three levels).
- File names in URLs are shortened here. Real ones carry at least 128 random bits (FR-22).

## Rejected alternatives

- **`/api/v1/context/export?workspaceId=…` (from the brief).** Rejected. The backend has no `/api/v1` prefix. An id in the query string is redundant with the API key, and it creates a path to request another tenant's data. Chosen instead: `/public/v1/context/export`, with the Organization taken from the key.
- **A JSON editor for Visual Identity.** Rejected in favor of the Doop fixed-slot screens. They are just as simple, and they validate each value where it is entered.
- **Signed, expiring asset URLs.** Rejected for v1 by the user. Local scripts would have to refresh them. Chosen instead: public URLs with CSPRNG names, and real deletion of the files.
- **Accepting only the API key (no OAuth) on the export.** Rejected by the user. OAuth app tokens authorized for the Organization are accepted, and the consent copy has to be updated (NFR-10).
- **Inheriting the public middleware's overrides.** Rejected. `x-postiz-org` and `x-postiz-include-deleted` are refused on Brand Hub routes, because they would let one credential read another Organization's export or a deleted Organization's data.

## Review-driven implementation notes

- **MCP relay.** `LoadToolsService.coreToolNames()` (`libraries/nestjs-libraries/src/chat/load.tools.service.ts:56`) feeds `McpRelayService`, which refuses an older self-hosted instance that lacks a core tool. The brand tool must set `optionalOnSelfHosted = true`, as `post.analytics.tool.ts` does.
- **Stale-tab guard.** The `showorg` cookie is shared by every tab. FR-27's precondition can be sent as a header that the frontend fetch helper adds from the Organization it loaded.
