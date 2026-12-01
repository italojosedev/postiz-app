# Frontend extract — Postiz (brownfield)

Source: `/Users/italojose/Documents/developer/postiz-app`, branch `dev` (HEAD `545bcb60`), read on 2026-11-30.
Method: static reading of `apps/frontend/src/app/**`, `apps/frontend/src/components/**`, `libraries/react-shared-libraries/src/**`, `libraries/helpers/src/utils/custom.fetch*`. Nothing was run. Statements marked "(inferred)" are deductions, not direct readings.

Paths below are relative to the repo root. `components/` = `apps/frontend/src/components/`, `app/` = `apps/frontend/src/app/`, `react/` = `libraries/react-shared-libraries/src/`.

Framework note: the frontend is a Next.js App Router application (`next` 16.4.6, `react` 19.2.4 in the root `package.json`; `apps/frontend/next.config.js`; `apps/frontend/AGENTS.md`). The root `CLAUDE.md` describes it as "Vite ReactJS"; the code does not match that description. The Tailwind config file is `apps/frontend/tailwind.config.cjs` (not `.js`).

---

## 1. Route map

Route groups: `(app)` (main layout, `app/(app)/layout.tsx`), `(app)/(site)` (authenticated shell, `app/(app)/(site)/layout.tsx` -> `components/new-layout/layout.component.tsx`), `(app)/(preview)`, `(extension)`, `(provider)`.

Global access rules come from `apps/frontend/src/proxy.ts` (request proxy/middleware):
- No `auth` cookie / `auth` header / `loggedAuth` query param and path not under `/auth` -> redirect to `/auth` (keeps the query string).
- `auth` present and path under `/auth` -> redirect to `/`.
- Public without auth: `/uploads/*`, `/p/*`, `/provider/*`, `/icons/*`, `/oauth/authorize`, `/integrations/connect/*`, `/integrations/social/*` (unless `state=login` is in the URL).
- `/modal/*` without auth -> `/auth/login-required`.
- `/` -> `/launches` when `IS_GENERAL` is set, otherwise `/analytics`.
- `?org=<token>` on any page: joins the organization (`POST /user/join-org`) and redirects to `/?added=true`; when signed out the token is kept in an `org` cookie.
- `/auth/register` with `DISABLE_REGISTRATION=true` -> `/auth/login`.
- Language is resolved from the `i18next` cookie or `Accept-Language` and forwarded in a header.

### 1.1 Authenticated application (`(app)/(site)`, inside the layout shell)

| # | Route | File | What the user does | Visibility seen in code |
|---|---|---|---|---|
| 1 | `/launches` | `app/(app)/(site)/launches/page.tsx` -> `components/launches/launches.component.tsx` | Calendar: channel list, create/edit/schedule posts, calendar views. Page title "Postiz Calendar" (or "Gitroom Launches" when not `isGeneral`). | Any signed-in user. Left menu entries of the first group are hidden when `tier === FREE` and `isGeneral` and `billingEnabled` (`components/layout/top.menu.tsx`); in that same condition the whole shell is replaced by the plan picker (`FirstBillingComponent`, `layout.component.tsx`). |
| 2 | `/agents` | `app/(app)/(site)/agents/page.tsx` | Redirects to `/agents/new`. | Same as above. |
| 3 | `/agents/[id]` | `app/(app)/(site)/agents/[id]/page.tsx`, layout `agents/layout.tsx` -> `components/agents/agent.tsx`, `agent.chat.tsx` | Chat with the Postiz agent; list of previous chats; pick channels; attach media. `id = new` starts a new chat. | Same as above; no plan check seen in the frontend component. |
| 4 | `/analytics` | `app/(app)/(site)/analytics/page.tsx` -> `components/platform-analytics/platform.analytics.tsx` | Per-channel analytics with 7/30/90-day range. | Same as above. |
| 5 | `/media` | `app/(app)/(site)/media/page.tsx` -> `components/new-layout/layout.media.component.tsx` -> `MediaBox` in `components/media/media.component.tsx` | Standalone media library. | Same as above. |
| 6 | `/billing` | `app/(app)/(site)/billing/page.tsx` -> `components/billing/billing.component.tsx`, `main.billing.component.tsx` | Plans, subscription, payment method, billing history. | Menu entry: role `ADMIN` or `SUPERADMIN`, `billingEnabled` true, hidden for lifetime users (`top.menu.tsx`). Route-level guard not seen in the frontend. |
| 7 | `/billing/lifetime` | `app/(app)/(site)/billing/lifetime/page.tsx` -> `components/billing/lifetime.deal.tsx` | Claim a lifetime-deal code; shows current and next package. | No menu entry; reachable by URL. |
| 8 | `/settings` | `app/(app)/(site)/settings/page.tsx` -> `SettingsPopup` in `components/layout/settings.component.tsx` | Tabbed settings (see 2.9). `?tab=<key>` selects a tab. | Menu entry roles `ADMIN`, `USER`, `SUPERADMIN`. Tabs gated individually (see 2.9). |
| 9 | `/plugs` | `app/(app)/(site)/plugs/page.tsx` | Redirects to `/settings?tab=plugs`. | — |
| 10 | `/third-party` | `app/(app)/(site)/third-party/page.tsx` | Redirects to `/settings?tab=integrations`. | — |
| 11 | `/admin/errors` | `app/(app)/(site)/admin/errors/page.tsx` -> `components/admin/admin-errors.component.tsx` | Browse publishing errors: filter by platform and email, page size, open error details, copy debug code. | Linked from the admin bar (`components/layout/impersonate.tsx`), which is rendered only when `user.admin` is true. Page-level check not seen in the frontend. |
| 12 | `/admin/stats` | `app/(app)/(site)/admin/stats/page.tsx` -> `components/admin/admin-stats.component.tsx` | Admin statistics tables (counts). | Same as `/admin/errors`. |
| 13 | `/err` | `app/(app)/(site)/err/page.tsx` | Static "We are experiencing some difficulty, try to refresh the page". | — |

### 1.2 Authentication (`app/(app)/auth`, layout `auth/layout.tsx`)

