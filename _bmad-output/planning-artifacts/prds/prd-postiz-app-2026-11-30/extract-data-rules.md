# Extract: data model, project rules and product context (Postiz)

- Repo: `/Users/italojose/Documents/developer/postiz-app`, branch `dev` (compared against `origin/main` at `6086870d`)
- Extracted: 2026-11-30. Read-only extract; nothing was installed, built or run.
- Anything marked "(inferred)" is deduced from names or surrounding code, not stated in a document.
- No secret values are reproduced. Environment variables are listed by name only.

Counts: 89 Prisma models (44 application + 45 `mastra_*`), 11 enums, 52 rules, 5 plan tiers (FREE + 4 paid).

---

## 1. Product context

Sources: `README.md`, `CLAUDE.md`, `LICENSE`, `package.json`, `version.txt`, `i18n.json`.

| Topic | Fact | Source |
|---|---|---|
| What it is | "A social media management platform for scheduling, automating, and analyzing your content." Posts are added to a calendar, put into a workflow and published at the right time. | `README.md`, `CLAUDE.md` |
| Stated feature areas | Schedule posts, calendar view, analytics, team management, media library; AI features; collaboration (comments, invites, "exchange or buy posts"); automation through API (N8N, Make.com, Zapier); agentic surfaces (MCP, CLI, Claude / ChatGPT / Codex / Cursor connectors) | `README.md`, `CLAUDE.md` |
| Channels | "28+ channels" (`CLAUDE.md`). 36 provider files exist in `libraries/nestjs-libraries/src/integrations/social/*.provider.ts` (bluesky, dev.to, discord, dribbble, facebook, farcaster, gmb, hashnode, instagram, instagram.standalone, kick, lemmy, linkedin, linkedin.page, listmonk, mastodon, mastodon.custom, medium, mewe, moltbook, nostr, pinterest, reddit, skool, slack, telegram, threads, tiktok, tiktok.business, tumblr, twitch, vk, whop, wordpress, x, youtube) | `CLAUDE.md`, folder listing |
| Audience | Not stated as a persona. README addresses individuals and teams scheduling social content, agencies ("customer groups") and developers automating through the API (inferred) | `README.md` |
| Hosting model | Two editions of the same product: Postiz Cloud (managed SaaS, postiz.com, subscription per plan, 7-day free trial) and Postiz Open-source (self-hosted, Docker / Coolify / Railway / VPS). README: "We do not gate features or limit the license." | `README.md` section "Postiz Cloud vs. Open-source" |
| Cloud vs self-hosted limits | Cloud: channels, posts per month, team members, AI quotas, clipping minutes limited by plan. Self-hosted: unlimited; AI needs the operator's own provider keys; operator creates own developer apps on each social platform | `README.md` |
| Licence | AGPL-3.0 | `LICENSE`, `package.json` (`license`) |
| Contribution licence | Contributors sign a CLA (`ICLA.md` individuals, `CCLA.md` entities) | `CONTRIBUTING.md` |
| Version | `v1.47.0` | `version.txt` |
| Compliance statements | Official platform-approved OAuth flows; no scraping; the hosted product does not ask users to paste API keys; users authenticate directly with the social platform | `README.md` section "Postiz Compliance" |
| Tech stack (README) | pnpm workspaces, NextJS (React), NestJS, Prisma (PostgreSQL), Temporal, Resend | `README.md` |
| Apps | `apps/backend`, `apps/orchestrator`, `apps/frontend`, `apps/extension`, `apps/commands`, `apps/sdk` | folder listing |
| Libraries | `libraries/nestjs-libraries`, `libraries/react-shared-libraries`, `libraries/helpers` | folder listing |

### 1.1 Plans and limits

Source: `libraries/nestjs-libraries/src/database/prisma/subscriptions/pricing.ts`. Prices are the numbers in the file (currency not stated in the file).

| Limit | FREE | STANDARD | TEAM | PRO | ULTIMATE |
|---|---|---|---|---|---|
| month_price | 0 | 29 | 39 | 49 | 99 |
| year_price | 0 | 278 | 374 | 470 | 950 |
| channel | 0 | 5 | 10 | 30 | 100 |
| posts_per_month | 0 | 1000000 | 1000000 | 1000000 | 1000000 |
| image_generation_count | 0 | 20 | 100 | 300 | 500 |
| generate_videos | 0 | 3 | 10 | 30 | 60 |
| clipping_minutes | 0 | 60 | 120 | 300 | 600 |
| webhooks | 0 | 2 | 10 | 30 | 10000 |
| team_members | no | no | yes | yes | yes |
| community_features | no | no | yes | yes | yes |
| featured_by_gitroom | no | no | yes | yes | yes |
| ai | no | yes | yes | yes | yes |
| import_from_channels | no | yes | yes | yes | yes |
| image_generator | no | no | yes | yes | yes |
| public_api | no | yes | yes | yes | yes |
| autoPost | no | no | yes | yes | yes |

Facts about how the limits are applied (`apps/backend/src/services/auth/permissions/permissions.service.ts`):

- `FREE` exists only in `pricing.ts`; the `SubscriptionTier` enum has `STANDARD`, `PRO`, `TEAM`, `ULTIMATE`. An organization without a `Subscription` row is treated as `FREE` when `STRIPE_PUBLISHABLE_KEY` is set and as `PRO` when it is not.
- When `STRIPE_PUBLISHABLE_KEY` is not set (self-hosted without billing), every requested permission is granted.
- For paid tiers the channel limit is read from `Subscription.totalChannels`, not from `pricing[tier].channel` (the code replaces `channel` with `-10` for any tier other than `FREE`).
- Permission sections (`permission.exception.class.ts`): `channel`, `posts_per_month`, `videos_per_month`, `clipping_minutes`, `team_members`, `community_features`, `featured_by_gitroom`, `ai`, `import_from_channels`, `admin`, `webhooks`. A refused section raises `SubscriptionException` with HTTP 402.
- Controllers declare required sections with the `@CheckPolicies(...)` decorator (`permissions.ability.ts`, `permissions.guard.ts`).
- The public API refuses an organization with no subscription when `STRIPE_SECRET_KEY` is set (`apps/backend/src/services/auth/public.auth.middleware.ts`).
- Billing providers: Stripe (`libraries/nestjs-libraries/src/services/stripe.service.ts`) and RevenueCat for mobile in-app purchases (`services/payment/providers/revenuecat.provider.ts`). `Subscription.provider` defaults to `stripe`.

### 1.2 Languages / i18n

