# Backend API extract (brownfield inventory)

Source: `apps/backend/src` on branch `dev` (HEAD `545bcb60`), read 2026-11-30. Facts only. Items not read directly in code are marked "(inferred)" - in most cases that means the description was derived from the handler and service method names without opening the service body.

Paths below are relative to the repo root. `routes/` = `apps/backend/src/api/routes/`. `libs/` = `libraries/nestjs-libraries/src/`.

## 0. Totals

- Controller classes in `apps/backend`: 32 (31 in `routes/` across 30 files - `oauth.controller.ts` holds two classes - plus 1 in `apps/backend/src/public-api/routes/v1/`).
- HTTP endpoints declared with Nest decorators: 253 (216 internal + 37 public API v1).
- Additional non-controller HTTP surface: MCP server and OAuth discovery endpoints mounted with `app.use` in `libs/chat/start.mcp.ts` (section 17).
- No `apps/backend/src/mcp/` directory exists. MCP lives in `libs/chat/`.
- Out of scope but present: `apps/orchestrator/src/health.controller.ts` (`GET /health/status`).

## 1. Bootstrap, modules and cross-cutting behaviour

Files: `apps/backend/src/main.ts`, `apps/backend/src/app.module.ts`, `apps/backend/src/api/api.module.ts`, `apps/backend/src/public-api/public.api.module.ts`.

- Global `ValidationPipe({ transform: true })`. JSON body limit 50mb for `/copilot/*` and `/posts`.
- Global exception filters: `SubscriptionExceptionFilter`, `PostValidationExceptionFilter`, `HttpExceptionFilter`.
- Two global guards (`APP_GUARD`): `ThrottlerBehindProxyGuard` and `PoliciesGuard`.
- Swagger is loaded (`loadSwagger(app)`).
- CORS origins: `FRONTEND_URL`, `http://localhost:6274`, optional `MAIN_URL`, optional `CANVA_APP_ORIGIN`. Allowed request headers include `auth`, `showorg`, `impersonate`, `x-postiz-org`, `x-postiz-include-deleted`. Response headers `reload`, `onboarding`, `activate` are exposed (the API uses them to signal the frontend).
- Server timezone forced to UTC. Keep-alive timeout raised to 905s (comment cites AWS ALB).
- Modules imported by `AppModule`: `DatabaseModule`, `ApiModule`, `PublicApiModule`, `AgentModule`, `ThirdPartyModule`, `VideoModule`, `ChatModule`, Temporal modules, `ThrottlerModule` (Redis storage), Sentry.
- `MCP_ONLY` env: when set, `ApiModule` registers only `RootController`, `OAuthController`, `MediaWidgetController`, `ClippingWidgetController`, and `PublicApiModule` registers no controllers.

### Which controllers require a logged-in session

`AuthMiddleware` is applied to (`api.module.ts`, `authenticatedController`): Users, Analytics, Integrations, Settings, Posts, Media, Clipping, Billing, Notifications, Copilot, Webhook, Signature, Autopost, Sets, ThirdParty, OAuthApp, ApprovedApps, OAuthAuthorized, Announcements, Admin.

No session middleware: Root, Payment, Stripe, Auth, Public, Monitor, Enterprise, NoAuthIntegrations, OAuth. Ticket middleware: MediaWidget (`UploadWidgetAuthMiddleware`), ClippingWidget (`ClippingWidgetAuthMiddleware`). API key / OAuth token middleware: public API v1 (`PublicAuthMiddleware`).

## 2. Authentication methods

Files: `apps/backend/src/services/auth/auth.service.ts`, `apps/backend/src/services/auth/auth.middleware.ts`, `apps/backend/src/services/auth/public.auth.middleware.ts`, `apps/backend/src/services/auth/providers/*`, `apps/backend/src/services/auth/providers.interface.ts`, `apps/backend/src/services/auth/providers/providers.manager.ts`.

### 2.1 Login providers (Prisma enum `Provider`, `libs/database/prisma/schema.prisma`)

| Provider | Implementation | Notes |
|---|---|---|
| `LOCAL` | `auth.service.ts` `routeAuth` | Email + password. Registration sends an activation email; login is refused until activated. `DISALLOW_PLUS` rejects emails with `+`. |
| `GITHUB` | `providers/github.provider.ts` | Uses `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`. |
| `GOOGLE` | `providers/google.provider.ts` | Uses `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` (same Google app as the YouTube channel integration). |
| `APPLE` | `providers/apple.provider.ts` | Redirect goes to `/auth/oauth/apple/redirect`; optional `APPLE_APP_BUNDLE_ID` audience for the mobile app. |
| `FARCASTER` | `providers/farcaster.provider.ts` | Neynar (`NEYNAR_SECRET_KEY`). |
| `WALLET` | `providers/wallet.provider.ts` | Crypto wallet sign-in (inferred from name; body not read). |
| `GENERIC` | `providers/oauth.provider.ts` | Generic OAuth/OIDC provider (config env not read). Exempt from `DISABLE_REGISTRATION`. |

Providers register themselves with the `@AuthProvider({ provider })` decorator and are resolved by `AuthProviderManager.getProvider`.

### 2.2 Session mechanics

- Session is a JWT in the `auth` cookie (1 year, `httpOnly`/`secure`/`sameSite=none` unless `NOT_SECURED`) or the `auth` header. With `NOT_SECURED` the JWT is also returned in an `auth` response header.
- `AuthMiddleware` verifies the JWT signature only, then re-loads the user from the DB by id; requires `activated`. It never trusts claims in the token.
- Active organization: `showorg` cookie/header. If absent, the first org with a subscription, else the first org. A stale `showorg` or `impersonate` value returns 403 with `reload: true` and clears the cookie. Disabled memberships are filtered out.
- Impersonation: when the real user `isSuperAdmin` and an `impersonate` cookie/header is present, `req.user` and `req.org` become the impersonated user's.
- An org without an API key gets one generated on the first authenticated request.
- Team invites: a signed `org` cookie (`{ orgId, id, role: USER|ADMIN, email, timeLimit }`) is honoured on register, login, OAuth-exists and `POST /user/join-org`.
- OAuth login state nonce (`oauth_state` cookie, 10 minutes) is enforced for the web flow only; the mobile flow passes `redirect_uri` and skips it.
- `DISABLE_REGISTRATION=true` blocks registration once at least one organization exists (except `GENERIC`).
- Password reset tokens are JWTs valid for 20 minutes; only `LOCAL` users can reset.
- Side effects on registration: attribution lead (`AttributionService`), newsletter registration (`NewsletterService`), Datafast goal (`DATAFAST_API_KEY`), Sentry `new_user` metric.