| # | Route | File | What the user does | Visibility |
|---|---|---|---|---|
| 14 | `/auth` | `auth/page.tsx` -> `components/auth/register.tsx` | Register with email/password/company, or with a provider. When registration is disabled it shows "Registration is disabled" plus OIDC login. | Signed-out only. |
| 15 | `/auth/login` | `auth/login/page.tsx` -> `components/auth/login.tsx` | Sign in (email/password or provider); resend activation email; links to sign up and forgot password. | Signed-out only. |
| 16 | `/auth/forgot` | `auth/forgot/page.tsx` -> `components/auth/forgot.tsx` | Request password reset email. | Signed-out only. |
| 17 | `/auth/forgot/[token]` | `auth/forgot/[token]/page.tsx` -> `components/auth/forgot-return.tsx` | Set a new password from the emailed link. | Signed-out only. |
| 18 | `/auth/activate` | `auth/activate/page.tsx` -> `components/auth/activate.tsx` | "Check your email" page; resend activation email with cooldown. | Signed-out only. |
| 19 | `/auth/activate/[code]` | `auth/activate/[code]/page.tsx` -> `components/auth/after.activate.tsx` | Activates the account from the emailed code. | Signed-out only. |
| 20 | `/auth/login-required` | `auth/login-required/page.tsx` | Static message "Login to use the wizard to generate API code" (target of the `/modal/*` redirect). | Signed-out only. |
| — | `/auth/logout` | no page; handled in `proxy.ts` | Clears the `auth` cookie and redirects to `/auth/login`. | — |

### 1.3 Public / special-purpose routes

| # | Route | File | What the user does | Visibility |
|---|---|---|---|---|
| 21 | `/p/[id]` | `app/(app)/(preview)/p/[id]/page.tsx`, layout -> `components/preview/preview.wrapper.tsx` | Public post preview: post content per channel, media, publish date, comments panel (select text to comment, reply, resolve/reopen). With `?share=...` shows "Share with a client" copy-link. | Public (no auth). Commenters without an account are asked for a name (`components/preview/comments.components.tsx`). |
| 22 | `/integrations/social/[provider]` | `app/(app)/integrations/social/[provider]/page.tsx` -> `components/launches/continue.integration.tsx` | OAuth return page when connecting a channel: "Adding Channel", "Channel Connected!", or "Configure Your Channel" (pick the page/account). | Public unless `state=login`; receives `logged` from the `auth` cookie. |
| 23 | `/integrations/connect/[token]` | `app/(app)/integrations/connect/[token]/page.tsx` -> `components/launches/connect.link.tsx` | Page for a one-hour "connect link": a person with no Postiz account authorizes their channel to be added to a Postiz workspace. | Public. |
| 24 | `/oauth/authorize` | `app/(app)/oauth/authorize/page.tsx` -> `components/oauth/authorize.component.tsx`, `self.hosted.component.tsx` | Consent screen for OAuth apps / MCP clients: choose organization, approve or deny; signed-out visitors can sign in or point to a self-hosted instance. | Public; behaviour depends on `logged`. |
| 25 | `/modal/[style]/[platform]` | `app/(extension)/modal/[style]/[platform]/page.tsx` -> `components/standalone-modal/standalone.modal.tsx` | The post editor rendered alone in an iframe; closes by `postMessage({action:'closeIframe'})`. `platform = all` runs it in "dummy" mode (produces output instead of saving). Used by the browser extension / API wizard (inferred from the "Open Wizard" text in `components/public-api/public.component.tsx` and the `(extension)` group name). | Auth required; otherwise `/auth/login-required`. |
| 26 | `/provider/[p]` | `app/(provider)/provider/[p]/page.tsx`, `bridge.tsx` -> `components/provider-preview/preview.provider.component.tsx` | WebView bridge for native apps: renders a single channel's settings form; native code seeds `window.__PROVIDER_INIT__` and reads values/validation/character limit through `window.__getProviderPreviewValues__`, `__validateProviderPreview__`, `__getProviderMaxCharacters__`. Auth by `?loggedAuth=<jwt>`. | Public in the proxy; excluded from the 401 redirect. |
| 27 | `/provider/add` | `app/(provider)/provider/add/page.tsx` -> `components/new-layout/mobile.integration.tsx` | The "Add Channel" list alone (mobile mode). | Public in the proxy. |
| 28 | `GET /api/uploads/[[...path]]` | `app/(app)/api/uploads/[[...path]]/route.ts` | Serves locally stored uploads from `UPLOAD_DIRECTORY`, with HTTP Range support. | Route handler, not a screen. |
| — | `/` | `proxy.ts` | Redirect only (see above). | — |

Counts: 27 page routes + 1 route handler = 28 file-based routes, plus 2 proxy-only paths (`/`, `/auth/logout`).

---

## 2. Feature inventory by product area

### 2.1 Application shell and navigation
Files: `components/new-layout/layout.component.tsx`, `components/layout/top.menu.tsx`, `components/new-layout/menu-item.tsx`, `components/layout/title.tsx`.
- Left menu: Calendar (or "Launches"), Agent, Analytics, Media; lower group: Affiliate (external link `https://affiliate.postiz.com`, needs billing enabled), Billing, Settings.
- Top bar: page title, posting streak indicator (`layout/streak.component.tsx`), organization switcher (`layout/organization.selector.tsx`, shown when the user has more than one organization), billing history shortcut (`layout/invoices.component.tsx`), dark/light mode toggle (`layout/mode.component.tsx`, cookie `mode`), language picker (`layout/language.component.tsx`), Chrome extension link (`layout/chrome.extension.component.tsx`, only when billing is enabled), Sentry feedback button (`new-layout/sentry.feedback.component.tsx`), notifications popup (`components/notifications/notification.component.tsx`, list from `/notifications/list`, opening marks as read).
- Mobile: hamburger opens the side menu as an overlay; layout uses the `mobile:` breakpoint.
- Announcement banner (`layout/announcement.banner.tsx`), dismissible; admins can delete announcements.
- Support: Discord button or Chatbase widget depending on configuration (`layout/support.tsx`, `layout/chatbase.component.tsx`).
- Payment return handling `?check=` (`layout/check.payment.tsx`), "channels disabled / enabled again" notices after plan changes.
- "Suspicious activity detected" modal on `?precondition=` offering "End trial and pay now" (`layout/pre-condition.component.tsx`).
- Channel-connection continuation flow mounted globally (`layout/continue.provider.tsx`, with per-channel screens under `components/new-launch/providers/continue-provider/` for facebook, gmb, instagram, linkedin, tumblr, youtube).
- When `tier === FREE` and `isGeneral` and `billingEnabled`, the shell shows the plan picker instead of the app (`components/billing/first.billing.component.tsx`).
- Global response handling in `layout/layout.context.tsx`: 401/`logout` header -> home, `reload`/`onboarding` headers -> reload or onboarding, 402 -> upgrade prompt, 406 handled, return URL restore.

