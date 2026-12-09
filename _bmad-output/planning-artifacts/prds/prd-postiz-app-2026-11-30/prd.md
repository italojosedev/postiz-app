---
title: "Postiz: Product Requirements Document (as-built baseline)"
status: final
implementation_status: complete
baseline_version: v1.47.0
baseline_branch: dev (545bcb60), compared against origin/main (6086870d)
created: 2026-11-30
updated: 2026-11-30
---

# PRD: Postiz (as-built baseline)

## 0. Document Purpose

This document describes Postiz **as it already exists in this repository**. The product was adopted complete; nothing in sections 1 to 7 is a plan. Every functional requirement (FR) here is already implemented, so the implementation status of this PRD is **complete**.

**Who it is for.** AI agents (and the people directing them) who add features to this fork. Its job is to stop duplication: before building anything, an agent checks here whether the capability, the data model, the extension point or the UI building block already exists.

**How to use it.**

1. Look up the domain noun in the Glossary (section 3) and use that exact term.
2. Find the capability in Features (section 4). Each FR says what exists and where the code lives.
3. If the capability is close but not there, check the Reuse Map (section 5) for the extension point to build on instead of creating a parallel mechanism.
4. Before adding a table or a column, check the data models that already exist (section 5.4) and their full definitions in `extract-data-rules.md` section 3.
5. Follow the Project Rules (section 6). They are constraints, not suggestions.
6. Check Legacy and Unverified Code (section 9) before reusing anything that looks abandoned. If the public documentation says something different from this PRD, section 9.1 lists the known conflicts; the code wins.
7. Before relying on a detail of behaviour, open the extract named for that area. The extracts keep an "(inferred)" mark on every statement that was deduced from a name and not read in the code; this PRD does not repeat those marks on each line.

**What it is built from.** A static read of the code on branch `dev` on 2026-11-30, plus the public documentation at docs.postiz.com. Nothing was run. The detailed extracts sit next to this file and are the reference for anything this PRD summarises:

| Extract | Content |
|---|---|
| `extract-backend-api.md` | 32 controllers, 253 endpoints, auth, roles, plan enforcement, rate limits |
| `extract-frontend.md` | 28 routes, 16 product areas, 65 reusable building blocks, conventions |
| `extract-integrations-workflows.md` | 35 channel providers, 36 other integrations, 25 workflows, 45 activities, developer surface |
| `extract-data-rules.md` | 89 data models, 11 enums, tenancy, 52 project rules, configuration surface |
| `extract-docs.md` | Public documentation: installation, configuration, provider setup, public API |

**Conventions in this document.**

- `[DEV-ONLY]` marks something that exists on branch `dev` of this fork and not in upstream `main`.
- `[UNVERIFIED]` marks a statement that was read from names or partial code and not confirmed. Each one is listed in section 10.
- `[ASSUMPTION]` marks an inference made while writing. Each one is indexed in section 11.
- Paths are relative to the repository root. `LIB` means `libraries/nestjs-libraries/src`, `BE` means `apps/backend/src`, `ORCH` means `apps/orchestrator/src`, `FE` means `apps/frontend/src`.

**Not in this document.** Features designed for this fork but not built (section 8.2). They must not be assumed to exist.

## 1. Vision

Postiz is a social media management platform: a team connects its social accounts, writes a post once, adapts it per channel, schedules it on a calendar, and Postiz publishes it at the right time. The same post can go to many channels, each with its own text, media and channel-specific settings, and a published post can be followed by thread items or comments.