### 2.3 Other credential types

- Organization API key: `Authorization: <apiKey>` on `/public/v1/*`; also as the path segment in `/mcp/:id` and `/sse/:id`, and as a Bearer token on `/mcp`.
- OAuth app access token, prefix `pos_`: accepted by `/public/v1/*` and the MCP endpoints.
- Self-hosted relay token, prefix `psh_`: accepted only on the OAuth-protected MCP paths when `MCP_SELF_HOSTED_RELAY=true`.
- Short-lived widget tickets (`?ticket=`) for `/media-widget/*` and `/clipping-widget/*`.
- Signed-JWT body parameter (`params`) for `/enterprise/*` and `POST /public/modify-subscription`.
- Shared secret `AGENT_API_KEY` in the body for `POST /public/agent`.

## 3. Role model

Files: `libs/database/prisma/schema.prisma` (enum `Role`), `apps/backend/src/services/auth/permissions/*`, `apps/backend/src/services/auth/super.admin.guard.ts`.

- Per-organization membership role: `SUPERADMIN`, `ADMIN`, `USER` (read from `org.users[0].role`).
- Platform-level flag on the user: `isSuperAdmin`. Checked inline in handlers (`if (!user.isSuperAdmin) throw ...`), not through a guard. These handlers return HTTP 400 "Unauthorized" in most places, 403 in `posts` debug export.
- `Sections.ADMIN` policy = membership role is `ADMIN` or `SUPERADMIN`.
- `GET /user/self` returns the org API key (`publicApi`) only to `ADMIN`/`SUPERADMIN` members.
- Public API requests run with a synthetic `SUPERADMIN` role on `req.org` (`PublicAuthMiddleware.setOrg`).
- `SuperAdminGuard` (public API only): passes when the authenticating org has a platform super admin user and no other privileged non-super-admin member (`OrganizationService.canUseSuperAdminApi`), and the request is not from an OAuth app token.
- Invite roles are limited to `USER` or `ADMIN`.

## 4. Plan / tier limits

Files: `libs/database/prisma/subscriptions/pricing.ts`, `apps/backend/src/services/auth/permissions/permissions.service.ts`, `permissions.guard.ts`, `permissions.ability.ts`, `permission.exception.class.ts`, `subscription.exception.ts`.

### 4.1 Tier table (`pricing.ts`)

| Tier | $/mo | $/yr | channel | posts/mo | AI image credits | video gens | clipping min | webhooks | team_members | ai | community_features | featured_by_gitroom | import_from_channels | image_generator | public_api | autoPost |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| FREE | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | no | no | no | no | no | no | no | no |
| STANDARD | 29 | 278 | 5 | 1,000,000 | 20 | 3 | 60 | 2 | no | yes | no | no | yes | no | yes | no |
| TEAM | 39 | 374 | 10 | 1,000,000 | 100 | 10 | 120 | 10 | yes | yes | yes | yes | yes | yes | yes | yes |
| PRO | 49 | 470 | 30 | 1,000,000 | 300 | 30 | 300 | 30 | yes | yes | yes | yes | yes | yes | yes | yes |
| ULTIMATE | 99 | 950 | 100 | 1,000,000 | 500 | 60 | 600 | 10000 | yes | yes | yes | yes | yes | yes | yes | yes |

Prisma enum `SubscriptionTier` has STANDARD, PRO, TEAM, ULTIMATE (no FREE row; FREE = no subscription). `Period`: MONTHLY, YEARLY.

### 4.2 Enforcement mechanism

- Handlers opt in with `@CheckPolicies([action, section], ...)`. `PoliciesGuard` (global) evaluates every listed pair; any failure throws `SubscriptionException` = HTTP 402 with `{ statusCode, message, url: FRONTEND_URL/billing, canManageBillingUi }`.
- `PoliciesGuard` skips entirely for any request path containing `/auth`, `/integrations/social-connect` or `/integrations/provider`. So the `@CheckPolicies` on `POST /integrations/provider/:id/connect` and `POST /integrations/social-connect/:integration` is not evaluated by the guard.
- When `STRIPE_PUBLISHABLE_KEY` is not set, every requested policy is granted (including `ADMIN`). `getPackageOptions` then defaults to `PRO`; `GET /user/self` reports tier `ULTIMATE` and `totalChannels` 10000.
- Section logic (`PermissionsService.check`):
  - `CHANNEL`: allowed if count of channels not flagged `refreshNeeded` is below the plan channel count or below `subscription.totalChannels`. A `?refresh=<internalId>` for a channel the org already owns skips the check. For paid tiers the plan number is replaced by `-10`, so `subscription.totalChannels` is what counts.
  - `WEBHOOKS`: allowed while `total webhooks < plan.webhooks`.
  - `POSTS_PER_MONTH`: counts posts since the current monthly anniversary of the subscription (or org creation) against `plan.posts_per_month`.
  - `TEAM_MEMBERS`, `COMMUNITY_FEATURES`, `FEATURED_BY_GITROOM`, `AI`, `IMPORT_FROM_CHANNELS`: boolean plan flags.
  - `ADMIN`: role check, see section 3.
  - `VIDEOS_PER_MONTH` and `CLIPPING_MINUTES` are not handled in `PermissionsService`; they are thrown from services: `libs/database/prisma/media/media.service.ts` (video generation credits) and `libs/database/prisma/clipping/clipping.service.ts` (clipping minutes).
- Credits (`SubscriptionService.checkCredits` / `useCredit`, `libs/database/prisma/subscriptions/subscription.service.ts`): types `ai_images`, `ai_videos`, `clipping_minutes`. `POST /media/generate-image` refuses when credits <= 0 and Stripe is configured.
- Public API: `PublicAuthMiddleware` returns 401 "No subscription found" when `STRIPE_SECRET_KEY` is set and the org has no subscription.
- `pricing.public_api`, `pricing.autoPost` and `pricing.image_generator` have no reader in `apps/backend/src` or `libs/` (grep found none outside `pricing.ts`). Autopost creation is gated by the `WEBHOOKS` section instead.
- Channel connect has one extra billing check: with Stripe configured, `checkPreviousConnections` can answer HTTP 412 (`routes/no.auth.integrations.controller.ts`, exact rule not read).