### 2.2 Authentication and account access
Files: `components/auth/*`, `app/(app)/auth/*`.
- Register (email, password, company) with Terms/Privacy links; sign in; forgot/reset password; account activation with resend and cooldown.
- Sign-in providers: GitHub, Google, Apple, Farcaster (QR code/link approval), Wallet, generic OAuth/OIDC ("Sign in with <display name>") (`components/auth/providers/*`, `login.with.oidc.tsx`).
- Return-URL preservation limited to same-origin URLs (`app/(app)/auth/return.url.component.tsx`).
- Marketing column with testimonials on auth pages (`components/auth/testimonial*.tsx`); attribution capture (`auth/attribution.component.tsx`).
- Logout with confirmation (`components/layout/logout.component.tsx`).

### 2.3 Onboarding
Files: `components/onboarding/onboarding.tsx`, `onboarding.modal.tsx`.
- Full-screen modal opened by `?onboarding=` on `/launches`, three steps: "Connect Channels" (click a channel to add it, or continue without), "Connect Agents" (Add to Claude/ChatGPT/Cursor/Grok, chat prompt to paste, API key reveal/copy, MCP and CLI instructions; shows "not available for your current plan or role" when applicable), "Watch Tutorial" (video), then "Get Started".
- `components/onboarding/github.onboarding.tsx` exists and references the GitHub settings component (legacy Gitroom flow, inferred).