- Source language `en`. Translation files: `libraries/react-shared-libraries/src/translation/locales/<locale>/translation.json`.
- Runtime language list (`libraries/react-shared-libraries/src/translation/i18n.config.ts`): en, he, ru, zh, fr, es, pt, de, it, ja, ko, ar, tr, vi (14).
- Translation targets in `i18n.json` (lingo.dev config): he, ru, zh, fr, bn, es, pt, de, it, ja, ko, ar, tr, vi.
- Locale folders on disk: ar, bn, de, en, es, fr, he, it, ja, ka_ge, ko, pt, ru, tr, vi, zh (16). `bn` and `ka_ge` have folders but are not in the runtime language list.
- Fallback language `en`, cookie `i18next`, header `x-i18next-current-language`.

---

## 2. Tenancy model

Sources: `schema.prisma`, `apps/backend/src/services/auth/auth.middleware.ts`, `apps/backend/src/services/auth/public.auth.middleware.ts`, `libraries/nestjs-libraries/src/database/prisma/organizations/*`.

- **Tenant = `Organization`.** Almost every business model carries `organizationId` (or `orgId` on `Tags`, `Customer`, `UsedCodes`) and a relation to `Organization`. Billing is per organization: `Subscription.organizationId` is unique (one subscription per organization) and `Organization.paymentId` holds the payment-provider customer id.
- **Membership = `UserOrganization`**, a join between `User` and `Organization`, unique on `(userId, organizationId)`, with `role` and `disabled`. A user can belong to several organizations.
- **Roles (`Role` enum): `SUPERADMIN`, `ADMIN`, `USER`** (default `USER`).
  - `SUPERADMIN` is the membership created together with the organization (owner) (`organization.repository.ts` lines 37, 487; `users.repository.ts` line 144).
  - Invitations and team-member DTOs accept only `USER` or `ADMIN` (`dtos/settings/add.team.member.dto.ts`, `auth.service.ts`).
  - Role ranking used when removing members: USER = 0, ADMIN = 1, SUPERADMIN = 2 (`organization.service.ts` lines 195-196).
  - The `admin` permission section is granted to `ADMIN` and `SUPERADMIN`.
- **Instance-level admin = `User.isSuperAdmin`** (boolean, separate from the organization role). It gates admin, announcement and billing-admin endpoints and allows impersonating another user through the `impersonate` cookie/header (`auth.middleware.ts`).
- **How a request is scoped (internal API):** the `auth` cookie/header holds a JWT; only the signature and the user id are trusted, the user is reloaded from the database and must be `activated`. The organization is the one named in the `showorg` cookie/header if the user is a non-disabled member of it; otherwise the first organization that has a subscription; otherwise the first organization. A `showorg` that the user is not a member of is refused with 403. The result is set on `req.org` and `req.user`.
- **How a request is scoped (public API):** the `Authorization` header is either the organization API key (`Organization.apiKey`) or an OAuth access token starting with `pos_` (`OAuthAuthorization`). The request runs as the organization with role `SUPERADMIN`.
- **`Customer`** is not a tenant. It is a named group inside an organization (`orgId`), unique on `(orgId, name, deletedAt)`, used to group channels: `Integration.customerId` is optional. Posts can be filtered by customer through their integration (`posts.repository.ts` lines 224, 382). README calls this "customer groups".
- **User-scoped rather than organization-scoped models:** `SocialMediaAgency` (one per user), `ItemUser`, `Orders` / `MessagesGroup` (buyer and seller are users; `MessagesGroup` also stores `buyerOrganizationId`), `PayoutProblems`, and `OAuthAuthorization` (user + organization).
- **Global models with no tenant:** `Trending`, `TrendingLog`, `Star`, `PopularPosts`, `Mentions`, `Announcement`, `OAuthSelfHostedAuthorization`, all `mastra_*` tables (some `mastra_*` tables carry an optional free-text `organizationId` with no relation).

### 2.1 Soft-delete conventions

- Convention: a nullable `deletedAt DateTime?` column, usually indexed, and repository queries filter `deletedAt: null` (104 occurrences under `libraries/nestjs-libraries/src/database/prisma/**`).
- Models with `deletedAt`: `Organization`, `Tags`, `User`, `Media`, `SocialMediaAgency`, `Clipping`, `Subscription`, `Customer`, `Integration`, `Signatures`, `Comments`, `Post`, `Notifications`, `Messages`, `Webhooks`, `AutoPost`, `ThirdParty`, `OAuthApp` (18).
- `deletedAt` takes part in unique keys: `Customer @@unique([orgId, name, deletedAt])`, `OAuthApp @@unique([organizationId, deletedAt])`.
- Other state columns used instead of deletion: `OAuthAuthorization.revokedAt`, `OAuthSelfHostedAuthorization.revokedAt`, `Comments.resolvedAt`, `Integration.disabled`, `UserOrganization.disabled`, `Plugs.activated`, `AutoPost.active`, `User.activated`.
- Models without `deletedAt` that are hard-deleted in repositories: `UserOrganization`, `TagsPosts`, `Sets`, `Announcement`, `Credits`, `AgentSettings`, `SocialMediaAgencyNiche`, `OAuthSelfHostedAuthorization`. `Subscription` and `OAuthApp` have `deletedAt` and are also removed with `deleteMany` in some paths (`subscription.repository.ts` lines 92, 103; `oauth.repository.ts` line 87).
- No `migrations` directory exists; the schema is applied with `prisma db push` (`package.json` scripts `prisma-db-push`, `pm2-run`).

### 2.2 Columns that store credentials or secrets