Around that core, Postiz gives the team an AI layer (an agent that schedules posts by conversation, a post generator, AI images and videos, video clipping), analytics per channel and per post, a media library, client review through public preview links, and automations (auto-post from RSS, plugs that react to a post's performance).

Postiz is also a platform for other software. Everything a person does in the dashboard can be done through a public API, an MCP server for AI assistants, an OAuth app model, outbound webhooks, an SDK and a white-label interface for partners.

It ships in two editions from one codebase: **Postiz Cloud**, a managed service with paid plans and limits, and **Postiz Open-source**, self-hosted under AGPL-3.0 with no limits, where the operator brings their own platform apps and AI keys.

## 2. Target User

### 2.1 Jobs To Be Done

- **Solo creator or small business.** "I want to plan a week of posts for all my channels in one sitting and not think about it again."
- **Marketing team.** "We want one calendar everyone sees, with drafts reviewed before they go out."
- **Agency.** "We manage channels for several customers. We need them grouped per customer, and customers must be able to connect their own accounts and comment on drafts without getting a login."
- **Developer or automation builder.** "I want to schedule posts from my own system, from n8n or Make, or from an AI assistant."
- **Self-hosting operator.** "I want this running on my own server, with my own platform apps, and no plan limits."
- **SaaS partner.** "I want to embed scheduling in my product and create users and channels on their behalf."
- **Platform operator (Postiz Cloud staff).** "I need to support customers: impersonate, refund, grant credits, read publishing errors."

### 2.2 Non-Users

- People who want a social inbox, direct messages or comment moderation. Postiz publishes; it does not manage replies.
- Paid advertising buyers. There is no ads management in the product today (see section 8.2).

### 2.3 Key User Journeys

Kept short on purpose: these are for orientation, and the FRs carry the detail.

- **UJ-1. Lena schedules one post to three channels.** Signed in, she opens the calendar, clicks an empty slot, picks three channels, writes the global text, customises the LinkedIn version, attaches an image and schedules. At the scheduled time each channel publishes and she gets a notification.
- **UJ-2. An agency gets a customer's channel without sharing passwords.** The agency sends a connect link. The customer, who has no Postiz account, opens it, authorises their account on the platform, and the channel appears in the agency's workspace under that customer.
- **UJ-3. A client reviews a draft.** The team shares a preview link. The client opens it without logging in, selects a sentence and leaves a comment, and the team resolves it.
- **UJ-4. A developer schedules from code.** They copy the organization API key from Settings, call `POST /public/v1/posts`, and later receive a webhook when the post is published.
- **UJ-5. A user works through an AI assistant.** They add Postiz to Claude or ChatGPT through MCP, approve the OAuth consent, and ask the assistant to list channels and schedule a post.
- **UJ-6. An operator self-hosts.** They run the Docker Compose stack, set the required variables, create their own developer apps on each social platform and register the first account.

## 3. Glossary

Use these terms exactly. The code name is given where it differs, because agents search by it.

- **Organization** (`Organization`). The tenant. Every business record belongs to one. Billing is per Organization. Code and UI sometimes say "workspace" or "company"; they mean Organization.
- **User** (`User`). A person who logs in. A User can belong to several Organizations.
- **Membership** (`UserOrganization`). The link between a User and an Organization, with a **Role** and a `disabled` flag.
- **Role** (`Role`). `SUPERADMIN` (owner, created with the Organization), `ADMIN`, `USER`. Scoped to one Organization.
- **Platform super admin** (`User.isSuperAdmin`). An instance-level flag for Postiz staff, separate from Role. Allows impersonation and admin tools.
- **Customer** (`Customer`). A named group of Channels inside an Organization. Not a tenant. The UI also calls it "group".
- **Channel** (`Integration`). One connected social account of an Organization. The code says "integration"; the UI says "channel". This document says Channel.
- **Provider** (`SocialProvider`). The implementation for one social network (for example `x`, `linkedin-page`). A Channel is an instance of a Provider.
- **Post** (`Post`). One piece of content for one Channel. States: `QUEUE`, `PUBLISHED`, `ERROR`, `DRAFT`.
- **Post group** (`Post.group`). The Posts created together in one editor session, one per selected Channel.
- **Thread item** (child `Post` via `parentPostId`). A follow-up post or comment published after the main Post on the same Channel.
- **Creation method** (`CreationMethod`). Where a Post came from: `WEB`, `API`, `MCP`, `AUTOPOST`, `CLI`, `UNKNOWN`.
- **Time slot** (`Integration.postingTimes`). A Channel's preferred posting times, used to find the next free slot.
- **Tag** (`Tags`). A coloured label on Posts, per Organization.
- **Set** (`Sets`). A saved editor preset (Channels and content) reused when creating a Post.
- **Signature** (`Signatures`). Reusable closing text inserted into Posts, optionally by default.
- **Plug** (`Plugs`). An automation attached to a Channel. A **global plug** runs after publishing when a condition is met (for example repost after N likes). An **internal plug** is configured per Post and makes other Channels engage with it.
- **Autopost** (`AutoPost`). A rule that watches an RSS or XML feed and creates Posts from new items.
- **Third-party app** (`ThirdParty`). An external content tool connected with an API key (HeyGen, Reel.Farm, HubSpot). Not a Channel.
- **Webhook** (`Webhooks`). An outbound HTTP call Postiz makes to the Organization's URL when a Post is published.
- **Media** (`Media`). A file in the Organization's media library.
- **Credits** (`Credits`). The usage ledger for metered features: `ai_images`, `ai_videos`, `clipping_minutes`.
- **Clipping** (`Clipping`, `ClippingClip`). A job that turns a long video into short clips and draft Posts.
- **Agent.** The conversational AI that can list Channels and schedule Posts, built on the Mastra framework. Distinct from **Copilot**, the in-editor writing assistant.
- **Tier** (`SubscriptionTier` plus `FREE`). The plan of an Organization: `FREE`, `STANDARD`, `TEAM`, `PRO`, `ULTIMATE`.
- **Policy section** (`Sections`). A named permission checked against the Tier or Role: `channel`, `posts_per_month`, `videos_per_month`, `clipping_minutes`, `team_members`, `community_features`, `featured_by_gitroom`, `ai`, `import_from_channels`, `admin`, `webhooks`.
- **Preview** (`/p/[id]`). The public, login-free page of a Post used for client review.
- **Connect link.** A one-hour link that lets a person without an account connect their Channel to an Organization.
- **OAuth app** (`OAuthApp`). An application that accesses Postiz on behalf of Users. Postiz is the OAuth provider here.
- **Public API.** The `/public/v1` HTTP API authenticated by the Organization API key or an OAuth app token.
- **MCP server.** The Model Context Protocol endpoint that exposes Postiz tools to AI assistants.
- **member.** Any User with a non-disabled Membership in the active Organization, whatever the Role. Used in FRs when the Role does not matter.
- **admin.** A member whose Role is `ADMIN` or `SUPERADMIN`. Not the same as Platform super admin.
- **operator.** The person or company running a Postiz instance (sets environment variables, registers platform apps). On Postiz Cloud the operator is Postiz itself.
- **Platform.** On its own, an external social network or service (X, LinkedIn, Stripe). The exceptions are the fixed phrases "Platform super admin", "platform administration" and "developer platform", which refer to a Postiz instance and what it offers to developers.
- **Provider helper** (`@Tool` on a Provider method). A function a Provider exposes for one Channel, such as "list subreddits". Callable from the editor, the Public API and the Agent. The code calls it a "tool"; this document says Provider helper to keep it apart from the next term.
- **Agent tool** (`LIB/chat/tools/`). One of the 26 capabilities the Agent and the MCP server can call, such as "schedule a post".
- **App.** Ambiguous in the product, so always qualified here: **OAuth app** (above), **Third-party app** (above), **Approved app** (an OAuth app a User has authorised), **platform app** (the developer application an Operator registers on a social network), **mobile app** (a native client that exists outside this repository).
- **General mode** (`isGeneral`, env `IS_GENERAL`). The switch between the Postiz product and the older "Gitroom" mode in the same codebase.

### 3.1 Code names that do not match the product term

Search by the code name; write and speak by the product term.

| In the code | Means |
|---|---|
| `integration`, `Integration`, `/integrations` | Channel (a connected social account) |
| Settings tab "Integrations", `/third-party`, `ThirdParty` | Third-party apps, not Channels |
| `launches`, `/launches`, `components/launches` | The calendar, and older parts of the editor |
| `new-launch`, `components/new-launch` | The post editor |
| `polonto` | The design editor (built on Polotno) |
| `copilot.controller.ts`, `/copilot` | Both the in-editor Copilot (`/copilot/chat`) and the Agent (`/copilot/agent`) |
| `LIB/chat` | The Agent (Mastra) and the MCP server |
| `LIB/agent` | The post generator graph, not the Agent chat |
| `customer`, "group" | Customer |
| `wrapcast` | Farcaster |
| `gmb` | Google My Business |
| `gitroom`, `@gitroom/...` | The former product name, kept as the import alias and as non-General mode |
| `orgId` and `organizationId` | The same thing; both spellings exist on different models |
| `showorg` | The cookie or header naming the active Organization |
| `Sections` | Policy sections |
| `tier` on the User in the frontend | The plan flags from `pricing.ts` for the active Organization |

## 4. Features (as built)

All 99 FRs below are implemented. FR numbers are stable; do not renumber. FR-99 sits in section 4.14 because it was added after the first numbering. "Where" gives the entry points to read before touching the area.

### 4.1 Accounts and authentication

**Description.** A person registers with email and password or with an external identity. Registration creates the User and their first Organization together. Sessions are a signed token in a cookie; the server re-reads the User from the database on every request and never trusts claims in the token.

- **FR-1. Local registration and login.** A visitor can register with email, password and company name, and log in. Activation by email is required only when an email provider is configured. *Where:* `BE/api/routes/auth.controller.ts`, `BE/services/auth/auth.service.ts`, `FE/components/auth/`.
- **FR-2. External sign-in.** A visitor can sign in with GitHub, Google, Apple, Farcaster, a crypto wallet or one generic OAuth/OIDC provider. New providers register with the `@AuthProvider` decorator. *Where:* `BE/services/auth/providers/`.
- **FR-3. Password reset.** A local User can request a reset email and set a new password from a 20-minute token. *Where:* `POST /auth/forgot`, `POST /auth/forgot-return`, `FE/components/auth/forgot.tsx`.
- **FR-4. Registration controls.** The operator can close registration after the first Organization exists (`DISABLE_REGISTRATION`) and reject plus-addressed emails (`DISALLOW_PLUS`). *Where:* `BE/services/auth/auth.service.ts`.
- **FR-5. Session and Organization selection.** A logged-in User acts inside one active Organization, chosen by the `showorg` cookie, and can switch between the Organizations they belong to. *Where:* `BE/services/auth/auth.middleware.ts`, `FE/components/layout/organization.selector.tsx`.
- **FR-6. Profile and preferences.** A User can set their timezone and choose which emails they receive (success, failure, streak reminders). *Where:* `BE/api/routes/users.controller.ts`, `FE/components/settings/`.
- **FR-7. Account deletion.** A User can delete their account; subscriptions of Organizations they own are cancelled first. *Where:* `POST /user/delete-account`, `FE/components/settings/delete-account.component.tsx`.
- **FR-8. Impersonation.** A Platform super admin can search for a User and act as them. *Where:* `users.controller.ts`, `FE/components/layout/impersonate.tsx`.

**Notes.** There is no endpoint to create an additional Organization. An Organization is created only at registration or through the partner interface (FR-89). A "create organization" screen was designed for this fork and is not built (section 8.2).

### 4.2 Organizations, team and roles

- **FR-9. Team members.** An admin can list members, invite by email or link with Role `USER` or `ADMIN`, and remove members. Requires the `team_members` Policy section. *Where:* `BE/api/routes/settings.controller.ts`, `LIB/database/prisma/organizations/`, `FE/components/settings/teams.component.tsx`.
- **FR-10. Joining an Organization.** A person who opens an invite link joins the Organization on login or registration. *Where:* `POST /user/join-org`, `apps/frontend/src/proxy.ts` (the `?org=` parameter).
- **FR-11. Role-based access.** The `admin` Policy section admits Roles `ADMIN` and `SUPERADMIN`. Billing, API key rotation, OAuth app management, short-link preference and Agent settings require it. **Caveat:** when billing is not configured every policy is granted, so on a self-hosted instance this check lets any member through (section 10, item 4). `/settings/agent` adds its own Role check for that reason; copy that pattern for anything that must stay admin-only. *Where:* `BE/services/auth/permissions/permissions.service.ts`.
- **FR-12. Customers.** A member can group Channels under named Customers, rename them, and filter the calendar and the editor by Customer. *Where:* `BE/api/routes/integrations.controller.ts` (customers routes), `FE/components/launches/select.customer.tsx`.
- **FR-13. Organization API key.** Each Organization has one API key, generated on first use, visible to admins and rotatable. *Where:* `POST /user/api-key/rotate`, `LIB/database/prisma/organizations/organization.repository.ts`.

### 4.3 Channels

**Description.** A Channel is connected through the Provider's own authorisation flow. Some Providers need a second step to pick a page, location or blog. Tokens are refreshed automatically; when that fails the Channel is flagged as needing reconnection.

- **FR-14. Connect a Channel.** A member can connect a Channel from the "Add Channel" list. Four connection styles exist: redirect authorisation, typed credentials (`customFields`), an in-app dialog for Providers flagged `isWeb3` (Telegram, Farcaster, Moltbook; registry `FE/components/launches/web3/web3.list.tsx`), and browser-extension cookies. *Where:* `BE/api/routes/integrations.controller.ts`, `no.auth.integrations.controller.ts`, `LIB/integrations/integration.manager.ts`, `FE/components/launches/add.provider.component.tsx`.
- **FR-15. Second-step selection.** For Providers flagged `isBetweenSteps`, the member picks the page, company, location or blog before the Channel is usable. *Where:* `FE/components/new-launch/providers/continue-provider/`.
- **FR-16. Connect link.** A member can create a one-hour link so that a person without an account connects a Channel into the Organization (realises UJ-2). *Where:* `/integrations/public/connect/:token`, `FE/components/launches/connect.link.tsx`.
- **FR-17. Channel management.** A member can rename a Channel, reset its name, change bot name and picture where the Provider allows, move it to a Customer, set its Time slots, change Provider-specific settings, disable, enable, reconnect and delete it. Deleting is blocked while the Channel has Posts. *Where:* `BE/api/routes/integrations.controller.ts`, `FE/components/launches/menu/menu.tsx`, `FE/components/launches/time.table.tsx`.
- **FR-18. Channel limit.** The number of active Channels is limited by the Tier (`Subscription.totalChannels`). Channels over the limit after a downgrade are disabled, not deleted. **Caveat:** the policy guard skips the connect routes, so where the limit is enforced during connection is not confirmed (section 10, item 2). *Where:* `PermissionsService.check` (section `channel`), `POST /integrations/enable`, `POST /integrations/disable`.
- **FR-19. Token refresh.** Tokens are refreshed before use or on a schedule for Providers that need it; a failed refresh marks the Channel `refreshNeeded` and notifies the Organization. **Caveat:** the scheduled-refresh activity may not be registered (section 10, item 9). *Where:* `LIB/integrations/refresh.integration.service.ts`, `ORCH/workflows/refresh.token.workflow.ts`.
- **FR-20. Token encryption at rest.** Channel tokens are encrypted when `ENCRYPTION_PROVIDER` is `local` or `aws-kms`. When it is unset they are stored in plain text. *Where:* `LIB/services/encryption.service.ts`.
- **FR-21. Provider migration.** The operator can map an old Provider to a new one so that Channels reconnect in place (`MIGRATE_PROVIDERS`), and hide Providers from the list (`HIDDEN_PROVIDERS`). *Where:* `LIB/integrations/integration.manager.ts`.
- **FR-22. Mentions.** For Providers that support it (X, LinkedIn, Bluesky, Discord), the editor searches accounts to mention; results are cached. *Where:* `POST /integrations/mentions`, model `Mentions`, Provider methods `mention` and `mentionFormat`.
- **FR-23. Supported Providers.** 35 Providers are registered. See section 4.17. *Where:* `socialIntegrationList` in `LIB/integrations/integration.manager.ts`, one file per Provider in `LIB/integrations/social/`.

### 4.4 Calendar

- **FR-24. Calendar views.** A member can see Posts in Day, Week, Month and List views, navigate periods, and filter by Customer and by Channel. The chosen view is remembered. *Where:* `FE/components/launches/calendar.tsx`, `calendar.context.tsx`, `BE/api/routes/posts.controller.ts`.
- **FR-25. Create from the calendar.** A member can click an empty slot to create a Post at that time, or use "Create Post" to take the next free Time slot. *Where:* `GET /posts/find-slot`.
- **FR-26. Move a Post.** A member can drag a Post to another slot. Published and recurring Posts ask whether to reschedule or only update details. *Where:* `PUT /posts/:id/date`, `FE/components/launches/helpers/dnd.provider.tsx`.
- **FR-27. Post actions.** From a Post a member can edit, duplicate, preview, open the published link, view statistics, delete, and link a published item by hand when the Provider did not return its address. *Where:* `FE/components/launches/calendar.tsx`, `statistics.tsx`, `missing-release.modal.tsx`.
- **FR-28. List view.** The list view is paginated with tabs All, Scheduled, Draft and Published. *Where:* `GET /posts/list`.

### 4.5 Post editor

**Description.** One modal creates and edits a Post group. The member writes global content, then may customise each Channel separately. Each Provider contributes its own settings form, validation, character limit and preview.

- **FR-29. Multi-channel composition.** A member can select several Channels, write once, and override text and media per Channel. *Where:* `FE/components/new-launch/` (`add.edit.modal.tsx`, `manage.modal.tsx`, `store.ts`).
- **FR-30. Rich text.** The editor supports bold, underline, links, lists, headings, mentions, emoji and Signature insertion, in the format the Provider declares (`none`, `normal`, `markdown`, `html`), with a live character count against the Provider limit. *Where:* `FE/components/new-launch/editor.tsx`.
- **FR-31. Thread items.** A member can add follow-up items below the main Post, reorder them, and set a delay per item, for Providers that implement comments. *Where:* Provider method `comment`, `FE/components/new-launch/delay.component.tsx`.
- **FR-32. Media in a Post.** A member can attach Media from the library, upload by drop or paste, reorder, set alt text and a video thumbnail, and open the design editor. *Where:* `FE/components/media/media.component.tsx`, `FE/components/launches/helpers/media.settings.component.tsx`.
- **FR-33. Scheduling options.** A member can set date and time, save as Draft, schedule, post now, update, republish, and repeat a Post every 1 to 6 days, every week, every two weeks or every month. *Where:* `POST /posts`, `FE/components/launches/repeat.component.tsx`, `FE/components/launches/helpers/date.picker.tsx`.
- **FR-34. Tags.** A member can create, edit, colour and assign Tags. *Where:* `/posts/tags` routes, `FE/components/launches/tags.component.tsx`.
- **FR-35. Sets.** A member can save the current Channels and content as a Set and start a new Post from a Set. *Where:* `BE/api/routes/sets.controller.ts`, `FE/components/sets/`.
- **FR-36. Signatures.** A member can keep Signatures and mark one to be added by default. *Where:* `BE/api/routes/signature.controller.ts`, `FE/components/signature.tsx`.
- **FR-37. Provider-specific settings.** Each Provider adds its own fields to the editor (for example subreddit and flair, YouTube title and privacy, TikTok disclosure, Instagram collaborators). The form is validated by a DTO shared with the server. *Where:* `FE/components/new-launch/providers/<name>/`, `LIB/dtos/posts/providers-settings/`.
- **FR-38. Server-side validation.** A Post is validated on the server before saving, with the same rules for dashboard and Public API. *Where:* `POST /posts/valid`, `checkValidity` on the Provider.
- **FR-39. Short links.** When text contains links, the editor shortens them according to the Organization preference: ask, always, never. *Where:* `LIB/short-linking/`.
- **FR-40. Previews.** The editor shows a Channel-specific preview for Facebook, Instagram, LinkedIn, Pinterest, TikTok and YouTube and a general preview for the rest. *Where:* `FE/components/launches/general.preview.component.tsx`, `FE/components/new-launch/providers/<name>/<name>.preview.tsx`.
- **FR-41. Embeddable editor.** The editor can render alone in an iframe for the browser extension and the API wizard, and one Channel's settings form can render alone for native apps. *Where:* `FE/app/(extension)/modal/`, `FE/app/(provider)/provider/`.

### 4.6 Publishing pipeline

**Description.** Scheduling a Post starts a durable workflow that sleeps until the publish time, publishes on a queue dedicated to the Provider, and then runs everything that follows. This is the only publishing path; there is no separate cron.

- **FR-42. Scheduled publishing.** Each queued Post is published at its date by `postWorkflowV112`. Draft Posts start no workflow. *Where:* `ORCH/workflows/post-workflows/post.workflow.v1.1.2.ts`, `LIB/database/prisma/posts/posts.service.ts` (`startWorkflow`), `ORCH/activities/post.activity.ts`.
- **FR-43. Asynchronous publishing.** Providers that return "pending" are polled until ready and then finalised (`postPending`, `checkPostStatus`, `finalizePost`). *Where:* `LIB/integrations/social/social.integrations.interface.ts`, `ORCH/activities/post.activity.ts`.
- **FR-44. Failure handling.** A publishing error sets the Post to `ERROR`, records it in the error log, and notifies the Organization. Token failures trigger a refresh and retry. Provider errors are classified by `handleErrors` into refresh, bad body, retry or disconnect. *Where:* `LIB/integrations/social.abstract.ts`, `LIB/database/prisma/errors/`.
- **FR-45. Recurring Posts.** A Post with a repeat interval starts a child workflow for its next occurrence. *Where:* `ORCH/workflows/post-workflows/post.workflow.v1.1.2.ts`.
- **FR-46. Missed-post sweep.** An hourly workflow restarts publishing for queued Posts that were missed. It runs only where `RUN_CRON` is set. *Where:* `ORCH/workflows/missing.post.workflow.ts`.
- **FR-47. After publishing.** Once published, the workflow sends Webhooks, runs internal and global Plugs, and updates the Organization's posting streak. *Where:* `ORCH/activities/post.activity.ts` (`sendWebhooks`, `internalPlugs`, `globalPlugs`), `ORCH/workflows/streak.workflow.ts`.
- **FR-48. Per-Provider concurrency.** Each Provider family has its own activity queue with its own concurrency limit (`maxConcurrentJob`). *Where:* `LIB/temporal/temporal.module.ts`.

### 4.7 Media library and media creation

- **FR-49. Media library.** A member can upload, search, page through, select and delete Media, from the `/media` page or from a picker inside the editor. *Where:* `BE/api/routes/media.controller.ts`, `FE/components/media/media.component.tsx`.
- **FR-50. Storage back ends.** Files are stored locally or on Cloudflare R2, chosen by `STORAGE_PROVIDER`, behind one upload interface. Large files use multipart upload. *Where:* `LIB/upload/`.
- **FR-51. Media processing.** Uploaded video and images can be normalised by an external media service, with status shown in the library. *Where:* `ORCH/workflows/process.media.workflow.ts`.
- **FR-52. Design editor.** A member can design an image on a canvas and use it in a Post. *Where:* `FE/components/launches/polonto.tsx`.
- **FR-53. AI images.** A member can generate an image from a prompt, limited by `ai_images` Credits when billing is on. *Where:* `POST /media/generate-image`, `LIB/openai/`.
- **FR-54. AI videos.** A member can generate a video with one of the registered video generators (image-text slides, Seedance), limited by `ai_videos` Credits. New generators register with the `@Video` decorator. *Where:* `LIB/videos/`, `ORCH/workflows/generate.video.workflow.ts`.
- **FR-55. Video clipping.** A member can submit a long video; Postiz transcribes it, picks clips, renders them with captions and creates draft Posts, limited by `clipping_minutes` Credits. Available only when all required services are configured. *Where:* `BE/api/routes/clipping.controller.ts`, `LIB/database/prisma/clipping/`, `ORCH/workflows/clipping.workflow.ts`.
- **FR-56. Third-party apps.** A member can connect HeyGen, Reel.Farm or HubSpot, generate media with them or import media from them into the library. New apps register with the `@ThirdParty` decorator. *Where:* `LIB/3rdparties/`, `BE/api/routes/third-party.controller.ts`, `FE/components/third-parties/`.

### 4.8 AI

- **FR-57. Agent chat.** A member can talk to the Agent, pick Channels for the conversation, attach Media, and have it schedule one or more Posts. Conversations are kept as threads. The server requires the `ai` Policy section; the dashboard screen itself has no Tier check (section 10, item 6). *Where:* `BE/api/routes/copilot.controller.ts`, `LIB/chat/` (`mastra.service.ts`, `load.tools.service.ts`, `tools/`), `FE/components/agents/`.
- **FR-58. Agent tools.** The Agent and the MCP server share 26 tools (list Channels and Customers, connect, read a Provider's settings schema and rules, trigger a Provider helper, schedule, list, edit and delete Posts, analytics, image, video, clipping, upload and Media). *Where:* `LIB/chat/tools/tool.list.ts`.
- **FR-59. Provider rules for the Agent.** Each Provider can declare plain-text posting rules with `@Rules`, which the Agent reads before writing for that Channel. *Where:* `LIB/chat/rules.description.decorator.ts`, the `integrationSchema` tool.
- **FR-60. In-editor Copilot.** A member can open a writing assistant inside the editor. It uses the instance AI key. *Where:* `POST /copilot/chat`.
- **FR-61. Post generator.** A member can give a text or a link and receive generated Posts (short, long or thread, personal or company voice, optional pictures), then save them as Drafts. *Where:* `POST /posts/generator`, `LIB/agent/agent.graph.service.ts`, `FE/components/launches/generator/`.
- **FR-62. Agent settings per Organization.** `[DEV-ONLY]` An admin can save the Organization's own AI provider key and model. The key is stored encrypted and only a masked value is returned. The Agent and MCP resolve key and model per Organization; without an Organization key they use the instance key and default model. The in-editor Copilot is unchanged. *Where:* `GET/POST/DELETE /settings/agent`, `LIB/database/prisma/agent-settings/`, `FE/components/settings/agent-settings.component.tsx` (a section inside the Global Settings tab, hidden for Role `USER`).

### 4.9 Analytics

- **FR-63. Channel analytics.** A member can see metrics for a Channel over 7, 30 or 90 days, for Providers that implement `analytics` (X, LinkedIn Page, Instagram, Instagram Standalone, Facebook, Threads, YouTube, Google My Business, TikTok, TikTok Business, Pinterest). *Where:* `BE/api/routes/analytics.controller.ts`, `FE/components/platform-analytics/`.
- **FR-64. Post analytics.** A member can see metrics of one published Post and the click statistics of its short links, from the calendar. *Where:* `GET /analytics/post/:postId`, `GET /posts/:id/statistics`, `FE/components/launches/statistics.tsx`.

### 4.10 Preview and client review

- **FR-65. Public preview.** Anyone with the link can view a Post as it will appear per Channel, without logging in (realises UJ-3). *Where:* `FE/app/(app)/(preview)/p/[id]/`, `BE/api/routes/public.controller.ts`.
- **FR-66. Review comments.** Visitors and members can comment on a Preview, anchor a comment to selected text, reply, and resolve or reopen. Visitors without an account give a name. Anonymous commenting is rate limited. A reCAPTCHA check exists in the posts service and is believed to protect this form `[UNVERIFIED]`. *Where:* `/public/posts/:id/comments`, `POST /posts/:id/comments`, model `Comments`, `FE/components/preview/comments.components.tsx`.

### 4.11 Automations

- **FR-67. Global Plugs.** A member can activate a Plug on a Channel that acts after a Post reaches a condition, such as reposting it or adding a follow-up after a number of likes. Available on X, LinkedIn Page, Threads and Bluesky. New Plugs are declared with `@Plug` on the Provider. *Where:* `FE/components/plugs/`, `ORCH/activities/post.activity.ts` (`globalPlugs`, `processPlug`).
- **FR-68. Internal Plugs.** When writing a Post, a member can choose other Channels that will repost or comment on it after publishing. Available on X and LinkedIn. Declared with `@PostPlug`. *Where:* `libraries/helpers/src/decorators/post.plug.ts`, `FE/components/launches/internal.channels.tsx`, `ORCH/activities/post.activity.ts` (`internalPlugs`, `processInternalPlug`).
- **FR-69. Autopost.** A member can register a feed address; every hour Postiz checks it and, for a new item, creates a **Draft** on the next free Time slot of the chosen Channels, optionally with generated text and picture. It never publishes by itself. Creating a rule is gated by the `webhooks` Policy section, not by an Autopost one. *Where:* `BE/api/routes/autopost.controller.ts`, `LIB/database/prisma/autopost/`, `ORCH/workflows/autopost.workflow.ts`.
- **FR-70. Posting streak.** Postiz tracks how long the Organization has kept posting daily, shows it in the top bar and emails a reminder before it ends. *Where:* `ORCH/workflows/streak.workflow.ts`.

### 4.12 Notifications and email

- **FR-71. In-app notifications.** A member sees notifications for published and failed Posts and for Channels needing attention. *Where:* `LIB/database/prisma/notifications/`, `FE/components/notifications/`.
- **FR-72. Email.** Postiz sends transactional email (activation, reset, cancellation) immediately and batches post notifications into an hourly digest per Organization, respecting each User's preferences. Email goes through Resend, SMTP or AWS SES, chosen by `EMAIL_PROVIDER`. *Where:* `LIB/services/email.service.ts`, `LIB/emails/`, `ORCH/workflows/digest.email.workflow.ts`.
- **FR-73. Announcements.** A Platform super admin can publish an instance-wide banner that every User sees. *Where:* `BE/api/routes/announcements.controller.ts`, `FE/components/layout/announcement.banner.tsx`.

### 4.13 Billing and plans

**Description.** Billing exists only when Stripe is configured. Without it, every limit is off and every policy is granted. Plans are defined in one file.

| Limit | FREE | STANDARD | TEAM | PRO | ULTIMATE |
|---|---|---|---|---|---|
| Price per month / year | 0 | 29 / 278 | 39 / 374 | 49 / 470 | 99 / 950 |
| Channels | 0 | 5 | 10 | 30 | 100 |
| AI images per month | 0 | 20 | 100 | 300 | 500 |
| AI videos per month | 0 | 3 | 10 | 30 | 60 |
| Clipping minutes | 0 | 60 | 120 | 300 | 600 |
| Webhooks | 0 | 2 | 10 | 30 | 10000 |
| Team members | no | no | yes | yes | yes |
| AI features | no | yes | yes | yes | yes |

*Source:* `LIB/database/prisma/subscriptions/pricing.ts`. The file states no currency. Other flags in the file: `posts_per_month` (1,000,000 on every paid plan), `public_api`, `autoPost`, `image_generator`, `community_features`, `import_from_channels`, `featured_by_gitroom`. For paid plans the Channel limit comes from `Subscription.totalChannels`, not from this table. Video and clipping limits are enforced inside `MediaService` and `ClippingService`, not by the policy guard.

- **FR-74. Subscribe and change plan.** An admin can pick a plan, pay through an embedded or hosted checkout, switch plan or period with a proration preview, cancel and reactivate. *Where:* `BE/api/routes/billing.controller.ts`, `LIB/services/payment/`, `LIB/services/stripe.service.ts`, `FE/components/billing/`.
- **FR-75. Trial.** A new Organization can start a trial and end it early to start paying. *Where:* `POST /billing/finish-trial`, `FE/components/billing/finish.trial.tsx`.
- **FR-76. Invoices and portal.** An admin can list and download invoices and open the payment portal to change the payment method. *Where:* `GET /billing/invoices`, `GET /billing/portal`, `FE/components/billing/billing.history.component.tsx`.
- **FR-77. Policy enforcement.** Endpoints declare the Policy sections they need with `@CheckPolicies`; a refused section answers HTTP 402 and the dashboard shows an upgrade prompt. *Where:* `BE/services/auth/permissions/`.
- **FR-78. Credits.** Metered features consume Credits per Organization and are refused when none remain. *Where:* `SubscriptionService.checkCredits` and `useCredit` in `LIB/database/prisma/subscriptions/subscription.service.ts`, `GET /copilot/credits`.
- **FR-79. Payment providers.** Payments go through a provider interface with two implementations: Stripe for web and RevenueCat for mobile in-app purchase. *Where:* `LIB/services/payment/payment.provider.interface.ts`.
- **FR-80. Lifetime deal.** A User can redeem a lifetime-deal code for a plan. *Where:* `FE/components/billing/lifetime.deal.tsx`, model `UsedCodes`.
- **FR-81. Billing administration.** A Platform super admin can list charges, refund, grant Credits, apply or remove coupons, and assign a plan by hand. *Where:* Platform super admin routes in `BE/api/routes/billing.controller.ts`, `FE/components/layout/impersonate.tsx`.

### 4.14 Developer platform

- **FR-82. Public API.** An external system can upload Media, list, create, update and delete Posts, find the next free slot, list and connect Channels, read a Provider's settings schema, call a Provider helper, read analytics and notifications, generate videos and start Clipping. 37 endpoints under `/public/v1`. Creating Posts is rate limited to `API_LIMIT` (default 90) per hour per Organization. *Where:* `BE/public-api/routes/v1/public.integrations.controller.ts`.
- **FR-83. MCP server.** An AI assistant can use Postiz tools over MCP, authenticated by API key or by OAuth, with dedicated endpoints for ChatGPT, Claude and self-registering clients, and two interactive widgets (upload, clipping). *Where:* `LIB/chat/start.mcp.ts`.
- **FR-84. Self-hosted MCP relay.** Postiz Cloud can relay MCP calls to a self-hosted instance. Cloud only (`MCP_SELF_HOSTED_RELAY`). *Where:* `LIB/chat/mcp.relay.service.ts`.
- **FR-85. OAuth apps.** An admin can register one OAuth app for the Organization; Users approve or revoke apps; clients can also register themselves dynamically. Access tokens start with `pos_`. *Where:* `BE/api/routes/oauth.controller.ts`, `oauth-app.controller.ts`, `approved-apps.controller.ts`, `LIB/database/prisma/oauth/`, `FE/components/developer/`, `FE/components/oauth/`.
- **FR-86. Outbound Webhooks.** A member can register URLs (there is no admin check; the count is limited by the Tier) that receive the Post as JSON when it is published, for all Channels or selected ones, and send a test. Delivery is best effort: no retry and no signature. *Where:* `BE/api/routes/webhooks.controller.ts`, `LIB/database/prisma/webhooks/`.
- **FR-87. SDK.** A Node package, `@postiz/node`, wraps the Public API (post, list, upload, channels, delete). *Where:* `apps/sdk`.
- **FR-88. Browser extension.** A Chrome extension supplies login cookies for Providers that have no API (Skool today). *Where:* `apps/extension`.
- **FR-89. Partner interface.** A SaaS partner can create a User and Organization, get a Channel connect address and delete a Channel, using signed requests. *Where:* `BE/api/routes/enterprise.controller.ts`.
- **FR-90. Agents and Dev settings.** A member can copy the API key, see MCP setup for Claude, ChatGPT, Cursor and Grok, read CLI instructions and open a request builder. *Where:* `FE/components/public-api/public.component.tsx`.
- **FR-99. Command-line tool.** A `postiz` command-line package wraps the Public API (login by device flow or API key; commands for Channels, Posts, analytics, upload and Clipping) and ships an agent skill. **It is not in this repository**; it lives in `gitroomhq/postiz-agent`, together with an optional self-hosted login server. Do not look for it or rebuild it here. *Source:* `extract-docs.md` section 7.4.

### 4.15 Platform administration

- **FR-91. Error browser.** A Platform super admin can browse publishing errors by Provider and email. *Where:* `BE/api/routes/admin.controller.ts`, `FE/components/admin/`.
- **FR-92. Statistics.** A Platform super admin can see instance statistics for a date range. *Where:* `GET /admin/stats`, `LIB/database/prisma/admin-stats/`.
- **FR-93. Debug tools.** A Platform super admin can export and import a Post group as debug JSON and call Public API debug routes. *Where:* `GET /posts/group/:group/debug-export`, `/public/v1/debug/*`, `FE/components/launches/import-debug-post.modal.tsx`.

### 4.16 Application shell, languages and theme

- **FR-94. Shell.** The signed-in app has a left menu (Calendar, Agent, Analytics, Media, Billing, Settings), a top bar (streak, Organization switcher, theme, language, notifications) and a mobile layout. *Where:* `FE/components/new-layout/layout.component.tsx`, `FE/components/layout/top.menu.tsx`.
- **FR-95. Onboarding.** A new User sees a three-step guide: connect Channels, connect AI assistants, watch a tutorial. *Where:* `FE/components/onboarding/`.
- **FR-96. Settings.** One screen with ten tabs: Global Settings, Agents / Dev, Teams, Webhooks, Auto Post, Sets, Signatures, Integrations, Plugs, Apps. Tabs are shown or hidden by Tier and Role. *Where:* `FE/components/layout/settings.component.tsx`.
- **FR-97. Languages.** The interface is available in 14 languages with right-to-left support. *Where:* `libraries/react-shared-libraries/src/translation/`.
- **FR-98. Themes.** Dark and light themes, stored per browser. *Where:* `FE/components/layout/mode.component.tsx`, `FE/app/colors.scss`.

### 4.17 Supported Providers

35 Providers are registered in `LIB/integrations/integration.manager.ts`. Full capability table: `extract-integrations-workflows.md` section 1.3.

| Group | Providers (identifier) |
|---|---|
| Social networks | X (`x`), LinkedIn (`linkedin`), LinkedIn Page (`linkedin-page`), Facebook Page (`facebook`), Instagram (`instagram`), Instagram Standalone (`instagram-standalone`), Threads (`threads`), TikTok (`tiktok`), TikTok Business (`tiktok-business`), YouTube (`youtube`), Pinterest (`pinterest`), Reddit (`reddit`), Bluesky (`bluesky`), Mastodon (`mastodon`), VK (`vk`), Tumblr (`tumblr`), MeWe (`mewe`), Dribbble (`dribbble`), Google My Business (`gmb`) |
| Communities and chat | Discord (`discord`), Slack (`slack`), Telegram (`telegram`), Kick (`kick`), Twitch (`twitch`), Lemmy (`lemmy`), Skool (`skool`), Whop (`whop`) |
| Decentralised | Farcaster (`wrapcast`), Nostr (`nostr`), Moltbook (`moltbook`) |
| Blogs and newsletters | Medium (`medium`), Dev.to (`devto`), Hashnode (`hashnode`), WordPress (`wordpress`), ListMonk (`listmonk`) |

A `mastodon-custom` Provider class exists and is commented out of the registry.

## 5. Reuse Map: build here, not new

This section answers "where do I add X?" The rule (section 6, R20 and R22) is to extend an existing mechanism.

### 5.1 Server extension points

| To add | Extend | Where |
|---|---|---|
| A social network | (1) A class extending `SocialAbstract` implementing `SocialProvider`, added to `socialIntegrationList`. (2) A settings DTO, registered in `all.providers.settings.ts` and with its `__type` added to the discriminator in `create.post.dto.ts`. (3) A frontend settings component built with `withProvider` and added to `show.all.providers.tsx`. The required and optional interface members are listed in `extract-integrations-workflows.md` section 1.2 | `LIB/integrations/social/`, `LIB/integrations/integration.manager.ts`, `LIB/dtos/posts/providers-settings/`, `LIB/dtos/posts/create.post.dto.ts`, `FE/components/new-launch/providers/` |
| Behaviour that differs per network | A new optional method on the Provider interface, called generically | `LIB/integrations/social/social.integrations.interface.ts` |
| A Provider helper the editor, API and Agent can call on a Channel | `@Tool` on a Provider method; the editor calls it with `useCustomProviderFunction()` through `POST /integrations/function` | `LIB/integrations/tool.decorator.ts`, `FE/components/launches/helpers/use.custom.provider.function.ts` |
| A Provider helper for the dashboard only | `@DashboardFunction` on a Provider method | `LIB/integrations/dashboard.function.decorator.ts` |
| An automation after publishing | `@Plug` or `@PostPlug` on the Provider | `libraries/helpers/src/decorators/` |
| An Agent or MCP capability | An Agent tool in the tool list. MCP routes are mounted outside the framework's guards, so the policy guard and the throttler do **not** run for them: the tool must enforce plan limits and Credits inside the service it calls. Which tools each MCP endpoint shows is decided in `start.mcp.ts` | `LIB/chat/tools/`, `tool.list.ts`, `LIB/chat/start.mcp.ts` |
| A video generator | `@Video` class extending `VideoAbstract`, plus its screen registered with `videoWrapper` | `LIB/videos/`, `FE/components/videos/` |
| An external content tool | `@ThirdParty` class extending `ThirdPartyAbstract`, plus its screen registered with `thirdPartyWrapper` | `LIB/3rdparties/`, `FE/components/third-parties/` |
| A payment provider | A class extending `PaymentProviderAbstract` | `LIB/services/payment/` |
| A login method | `@AuthProvider` class | `BE/services/auth/providers/` |
| A storage back end | `IUploadProvider` | `LIB/upload/` |
| An email back end | `EmailInterface` | `LIB/emails/` |
| A short-link service | The short-linking interface | `LIB/short-linking/providers/` |
| A newsletter sign-up target | A newsletter provider | `LIB/newsletter/providers/` |
| An attribution target | `@AttributionProvider` | `LIB/services/attribution/` |
| A background job | A new Temporal workflow, exported from `workflows/index.ts`, and an activity class. There is no cron library and no other queue in the project | `ORCH/workflows/`, `ORCH/workflows/index.ts`, `ORCH/activities/` |
| A recurring job | An endless workflow started by the infinite-workflow register, which runs only where `RUN_CRON` is set | `LIB/temporal/infinite.workflow.register.ts` |
| Work on a Provider's queue | The queue name is the Provider identifier up to the first hyphen, so `linkedin-page` shares the `linkedin` queue | `LIB/temporal/temporal.module.ts` |
| A plan limit | A Policy section checked by `@CheckPolicies` and a field in `pricing.ts` | `BE/services/auth/permissions/`, `LIB/database/prisma/subscriptions/pricing.ts` |
| A metered feature | A Credits type through `SubscriptionService.checkCredits` and `useCredit` | `LIB/database/prisma/subscriptions/subscription.service.ts` |
| A stored secret | `EncryptionService` or `AuthService.fixedEncryption`, returning only a masked value | `LIB/services/encryption.service.ts` |
| A new domain | A folder with `*.repository.ts` and `*.service.ts`, registered in `database.module.ts` | `LIB/database/prisma/<domain>/` |
| A table or column | Edit `schema.prisma`; it is applied with `prisma db push`. Keep changes additive and nullable (see R14 and section 10, item 16) | `LIB/database/prisma/schema.prisma` |
| An admin-only endpoint | `@CheckPolicies` with the `admin` section **and** an inline Role check, as `/settings/agent` does, because the policy alone is open when billing is off | `BE/api/routes/settings.controller.ts` |
| A controller that needs a logged-in User | Add it to the `authenticatedController` list; the session middleware and `req.org` apply only to controllers on that list | `BE/api/api.module.ts` |
| A route with plan or Role checks | Do not put `/auth`, `/integrations/social-connect` or `/integrations/provider` anywhere in its path: the policy guard skips any path containing those strings, so `@CheckPolicies` would silently not run | `BE/services/auth/permissions/permissions.guard.ts` |
| A tool for Platform super admins | An inline check on `user.isSuperAdmin` in the handler, as the existing ones do. `SuperAdminGuard` is for the Public API only and means something else | `BE/api/routes/admin.controller.ts`, `BE/services/auth/super.admin.guard.ts` |
| A public page or a new access rule in the dashboard | The request proxy: it holds the list of public paths, the redirects, the invite-link join and language detection | `apps/frontend/src/proxy.ts` |
| The same capability on the Public API | A route in the one public controller, calling the same service as the dashboard route; apply R15 and R16 first | `BE/public-api/routes/v1/public.integrations.controller.ts` |
| The same capability for AI assistants | An Agent tool; it is then available to the Agent and to MCP together | `LIB/chat/tools/`, `tool.list.ts` |
| A Webhook event | Only "post published" exists, sent from one place. A second event means extending that activity and the Webhook model, not a second delivery mechanism | `ORCH/activities/post.activity.ts` (`sendWebhooks`), `LIB/database/prisma/webhooks/` |
| A settings section | A component rendered inside `global.settings.tsx`, or a tab in `SettingsPopup` | `FE/components/settings/`, `FE/components/layout/settings.component.tsx` |
| An outbound call to a user-supplied address | The SSRF-safe fetch | `LIB/integrations/social.abstract.ts`, `LIB/dtos/webhooks/` |

### 5.2 Services that already exist and must not be duplicated

- **Notifications:** `NotificationService.inAppNotification` (in-app plus optional digest email).
- **Email:** `EmailService.sendEmail`.
- **Scheduling a Post from any source:** `PostsService` create path with a Creation method. Do not write a second publishing path.
- **Next free time:** the find-slot logic behind `GET /posts/find-slot`.
- **Organization scoping:** `req.org` from `AuthMiddleware`; repositories take the Organization id.
- **Rate limiting:** the Redis-backed throttler and its guards in `LIB/throttler/`.
- **Tracking events:** `TrackService` and the `useTrack` hook.
- **Content extraction from an address:** `LIB/openai/extract.content.service.ts`.
- **AI text and images:** `OpenaiService` in `LIB/openai/openai.service.ts` (generate posts, split into a thread, image prompt, image, voice, slides, pick clips). Errors from AI providers go through `LIB/openai/generation.error.ts`.
- **Which AI key and model to use for an Organization:** `AgentSettingsService.getOpenAi(org)` `[DEV-ONLY]`. Do not read `OPENAI_API_KEY` directly in new Agent code.
- **Image models on fal.ai:** `FalService` in `LIB/openai/fal.service.ts`.
- **Transcription:** `DeepgramService` in `LIB/deepgram/`.
- **Media normalisation, clip and slideshow rendering:** the processors behind `UploadFactory` in `LIB/upload/`.
- **Agent conversations and memory:** stored by the Mastra framework in the `mastra_*` tables. Do not create chat-history tables.
- **Handling of 401, 402 and reload signals in the dashboard:** centralised in `FE/components/layout/layout.context.tsx`. Do not handle them per screen.
- **Fetching inside a server component:** `internalFetch` in `libraries/helpers/src/utils/internal.fetch.ts`.

### 5.3 Frontend building blocks

The full list of 65 is in `extract-frontend.md` section 3. The ones most often rebuilt by mistake:

| Need | Use | Where |
|---|---|---|
| Call the backend | `useFetch()` inside an SWR hook | `libraries/helpers/src/utils/custom.fetch.tsx` |
| Current User, Role, Tier flags | `useUser()` | `FE/components/layout/user.context.tsx` |
| Runtime configuration | `useVariables()` | `libraries/react-shared-libraries/src/helpers/variable.context.tsx` |
| A modal | `useModals().openModal` | `FE/components/layout/new-modal.tsx` |
| A confirmation | `deleteDialog(...)` | `libraries/react-shared-libraries/src/helpers/delete.dialog.tsx` |
| A toast | `useToaster().show` | `libraries/react-shared-libraries/src/toaster/toaster.tsx` |
| Form fields | `Input`, `Textarea`, `Select`, `CustomSelect`, `MultiSelect`, `Checkbox`, `Button`, `Slider`, `ColorPicker` | `libraries/react-shared-libraries/src/form/` |
| Form validation | `react-hook-form` with `classValidatorResolver(<DTO>)`, DTO shared with the server | `LIB/dtos/` |
| Pick Channels | `PickPlatforms`, `useIntegrationList()` (in `launches/helpers/`), `SelectChannels` | `FE/components/launches/`, `FE/components/launches/helpers/` |
| Pick a Customer | `SelectCustomer` | `FE/components/launches/select.customer.tsx` |
| Pick or upload Media | `showMediaBox`, `MediaComponent`, `MultiMediaComponent`, `useUppyUploader` | `FE/components/media/` |
| Pick a date | `DatePicker` | `FE/components/launches/helpers/date.picker.tsx` |
| Timezone-aware dates | `newDayjs`, `fromUtc` | `FE/components/layout/set.timezone.tsx` |
| A settings tab | Add to the `list` in `SettingsPopup` | `FE/components/layout/settings.component.tsx` |
| A menu entry | `useMenuItem()` | `FE/components/layout/top.menu.tsx` |
| A translated string | `useT()` then `t('key', 'English default')` | `libraries/react-shared-libraries/src/translation/` |
| Colours and spacing | The `--new-*` variables through their Tailwind names (`newBgColor`, `newBgColorInner`, `newTextColor`, `btnPrimary`, `boxHover`, `textItemBlur`); breakpoints `mobile:` and `tablet:`; direction-aware utilities (`start-`, `end-`, `ms-`, `pe-`) and never `left-`, `ml-` and the like, which break right-to-left languages | `FE/app/colors.scss`, `apps/frontend/tailwind.config.cjs` |
| Channel icons | `PlatformIcon` | `FE/components/ui/platform.icon.component.tsx` |
| Charts | `ChartSocial`, `Chart` | `FE/components/analytics/` |
| Pagination | `Pagination` | `FE/components/media/media.component.tsx` |

### 5.4 Data models that already exist

44 application models, plus 45 `mastra_*` tables owned by the Agent framework (do not edit those by hand). Full fields and relations: `extract-data-rules.md` section 3. Check here before proposing a new table.

| Area | Models |
|---|---|
| Identity and tenancy | `Organization`, `User`, `UserOrganization`, `Customer`, `ItemUser`, `UsedCodes` |
| Channels | `Integration`, `Plugs`, `ExisingPlugData`, `Mentions` |
| Posts and content | `Post`, `Tags`, `TagsPosts`, `Comments`, `Signatures`, `Sets`, `AutoPost`, `Errors`, `PopularPosts` |
| Media and AI | `Media`, `Credits`, `Clipping`, `ClippingClip`, `AgentSettings` `[DEV-ONLY]` |
| Billing | `Subscription` |
| Notifications and external access | `Notifications`, `Webhooks`, `IntegrationsWebhooks`, `ThirdParty`, `OAuthApp`, `OAuthAuthorization`, `OAuthSelfHostedAuthorization`, `Announcement` |
| Legacy, see section 9 | `SocialMediaAgency`, `SocialMediaAgencyNiche`, `MessagesGroup`, `Messages`, `Orders`, `OrderItems`, `PayoutProblems`, `Star`, `Trending`, `TrendingLog`, `GitHub` |

Things that look missing and are not: there is no separate table for threads (child `Post` rows), for drafts (`Post.state`), for per-channel settings (`Post.settings` and `Integration.additionalSettings`, JSON in text columns), for time slots (`Integration.postingTimes`) or for usage limits (`Credits` plus `pricing.ts`).

## 6. Project Rules

These are constraints on every change. The full list of 52, each with its source, is in `extract-data-rules.md` section 5; the numbering below matches it.

**Tooling and structure**

- **R1, R2.** Use pnpm only. Dependencies are declared only in the root `package.json`.
- **R4, R5.** Server logic lives in `libraries/nestjs-libraries`. `apps/backend` holds controllers. Background jobs live in `apps/orchestrator`.
- **R9.** The schema is applied with `prisma db push`. There is no migrations folder.
- **R10.** A new environment variable is added to `.env.example`.

**Backend**

- **R11, R12.** Every feature goes DTO, Controller, Service, Repository, or DTO, Controller, Manager, Service, Repository. No layer is skipped.
- **R13.** No raw SQL. All database access is through Prisma.
- **R14.** The system is in production. A change must not break existing users; when stored data is affected, provide a migration path. Note that R9 means there is no migration tooling: in practice this limits schema changes to additive, nullable ones, and any backfill has to be written as a one-off (the existing example is `encryptTokensWorkflow`). `[ASSUMPTION]` See section 10, item 16.
- **R15.** Before changing a shared `select` or a shared method's return shape, find every consumer (dashboard, Public API, MCP and Agent tools, orchestrator, Webhooks) and confirm the change for each.
- **R16.** Do not expose a stored field on a new external surface without asking first and checking what production rows hold.
- **R17.** Do not change the meaning or format of a value in an existing column without asking first.
- **R18.** A controller never returns a raw row of a model that holds credentials (`Integration`, `User` and similar). Writes on those models use a `select` with only the needed fields.
- **R19.** Code reached from payment webhooks must not throw. Catch and log every call that can fail.
- **R20.** Generic code contains no Provider-specific branch. Add a method to the Provider interface and implement it in the Provider.
- **R21, R22.** Do not create files that hold only algorithmic logic. New code follows a pattern that already exists.

**Code conventions observed** (not written as rules, and R22 makes them binding in practice)

- Import libraries through the `@gitroom/...` alias.
- File names are lowercase with dots (`agent.settings.repository.ts`), one folder per domain.
- Injected members are private and prefixed with `_`.
- Repositories get typed access through `PrismaRepository<'modelName'>`.
- Prettier with single quotes (R6).

**Temporal**

- **R23.** Never edit a workflow file that exists in `origin/main`. Create a new versioned workflow and switch every caller to it.
- **R24.** Never change the parameters of an existing activity. Create a new activity and a new workflow that uses it.

**Frontend**

- **R25.** Do not install UI components from npm. Write native components.
- **R26, R27.** Style with Tailwind 3 using the colour variables. Read `colors.scss`, `global.scss` and the Tailwind config first. Never use `--color-custom*`.
- **R28, R29.** Check existing components first. UI primitives go in `components/ui`, features in `components`, routes in `app`.
- **R30, R31, R32.** Fetch with SWR and `useFetch`. Each `useSWR` call is in its own hook. Never silence the rules-of-hooks lint rule.
- **R33.** The frontend framework has breaking changes relative to common knowledge. Read the guide in `node_modules/next/dist/docs/` before writing frontend code.
- **R34.** User-facing strings go through translation with an English default.

**Process**

- **R35 to R39.** Pull request descriptions follow the template, with a real `# QA` section of numbered, runnable steps and a concrete "what kind of change" answer.
- **R45.** Commit messages use conventional commits.
- **R47.** After an agent finishes a change, a second agent compares the new code with existing code to confirm it follows existing patterns.

**Security**

- **R51.** Never trust claims in the session token. Re-resolve the User from the database.
- **R52.** Server-side requests to user-supplied addresses are blocked when they resolve to private addresses.

## 7. Cross-Cutting Behaviour and Constraints

- **Tenancy.** Every request runs inside one Organization (`req.org`). Internal requests take it from the session and the `showorg` cookie, with membership checked. Public API requests run as the Organization with Role `SUPERADMIN`.
- **Soft delete.** Eighteen models use a nullable `deletedAt` and queries filter on it. `Customer` and `OAuthApp` include it in a unique key.
- **Loosely typed columns.** Several columns hold JSON in text (`Integration.postingTimes`, `Integration.additionalSettings`, `Post.settings`, `Post.image`, `AutoPost.integrations`, `Clipping.integrations`, `Sets.content`, `Plugs.data`) and several statuses are free strings (`Media.status`, `Clipping.status`, `Credits.type`, `Subscription.provider`, `Integration.providerIdentifier`). R17 applies with full force here: nothing in the database stops a change of format.
- **Framework-owned tables.** The 45 `mastra_*` tables belong to the Agent framework and share the schema file. Because the schema is pushed, removing or renaming them there would drop them.
- **Secrets at rest.** See the table in `extract-data-rules.md` section 2.2. New secrets follow FR-62's pattern: encrypted, masked on the way out.
- **Edition switches.** Three variables change behaviour broadly and must be considered for every feature:
  - `STRIPE_PUBLISHABLE_KEY` unset: all plan limits off, all policies granted, an Organization without a subscription counts as `PRO`.
  - `EMAIL_PROVIDER` set: account activation becomes mandatory.
  - `ENCRYPTION_PROVIDER` unset: Channel tokens are stored in plain text.
  - Also relevant: `STRIPE_SECRET_KEY` (the Public API and publishing require a subscription), `IS_GENERAL` (General mode: landing route, menu, feature set), `MCP_ONLY` (the backend starts with only the MCP, OAuth and widget controllers), `RUN_CRON` (which instance runs recurring jobs), `NOT_SECURED` (cookie flags and the login state check), `DISABLE_SSRF_PROTECTION`.
- **Places where the checks do not run.** Two exist today, and new code must not rely on the checks there. (1) The policy guard skips every path that contains `/auth`, `/integrations/social-connect` or `/integrations/provider`, so `@CheckPolicies` on such a route does nothing. (2) The MCP routes are mounted outside the guards, so neither the policy guard nor the throttler runs for them; limits must be enforced in the service an Agent tool calls. A third follows from the edition switches: with billing off, the `admin` Policy section admits every member.
- **Rate limiting.** One global limit applies only to creating Posts through the Public API and to anonymous Preview comments. A few routes have their own per-address limits. Everything else is not throttled.
- **Runtime.** Node 22, pnpm 10, PostgreSQL, Redis, Temporal. Frontend is Next.js 16 with React 19.
- **Deployment.** Three services (frontend, backend, orchestrator), normally in one container, plus PostgreSQL 14 or later, Redis 6 or later, Temporal and file storage. Supported installs: Docker Compose (recommended), a single Docker image, a community Helm chart, a dev container, and running from source. Minimum 2 vCPU, 2 GB RAM and 20 GB disk; 4 vCPU and 8 GB recommended. The backend cannot run on a serverless host because it embeds a Temporal worker. Configuration is environment variables only and a change needs a restart. Details: `extract-docs.md` section 5.
- **Product limits stated in the documentation (not checked against this code, see section 10, item 14).** Uploads: images 10 MB, video 1 GB per file. Request body 50 MB on post creation. Clipping: YouTube links only, at most 180 minutes, 10 clips, 20 Channels, one job at a time and 20 a day per Organization. No bulk actions on the calendar. Preview links are not password protected. Closing the editor discards unsaved content. Failed Posts are not retried automatically after a reconnect. Full list: `extract-docs.md` section 8.3.
- **Licence.** AGPL-3.0. Contributions upstream require a signed contributor agreement.
- **Platform compliance.** Postiz uses each platform's official authorisation flow. It does not scrape, and the hosted product does not ask users to paste platform API keys.

## 8. Non-Goals and Not Built

### 8.1 What Postiz is not

- Not a social inbox: no reading or answering of comments and messages from the platforms.
- Not an ads manager.
- Not a CRM or a link-in-bio builder.
- Not a design tool beyond the embedded canvas.

### 8.2 Designed for this fork, not built

These were designed on the design canvas and have **no code**. An agent must not assume any of them exists, and must not reuse their names for something else.

- A screen to create an additional Organization.
- Brand Hub (visual identity, brand voice, positioning, products, context export).
- Campaign approval by swipe (mobile and desktop queue), including rework.
- Ads (paid media): campaigns, variants, platform adapters for Meta and Google, tracking links, telemetry, the loss alert and V2 proposal, ad accounts, sales sources through a payment gateway, lead sources, and the monthly spending limit per Organization.

When one of these is built, it gets its own PRD that references this baseline.

## 9. Legacy and Unverified Code

Present in the repository, with no evidence of current use. Do not build on these without confirming.

- **Marketplace models** (`Orders`, `OrderItems`, `MessagesGroup`, `Messages`, `PayoutProblems`, `SocialMediaAgency`): in the schema, with post fields pointing at them, and no repository folder except agencies.
- **Gitroom-mode models and screens** (`Star`, `Trending`, `TrendingLog`, `GitHub`; GitHub stars analytics, GitHub settings and onboarding): reachable only when General mode is off. `[UNVERIFIED]`
- **Unimported components:** `launches/comments/comment.component.tsx`, `launches/merge.post.tsx`, `launches/separate.post.tsx`, `new-layout/billing.after.tsx`, `analytics/analytics.component.tsx`.
- **Old workflow versions:** `postWorkflowV101` to `V111` and `streakWorkflow` v1 are kept for runs already in flight and are not started by current code. Leave them in place (R23).
- **Deprecated email queue:** `sendEmailWorkflow`, kept to drain.
- **Profile form** in the settings shell: wired to the server, no visible fields.
- **Deprecated colour tokens:** `--color-custom*` still appear in places. Do not copy them.
- **`.github/copilot-instructions.md`:** describes an older architecture (NX, cron and worker apps, BullMQ). Do not follow it.

### 9.1 Where the documentation and the code disagree

The public documentation was read after the code. Where they differ, **the code in this repository is the reference**. An agent that finds one of these in the documentation should not "fix" the code to match.

| Topic | Documentation says | Code in this repository |
|---|---|---|
| Version | v2.11 and v2.12 (Temporal introduced in v2.12.0) | `version.txt` is `v1.47.0` |
| Number of platforms | 34, 32, 27 and "28+" on different pages | 35 registered Providers |
| Farcaster identifier | `wrapcast` and `warpcast` | `wrapcast` |
| Public API rate limit | 90 an hour, "100 for the cloud", and 30 | `API_LIMIT`, default 90 |
| Timezone | Browser timezone only, no account setting | A Timezone section and `POST /user/timezone` exist |
| Settings tabs | Eight tabs | Ten tabs (FR-96) |
| AI video generators | Veo3 and image-text slides | Seedance and image-text slides |
| Hiding a Provider | No environment variable for it | `HIDDEN_PROVIDERS` exists |
| Post analytics coverage | 20 platforms | 12 Providers implement `postAnalytics` `[UNVERIFIED]` |
| Developer guide | NX monorepo, cron and worker apps, npm scripts | pnpm workspaces, Temporal orchestrator |
| Activation email | Gated by `RESEND_API_KEY` on one page | Required when any email provider is configured |
| Email back ends | Resend and SMTP | Resend, SMTP and AWS SES |
| Dribbble variables | `DRIBBLE_*` on the provider page | `DRIBBBLE_*` |
| Where Provider components live | `components/launches/providers` | `components/new-launch/providers` |
| Provider registry | Mentions an `articleIntegrationList` | Only `socialIntegrationList` exists |
| `DISALLOW_PLUS` | Hides upgrade prompts | Rejects email addresses containing `+` |
| `/webhooks/*` on the backend | Inbound callbacks from platforms | Management of outbound Webhooks; payment callbacks arrive on `/stripe` and `/payment/:provider` |

The documentation also describes a state the product does not have: there is **no "approved" state** for a Post. Review happens through Preview comments, and a person moves the Post from Draft to scheduled.

## 10. Open Questions

1. **Frontend framework in `CLAUDE.md`.** It says Vite; the code is Next.js 16 and the Tailwind file is `tailwind.config.cjs`. Should `CLAUDE.md` be corrected in this fork?
2. **Channel limit on connect.** The policy guard skips the connect routes. Is the limit enforced elsewhere in that flow?
3. **Plan flags with no server reader.** `public_api`, `autoPost` and `image_generator` are read only by the dashboard to hide tabs. Is server enforcement intended?
4. **Roles on self-hosted.** Without Stripe the `admin` Policy section is granted to every member. Is that acceptable for this fork, or should role checks be independent of billing, as `/settings/agent` already does?
5. **Frontend route protection.** `/admin/*`, `/billing` and `/billing/lifetime` hide only their links. The server protects the data; should the pages also be guarded?
6. **Agent chat and plans.** The Agent screen has no Tier check in the dashboard while the server requires the `ai` Policy section. Intended?
7. **Token storage.** At-rest protection of `OAuthAuthorization.accessToken`, `OAuthSelfHostedAuthorization.accessToken` and `GitHub.token` was not verified.
8. **Webhook reliability.** Outbound Webhooks have no retry and no signature. Acceptable for this fork's plans?
9. **`refreshToken` activity.** `IntegrationsActivity.refreshToken` lacks the activity decorator though a workflow calls it. Does it register?
10. **Marketplace and Gitroom code.** Live or dead? This decides whether it can be removed.
11. **AI-generated pull requests.** Upstream rejects them; `CLAUDE.md` gives rules for agents. This matters only if changes are sent upstream.
12. **Lint command.** The rule says lint from the root, but the root has no `lint` script.
13. **Currency of plan prices.** Not stated in code. The documentation shows US dollars.
14. **Version numbering.** The documentation speaks of v2.x while this repository is at v1.47.0. Is this fork behind the documented product, or do the two use different numbering? This decides how far the documentation can be trusted for this code.
15. **Post analytics coverage.** The documentation lists 20 platforms with per-post statistics; the code read found 12 Providers implementing it. Which is right for this repository?
16. **Data changes without migrations.** The rules ask for a migration path, and the schema is applied with `prisma db push` with no migrations folder. What is the accepted way to backfill or transform existing rows in this fork?
17. **reCAPTCHA on Preview comments.** A reCAPTCHA check exists in the posts service; that it protects anonymous Preview comments, and nothing else, was read from one caller and not confirmed.
18. **Gitroom mode reachability.** Whether the Gitroom-mode screens can still be reached when General mode is off was not traced.

## 11. Assumptions Index

- §0: Agent Settings is included as part of the baseline and marked `[DEV-ONLY]`, because it is already committed on the working branch.
- §0: The designed-but-unbuilt features are excluded and listed in §8.2.
- §2: Target users and jobs are inferred from the README and from the features; the repository states no personas.
- §4: Descriptions marked "(inferred)" in the extracts are carried here without the mark when they describe the obvious purpose of a named endpoint; the doubtful ones are in §10.
- §4.13: Plan prices are taken from `pricing.ts` as written.
- §6 R14: The reading that schema changes must be additive and nullable is an inference from the absence of migration tooling, not a written rule.
- §9: "No evidence of use" means no importer or start site was found by static search, not that production was checked.