### 2.4 Channels (connecting and managing social accounts)
Files: `components/launches/add.provider.component.tsx`, `launches.component.tsx`, `menu/menu.tsx`, `continue.integration.tsx`, `connect.link.tsx`, `web3/*`, `bot.picture.tsx`, `time.table.tsx`, `customer.modal.tsx`, `settings.modal.tsx`.
- "Add Channel" modal listing available providers; "Send Invite Link to a customer to add channel"; custom-field connection forms ("Custom URL" etc.); browser-extension based connection with a risk notice and install prompt; special flows for Telegram (bot/command), Moltbook (register and claim an agent) and Farcaster/Warpcast (`web3/providers/*`).
- Channel list in the calendar sidebar with avatars, grouping by customer/group (collapsible groups, rename group), collapse/expand of the sidebar, indicators for "disconnected, click to reconnect" and "disabled, upgrade your plan".
- Per-channel menu: Create a new post, Copy Channel ID, Reconnect channel, Update Credentials, Change Bot Picture/Nickname, Rename channel / Reset to original name, Move / add to group (customer), Edit Time Slots (per-channel preferred posting times), Additional Settings, Enable/Disable Channel, Delete (blocked until the channel's posts are deleted).
- HubSpot "installed" notice (`launches/hubspot.installed.tsx`).

### 2.5 Calendar
Files: `components/launches/calendar.tsx`, `calendar.context.tsx`, `filters.tsx`, `new.post.tsx`, `helpers/dnd.provider.tsx`, `statistics.tsx`, `missing-release.modal.tsx`.
- Views: Day, Week, Month, List (`DayView`, `WeekView`, `MonthView`, `ListView`); the chosen view is remembered (`calendar-display`) and mirrored in the URL (`display`, `customer`).
- Navigation: previous/next, Today; list view has pagination and status tabs All / Scheduled / Draft / Published.
- Filters: by customer (`select.customer.tsx`) and by selected channels (`select.channels.tsx`).
- Posts shown in time slots with channel avatar, tags, draft marker and creation-method badge (`creation.method.badge.tsx`); "+ Show more / - Show less".
- Drag and drop to move a post to another slot (react-dnd); click an empty slot to create a post at that time; "Create Post" button finds the next free slot (`/posts/find-slot`).
- Per-post actions: edit, Duplicate Post, Preview Post, Open Post (public link when available), Post Statistics, Delete Post, Copy post id / Copy Debug JSON, "Connect Post" (match a published item from the provider when the release link is missing).
- Reschedule dialogs for already-published and recurring posts ("Just update the post details" / "Reschedule the post").
- Set selection when creating a post ("Choose a set or continue without one").
- Post statistics modal: post analytics chart and short-link click table for 7/30/90 days.
- AI "Generate Posts" wizard in the calendar header (`launches/generator/generator.tsx`): free text/link input, output format (short/long post, thread), personal or company voice, optional pictures; shown only when `user.tier.ai` and `billingEnabled`.
- Lifetime users see their tier label in the sidebar.

### 2.6 Post editor (create / edit modal)
Files: `components/new-launch/add.edit.modal.tsx`, `manage.modal.tsx`, `editor.tsx`, `store.ts`, `picks.socials.component.tsx`, `select.current.tsx`, `providers/high.order.provider.tsx`, `providers/show.all.providers.tsx`, `media.settings.section.tsx`, `delay.component.tsx`, `finisher/thread.finisher.tsx`.
- Channel selection with avatars; filter channels by customer; "Select all".
- Global content plus per-channel customization ("Editing a Specific Network" / "Back to global"); the editor is locked until the user exits global mode for that channel.
- Threads/comments: add more posts below the first one, reorder up/down, delete, per-comment delay ("Delay comment"), thread finisher for X/Threads/Bluesky.
- Rich text editor (Tiptap) with modes `none | normal | markdown | html` depending on the channel: bold, underline, link, bullet list, heading, mentions, emoji picker, signature insertion, undo history, inline images for HTML channels; character counter against the channel limit.
- Media: attach from library, drag and drop / paste upload (1 GB per session limit text), reorder attachments, remove, per-media settings (alt text, video thumbnail), "Design Media" (Polotno designer), AI image, AI video, third-party media generators.
- Scheduling: date/time picker, per-channel dates for an existing multi-channel post, Repeat Post (every 1-6 days, week, two weeks, month), tags (create/edit/delete, colour), Sets ("Save Set" mode).
- Actions: Save as Draft, Schedule, Post Now, Update, Republish; per-channel tick lists deciding which channels are drafted/scheduled/posted now; delete from chosen channels ("removed from Postiz only, stays live").
- Validation before saving: minimum content, channel settings validity, per-channel max length; shortlink prompt ("Do you want to shortlink the URLs?") governed by the organization's shortlink preference.
- Preview tab: channel-specific previews for Facebook, Instagram, LinkedIn, Pinterest, TikTok, YouTube (`providers/<name>/<name>.preview.tsx`) and a general preview for the rest (`components/launches/general.preview.component.tsx`).
- In-editor AI assistant popup (CopilotKit `CopilotPopup`, "Your Assistant").
- Statuses shown: Published, Failed, Draft, Posting now, Scheduled.
- "Dummy" mode (`/modal/.../all`): "Create output" instead of saving (`dummy.code.component.tsx`).
- Mobile variant with a top bar and bottom sheets (`mobile.top.bar.tsx`, `components/ui/bottom.sheet.component.tsx`).

### 2.7 Per-channel settings in the editor
Registry: `components/new-launch/providers/show.all.providers.tsx` (identifiers: devto, x, linkedin, linkedin-page, reddit, medium, hashnode, facebook, instagram, instagram-standalone, youtube, tiktok, tiktok-business, pinterest, dribbble, threads, discord, slack, kick, twitch, mastodon, bluesky, lemmy, wrapcast, telegram, nostr, vk, wordpress, listmonk, gmb, moltbook, skool, whop, mewe, tumblr). Each folder is `components/new-launch/providers/<name>/`.
- X: post type (Post / Article), article title, status, cover; who can reply; Made with AI; Paid partnership.
- LinkedIn / LinkedIn Page: post as images carousel, carousel slide name; company mention picker (`launches/helpers/linkedin.component.tsx`).
- Facebook: post type, Made with AI, text background.
- Instagram: post type, collaborators (max 3), audio for Reels with volume controls, Trial Reel and graduation strategy, Made with AI, tags.
- TikTok: title, privacy, direct post vs upload only, duet/stitch/comments, AI label, content disclosure (your brand / branded content), music picker, location, auto/random music for photos.
- YouTube: title, privacy status, made for kids, tags, Made with AI, channel-specific thumbnail.
- Pinterest: board, pin colour. Dribbble: team. Discord / Slack: channel. Reddit: subreddits with title, flair, link/URL. Lemmy: communities with title and URL. Warpcast: channels. Medium / Hashnode / Dev.to: title, subtitle, canonical link, cover, tags, publication/organization. WordPress: post type, title, status, categories, tags, cover. Listmonk: subject, preview, list, template. Google My Business: post type, call to action, event and offer fields. Twitch: message type, announcement colour. Tumblr: title, link URL, source URL, tags. Skool: group, label, title. Whop: company, forum, title. MeWe: group, post target. Moltbook: submolt. Threads: Made with AI.
- Bluesky, Kick, Mastodon, Nostr, Telegram, VK: provider file present, no extra settings labels found.
- "Plugs" assigned to a post (internal plugs: "Accounts that will engage") are rendered in the settings tab (`launches/internal.channels.tsx`).

### 2.8 Media library and media creation
Files: `components/media/media.component.tsx`, `media/new.uploader.tsx`, `launches/helpers/media.settings.component.tsx`, `launches/polonto.tsx`, `launches/polonto/polonto.picture.generation.tsx`, `launches/ai.image.tsx`, `launches/ai.video.tsx`, `components/videos/*`, `components/third-parties/third-party.media*.tsx`.
- Library (page `/media` and picker modal): paginated grid, search by file name, upload button, drag and drop, multi-select, "Delete Selected", single delete, "Add selected media" in picker mode, empty states.
- Uploader: Uppy based, optional server-side media processing with "Processing..." state, optional image compression (`react/helpers/uppy.upload.ts`).
- Media settings modal: alt text, video thumbnail (pick a frame or upload).
- Design editor: Polotno canvas ("Design Media" / "Media Editor") with "Use this media" and AI picture generation inside it.
- AI image generation from prompt with style choices; AI video generation with selectable video types (image-text slides, Seedance under `components/videos/providers/`) and credits display; both shown only when `user.tier.ai`.
- Import media from connected third-party integrations ("Import From", "Import Selected").

### 2.9 Settings
Shell: `components/layout/settings.component.tsx` (`SettingsPopup`). Tabs and gating as coded:

| Tab key | Label | Component | Gating in code |
|---|---|---|---|
| `global_settings` | Global Settings | `components/settings/global.settings.tsx` | Always. |
| `agents` | Agents / Dev | `components/public-api/public.component.tsx` | `tier.public_api` and `isGeneral` and (not onboarding or FREE tier). |
| `teams` | Teams | `components/settings/teams.component.tsx` | `tier.team_members` and `isGeneral` and role not `USER`. |
| `webhooks` | Webhooks | `components/webhooks/webhooks.tsx` | `tier.webhooks` truthy. |
| `autopost` | Auto Post | `components/autopost/autopost.tsx` | `tier.autoPost`. |
| `sets` | Sets | `components/sets/sets.tsx` | Tier not `FREE`. |
| `signatures` | Signatures | `components/settings/signatures.component.tsx` | Tier not `FREE`. |
| `integrations` | Integrations | `components/third-parties/third-party.component.tsx` | Always. |
| `plugs` | Plugs | `components/plugs/plugs.tsx` | Always. |
| `apps` | Apps | `components/settings/apps.component.tsx` | Always; OAuth app management inside needs `tier.public_api`, `isGeneral`, role not `USER`. |

Global Settings sections (`global.settings.tsx`, in order):
- Authentication — shows which sign-in method the account uses (`settings/authentication.component.tsx`).
- Timezone — automatic or chosen timezone (`settings/metric.component.tsx`, `POST /user/timezone`).
- Email Notifications — toggles for success emails, failure emails, streak reminder emails (`settings/email-notifications.component.tsx`).
- Shortlink Settings — Ask every time / Always shortlink / Never shortlink (`settings/shortlink-preference.component.tsx`).
- **Agent Settings — added on `dev`, not in upstream `main`** (`settings/agent-settings.component.tsx`, commit `4f34cabf`; `git diff main..dev` shows this file, a 2-line change in `global.settings.tsx`, and new keys in the `en` and `pt` locale files). It is a section inside the Global Settings tab, not a separate tab. Lets an organization save its own OpenAI API key (only a masked "Saved key" is shown afterwards) and a model name, with Save and Remove (confirmation). Endpoints `GET/POST/DELETE /settings/agent`. Hidden for role `USER` (comment in file: "Only the admins of the organization can see and change the settings").
- Delete Account — confirmation with consequences text and a blocking progress state (`settings/delete-account.component.tsx`).

Other tabs:
- Agents / Dev: MCP client configuration (one-click "Add to Claude / ChatGPT / Cursor / Grok Bot", official connector vs API-key authentication, URL copy), CLI and AI skills instructions (local and CI), public API key reveal/copy/rotate, links to docs and N8N node, "Open Wizard" for building a `/posts` request.
- Teams: list members, invite by email with role (User / Admin / Super Admin), optional email sending, copy invite link, remove member.
- Webhooks: list, add/edit/delete, name + URL, all or specific integrations, "Send Test".
- Auto Post: RSS-driven draft creation; list, add/edit/delete, active toggle, title + URL (validated as RSS), all or specific integrations, post content, "Send Test".
- Sets: saved editor presets (name + content/channels captured from the editor in "Save Set" mode); list, edit, delete.
- Signatures: list, add/edit/delete, "Auto Add?" default flag; insertion from the editor through `components/signature.tsx`.
- Integrations (third parties): list of available third-party services, add with API key, delete; currently one provider screen in code, HeyGen (`components/third-parties/providers/heygen.provider.tsx`).
- Plugs: per-channel automation rules for supported channels; activate/deactivate and configure fields (`components/plugs/plug.tsx`); empty state says "You have to add: X, LinkedIn Page, Threads or Bluesky".
- Apps: "Approved Apps" (apps the user authorized, with Revoke) from `components/approved-apps/approved-apps.component.tsx`, and "OAuth Application" management (create/edit name, description, picture, redirect URL; client ID/secret copy; rotate secret; delete) from `components/developer/developer.component.tsx`.
- The profile form (full name, bio, picture) is still wired in `SettingsPopup` (`/user/personal`), but no visible profile fields are rendered in the current tab layout (inferred from the JSX; only a hidden submit button remains).

### 2.10 Billing and plans
Files: `components/billing/*`, `components/layout/invoices.component.tsx`, `layout/check.payment.tsx`, `layout/new.subscription.tsx`.
- First-time plan picker with monthly/yearly toggle ("20% Off"), feature list per plan, embedded checkout (billing address, payment, order summary, coupon apply/remove, 7-day free trial messaging) (`first.billing.component.tsx`, `embedded.billing.tsx`).
- Billing page: current plan, plan cards with Upgrade / Downgrade / Switch to yearly or monthly / Start trial, proration preview ("Pay Today"), cancel and reactivate subscription, end trial and pay now (`finish.trial.tsx`), AI credit usage (AI images, AI videos, clipping minutes), renewal/trial end dates, "Update payment method" via billing portal, message when the subscription is managed by another platform, FAQ (`faq.component.tsx`).
- Billing history: invoices table with search, status filter, export, download/view invoice (`billing.history.component.tsx`), also reachable from the top bar.
- Lifetime deal claim page (`lifetime.deal.tsx`).
- Plan tiers and feature flags used for gating come from `libraries/nestjs-libraries/src/database/prisma/subscriptions/pricing.ts`: FREE, STANDARD, TEAM, PRO, ULTIMATE with `channel`, `team_members`, `ai`, `public_api`, `webhooks`, `autoPost`, `image_generation_count`, `generate_videos`, `clipping_minutes`.

### 2.11 Analytics
Files: `components/platform-analytics/platform.analytics.tsx`, `render.analytics.tsx`, `components/analytics/chart-social.tsx`, `chart.tsx`.
- Channel list on the left, metric cards with charts on the right, range 7/30/90 days, "Reconnect channel" when data cannot load.
- Channels supported by the screen: facebook, instagram, instagram-standalone, linkedin-page, tiktok, tiktok-business, youtube, gmb, pinterest, threads, x (x is dropped when `disableXAnalytics`).
- Empty state when no supported channel is connected.
- Per-post analytics live in the calendar's statistics modal (2.5).
- `components/analytics/analytics.component.tsx`, `stars.and.forks.tsx`, `stars.table.component.tsx` (GitHub stars/forks analytics) and `components/settings/github.component.tsx` exist, but no route imports `analytics.component.tsx` (legacy Gitroom mode, inferred).

### 2.12 AI agent
Files: `components/agents/agent.tsx`, `agent.chat.tsx`, `agent.input.tsx`, `agent.textarea.tsx`; CopilotKit provider in `components/new-layout/layout.component.tsx` (runtime `backendUrl + /copilot/chat`).
- Chat list (`/copilot/list`) with "Start a new chat"; conversation history per thread (`/copilot/<id>/list`).
- Channel picker for the conversation; media attachments from the media library.
- Agent introduces itself as able to schedule one or multiple posts; UI actions registered through `useCopilotAction` in `agent.chat.tsx`.
- Organization-level key/model for the agent: see Agent Settings in 2.9 (dev only).

### 2.13 Public preview and client review
Files: `app/(app)/(preview)/p/[id]/page.tsx`, `components/preview/*`.
- Public page showing the post per channel with media and date; "Share with a client" link copy.
- Comments: general comments or comments anchored to selected text, replies, resolve/reopen, "Text changed" marker when the anchored text was edited, reviewer name prompt for anonymous visitors, collapsible panel.

### 2.14 Developer / external access surfaces
- Settings tabs "Agents / Dev" and "Apps" (2.9).
- OAuth consent screen `/oauth/authorize` including self-hosted instance option.
- Connect links `/integrations/connect/[token]`.
- Embeddable editor `/modal/[style]/[platform]`; native WebView bridge `/provider/[p]` and `/provider/add`.

### 2.15 Internal administration (super admin tooling)
Files: `components/layout/impersonate.tsx`, `components/admin/*`, `components/launches/import-debug-post.modal.tsx`. Rendered only when `user.admin`.
- Impersonate a user (search, switch, "Currently Impersonating"), switch a user's login.
- Subscription tools: add free subscription, view plan/period/next payment, apply or cancel coupons, list charges, refund selected, cancel subscription, manage billing.
- Add AI credits (images, videos, clipping minutes); add team member to an account; create announcements.
- Links to `/admin/errors` and `/admin/stats`; "Import Debug Post" from pasted debug JSON as a draft.

### 2.16 Internationalization, theme and misc
- Language switcher with the languages in `react/translation/i18n.config.ts` (en, he, ru, zh, fr, es, pt, de, it, ja, ko, ar, tr, vi); RTL direction handling (`components/new-layout/change.dir*.tsx`).
- Dark and light themes.
- Tracking/analytics scripts wired in layouts: Plausible, Datafast, Dub, Facebook pixel, GTM, a `useTrack` hook (`react/helpers/use.track.tsx`), Sentry.

Components present but with no importer found by grep (unused, inferred): `components/launches/comments/comment.component.tsx`, `components/launches/merge.post.tsx`, `components/launches/separate.post.tsx`, `components/new-layout/billing.after.tsx`, `components/analytics/analytics.component.tsx`.

---

## 3. Reusable building blocks

Forms and inputs
1. `Input` — labelled text input integrated with react-hook-form context, translation-aware label — `libraries/react-shared-libraries/src/form/input.tsx`
2. `Textarea` — `libraries/react-shared-libraries/src/form/textarea.tsx`
3. `Select` — native select with label/error — `libraries/react-shared-libraries/src/form/select.tsx`
4. `CustomSelect` — custom dropdown with icons — `libraries/react-shared-libraries/src/form/custom.select.tsx`
5. `MultiSelect` — multi-option selector — `libraries/react-shared-libraries/src/form/multi.select.tsx`
6. `Checkbox` — `libraries/react-shared-libraries/src/form/checkbox.tsx`
7. `Button` (primary/secondary, loading state) — `libraries/react-shared-libraries/src/form/button.tsx`
8. `Slider` (on/off toggle) — `libraries/react-shared-libraries/src/form/slider.tsx`
9. `ColorPicker` — `libraries/react-shared-libraries/src/form/color.picker.tsx`
10. `Canonical` (URL field) — `libraries/react-shared-libraries/src/form/canonical.tsx`
11. `Total` (character total) — `libraries/react-shared-libraries/src/form/total.tsx`
12. Form validation pattern: `react-hook-form` + `classValidatorResolver(<DTO>)` with DTOs from `libraries/nestjs-libraries/src/dtos` (e.g. `components/layout/settings.component.tsx`, `providers/high.order.provider.tsx`)

Dialogs, feedback, overlays
13. Modal system `useModals()` (`openModal`, `closeAll`, `closeById`, `closeCurrent`; options title, size, fullScreen, askClose, removeLayout) plus `ModalManager` — `apps/frontend/src/components/layout/new-modal.tsx`
14. Confirmation dialog `deleteDialog(message, confirm?, title?, cancel?, destructive?)` — `libraries/react-shared-libraries/src/helpers/delete.dialog.tsx` (built on `areYouSure` / `useDecisionModal` in `new-modal.tsx`)
15. Toaster `<Toaster />` and `useToaster().show(text, 'success' | 'warning')` — `libraries/react-shared-libraries/src/toaster/toaster.tsx`
16. Tooltip (global `data-tooltip-id="tooltip"`) — `apps/frontend/src/components/layout/top.tip.tsx`
17. Bottom sheet for mobile (`BottomSheet`, `BottomSheetHeader`, `BottomSheetRow`, `BottomSheetButton`) — `apps/frontend/src/components/ui/bottom.sheet.component.tsx`
18. `LoadingComponent` — `apps/frontend/src/components/layout/loading.tsx`
19. `useClickOutside` — `apps/frontend/src/components/layout/click.outside.tsx`

Data and context
20. Fetch hook `useFetch()` (backend base URL, credentials, shared response handling) — `libraries/helpers/src/utils/custom.fetch.tsx` (+ `custom.fetch.func.ts`); server-side `internalFetch` — `libraries/helpers/src/utils/internal.fetch.ts`
21. `useUser()` / `ContextWrapper` (user, role, `tier` feature flags, `admin`, `isLifetime`) — `apps/frontend/src/components/layout/user.context.tsx`
22. `useVariables()` runtime config (billingEnabled, isGeneral, backendUrl, storageProvider, ...) — `libraries/react-shared-libraries/src/helpers/variable.context.tsx`
23. Timezone-aware dates `newDayjs`, `fromUtc`, `getTimezone`, `toPickerDate` — `apps/frontend/src/components/layout/set.timezone.tsx`
24. `useIntegrationList()` and `useIntegration()` (channel list / current channel context) — `apps/frontend/src/components/launches/helpers/use.integration.list.tsx`, `use.integration.ts`
25. `useCalendar()` (calendar filters, posts, sets, signature) — `apps/frontend/src/components/launches/calendar.context.tsx`
26. Editor store `useLaunchStore` (zustand) — `apps/frontend/src/components/new-launch/store.ts`
27. `useCustomProviderFunction()` (call a provider-specific backend function from a channel settings form) — `apps/frontend/src/components/launches/helpers/use.custom.provider.function.ts`
28. `useThirdPartyFunction` / `useThirdPartyFunctionSWR` / `useThirdPartySubmit` — `apps/frontend/src/components/third-parties/third-party.function.tsx`

Layout and navigation
29. Authenticated layout shell `LayoutComponent` — `apps/frontend/src/components/new-layout/layout.component.tsx`
30. Menu definition `useMenuItem()` / `TopMenu` / `MenuItem` — `apps/frontend/src/components/layout/top.menu.tsx`, `new-layout/menu-item.tsx`
31. Settings tab shell `SettingsPopup` (add a tab by extending the `list` array and the render block) — `apps/frontend/src/components/layout/settings.component.tsx`
32. `Pagination` — exported from `apps/frontend/src/components/media/media.component.tsx`
33. `useHasScroll` — `apps/frontend/src/components/ui/is.scroll.hook.tsx`

Selectors and pickers
34. Channel multi-picker `PickPlatforms` (used by webhooks, autopost, internal plugs) — `apps/frontend/src/components/launches/helpers/pick.platform.component.tsx`
35. `SelectChannels` (calendar filter) — `apps/frontend/src/components/launches/select.channels.tsx`
36. `SelectCustomer` — `apps/frontend/src/components/launches/select.customer.tsx`
37. `DatePicker` / `DatePickerPanel` — `apps/frontend/src/components/launches/helpers/date.picker.tsx`
38. `RepeatComponent` — `apps/frontend/src/components/launches/repeat.component.tsx`
39. `TagsComponent` (post tags with colour) — `apps/frontend/src/components/launches/tags.component.tsx`
40. `OrganizationSelector` — `apps/frontend/src/components/layout/organization.selector.tsx`
41. Post picker `showPostSelector` / `PostSelector` — `apps/frontend/src/components/post-url-selector/post.url.selector.tsx`
42. LinkedIn company picker `LinkedinCompany` — `apps/frontend/src/components/launches/helpers/linkedin.component.tsx`

Media
43. Media picker modal `showMediaBox(callback)` / `ShowMediaBoxModal`, `MediaBox`, `MultiMediaComponent`, `MediaComponent` (single media field) — `apps/frontend/src/components/media/media.component.tsx`
44. Uploader hook `useUppyUploader` — `apps/frontend/src/components/media/new.uploader.tsx`; Uppy plugin factory `getUppyUploadPlugin` — `libraries/react-shared-libraries/src/helpers/uppy.upload.ts`
45. `DropFiles` drag-and-drop zone — `apps/frontend/src/components/layout/drop.files.tsx`
46. Media settings (alt text / thumbnail) `useMediaSettings`, `MediaSettingsLayout` — `apps/frontend/src/components/launches/helpers/media.settings.component.tsx`
47. `VideoOrImage`, `VideoFrame`, `SafeImage`, `ImageWithFallback`, `useMediaDirectory` — `libraries/react-shared-libraries/src/helpers/`
48. AI media buttons `AiImage`, `AiVideo` — `apps/frontend/src/components/launches/ai.image.tsx`, `ai.video.tsx`; video-type registry `videoWrapper` — `apps/frontend/src/components/videos/video.wrapper.tsx`
49. Design editor `Polonto` — `apps/frontend/src/components/launches/polonto.tsx`

Editor and channel extension points
50. Channel settings/preview contract `withProvider({ comments, postComment, minimumCharacters, SettingsComponent, CustomPreviewComponent, dto, maximumCharacters, inlineImages })` — `apps/frontend/src/components/new-launch/providers/high.order.provider.tsx`; registry `Providers` — `providers/show.all.providers.tsx`
51. Settings form hooks `useSettings()` / `useValues()` — `apps/frontend/src/components/launches/helpers/use.values.ts`
52. Rich text `Editor` / `EditorWrapper` and toolbar pieces (`BoldText`, `UText`, `Bullets`, `HeadingComponent`, `AComponent`, mention suggestion) — `apps/frontend/src/components/new-launch/editor.tsx` and siblings
53. Post editor entry `AddEditModal` — `apps/frontend/src/components/new-launch/add.edit.modal.tsx`
54. Previews: `GeneralPreviewComponent` — `apps/frontend/src/components/launches/general.preview.component.tsx`; channel previews under `providers/{facebook,instagram,linkedin,pinterest,tiktok,youtube}/*.preview.tsx`; isolated settings renderer `ProviderPreviewComponent` — `apps/frontend/src/components/provider-preview/preview.provider.component.tsx`
55. Signature insertion `SignatureBox` / `SignatureModal` — `apps/frontend/src/components/signature.tsx`
56. Third-party integration registry `thirdPartyWrapper` — `apps/frontend/src/components/third-parties/third-party.wrapper.tsx`
57. Channel "continue" step wrapper `with-continue-provider.tsx` — `apps/frontend/src/components/new-launch/providers/continue-provider/`

Icons, branding, charts
58. Icon set (37 exported icons) — `apps/frontend/src/components/ui/icons/index.tsx`
59. `PlatformIcon` / `isBrandMark` (channel logos; images in `apps/frontend/public/icons/platforms/`) — `apps/frontend/src/components/ui/platform.icon.component.tsx`
60. `Logo`, `LogoTextComponent`, `CheckIconComponent` — `apps/frontend/src/components/new-layout/logo.tsx`, `components/ui/logo-text.component.tsx`, `components/ui/check.icon.component.tsx`
61. Charts (chart.js) `ChartSocial`, `Chart` — `apps/frontend/src/components/analytics/chart-social.tsx`, `chart.tsx`

Translation and theme
62. Client translation `useT()` -> `t('key', 'Default text', vars?)` — `libraries/react-shared-libraries/src/translation/get.transation.service.client.ts`; server `getT()` — `get.translation.service.backend.ts`; config and language list — `i18n.config.ts`; locale files — `translation/locales/<lng>/translation.json`
63. `TranslatedLabel` component — `libraries/react-shared-libraries/src/translation/translated-label.tsx` (and `apps/frontend/src/components/ui/translated-label.tsx`)
64. Colour tokens (CSS variables for `.dark` and `.light`, `--new-*` family plus channel-preview colours) — `apps/frontend/src/app/colors.scss`; Tailwind mapping (`newBgColor`, `newBgColorInner`, `newTextColor`, `btnPrimary`, `boxHover`, `textItemBlur`, ...) and breakpoints (`mobile`, `tablet`, `minCustom`, `custom`) — `apps/frontend/tailwind.config.cjs`; global styles — `apps/frontend/src/app/global.scss`
65. Misc hooks: `usePreventWindowUnload`, `useStateCallback`, `usePageVisibility`, `useTrack` — `libraries/react-shared-libraries/src/helpers/`; `MantineWrapper` — `helpers/mantine.wrapper.tsx`

Total: 65 entries.

---

## 4. Conventions visible in the code

Data fetching
- All backend calls go through `useFetch()`; responses are read with `.json()`. Reads use SWR (`useSWR(key, loader, options)`), typically with a `useCallback` loader and the "no auto revalidation" option block (`revalidateOnFocus: false`, `revalidateOnReconnect: false`, `revalidateIfStale: false`, ...), as in `layout.component.tsx`, `organization.selector.tsx`, `agent-settings.component.tsx`.
- Dedicated one-SWR-per-hook wrappers exist (`useAgentSettings`, `useShortlinkPreference`, `useNotificationsList`, `useIntegrationList`); writes are plain `fetch(..., { method, body: JSON.stringify(...) })` followed by `mutate()` and a toast.
- Server components use `internalFetch` (e.g. `/public/posts/:id`, `/auth/can-register`).
- The current user is loaded once as `/user/self` in the layout shell and exposed through `useUser()`; plan flags come from `pricing[user.tier]`.
- Cross-cutting HTTP status handling (401, 402, 406, `reload`/`onboarding` headers) is centralized in `components/layout/layout.context.tsx`.

Styling
- Tailwind 3 utility classes with arbitrary pixel values (`p-[20px]`, `gap-[12px]`, `text-[14px]`), `clsx` for conditionals.
- Colours via CSS variables defined per theme in `app/colors.scss` and exposed as Tailwind colours; theme is a class (`dark` / `light`) on `body`, stored in the `mode` cookie.
- `--color-custom*` / `customColorN` tokens still exist in `tailwind.config.cjs` and are still used in places (e.g. `border-customColor6` in `settings.component.tsx`); `CLAUDE.md` declares them deprecated.
- Responsive behaviour through the custom `mobile:` screen; some features swap to bottom sheets on phones.
- RTL-aware utilities (`start-`, `end-`, `ms-`, `pe-`) are used.
- Inline SVG icons are common alongside the shared icon file.
- Font: Plus Jakarta Sans (`apps/frontend/src/fonts/plus-jakarta-sans`).

i18n
- i18next; strings written as `t('snake_case_key', 'English default')` with `{{var}}` interpolation. English defaults live in code; `locales/en/translation.json` has roughly 970 lines.
- 14 languages are configured in `i18n.config.ts`; the `locales` folder also contains `bn` and `ka_ge`, which are not in the configured list.
- Some strings are hard-coded in English without `t()` (e.g. streak tooltip in `streak.component.tsx`, pre-condition modal, admin screens, auth layout headline, "Agent" menu label).
- Language is kept in the `i18next` cookie and negotiated in `proxy.ts`.

State management
- Server state: SWR cache. Global client state: zustand for the post editor (`new-launch/store.ts`) and the modal manager (`layout/new-modal.tsx`), accessed with `useShallow`.
- React context for user, variables, calendar, integration, existing post data, plugs, preview comments, third party.
- `EventEmitter` instances for imperative UI triggers (toaster, mode, support, decision modal, media box).
- Forms: react-hook-form with `FormProvider`; validation with class-validator DTOs shared with the backend.
- URL query parameters drive several flows: `?tab=`, `?display=`, `?customer=`, `?onboarding=`, `?check=`, `?precondition=`, `?finishTrial=`, `?org=`, `?returnUrl=`, `?share=`, `?loggedAuth=`.

Component conventions
- Files are `kebab.or.dot.case.tsx`, start with `'use client'` for interactive components, export named `FC` components; pages in `app/` are thin async server components that set `metadata` and render one component from `components/`.
- Page titles switch between "Postiz" and "Gitroom" through `isGeneralServerSide()`; `isGeneral` also switches features (two product modes in one codebase).
- Heavy client-only pieces are loaded with `next/dynamic` and `ssr: false` (Polotno, mode toggle, metric component).
- Mantine v5 is present (wrapper, hooks, dates) alongside the native modal system; CopilotKit provides the agent runtime and UI; drag and drop uses react-dnd and react-sortablejs.
- Extension by registry: channels (`Providers` array + `withProvider`), third parties (`thirdPartyWrapper`), video types (`videoWrapper`), web3 connection flows (`launches/web3/web3.list.tsx`).

---

## 5. Not verified / unclear

- Route-level protection of `/admin/*`, `/billing` and `/billing/lifetime` is not visible in the frontend; only the links/menu entries are conditional. Enforcement would have to be in the backend (not read).
- Whether the `/agents` screen is restricted by plan: no check in the frontend components; the "Generate Posts" and AI media buttons are gated by `tier.ai`, the agent chat is not.
- The profile form in `SettingsPopup` (name, bio, picture) appears to have no rendered fields any more; not confirmed at runtime.
- Exact purpose and consumer of `/modal/[style]/[platform]` (the `style` segment is not read in the page) and of the "dummy" output mode were inferred from naming and texts.
- Legacy Gitroom (`isGeneral = false`) screens (GitHub stars analytics, GitHub settings/onboarding) were located but their reachability was not traced.
- Behaviour was derived from static reading only; no screen was opened and no build was run.