| Model.column | What it holds | Protection observed |
|---|---|---|
| `User.password` | Local-login password | bcrypt hash (`libraries/helpers/src/auth/auth.service.ts`) |
| `Organization.apiKey` | Public API key of the organization | `AuthService.fixedEncryption` (`organization.repository.ts`) |
| `Integration.token`, `Integration.refreshToken` | Channel OAuth tokens | Encrypted as `enc:v1:<key id>:<payload>` (AES-256-GCM) when `ENCRYPTION_PROVIDER` is `local` or `aws-kms`; stored plain when it is unset. Declared in `integrationEncryptedFields` (`libraries/nestjs-libraries/src/services/encryption.service.ts`). Plain rows are encrypted on next refresh or by `encryptTokensWorkflow` |
| `Integration.customInstanceDetails` | Per-channel custom instance credentials (Mastodon custom, Lemmy, Bluesky, Listmonk, Skool) | `fixedEncryption` in those provider files (inferred from the files referencing it) |
| `ThirdParty.apiKey` | API key of a third-party integration | `AuthService.fixedEncryption` (`third-party.repository.ts`) |
| `AgentSettings.apiKey` | Organization's own LLM API key | `EncryptionService` when available, otherwise `fixedEncryption`; only a masked value leaves the server (`agent.settings.repository.ts`, `agent.settings.service.ts`) |
| `OAuthApp.clientSecret` | Client secret of an OAuth app | `fixedEncryption` (`oauth.service.ts`) |
| `OAuthAuthorization.accessToken`, `.authorizationCode`, `.codeChallenge` | Tokens issued to OAuth apps | `authorizationCode` stored through `fixedEncryption`; `accessToken` protection not verified |
| `OAuthSelfHostedAuthorization.apiKey`, `.accessToken`, `.authorizationCode` | API key of a self-hosted instance relayed by Postiz Cloud MCP, plus issued tokens | `apiKey` and `authorizationCode` through `fixedEncryption` (`oauth.service.ts`) |
| `GitHub.token` | GitHub token | Not verified |
| `Organization.paymentId`, `Subscription.identifier`, `Orders.captureId` | Payment-provider identifiers (not secrets, but billing-sensitive) | Plain |

`CLAUDE.md` names `Integration` and `User` "and similar" as credential-holding models whose raw rows must never be returned by a controller (rule R18).

---

## 3. Data model

Source: `libraries/nestjs-libraries/src/database/prisma/schema.prisma` (1857 lines). Datasource: PostgreSQL through `DATABASE_URL`. Generator: `prisma-client-js`.

Common columns: most models have `id` (uuid; `cuid` on `Subscription`, `Integration`, `Post`), `createdAt`, `updatedAt`.

### 3.1 Identity, tenancy and team

| Model | Purpose | Key fields | Relations |
|---|---|---|---|
| `Organization` | Tenant / workspace | `name`, `description`, `apiKey`, `paymentId`, `streakSince`, `allowTrial`, `isTrailing`, `shortlink` (`ShortLinkPreference`), `deletedAt` | Has many of nearly every business model; one `Subscription`; one `AgentSettings`; many `UserOrganization` |
| `User` | Person who logs in | `email`, `password`, `providerName` (`Provider`), `providerId`, `name`, `lastName`, `isSuperAdmin`, `bio`, `audience`, `timezone`, `timezoneName`, `activated`, `inviteId`, `account`, `connectedAccount`, `lastOnline`, `ip`, `agent`, `lastReadNotifications`, `sendSuccessEmails`, `sendFailureEmails`, `sendStreakEmails`, `deletedAt`. Unique `(email, providerName)` | `UserOrganization[]`, `Media` (picture), `Comments[]`, `SocialMediaAgency?`, marketplace relations, `OAuthAuthorization[]` |
| `UserOrganization` | Membership of a user in an organization | `userId`, `organizationId`, `role` (`Role`), `disabled`. Unique `(userId, organizationId)` | `User`, `Organization` |
| `Customer` | Named customer group inside an organization, used to group channels | `name`, `orgId`, `deletedAt`. Unique `(orgId, name, deletedAt)` | `Organization`, `Integration[]` |
| `ItemUser` | Key flags per user | `userId`, `key`. Unique `(userId, key)` | `User` |
| `UsedCodes` | Redeemed codes per organization (lifetime-deal codes, inferred from `services/codes.service.ts`) | `code`, `orgId` | `Organization` |

### 3.2 Channels (integrations)

| Model | Purpose | Key fields | Relations |
|---|---|---|---|
| `Integration` | A connected channel (social account) of an organization | `internalId`, `organizationId`, `name`, `customName`, `picture`, `providerIdentifier`, `type`, `token`, `refreshToken`, `tokenExpiration`, `profile`, `disabled`, `inBetweenSteps`, `refreshNeeded`, `postingTimes` (JSON string of minute offsets), `customInstanceDetails`, `customerId`, `rootInternalId`, `additionalSettings` (JSON string), `deletedAt`. Unique `(organizationId, internalId)` | `Organization`, `Customer?`, `Post[]`, `Plugs[]`, `ExisingPlugData[]`, `IntegrationsWebhooks[]`, `OrderItems[]` |
| `Plugs` | A configured plug (automation rule) on a channel | `plugFunction`, `data`, `integrationId`, `organizationId`, `activated`. Unique `(plugFunction, integrationId)` | `Integration`, `Organization` |
| `ExisingPlugData` | Record that a plug method already ran for a value (de-duplication, inferred) | `integrationId`, `methodName`, `value`. Unique on the three | `Integration` |
| `Mentions` | Cache of mentionable accounts per platform | Composite id `(name, username, platform, image)` | none |
| `GitHub` | GitHub connection of an organization (legacy "gitroom" feature, inferred) | `login`, `name`, `token`, `jobId`, `organizationId` | `Organization` |

### 3.3 Posts and content

| Model | Purpose | Key fields | Relations |
|---|---|---|---|
| `Post` | One post for one channel; threads/comments are child posts | `state` (`State`), `publishDate`, `organizationId`, `integrationId`, `content`, `delay`, `group` (groups the posts created together), `batchId`, `title`, `description`, `parentPostId`, `releaseId`, `releaseURL`, `settings` (JSON string), `image` (JSON string), `intervalInDays` (repeat), `error`, `creationMethod` (`CreationMethod`), `submittedForOrderId`, `submittedForOrganizationId`, `approvedSubmitForOrder`, `lastMessageId`, `deletedAt` | `Organization`, `Integration`, parent/children `Post`, `Comments[]`, `Errors[]`, `TagsPosts[]`, `Orders?`, `Messages?`, `PayoutProblems[]` |
| `Tags` | Organization tag for posts | `name`, `color`, `orgId`, `deletedAt` | `Organization`, `TagsPosts[]` |
| `TagsPosts` | Join post-tag | Composite id `(postId, tagId)` | `Post`, `Tags` |
| `Comments` | Team/preview comments on a post, threaded and anchored to a text range | `content`, `organizationId`, `postId`, `userId?`, `displayName`, `parentId`, `anchorStart`, `anchorEnd`, `anchorQuote`, `resolvedAt`, `deletedAt` | `Organization`, `Post`, `User?`, self relation `CommentReplies` |
| `Signatures` | Reusable post signature | `content`, `autoAdd`, `organizationId`, `deletedAt` | `Organization` |
| `Sets` | Saved preset of channels/content for the post editor | `name`, `content`, `organizationId` | `Organization` |
| `AutoPost` | RSS/URL auto-post rule | `title`, `content`, `url`, `lastUrl`, `onSlot`, `syncLast`, `active`, `addPicture`, `generateContent`, `integrations` (JSON string), `deletedAt` | `Organization` |
| `Errors` | Publishing error log per post | `message`, `platform`, `body`, `postId`, `organizationId` | `Organization`, `Post` |
| `PopularPosts` | Reference posts for AI generation (category, topic, hook) | `category`, `topic`, `content`, `hook` | none |