## 5. Rate limiting

Files: `apps/backend/src/app.module.ts`, `libs/throttler/throttler.provider.ts`.

- `ThrottlerModule`: one throttler, window 1 hour, limit `API_LIMIT` env or 90, stored in Redis.
- The global `ThrottlerBehindProxyGuard` only throttles two things: `POST` to URLs containing `/public/v1/posts`, and `POST /public/posts/:id/comments`. Every other route is not throttled by it.
- Tracker key: `<orgId>_posts` or `<orgId>_other` when an org is on the request, otherwise `ip_<x-forwarded-for first hop or req.ip>`.
- Route-level `ThrottlerRealIpGuard` + `@Throttle` (per client IP, 1 hour window):
  - `POST /auth/farcaster/signer` - 30
  - `GET /auth/farcaster/signer` - 1000
  - `POST /oauth/authorize/self-hosted` - 30
  - `GET /oauth/hubspot/callback` - 30
  - `POST /integrations/public/connect/:token` - 30

## 6. Feature flags and env-gated features seen

Read in `apps/backend/src` and the libs it calls. Not an exhaustive env list.

| Env | Effect |
|---|---|
| `STRIPE_PUBLISHABLE_KEY` | Turns plan enforcement on. Unset = all policies granted, self-hosted "unlimited" mode. |
| `STRIPE_SECRET_KEY` | Public API requires a subscription when set. |
| `STRIPE_SIGNING_KEY`, `STRIPE_DISCOUNT_ID` | Stripe webhook signature / retention discount (inferred from names). |
| `REVENUECAT_SECRET_KEY`, `REVENUECAT_WEBHOOK_SECRET`, `IN_APP_PURCHASE_REJECT_SANDBOX` | RevenueCat (mobile in-app purchase) payment provider. |
| `NOT_SECURED` | Non-secure cookies; mirrors `auth`/`showorg`/`impersonate` in response headers; disables OAuth state check. |
| `DISABLE_REGISTRATION` | Blocks new sign-ups after the first org. |
| `DISALLOW_PLUS` | Rejects `+` in local emails. |
| `MCP_ONLY` | Backend boots with MCP/OAuth/widget controllers only. |
| `MCP_SELF_HOSTED_RELAY` | Enables relaying MCP to self-hosted instances (`psh_` tokens). |
| `OPENAI_API_KEY` | Instance key for copilot/agent; `/copilot/chat` silently no-ops without it. |
| `OPENAI_OAUTH_CLIENT_ID` | Adds `openid email` scopes and the OIDC userinfo/discovery endpoints. |
| `OPENAI_APP_CHALLANGE`, `MUSE_CHALLENGE` | Serve connector verification files under `/.well-known/`. |
| `HUBSPOT_OAUTH_CLIENT_ID`, `HUBSPOT_APP_CLIENT_ID`, `HUBSPOT_APP_CLIENT_SECRET` | HubSpot agent connection: root OAuth issuer + refresh tokens + install callback. |
| `DCR_VERIFIED_DOMAINS` | Domains treated as verified for dynamically registered OAuth clients. |
| `AGENT_API_KEY` | Enables `POST /public/agent`. |
| `CHATBASE_TOKEN` | Enables `GET /user/chatbase-token` (support chat SSO). |
| `API_LIMIT` | Hourly limit for the global throttler. |
| `RESTRICT_UPLOAD_DOMAINS` | Public API post creation rejects media not hosted on this domain. |
| `CLOUDFLARE_BUCKET_URL`, `STORAGE_PROVIDER`, `UPLOAD_DIRECTORY`, `CLOUDFLARE_*` | Storage backend; `POST /media/save-media` requires `CLOUDFLARE_BUCKET_URL`. |
| `CANVA_APP_ORIGIN`, `MAIN_URL` | Extra CORS origins. |
| `MOBILE_APP_SCHEME` | Deep link for the mobile OAuth callback (default `postiz://auth/callback`). |
| `EMAIL_PROVIDER`, `RESEND_API_KEY`, `SES_*`, `EMAIL_*` | Email provider. Local sign-up requires activation only when an email provider is configured (`EmailService.hasProvider()`). |
| `DATAFAST_API_KEY`, `LEADJOURNEY_POSTBACK_*`, `BEEHIIVE_*`, `LISTMONK_*` | Tracking, attribution and newsletter hooks. |
| `SHORT_IO_SECRET_KEY`, `DUB_*`, `KUTT_*`, `LINK_DRIP_*` | Short-link providers. |
| `RUNPOD_*`, `FAL_KEY`, `DEEPGRAM_API_KEY` | Video generation / clipping / transcription back ends (inferred from names). |
| `ENCRYPTION_PROVIDER`, `ENCRYPTION_READ_ONLY` | Optional encryption provider for stored secrets. |
| `MIGRATE_PROVIDERS` | Referenced in comments in the connect flow: channels of one provider are migrated in place to another on reconnect (env reader not located). |

---

# Endpoint inventory by product area

Legend for the "Guard" column: `session` = `AuthMiddleware`; `none` = no auth middleware; `policy X` = `@CheckPolicies([Create, Sections.X])`; `platform super admin` = inline `user.isSuperAdmin` check.

## 7. Auth

File: `routes/auth.controller.ts`. Prefix `/auth`. No session middleware; `PoliciesGuard` skips `/auth` paths.

| Method + path | What it does | Guard |
|---|---|---|
| GET `/auth/can-register` | Tells whether sign-up is open. | none |
| GET `/auth/attribution` | Lists URL parameters the app keeps until sign-up for attribution. | none |
| POST `/auth/register` | Sign up (local or provider), creates user + organization, optional team-invite join, sets session cookie or asks for activation. | none |
| POST `/auth/login` | Log in (local or provider), optional team-invite join. | none |
| POST `/auth/forgot` | Send password reset email. | none |
| POST `/auth/forgot-return` | Set a new password from a reset token. | none |
| GET `/auth/oauth-mobile-callback` | Redirects an OAuth callback into the mobile app deep link. | none |
| GET `/auth/oauth/:provider` | Returns the provider's login URL and sets the state cookie. | none |
| POST `/auth/activate` | Activate account from email code, sets session. | none |
| POST `/auth/resend-activation` | Resend activation email. | none |
| POST `/auth/farcaster/signer` | Create a Farcaster (Neynar) signer. | none; 30/h per IP |
| GET `/auth/farcaster/signer` | Poll signer status. | none; 1000/h per IP |
| POST `/auth/oauth/:provider/redirect` | Form-post callback (used by Apple) redirected to the frontend. | none |
| POST `/auth/oauth/:provider/exists` | Exchange OAuth code: log in an existing user or return a provider token for registration. JSON content type required. | none |