### 3.4 Media and AI

| Model | Purpose | Key fields | Relations |
|---|---|---|---|
| `Media` | Media library file | `name`, `originalName`, `path`, `organizationId`, `fileSize`, `type` (default `image`), `thumbnail`, `thumbnailTimestamp`, `alt`, `status` (default `ready`), `processingError`, `deletedAt` | `Organization`; used as `User` picture, `SocialMediaAgency` logo, `OAuthApp` picture |
| `Credits` | Usage ledger for metered features | `organizationId`, `credits`, `type` (default `ai_images`) | `Organization` |
| `Clipping` | A video-clipping job (YouTube video to vertical clips) | `organizationId`, `url`, `status` (default `analysing`), `error`, `title`, `thumbnail`, `duration`, `maxClips`, `fit`, `integrations`, `creditsId`, `deletedAt` | `Organization`, `ClippingClip[]` |
| `ClippingClip` | One clip produced by a clipping job | `clippingId`, `title`, `content`, `start`, `end`, `trimStart`, `status` (default `pending`), `error`, `mediaId`, `path`, `thumbnail`, `draftedAt` | `Clipping` |
| `AgentSettings` | **Added on dev, not in upstream main.** Per-organization settings of the AI agent: own LLM API key and model | `organizationId` (unique), `apiKey?`, `model?`. No `deletedAt` | `Organization` (one-to-one, `Organization.agentSettings`) |
| `mastra_*` (45 models) | Tables owned by the Mastra agent framework (threads, messages, memory, traces, scorers, datasets, experiments, schedules, skills, workspaces, MCP clients/servers, knowledge, notifications). Snake/camel names from the framework, no relations to application models. 3 are marked `@@ignore` (`mastra_ai_spans`, `mastra_evals`, `mastra_notifications`) | varies | none |

`AgentSettings` on `dev` comes with: `libraries/nestjs-libraries/src/database/prisma/agent-settings/agent.settings.repository.ts`, `agent.settings.service.ts`, `libraries/nestjs-libraries/src/dtos/settings/agent.settings.dto.ts`, changes in `apps/backend/src/api/routes/settings.controller.ts` and `copilot.controller.ts`, `libraries/nestjs-libraries/src/chat/load.tools.service.ts`, and the frontend `apps/frontend/src/components/settings/agent-settings.component.tsx` (from `git diff origin/main...dev --stat`). Behaviour in the service: without an organization key the agent uses the instance `OPENAI_API_KEY` and the default model; the organization's model only applies with its own key.

Full list of `mastra_*` models: `mastra_ai_spans`, `mastra_evals`, `mastra_messages`, `mastra_resources`, `mastra_scorers`, `mastra_threads`, `mastra_traces`, `mastra_workflow_snapshot`, `mastra_agent_versions`, `mastra_agents`, `mastra_background_tasks`, `mastra_channel_config`, `mastra_channel_installations`, `mastra_dataset_items`, `mastra_dataset_versions`, `mastra_datasets`, `mastra_experiment_results`, `mastra_experiments`, `mastra_favorites`, `mastra_knowledge_activity`, `mastra_knowledge_cursors`, `mastra_knowledge_mentions`, `mastra_knowledge_nodes`, `mastra_knowledge_records`, `mastra_knowledge_semantic_outbox`, `mastra_mcp_client_versions`, `mastra_mcp_clients`, `mastra_mcp_server_versions`, `mastra_mcp_servers`, `mastra_notifications`, `mastra_observational_memory`, `mastra_prompt_block_versions`, `mastra_prompt_blocks`, `mastra_schedule_triggers`, `mastra_schedules`, `mastra_scorer_definition_versions`, `mastra_scorer_definitions`, `mastra_skill_blobs`, `mastra_skill_versions`, `mastra_skills`, `mastra_thread_state`, `mastra_tool_provider_connections`, `mastra_workflow_definitions`, `mastra_workspace_versions`, `mastra_workspaces`.

### 3.5 Billing

| Model | Purpose | Key fields | Relations |
|---|---|---|---|
| `Subscription` | The organization's plan | `organizationId` (unique), `subscriptionTier` (`SubscriptionTier`), `provider` (default `stripe`), `identifier`, `cancelAt`, `period` (`Period`), `totalChannels`, `isLifetime`, `deletedAt` | `Organization` (one-to-one) |

Related columns on other models: `Organization.paymentId`, `Organization.allowTrial`, `Organization.isTrailing`, `Credits`, `UsedCodes`.

### 3.6 Notifications, webhooks and external access

| Model | Purpose | Key fields | Relations |
|---|---|---|---|
| `Notifications` | In-app notification of an organization | `organizationId`, `content`, `link`, `deletedAt` | `Organization` |
| `Webhooks` | Outgoing webhook endpoint of an organization | `name`, `url`, `organizationId`, `deletedAt` | `Organization`, `IntegrationsWebhooks[]` |
| `IntegrationsWebhooks` | Join webhook-channel | Composite id `(integrationId, webhookId)` | `Integration`, `Webhooks` |
| `ThirdParty` | Third-party tool connected to an organization with an API key | `identifier`, `name`, `internalId`, `apiKey`, `organizationId`, `deletedAt`. Unique `(organizationId, internalId)` | `Organization` |
| `OAuthApp` | OAuth application that can access Postiz on behalf of users (also dynamic client registration for MCP) | `organizationId?`, `name`, `description`, `pictureId`, `redirectUrl`, `redirectUris`, `clientId` (unique), `clientSecret`, `dynamic`, `tokenEndpointAuthMethod`, `deletedAt`. Unique `(organizationId, deletedAt)` | `Organization?`, `Media?`, `OAuthAuthorization[]`, `OAuthSelfHostedAuthorization[]` |
| `OAuthAuthorization` | A user's grant of an OAuth app on an organization | `oauthAppId`, `userId`, `organizationId`, `accessToken`, `authorizationCode`, `codeExpiresAt`, `codeChallenge`, `codeChallengeMethod`, `redirectUri`, `revokedAt`. Unique `(oauthAppId, userId, organizationId)` | `OAuthApp`, `User`, `Organization` |
| `OAuthSelfHostedAuthorization` | Grant that relays MCP calls from Postiz Cloud to a self-hosted instance | `oauthAppId`, `mcpUrl`, `apiKey`, `email`, `accessToken`, `authorizationCode`, PKCE fields, `revokedAt` | `OAuthApp` |
| `Announcement` | Instance-wide banner written by an instance admin | `title`, `description`, `color` (`AnnouncementColor`) | none |

### 3.7 Marketplace / agencies (present in schema; README mentions "exchange or buy posts")

| Model | Purpose | Key fields | Relations |
|---|---|---|---|
| `SocialMediaAgency` | Agency profile owned by a user | `userId` (unique), `name`, `logoId`, `website`, `slug`, social links, `shortDescription`, `description`, `approved`, `deletedAt` | `User`, `Media?`, `SocialMediaAgencyNiche[]` |
| `SocialMediaAgencyNiche` | Niche of an agency | Composite id `(agencyId, niche)` | `SocialMediaAgency` |
| `MessagesGroup` | Conversation between a buyer and a seller | `buyerOrganizationId`, `buyerId`, `sellerId`. Unique `(buyerId, sellerId)` | `User` x2, `Organization`, `Messages[]`, `Orders[]` |
| `Messages` | Message in a conversation | `from` (`From`), `content`, `groupId`, `special`, `deletedAt` | `MessagesGroup`, `Post[]` |
| `Orders` | Order between buyer and seller | `buyerId`, `sellerId`, `status` (`OrderStatus`), `messageGroupId`, `captureId` | `User` x2, `MessagesGroup`, `OrderItems[]`, `Post[]`, `PayoutProblems[]` |
| `OrderItems` | Line of an order: a channel, quantity and price | `orderId`, `integrationId`, `quantity`, `price` | `Orders`, `Integration` |
| `PayoutProblems` | Failed payout record | `status`, `orderId`, `userId`, `postId?`, `amount` | `Orders`, `User`, `Post?` |

No repository folder exists for the marketplace models (see section 4); whether the feature is still active was not verified.

### 3.8 Analytics / growth data (legacy "gitroom", inferred)

| Model | Purpose | Key fields |
|---|---|---|
| `Star` | Daily GitHub stars and forks per repository | `login`, `date`, `stars`, `totalStars`, `forks`, `totalForks`. Unique `(login, date)` |
| `Trending` | Trending list per language | `trendingList`, `language` (unique), `hash`, `date` |
| `TrendingLog` | Log of trending changes | `language`, `date` |

### 3.9 Enums (11)

| Enum | Values | Used by |
|---|---|---|
| `Role` | `SUPERADMIN`, `ADMIN`, `USER` | `UserOrganization.role` |
| `Provider` | `LOCAL`, `GITHUB`, `GOOGLE`, `APPLE`, `FARCASTER`, `WALLET`, `GENERIC` | `User.providerName` (login provider) |
| `State` | `QUEUE`, `PUBLISHED`, `ERROR`, `DRAFT` | `Post.state` |
| `CreationMethod` | `UNKNOWN`, `WEB`, `MCP`, `API`, `AUTOPOST`, `CLI` | `Post.creationMethod` |
| `SubscriptionTier` | `STANDARD`, `PRO`, `TEAM`, `ULTIMATE` | `Subscription.subscriptionTier` |
| `Period` | `MONTHLY`, `YEARLY` | `Subscription.period` |
| `ShortLinkPreference` | `ASK`, `YES`, `NO` | `Organization.shortlink` |
| `AnnouncementColor` | `INFO`, `WARNING`, `ERROR` | `Announcement.color` |
| `OrderStatus` | `PENDING`, `ACCEPTED`, `CANCELED`, `COMPLETED` | `Orders.status` |
| `From` | `BUYER`, `SELLER` | `Messages.from` |
| `APPROVED_SUBMIT_FOR_ORDER` | `NO`, `WAITING_CONFIRMATION`, `YES` | `Post.approvedSubmitForOrder` |

Statuses stored as free strings rather than enums: `Media.status`, `Media.type`, `Clipping.status`, `Clipping.fit`, `ClippingClip.status`, `Credits.type`, `PayoutProblems.status`, `Subscription.provider`, `Integration.type`, `Integration.providerIdentifier`.

JSON stored in `String` columns: `Integration.postingTimes`, `Integration.additionalSettings`, `Post.settings`, `Post.image`, `AutoPost.integrations`, `Clipping.integrations`, `Errors.body`, `Sets.content`, `Plugs.data` (inferred from defaults and names).

---

## 4. Repository / service layer layout

Root: `libraries/nestjs-libraries/src/database/prisma/`. Each domain folder holds a `*.repository.ts` and a `*.service.ts`. All are registered in the global `database.module.ts`. Repositories receive typed access through `PrismaRepository<'modelName'>` from `prisma.service.ts`.

| Folder | Domain |
|---|---|
| `admin-stats` | Instance-admin statistics |
| `agencies` | Social media agency profiles and niches |
| `agent-settings` | Per-organization AI agent key and model (added on dev, not in upstream main) |
| `announcements` | Instance-wide announcements |
| `autopost` | RSS/URL auto-post rules |
| `clipping` | Video clipping jobs and clips |
| `errors` | Publishing error log |
| `integrations` | Channels, tokens, customers, plugs, posting times |
| `media` | Media library |
| `notifications` | In-app notifications (and email dispatch through the service) |
| `oauth` | OAuth apps, authorizations, self-hosted relay |
| `organizations` | Organizations, memberships, roles, API key, invites |
| `posts` | Posts, tags, comments, calendar queries |
| `sets` | Saved sets |
| `signatures` | Signatures |
| `subscriptions` | Subscriptions, credits, `pricing.ts` |
| `third-party` | Third-party API-key connections |
| `users` | Users, profile, login providers |
| `webhooks` | Outgoing webhooks |

Files at the root of the folder: `schema.prisma`, `prisma.service.ts`, `database.module.ts`.

Other server folders referenced by the module: `libraries/nestjs-libraries/src/integrations` (provider implementations and `integration.manager.ts`), `services` (Stripe, payment providers, encryption, email, attribution), `chat` (Mastra agent), `openai`, `videos`, `short-linking`, `encryption`, `dtos`.

Backend surface (`apps/backend/src`): `api/routes/*.controller.ts` (31 files), `public-api/routes/v1`, `services/auth` (auth middleware, public auth middleware, permissions, super-admin guard).