## 8. Users, account and organization selection

File: `routes/users.controller.ts`. Prefix `/user`. Session required.

| Method + path | What it does | Guard |
|---|---|---|
| GET `/user/chatbase-token` | Signed token for support chat SSO. | session; env `CHATBASE_TOKEN` |
| GET `/user/self` | Current user + org id, tier, total channels, role, trial state, impersonation flag, API key for admins. | session |
| GET `/user/personal` | Personal profile. | session |
| POST `/user/personal` | Update personal profile. | session |
| GET `/user/impersonate` | Search users to impersonate. | platform super admin |
| POST `/user/impersonate` | Start impersonation (sets cookie). | platform super admin |
| POST `/user/switch` | Swap the impersonated account's identity with another user, then sync payment customer emails. | platform super admin, active impersonation |
| GET `/user/email-notifications` | Read email notification preferences. | session |
| POST `/user/email-notifications` | Update them. | session |
| POST `/user/timezone` | Set user timezone. | session |
| POST `/user/api-key/rotate` | Rotate the organization API key. | policy ADMIN |
| GET `/user/subscription` | Current subscription. | policy ADMIN |
| GET `/user/subscription/tiers` | Purchasable packages from the default web payment provider. | policy ADMIN |
| POST `/user/join-org` | Join an organization from an invite token. | session |
| GET `/user/organizations` | Organizations the user belongs to (non-disabled). | session |
| POST `/user/change-org` | Switch active organization (sets `showorg`). | session |
| GET `/user/delete-account-info` | What deleting the account will remove. | session |
| POST `/user/delete-account` | Cancel subscriptions of owned orgs, delete the account, log out. Refused while impersonating. | session |
| POST `/user/logout` | Clear session cookies. | session |
| POST `/user/t` | Track a marketing/analytics event for the logged-in user. | session |

## 9. Organizations, team and settings

File: `routes/settings.controller.ts`. Prefix `/settings`. Session required.

| Method + path | What it does | Guard |
|---|---|---|
| GET `/settings/team` | List team members. | policy TEAM_MEMBERS + ADMIN |
| POST `/settings/team` | Invite a team member (email or invite link) (inferred from `inviteTeamMember`). | policy TEAM_MEMBERS + ADMIN |
| POST `/settings/team/add` | Add a member by email directly. | platform super admin |
| DELETE `/settings/team/:id` | Remove a team member. | policy TEAM_MEMBERS + ADMIN |
| GET `/settings/shortlink` | Read the org's short-link preference. | session |
| POST `/settings/shortlink` | Update it. | policy ADMIN |
| GET `/settings/agent` | **Added on dev, not in upstream main.** Read agent settings (masked key, model, default model). | policy ADMIN + inline `adminOnly` role check |
| POST `/settings/agent` | **Added on dev, not in upstream main.** Save own OpenAI key and/or model. | same |
| DELETE `/settings/agent` | **Added on dev, not in upstream main.** Remove the org's agent settings. | same |

Organization creation itself has no dedicated endpoint; an organization is created with the user at registration (`OrganizationService.createOrgAndUser`), or through `POST /enterprise/create-user`.

## 10. Integrations / channels

Files: `routes/integrations.controller.ts` (session), `routes/no.auth.integrations.controller.ts` (no session). Both use prefix `/integrations`. Providers live in `libs/integrations/social/` (36 `*.provider.ts` files) behind `IntegrationManager`.

### 10.1 Authenticated (`integrations.controller.ts`)

| Method + path | What it does | Guard |
|---|---|---|
| POST `/integrations/provider/:id/connect` | Finish a two-step connect by choosing the page/company. | session; policy CHANNEL declared but guard skips this path |
| GET `/integrations/:identifier/internal-plugs` | Internal plugs available for a provider. | session |
| GET `/integrations/customers` | List customers (channel groups). | session |
| PUT `/integrations/customers/:id` | Rename a customer. | session |
| PUT `/integrations/:id/group` | Assign a channel to a group. | session |
| PUT `/integrations/:id/customer-name` | Set customer name from a channel. | session |
| PUT `/integrations/:id/custom-name` | Set a custom display name for a channel. | session |
| GET `/integrations/list` | List the org's channels. | session |
| POST `/integrations/:id/settings` | Update per-channel provider settings. | session |
| POST `/integrations/:id/nickname` | Change channel name/picture where the provider supports it (inferred). | session |
| GET `/integrations/:id` | Load one channel, with an order/marketplace context (`getIntegrationForOrder`; purpose inferred). | session |
| GET `/integrations/social/:integration` | Get the OAuth/connect URL for a provider; supports `?refresh=`. | policy CHANNEL |
| POST `/integrations/:id/time` | Set the channel's posting time slots. | session |
| POST `/integrations/mentions` | Search @mentions on a channel; results are cached in DB. | session |
| POST `/integrations/function` | Call a provider tool function for a channel (dynamic fields in the editor); refreshes token or marks the channel as needing reconnect. | session |
| POST `/integrations/disable` | Disable a channel. | session |
| POST `/integrations/enable` | Enable a channel (plan channel count passed in). | session |
| DELETE `/integrations` | Delete a channel (checks posts on it first). | session |
| GET `/integrations/plug/list` | All available plugs. | session |
| GET `/integrations/:id/plugs` | Plugs configured on a channel. | session |
| POST `/integrations/:id/plugs` | Create or update a plug on a channel. | session |
| PUT `/integrations/plugs/:id/activate` | Turn a plug on/off. | session |
| GET `/integrations/telegram/updates` | Find the Telegram chat by a keyword during connect. | session |
| POST `/integrations/moltbook/register` | Register a Moltbook agent, returns key + claim URL. | session |
| GET `/integrations/moltbook/status` | Check whether the Moltbook agent was claimed. | session |

Note: `telegram` and `moltbook` routes are provider-specific code inside the generic controller.