Orchestrator (`apps/orchestrator/src`): `workflows/` (send.email, streak, clipping, encrypt.tokens, digest.email, refresh.token, missing.post, generate.video, process.media, autopost), `workflows/post-workflows/post.workflow.v1.0.1.ts` through `v1.1.2.ts` (12 versioned files), `activities/` (video, autopost, media, clipping, email, post, integrations), `signals/`.

---

## 5. Project rules (testable statements)

Each rule is written so a reviewer can answer yes/no. Source in brackets.

### 5.1 Tooling and structure

- **R1.** Only pnpm is used as dependency manager; no npm or yarn commands or lockfiles are introduced. [`CLAUDE.md`]
- **R2.** Dependencies are declared only in the root `package.json`. [`CLAUDE.md`]
- **R3.** Linting is run only from the repository root. [`CLAUDE.md`]
- **R4.** Server logic is placed in `libraries/nestjs-libraries` ("libs/server"); `apps/backend` contains controllers that import from the libraries. [`CLAUDE.md`]
- **R5.** Background jobs (workflows and activities) are placed in `apps/orchestrator` (Temporal). [`CLAUDE.md`]
- **R6.** Code is formatted with Prettier using single quotes. [`.prettierrc`]
- **R7.** Code passes the root ESLint config (`next/core-web-vitals`, `next/typescript`; `no-explicit-any`, `no-unused-vars`, `ban-ts-comment` and five other rules are switched off). [`eslint.config.mjs`]
- **R8.** The runtime is Node `22.23.4` with `pnpm@10.6.1`. [`package.json` `engines`, `packageManager`]
- **R9.** The Prisma client is generated on `postinstall`, and the schema is applied with `prisma db push` (Prisma 6.5.0); there is no migrations folder. [`package.json` scripts]
- **R10.** A new environment variable is added to `.env.example`. [`.github/copilot-instructions.md`]

### 5.2 Backend