### 10.2 Unauthenticated (`no.auth.integrations.controller.ts`)

| Method + path | What it does | Guard |
|---|---|---|
| GET `/integrations` | Catalogue of all supported providers. | none |
| POST `/integrations/social-connect/:integration` | OAuth callback handler: validates state (1 hour, single use), exchanges the code, creates/updates/migrates the channel; never returns stored tokens. | none (org comes from state); policy CHANNEL declared but guard skips this path; 412 on `checkPreviousConnections` |
| POST `/integrations/public/provider/:id/connect` | Page selection step for a connect done without a session. | state |
| GET `/integrations/public/connect/:token` | Read a connect link (for a person who may have no account). | token |
| POST `/integrations/public/connect/:token` | Start the connect from a link; re-checks the channel limit in code. | token; 30/h per IP |
| POST `/integrations/extension-refresh` | Chrome-extension integrations push fresh cookies, authenticated by a signed JWT in the body. | JWT in body |

## 11. Posts and scheduling

File: `routes/posts.controller.ts`. Prefix `/posts`. Session required. Service: `libs/database/prisma/posts/posts.service.ts`.

| Method + path | What it does | Guard |
|---|---|---|
| GET `/posts/:id/statistics` | Short-link click statistics for a post (inferred). | session |
| GET `/posts/:id/missing` | Content still missing on a published post (e.g. release id) (inferred). | session |
| GET `/posts/:id/release-url` | URL of the published post. | session |
| PUT `/posts/:id/release-id` | Set the published post id manually. | session |
| POST `/posts/should-shortlink` | Tells whether the text contains links worth asking to shorten. | session |
| POST `/posts/:id/comments` | Add a comment on a post as the logged-in user. | session |
| PUT `/posts/comments/:commentId/resolve` | Resolve/unresolve a comment. | session |
| GET `/posts/tags` | List tags. | session |
| POST `/posts/tags` | Create tag. | session |
| PUT `/posts/tags/:id` | Edit tag. | session |
| DELETE `/posts/tags/:id` | Delete tag. | session |
| GET `/posts` | Calendar data (minified posts for a date range). | session |
| GET `/posts/find-slot` | Next free time slot across channels. | session |
| GET `/posts/find-slot/:id` | Next free slot for one channel. | session |
| GET `/posts/list` | Paginated list view of posts. | session |
| GET `/posts/old` | Posts before a date (used to reuse old content) (inferred). | session |
| GET `/posts/group/:group/debug-export` | Debug export of a post group. | platform super admin (403) |
| GET `/posts/group/:group` | All posts of a group. | session |
| GET `/posts/:id` | One post. | session |
| POST `/posts/valid` | Server-side validation of a post payload without saving. | session |
| POST `/posts` | Create or update/schedule posts (validated server-side first; creation method `WEB`). | policy POSTS_PER_MONTH |
| POST `/posts/generator/draft` | Save AI-generated posts as drafts (inferred). | policy POSTS_PER_MONTH |
| POST `/posts/generator` | AI post generator, streamed response. | policy POSTS_PER_MONTH |
| DELETE `/posts/:group` | Delete a post group. | session |
| PUT `/posts/:id/date` | Move a post to another date; `action` defaults to `update` (no requeue). | session |
| POST `/posts/separate-posts` | Split long content into a thread by length. | session |

Post states (`State` enum): QUEUE, PUBLISHED, ERROR, DRAFT. Creation methods (`CreationMethod` enum): UNKNOWN, WEB, MCP, API, AUTOPOST, CLI (enum may have more values past what was read).

## 12. Media, AI media and clipping

Files: `routes/media.controller.ts` (`/media`, session), `routes/media.widget.controller.ts` (`/media-widget`, ticket), `routes/clipping.controller.ts` (`/clipping`, session), `routes/clipping.widget.controller.ts` (`/clipping-widget`, ticket).

| Method + path | What it does | Guard |
|---|---|---|
| DELETE `/media/:id` | Delete a media item. | session |
| POST `/media/generate-video` | Generate an AI video. | session; video credits in `MediaService` (402 `VIDEOS_PER_MONTH`) |
| POST `/media/generate-image` | Generate an AI image, returns the image. | session; needs image credits when Stripe is on |
| POST `/media/generate-image-with-prompt` | Generate an AI image and save it to the library. | session (credit check inferred to be the same) |
| POST `/media/upload-server` | Upload a file through the server. | session |
| POST `/media/save-media` | Register a file already uploaded to the bucket. | session; env `CLOUDFLARE_BUCKET_URL` |
| POST `/media/information` | Save media metadata (alt text, thumbnail) (inferred). | session |
| POST `/media/upload-simple` | Simple single-file upload. | session |
| POST `/media/:endpoint` | Multipart/resumable upload protocol endpoint (create/part/complete). | session |
| GET `/media/:id/status` | Processing status of a media item. | session |
| GET `/media` | Paginated, searchable media library. | session |
| GET `/media/video-options` | Available video generators. | session |
| POST `/media/video/function` | Call a helper function of a video generator. | session |
| GET `/media/generate-video/:type/allowed` | Whether the org may generate a video of that type. | session |
| POST `/media-widget/upload` | Upload from the MCP upload widget. | ticket |
| GET `/media-widget/status` | Files of the widget's upload session. | ticket |
| POST `/clipping` | Start clipping a long video into short clips. | session; clipping minutes in `ClippingService` (402 `CLIPPING_MINUTES`) |
| GET `/clipping` | List clipping jobs. | session |
| GET `/clipping/:id` | One clipping job and its clips. | session |
| GET `/clipping-widget/status` | Progress for the MCP clipping widget. | ticket |

## 13. Analytics

File: `routes/analytics.controller.ts`. Prefix `/analytics`. Session required.

| Method + path | What it does | Guard |
|---|---|---|
| GET `/analytics/:integration?date=` | Channel analytics for a period. | session |
| GET `/analytics/post/:postId?date=` | Analytics of one post. | session |

## 14. Billing and payments

Files: `routes/billing.controller.ts` (`/billing`, session), `routes/stripe.controller.ts` (`/stripe`), `routes/payment.controller.ts` (`/payment`). Services: `libs/services/payment/payment.service.ts`, `payment.provider.manager.ts`, `providers/revenuecat.provider.ts`, `libs/services/stripe.service.ts`.