- **R11.** Every backend feature passes through DTO > Controller > Service > Repository, with no layer skipped. [`CLAUDE.md`]
- **R12.** Where a manager exists the chain is DTO > Controller > Manager > Service > Repository. [`CLAUDE.md`]
- **R13.** No raw SQL is written; all database access goes through Prisma. (No `$queryRaw` / `$executeRaw` was found under `apps` or `libraries`.) [`CLAUDE.md`]
- **R14.** A change does not break existing production users; when stored data is affected a migration is provided. [`CLAUDE.md`]
- **R15.** Before a field is added to a shared repository/service `select`, or a shared method's return shape changes, all consumers are checked (frontend, public API, MCP/agent tools, orchestrator, webhooks) and the change is confirmed for each. [`CLAUDE.md`]
- **R16.** A stored field is not exposed on a new external surface (public API, MCP, webhooks) without asking first and checking what existing production rows hold in that column. [`CLAUDE.md`]
- **R17.** The meaning or format of a value persisted in an existing column is not changed without asking first. [`CLAUDE.md`]
- **R18.** A controller never returns a raw Prisma row of a credential-holding model (`Integration`, `User` and similar). Repository writes on those models use a `select` with only the needed fields (example: `select: { id: true }`), or the controller returns nothing. [`CLAUDE.md`]
- **R19.** Code reached from external payment webhooks (Stripe, RevenueCat), including everything down the stack (`SubscriptionService.createOrUpdateSubscription`, `modifySubscription`, `deleteSubscription`), does not throw: no `throw` is added and every call that can fail is caught and logged. [`CLAUDE.md`]
- **R20.** Generic code contains no provider-specific branch (no `if (facebookProvider)` outside the provider's own file). Provider-specific behaviour is added as a function on the provider interface, called generically, and implemented in the provider. [`CLAUDE.md`]
- **R21.** No new file is created that holds only algorithmic logic, unless unavoidable. [`CLAUDE.md`]
- **R22.** New code follows a pattern that already exists elsewhere in the codebase. [`CLAUDE.md`]

### 5.3 Temporal (orchestrator)

- **R23.** A workflow file that exists in `origin/main` is never edited. A change is made as a new workflow file with a new version, and every caller is switched to the new version. [`CLAUDE.md`; existing practice in `apps/orchestrator/src/workflows/post-workflows/post.workflow.v1.x.y.ts`]
- **R24.** The parameters of an existing activity are never changed. A change is made as a new activity with the new parameters plus a new workflow that uses it. [`CLAUDE.md`]

### 5.4 Frontend

- **R25.** No frontend component is installed from npm; components are written natively. [`CLAUDE.md`]
- **R26.** Styling uses Tailwind 3; before a component is written, `apps/frontend/src/app/colors.scss`, `apps/frontend/src/app/global.scss` and `apps/frontend/tailwind.config.js` are read. [`CLAUDE.md`]
- **R27.** No `--color-custom*` variable is used (deprecated). [`CLAUDE.md`]
- **R28.** Existing components are checked first so that a new component matches the existing design. [`CLAUDE.md`]
- **R29.** UI components live in `apps/frontend/src/components/ui`, other components in `apps/frontend/src/components`, routing in `apps/frontend/src/app`. [`CLAUDE.md`]
- **R30.** Data is fetched with SWR and the `useFetch` hook from `libraries/helpers/src/utils/custom.fetch.tsx`. [`CLAUDE.md`]
- **R31.** Each `useSWR` call is in its own hook and complies with `react-hooks/rules-of-hooks`; a hook does not return an object of functions that call `useSWR`. [`CLAUDE.md`]
- **R32.** `eslint-disable-next-line` is never used to silence the rules-of-hooks rule. [`CLAUDE.md`]
- **R33.** The framework version has breaking changes; the guide in `node_modules/next/dist/docs/` is read before frontend code is written. [`apps/frontend/AGENTS.md`]
- **R34.** User-facing strings are added to `libraries/react-shared-libraries/src/translation/locales/en/translation.json` and translated per locale. (inferred from `i18n.json` and the `dev` diff, which changes the `en` and `pt` files) [`i18n.json`]

### 5.5 Pull requests and process

- **R35.** Every PR description follows `.github/PULL_REQUEST_TEMPLATE.md` (sections: What kind of change, Why, Other information, QA, Checklist). [`CLAUDE.md`, template]
- **R36.** Every PR description has a section headed exactly `# QA` (other accepted headings: `# Testing`, `# Test plan`, `# How to test`, `# How to verify`, `# Verification`, `# Steps to test`, `# Manual testing`). [`CLAUDE.md`]
- **R37.** The QA section holds real steps (setup, action, expected result) that a reviewer can run without asking the author, written as numbered checkboxes (`1. [ ] step`), outside any fenced code block. [`CLAUDE.md`, template]
- **R38.** The QA section is never the template placeholder, `N/A`, `TBD`, `todo`, `none` or a bare empty checkbox. This applies to one-line fixes and to agents. [`CLAUDE.md`]
- **R39.** `# What kind of change does this PR introduce?` states the type, the area (backend, frontend, orchestrator, provider or screen), what concretely changed and where (function, endpoint, file or field) in one to three sentences, and what deliberately stayed the same. A bare category is not accepted. [`CLAUDE.md`, template]
- **R40.** A PR fixes one issue only, and the author has checked that no similar issue or PR is open. [template checklist]
- **R41.** PRs target the `main` branch from a fork/feature branch. [`CONTRIBUTING.md`]
- **R42.** Contributors apply through the contribution form and sign the CLA before a PR is merged. [`CONTRIBUTING.md`, template]
- **R43.** A change of more than 3 lines is discussed in an issue or on Discord first. [`CONTRIBUTING.md`]
- **R44.** External PRs generated primarily by AI tools are not accepted; the template checklist asks the author to confirm no AI was used. [`CONTRIBUTING.md`, template]
- **R45.** Commit messages use conventional commits (`feat:`, `fix:`, `chore:`). [`.github/copilot-instructions.md`; matches recent `git log`]
- **R46.** Complex logic is commented; PRs with UI changes include screenshots or GIFs. [`.github/copilot-instructions.md`]
- **R47.** After an agent finishes a change, another agent compares the new code with existing system code to confirm it is not an unusual pattern. [`CLAUDE.md`]

### 5.6 Security

- **R48.** Vulnerabilities are reported privately through GAdvisory; GitHub private vulnerability reporting is disabled. [`SECURITY.md`]
- **R49.** Only the latest release is supported for security fixes. [`SECURITY.md`]
- **R50.** Insecure default configurations shipped by Postiz count as vulnerabilities; operator misconfiguration of a self-hosted instance does not. [`SECURITY.md`]
- **R51.** Authorization claims are never trusted from the JWT body; the user is re-resolved from the database by id. [code comment in `apps/backend/src/services/auth/auth.middleware.ts`]
- **R52.** Server-side fetches of user-supplied instance URLs (WordPress, Mastodon, Lemmy, Listmonk, Bluesky PDS) are blocked when they resolve to private/loopback addresses, unless `DISABLE_SSRF_PROTECTION` is set. [`.env.example` comment]

### 5.7 Conventions observed in code (not written as rules)

- Organization scoping: repository methods take the organization id and filter on it (inferred from repository signatures such as `getSettings(org)`, `getIntegrationsList(orgId)`).
- Soft delete with `deletedAt` and `deletedAt: null` filters (section 2.1).
- Secrets stored through `AuthService.fixedEncryption` or `EncryptionService` (section 2.2).
- Plan limits enforced with `@CheckPolicies` and `PermissionsService` (section 1.1).
- File naming: dotted lowercase names (`agent.settings.repository.ts`, `posts.controller.ts`), folder per domain, constructor-injected private members prefixed with `_`.
- Import alias `@gitroom/...` for libraries and apps (for example `@gitroom/nestjs-libraries/...`, `@gitroom/helpers/...`).

---

## 6. Configuration surface (names only)

Sources: `.env.example`, `docker-compose.yaml`, `docker-compose.dev.yaml`. Reference linked in the file: docs.postiz.com/configuration/reference.

| Purpose | Variables |
|---|---|
| Required core | `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `FRONTEND_URL`, `NEXT_PUBLIC_BACKEND_URL`, `BACKEND_INTERNAL_URL` |
| Only in compose | `MAIN_URL`, `TEMPORAL_ADDRESS`, `NEXT_PUBLIC_UPLOAD_DIRECTORY`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` |
| Storage | `STORAGE_PROVIDER` (local or cloudflare), `UPLOAD_DIRECTORY`, `NEXT_PUBLIC_UPLOAD_STATIC_DIRECTORY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ACCESS_KEY`, `CLOUDFLARE_SECRET_ACCESS_KEY`, `CLOUDFLARE_BUCKETNAME`, `CLOUDFLARE_BUCKET_URL`, `CLOUDFLARE_REGION` |
| Media processing / clipping | `RUNPOD_API_KEY`, `RUNPOD_ENDPOINT_ID`, `RUNPOD_API_URL`, `RUNPOD_INGEST_ENDPOINT_ID`, `RUNPOD_CLIPPER_ENDPOINT_ID`, `DEEPGRAM_API_KEY` |
| Email | `EMAIL_PROVIDER` (resend, ses or nodemailer; when set, user activation is required), `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`, `RESEND_API_KEY`, `SES_REGION`, `SES_ACCESS_KEY`, `SES_SECRET_ACCESS_KEY` |
| Token encryption | `ENCRYPTION_PROVIDER` (local or aws-kms), `ENCRYPTION_KEY`, `ENCRYPTION_KMS_REGION`, `ENCRYPTION_KMS_DATA_KEY`, `ENCRYPTION_KMS_ACCESS_KEY`, `ENCRYPTION_KMS_SECRET_ACCESS_KEY`, `ENCRYPTION_READ_ONLY` |
| Registration / login | `DISABLE_REGISTRATION`, `APPLE_BUNDLE_ID`, `APPLE_SERVICE_ID`, `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `NEYNAR_CLIENT_ID`, `NEYNAR_SECRET_KEY`, `NEYNAR_APP_FID`, `NEYNAR_APP_MNEMONIC`, `NEYNAR_SPONSOR_SIGNERS`, `POSTIZ_GENERIC_OAUTH`, `POSTIZ_OAUTH_URL`, `POSTIZ_OAUTH_AUTH_URL`, `POSTIZ_OAUTH_TOKEN_URL`, `POSTIZ_OAUTH_USERINFO_URL`, `POSTIZ_OAUTH_CLIENT_ID`, `POSTIZ_OAUTH_CLIENT_SECRET`, `POSTIZ_OAUTH_SCOPE`, `NEXT_PUBLIC_POSTIZ_OAUTH_DISPLAY_NAME`, `NEXT_PUBLIC_POSTIZ_OAUTH_LOGO_URL` |
| Social provider apps | `X_URL`, `X_API_KEY`, `X_API_SECRET`, `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `THREADS_APP_ID`, `THREADS_APP_SECRET`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `TIKTOK_CLIENT_ID`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_BUSINESS_CLIENT_ID`, `TIKTOK_BUSINESS_CLIENT_SECRET`, `PINTEREST_CLIENT_ID`, `PINTEREST_CLIENT_SECRET`, `DRIBBBLE_CLIENT_ID`, `DRIBBBLE_CLIENT_SECRET`, `TUMBLR_CLIENT_ID`, `TUMBLR_CLIENT_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN_ID`, `SLACK_ID`, `SLACK_SECRET`, `SLACK_SIGNING_SECRET`, `MASTODON_URL`, `MASTODON_CLIENT_ID`, `MASTODON_CLIENT_SECRET`, `BEEHIIVE_API_KEY`, `BEEHIIVE_PUBLICATION_ID`, `LISTMONK_DOMAIN`, `LISTMONK_USER`, `LISTMONK_API_KEY`, `LISTMONK_LIST_ID`, `EXTENSION_ID` |
| Provider visibility / migration | `HIDDEN_PROVIDERS`, `MIGRATE_PROVIDERS` |
| AI | `OPENAI_API_KEY`, `EVOLINK_API_KEY`; referenced in comments: `ELEVENSLABS_API_KEY`, `FAL_KEY` |
| OAuth apps / MCP / agents | `OPENAI_OAUTH_CLIENT_ID`, `HUBSPOT_OAUTH_CLIENT_ID`, `HUBSPOT_APP_CLIENT_ID`, `HUBSPOT_APP_CLIENT_SECRET`, `DCR_VERIFIED_DOMAINS`, `MCP_SELF_HOSTED_RELAY`, `CANVA_APP_ORIGIN` |
| Payments | `FEE_AMOUNT`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_SIGNING_KEY`, `STRIPE_SIGNING_KEY_CONNECT`, `REVENUECAT_SECRET_KEY`, `REVENUECAT_WEBHOOK_SECRET`, `IN_APP_PURCHASE_REJECT_SANDBOX` |
| Attribution | `LEADJOURNEY_POSTBACK_URL`, `LEADJOURNEY_POSTBACK_SECRET` |
| Short links | `DUB_TOKEN`, `DUB_API_ENDPOINT`, `DUB_SHORT_LINK_DOMAIN`, `SHORT_IO_SECRET_KEY`, `KUTT_API_KEY`, `KUTT_API_ENDPOINT`, `KUTT_SHORT_LINK_DOMAIN`, `LINK_DRIP_API_KEY`, `LINK_DRIP_API_ENDPOINT`, `LINK_DRIP_SHORT_LINK_DOMAIN` |
| Security / limits | `NOT_SECURED`, `API_LIMIT`, `DISABLE_SSRF_PROTECTION`, `RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET_KEY` |
| UI / misc | `NEXT_PUBLIC_DISCORD_SUPPORT`, `NEXT_PUBLIC_POLOTNO`, `IS_GENERAL`, `NX_ADD_PLUGINS` |

Behaviour switches worth noting for requirements: `STRIPE_PUBLISHABLE_KEY` unset disables all plan limits; `EMAIL_PROVIDER` set makes account activation mandatory; `ENCRYPTION_PROVIDER` unset stores channel tokens plain; `MCP_SELF_HOSTED_RELAY` is for Postiz Cloud only.

### 6.1 Runtime services (compose)

- `docker-compose.yaml` (self-hosted): `postiz` (image `ghcr.io/gitroomhq/postiz-app:latest`), `postiz-postgres` (Postgres 17), `postiz-redis` (Redis 7.2), `spotlight` (Sentry Spotlight), Temporal stack (`temporal`, `temporal-postgresql`, `temporal-elasticsearch`, `temporal-admin-tools`, `temporal-ui`). Volumes for Postgres, Redis, config and uploads.
- `docker-compose.dev.yaml`: Postgres 17, Redis 7, pgAdmin, RedisInsight and the same Temporal stack.
- Other deploy descriptors present: `railway.toml`, `Dockerfile.dev`, `Jenkins/`, `.github/workflows/` (build, build-containers, build-extension, publish-extension, codeql, deploy-aws, eslint, stale, staging-conflicts, issue-label-triggers).

### 6.2 Root scripts (`package.json`)

`dev`, `dev-backend`, `dev:backend`, `dev:frontend`, `dev:orchestrator`, `dev:docker`, `dev:stripe`, `build`, `build:backend`, `build:frontend`, `build:orchestrator`, `build:extension`, `start:prod:backend`, `start:prod:frontend`, `start:prod:orchestrator`, `pm2`, `pm2-run`, `prisma-generate`, `prisma-db-push`, `prisma-db-pull`, `prisma-reset`, `commands:build:development`, `publish-sdk`, `docker-build`, `docker-create`, `postinstall`, `test` (Jest with coverage). No root `lint` script is defined in `package.json`.

---

## 7. Inconsistencies and unverified points

1. Frontend framework: `CLAUDE.md` says "Vite ReactJS"; `README.md` says NextJS; `eslint.config.mjs` extends `next/*`; `apps/frontend/AGENTS.md` is a Next.js-generated block. Which one is current was not verified.
2. `.github/copilot-instructions.md` describes NX, `cron` and `workers` apps, Redis/BullMQ queues, Node 20.17.0 and pnpm 8+. The repo has no `cron`/`workers` app, uses Temporal, and `package.json` declares Node 22.23.4 (`engines`) while `volta` pins 20.17.0. The file appears older than the code.
3. AI-contribution policy: `CONTRIBUTING.md` and the PR checklist reject AI-generated PRs, while `CLAUDE.md` gives PR rules "for humans and agents alike". The scope (external contributors versus the core team) is not stated.
4. Marketplace models (`Orders`, `OrderItems`, `MessagesGroup`, `Messages`, `PayoutProblems`) and growth models (`Star`, `Trending`, `TrendingLog`, `GitHub`) have no repository folder; whether these features are active or legacy was not verified.
5. Protection of `OAuthAuthorization.accessToken`, `OAuthSelfHostedAuthorization.accessToken` and `GitHub.token` at rest was not verified. `Integration.customInstanceDetails` encryption is inferred.
6. `CLAUDE.md` says linting runs from the root, but the root `package.json` has no `lint` script; the exact lint command was not found.
7. Locales `bn` and `ka_ge` have translation folders but are not in the runtime language list.
8. `pricing.ts` gives no currency, and the "7-day free trial" in the README was not traced to code.
9. `CLAUDE.md` says "28+ channels"; 36 provider files exist. The number of providers enabled in the UI was not verified.