Billing actions are delegated to the org's payment provider (`getProviderForOrganization(org.id, 'web')`).

| Method + path | What it does | Guard |
|---|---|---|
| GET `/billing/check/:id` | Check the status of a checkout/subscription id. | policy ADMIN |
| GET `/billing/check-discount` | Whether a retention discount can be offered. | policy ADMIN |
| POST `/billing/apply-discount` | Apply that discount. | policy ADMIN |
| POST `/billing/finish-trial` | End the trial now and start paying. | policy ADMIN |
| GET `/billing/is-trial-finished` | Trial state (inferred). | policy ADMIN |
| POST `/billing/embedded` | Start an embedded checkout. Blocked if another account with the same email already has a subscription. | policy ADMIN |
| POST `/billing/subscribe` | Start/alter a subscription (hosted checkout). Same block. | policy ADMIN |
| POST `/billing/sync` | Sync a subscription from a named provider (used for in-app purchases). | session; `assertCanUseProvider` |
| GET `/billing/portal` | Customer portal link. | policy ADMIN |
| GET `/billing/invoices` | Invoices. | policy ADMIN |
| GET `/billing/renewal` | Next renewal info. | policy ADMIN |
| GET `/billing` | Current subscription. | session |
| POST `/billing/cancel` | Set subscription to cancel / reactivate; emails the user. | policy ADMIN |
| POST `/billing/prorate` | Price preview for a plan change. | policy ADMIN |
| GET `/billing/charges` | List charges of the org. | platform super admin |
| GET `/billing/granted-credits` | Credits granted manually. | platform super admin |
| POST `/billing/grant-credits` | Grant credits. | platform super admin |
| POST `/billing/refund-charges` | Refund selected charges. | platform super admin |
| POST `/billing/cancel-subscription` | Cancel a subscription immediately (inferred). | platform super admin |
| GET `/billing/coupon-info` | Coupon on the subscription. | platform super admin |
| POST `/billing/apply-coupon` | Apply a coupon. | platform super admin |
| POST `/billing/cancel-coupon` | Remove a coupon. | platform super admin |
| GET `/billing/chatbase-refund/preview` | Preview a self-service refund offered through support chat. | policy ADMIN |
| POST `/billing/chatbase-refund` | Execute that refund, cancels the subscription, emails the team. | policy ADMIN |
| POST `/billing/add-subscription` | Give the org a subscription tier manually. | platform super admin |
| POST `/stripe` | Stripe webhook (raw body). | none (signature check in provider, inferred) |
| POST `/payment/:provider` | Webhook for any payment provider (e.g. `revenuecat`). | none (signature check in provider, inferred) |
| POST `/public/modify-subscription` | Change an org's tier from a signed JWT (`{ orgId, billing }`). | signed JWT in body |

## 15. Webhooks, autopost, sets, signatures, notifications, announcements

### Webhooks (outgoing) - `routes/webhooks.controller.ts`, prefix `/webhooks`, session

| Method + path | What it does | Guard |
|---|---|---|
| GET `/webhooks` | List webhooks. | session |
| POST `/webhooks` | Create a webhook. | policy WEBHOOKS (plan count) |
| PUT `/webhooks` | Update a webhook. | session |
| DELETE `/webhooks/:id` | Delete a webhook. | session |
| POST `/webhooks/send?url=` | Send a test payload to a URL (SSRF-safe dispatcher). | session |

### Autopost (RSS to posts) - `routes/autopost.controller.ts`, prefix `/autopost`, session

| Method + path | What it does | Guard |
|---|---|---|
| GET `/autopost` | List autopost rules. | session |
| POST `/autopost` | Create a rule. | policy WEBHOOKS |
| PUT `/autopost/:id` | Update a rule. | session |
| DELETE `/autopost/:id` | Delete a rule. | session |
| POST `/autopost/:id/active` | Enable/disable a rule. | session |
| POST `/autopost/send?url=` | Load and preview a feed URL. | session |

### Sets (saved post templates) - `routes/sets.controller.ts`, prefix `/sets`, session

GET `/sets` list; POST `/sets` create; PUT `/sets` update; DELETE `/sets/:id` delete. No policy.

### Signatures - `routes/signature.controller.ts`, prefix `/signatures`, session

GET `/signatures` list; GET `/signatures/default` default signature; POST `/signatures` create; PUT `/signatures/:id` update; DELETE `/signatures/:id` delete. No policy.

### Notifications - `routes/notifications.controller.ts`, prefix `/notifications`, session

GET `/notifications` unread count for the main page; GET `/notifications/list` notification list.

### Announcements - `routes/announcements.controller.ts`, prefix `/announcements`, session

GET `/announcements` list (any user); POST `/announcements` create and DELETE `/announcements/:id` delete (platform super admin).

## 16. Third-party content tools ("plugs/third-party")

File: `routes/third-party.controller.ts`. Prefix `/third-party`. Session required. Providers in `libs/3rdparties/`: `heygen`, `hubspot`, `reelfarm`.

| Method + path | What it does | Guard |
|---|---|---|
| GET `/third-party/list` | Catalogue of third-party tools. | session |
| GET `/third-party` | Third-party connections saved by the org. | session |
| DELETE `/third-party/:id` | Remove a connection. | session |
| POST `/third-party/:id/submit` | Run the tool and save the produced file to the media library. | session |
| POST `/third-party/function/:id/:functionName` | Call a helper function of the tool. | session |
| POST `/third-party/:id/import` | Import media from the tool into the library (when supported). | session |
| POST `/third-party/:identifier` | Connect a tool with an API key. | session |

Plugs on channels (automations attached to a channel) are in section 10.1.

## 17. Agent, copilot and AI

File: `routes/copilot.controller.ts`. Prefix `/copilot`. Session required. Libs: `libs/chat/` (Mastra agent `postiz`, `load.tools.service.ts`, `mastra.service.ts`), `libs/agent/`, `libs/openai/`.

| Method + path | What it does | Guard |
|---|---|---|
| POST `/copilot/chat` | CopilotKit runtime for in-editor chat, instance OpenAI key, model `gpt-6.2-sol`. | session; no-ops without `OPENAI_API_KEY` |
| POST `/copilot/agent` | Full agent chat (Mastra agent + tools) for the org, with selected channels as context. | policy AI |
| GET `/copilot/credits?type=` | Remaining credits: `ai_images` (default), `ai_videos`, `clipping_minutes`. | session |
| GET `/copilot/:thread/list` | Messages of an agent thread. | policy AI |
| GET `/copilot/list` | Agent threads of the org. | policy AI |

Related AI endpoints elsewhere: `POST /posts/generator`, `POST /posts/generator/draft`, `POST /media/generate-image*`, `POST /media/generate-video`, `POST /public/agent`.

### AgentSettings - added on dev, not in upstream main

Evidence: `git diff origin/main...dev` touches `routes/copilot.controller.ts`, `routes/settings.controller.ts`, `libs/chat/load.tools.service.ts`, `libs/database/prisma/schema.prisma`, `libs/database/prisma/database.module.ts`, and adds `libs/database/prisma/agent-settings/agent.settings.repository.ts`, `agent.settings.service.ts`, `libs/dtos/settings/agent.settings.dto.ts` (commit `4f34cabf feat: agent settings per organization`).

- New Prisma model `AgentSettings` (`organizationId` unique, `apiKey?`, `model?`), one-to-one with `Organization`.
- Endpoints: GET/POST/DELETE `/settings/agent` (section 9). Admin only: `@CheckPolicies ADMIN` plus an inline role check, because policies are not evaluated on instances without billing.
- DTO: `apiKey` optional, 20-500 chars, `[A-Za-z0-9_-]`; `model` optional, max 100 chars, `[A-Za-z0-9._:-]`.
- The key is stored encrypted (encryption provider when available, otherwise `AuthService.fixedEncryption`). Only a masked key (first 7 + last 4 chars) is returned.
- `AgentSettingsService.getOpenAi(org)`: uses the org key + org model (default `gpt-6.2-sol`) when the org has a key, otherwise the instance `OPENAI_API_KEY` with the default model. An org model without an org key is ignored.
- Behaviour change on dev: `POST /copilot/agent` and the Mastra agent model (also used by MCP) resolve key/model per organization. On main both used the instance key and hard-coded model. `POST /copilot/chat` is unchanged and still uses the instance key.

## 18. Developer platform: OAuth apps and approvals

Files: `routes/oauth-app.controller.ts`, `routes/approved-apps.controller.ts`, `routes/oauth.controller.ts`. Service: `libs/database/prisma/oauth/oauth.service.ts`.

| Method + path | What it does | Guard |
|---|---|---|
| GET `/user/oauth-app` | Read the org's OAuth app. | policy ADMIN |
| POST `/user/oauth-app` | Create the org's OAuth app. | policy ADMIN |
| PUT `/user/oauth-app` | Update it. | policy ADMIN |
| DELETE `/user/oauth-app` | Delete it. | policy ADMIN |
| POST `/user/oauth-app/rotate-secret` | Rotate the client secret. | policy ADMIN |
| GET `/user/approved-apps` | Apps the user authorized. | session |
| DELETE `/user/approved-apps/:id` | Revoke an app. | session |
| POST `/oauth/register` | Dynamic Client Registration (RFC 7591) for MCP clients. | none |
| GET `/oauth/authorize` | Validate an authorization request and return app details for the consent screen. | none |
| POST `/oauth/authorize/self-hosted` | Authorize an MCP client against a self-hosted Postiz instance (relay). | none; 30/h per IP |
| POST `/oauth/token` | Exchange code for token (PKCE S256; `client_secret_basic`, `client_secret_post`, public clients). Refresh tokens only for the HubSpot client. | none |
| GET `/oauth/userinfo` | OIDC userinfo. | bearer token |
| POST `/oauth/userinfo` | Same, POST. | bearer token |
| GET `/oauth/hubspot/callback` | Completes a HubSpot app install, redirects to the calendar. | none; 30/h per IP |
| POST `/oauth/authorize` | Logged-in user approves or denies an app; returns redirect with code. | session (`OAuthAuthorizedController`) |

## 19. Public API v1

File: `apps/backend/src/public-api/routes/v1/public.integrations.controller.ts`. Prefix `/public/v1`. Auth: `PublicAuthMiddleware` - `Authorization` header with the org API key or a `pos_` OAuth app token. Optional headers: `x-postiz-org` (act as another org; super-admin API orgs only, never OAuth tokens; logged) and `x-postiz-include-deleted`.

| Method + path | What it does | Guard |
|---|---|---|
| POST `/public/v1/upload` | Upload a file. | key |
| POST `/public/v1/upload-from-url` | Upload media from a URL. | key |
| GET `/public/v1/find-slot/:id` | Next free slot for a channel. | key |
| GET `/public/v1/posts` | List posts in a date range. | key |
| POST `/public/v1/posts` | Create/schedule posts (one date for the whole request; same validation as dashboard; `RESTRICT_UPLOAD_DOMAINS`). | key; policy POSTS_PER_MONTH; global throttle (`API_LIMIT`/90 per hour per org) |
| DELETE `/public/v1/posts/:id` | Delete a post (its whole group). | key |
| DELETE `/public/v1/posts/group/:group` | Delete a post group. | key |
| GET `/public/v1/is-connected` | Connectivity check (inferred from handler name `getActiveIntegrations`). | key |
| GET `/public/v1/media` | List media. | key |
| GET `/public/v1/media/:id/status` | Media upload status. | key |
| GET `/public/v1/me` | Organization (and the approving user for OAuth tokens). | key |
| GET `/public/v1/groups` | List customers/groups. | key |
| GET `/public/v1/integrations` | List channels. | key |
| GET `/public/v1/social/:integration` | Get a provider connect URL. | key; policy CHANNEL |
| POST `/public/v1/integrations/connect` | Create a hosted connect link (a Postiz page). | key; policy CHANNEL |
| DELETE `/public/v1/integrations/:id` | Delete a channel. | key |
| GET `/public/v1/integration-settings/:id` | Settings schema/rules of a channel's provider (inferred). | key |
| POST `/public/v1/integration-trigger/:id` | Call a provider tool function on a channel. | key |
| GET `/public/v1/posts/:id/missing` | Missing content of a post. | key |
| PUT `/public/v1/posts/:id/settings` | Update a post's settings. | key |
| PUT `/public/v1/posts/:id/attachments` | Update a post's attachments. | key |
| PUT `/public/v1/posts/:id/status` | Change a post's status. | key |
| PUT `/public/v1/posts/:id/release-id` | Set the published post id. | key |
| GET `/public/v1/analytics/:integration` | Channel analytics. | key |
| GET `/public/v1/analytics/post/:postId` | Post analytics. | key |
| GET `/public/v1/notifications` | Paginated notifications. | key |
| POST `/public/v1/generate-video` | Generate an AI video. | key; video credits |
| POST `/public/v1/video/function` | Video generator helper function. | key |
| POST `/public/v1/clipping` | Start clipping. | key; clipping minutes |
| GET `/public/v1/clipping` | List clipping jobs. | key |
| GET `/public/v1/clipping/:id` | One clipping job. | key |
| GET `/public/v1/users` | Search users. | `SuperAdminGuard` |
| GET `/public/v1/debug/posts/:id` | Timeline of a post. | `SuperAdminGuard` |
| GET `/public/v1/debug/account` | Account overview of the org. | `SuperAdminGuard` |
| GET `/public/v1/debug/channels` | Channel health. | `SuperAdminGuard` |
| GET `/public/v1/debug/activity` | Org activity. | `SuperAdminGuard` |
| POST `/public/v1/credits/reset` | Reset credits of the org. | `SuperAdminGuard` |

## 20. Public (no login) utility endpoints

File: `routes/public.controller.ts`. Prefix `/public`. No auth middleware.

| Method + path | What it does | Guard |
|---|---|---|
| POST `/public/agent` | Create a post from text through the agent graph. | body `apiKey` == `AGENT_API_KEY` |
| GET `/public/posts/:id` | Public preview of a post and its thread. | none |
| GET `/public/posts/:id/comments` | Comments on the preview. | none |
| POST `/public/posts/:id/comments` | Add an anonymous comment on the preview. | none; global throttle per IP |
| POST `/public/t` | Anonymous tracking event. | none |
| POST `/public/modify-subscription` | See section 14. | signed JWT |
| GET `/public/stream` | Proxy-stream a remote file with SSRF checks on every redirect hop. | none |

## 21. MCP

Files: `libs/chat/start.mcp.ts`, `libs/chat/load.tools.service.ts`, `libs/chat/tools/*`, `libs/chat/mcp.relay.service.ts`, `libs/chat/oauth-middleware.ts`, `libs/chat/ui/*`. Mounted with `app.use` in `main.ts` via `startMcp(app)`; not Nest controllers, so `PoliciesGuard` and the throttler do not apply to them.

| Path | Auth | Notes |
|---|---|---|
| `/mcp` | `Authorization: Bearer <apiKey or pos_ token>` | Streamable HTTP, full toolset + agent. |
| `/mcp/:id` | API key in the path | Streamable HTTP, full toolset + agent. |
| `/sse/:id`, `/message/:id` | API key in the path | Legacy SSE transport. |
| `/mcp-oauth-chatgpt` | OAuth (pre-defined client, no DCR) | ChatGPT app. No agent tool. |
| `/mcp-oauth` | OAuth | Former ChatGPT path, kept for existing connectors. |
| `/mcp-oauth-claude` | OAuth (DCR) | Claude directory; AI media generation and clipping tools hidden. |
| `/mcp-oauth-dynamic` | OAuth (DCR) | Other self-registering clients; full toolset. |
| `/.well-known/oauth-protected-resource/*` | none | RFC 9728 metadata per OAuth MCP path. |
| `/.well-known/oauth-authorization-server/*` | none | RFC 8414 metadata; root issuer only with `HUBSPOT_OAUTH_CLIENT_ID`. |
| `/.well-known/openid-configuration/*` | none | Only with `OPENAI_OAUTH_CLIENT_ID`. |
| `/.well-known/openai-apps-challenge`, `/.well-known/muse-challenge/*` | none | Env-gated verification files. |

OAuth scopes: `mcp:read`, `mcp:write` (+ `openid`, `email` when OIDC is enabled). MCP protocol version `2026-07-28`.

Tools (`libs/chat/tools/tool.list.ts`), 26: IntegrationList, GroupList, IntegrationConnect, IntegrationValidation, IntegrationTrigger, IntegrationSchedulePost, PostsList, PostSettings, PostAttachments, DeletePost, IntegrationAnalytics, PostAnalytics, GenerateVideoOptions, VideoFunction, GenerateVideo, VideoStatus, Clipping, ClippingStatus, ClippingWidgetTicket, GenerateImage, UploadFromUrl, MediaList, MediaStatus, UploadWidget, UploadWidgetTicket, UploadWidgetStatus.

MCP Apps widgets (`ui://` resources): Upload Media, and Video Clipping when `UploadFactory.clippingEnabled()`. They call `/media-widget/*` and `/clipping-widget/*` with tickets.

Self-hosted relay (`MCP_SELF_HOSTED_RELAY=true`): a second MCP server built from the agent tools without widgets, used for `psh_` tokens.

## 22. Enterprise / white-label

File: `routes/enterprise.controller.ts`. Prefix `/enterprise`. No session; every request carries a signed JWT in `params`, and login, invite and reset tokens are explicitly rejected.

| Method + path | What it does | Guard |
|---|---|---|
| POST `/enterprise/create-user` | Create a user + org for a SaaS partner (`createMaxUser`). | signed JWT |
| POST `/enterprise/url` | Get a channel connect URL for an org identified by API key, with redirect and webhook URLs. | signed JWT |
| POST `/enterprise/delete-channel` | Delete a channel of an org identified by API key. | signed JWT |

## 23. Admin (platform)

File: `routes/admin.controller.ts`. Prefix `/admin`. Session + platform super admin.

| Method + path | What it does |
|---|---|
| GET `/admin/errors` | Paginated posting errors, filter by platform/email, unknown first. |
| GET `/admin/errors/platforms` | Platforms that have errors. |
| GET `/admin/stats` | Platform statistics for a date range (default last 30 days). |

Other platform super admin capabilities are spread across controllers: impersonation and account switch (section 8), `POST /settings/team/add` (section 9), billing charges/credits/refunds/coupons/manual subscription (section 14), announcements (section 15), post debug export (section 11), public API debug routes (section 19).

## 24. Health / misc

| Method + path | File | What it does |
|---|---|---|
| GET `/` | `routes/root.controller.ts` | Returns "App is running!". |
| GET `/monitor/queue/:name` | `routes/monitor.controller.ts` | Always answers that the queue is healthy (static response). |
