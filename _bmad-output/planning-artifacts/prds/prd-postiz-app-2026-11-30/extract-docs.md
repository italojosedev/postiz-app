# Postiz public documentation extract (docs.postiz.com)

Extracted 2026-11-30 from https://docs.postiz.com. Facts only, each with its source URL. Items marked "(inferred)" are not stated verbatim by the docs. All URLs below are relative to `https://docs.postiz.com` unless written in full.

How it was read: `https://docs.postiz.com/llms.txt` (index, 176 pages) and `https://docs.postiz.com/llms-full.txt` (full text of all 176 pages in one file), cross-checked against `https://docs.postiz.com/sitemap.xml` (176 URLs, identical set) and `https://docs.postiz.com/public-api/openapi.json` (endpoint list).

Reading caveats:
- The full-text dump renders reusable includes as empty `<Snippet />` placeholders. The text of those includes (for example "where to find your API key", the base URL block, per-install prerequisites, the redirect-URI preamble on provider pages) was not available.
- Images and embedded videos were not read.
- For CLI, MCP and Public API pages in the second half of the dump, JSON/bash example blocks were skipped; prose, tables and parameter lists were read. Self-host pages were read with their code blocks (except the Nginx config bodies).

---

## 1. Site map

### 1.1 General / using Postiz (`/general/...`)
| Title | URL |
| - | - |
| Introduction | /general/introduction |
| Schedule your first post | /general/quickstart |
| How Postiz works | /general/concepts |
| Finding your way around | /general/where-things-live |
| Connect a channel | /general/channels/connect |
| Manage a channel | /general/channels/manage |
| Posting time slots | /general/channels/time-slots |
| Client groups and invite links | /general/channels/customers |
| The post composer | /general/composer/overview |
| Global vs per-channel content | /general/composer/global-vs-per-channel |
| Writing the post | /general/composer/writing |
| Threads and comments | /general/composer/threads-and-comments |
| Images and video | /general/composer/media |
| AI generation | /general/composer/ai-and-imports |
| Scheduling and publishing | /general/composer/scheduling |
| Links and validation errors | /general/composer/links-and-validation |
| The calendar | /general/calendar/overview |
| Moving and rescheduling posts | /general/calendar/moving-posts |
| Post actions and statistics | /general/posts/actions-and-stats |
| Sharing a post for approval | /general/approvals |
| Analytics | /general/analytics |
| Media library | /general/media-library |
| Plugs | /general/automations/plugs |
| RSS auto-posting | /general/automations/auto-post-rss |
| Webhooks | /general/automations/webhooks |
| Third-party integrations | /general/automations/third-party |
| The AI agent | /general/agents |
| Video clipping | /general/clipping |
| Settings | /general/settings/overview |
| Team members | /general/settings/team |
| Sets and signatures | /general/settings/reusables |
| Developer settings | /general/settings/developers |
| Posting rules by platform | /general/platforms/overview |
| Troubleshooting | /general/troubleshooting/overview |
| OAuth & Channel Connect Errors | /general/troubleshooting/oauth-connect |
| Uploads & Media | /general/troubleshooting/uploads |
| Activation and login | /general/troubleshooting/activation-and-login |
| Known Issues | /general/troubleshooting/known-issues |
| Support | /general/support |

### 1.2 Postiz Cloud (`/cloud/...`)
| Title | URL |
| - | - |
| Postiz Cloud | /cloud/overview |
| Plans and limits | /cloud/plans |
| The free trial | /cloud/trial |
| Managing your subscription | /cloud/subscription |
| Limits and what happens when you hit them | /cloud/limits |
| Downgrades and cancellation | /cloud/downgrades |
| Codes, offers and affiliates | /cloud/codes-and-offers |
| Refunds and support | /cloud/refunds-and-support |

### 1.3 Self-host: installation and architecture
| Title | URL |
| - | - |
| Installation options | /self-host/installation/overview |
| System Requirements | /self-host/installation/system-requirements |
| How it works (architecture) | /self-host/architecture |
| Docker Compose | /self-host/installation/docker-compose |
| Docker | /self-host/installation/docker |
| Helm | /self-host/installation/kubernetes-helm |
| Dev Container | /self-host/installation/devcontainer |
| Development Environment | /self-host/installation/development |
| Migration to Temporal | /self-host/installation/migration |

### 1.4 Self-host: configuration
| Title | URL |
| - | - |
| Configuration Reference | /self-host/configuration/reference |
| Docker Compose Configuration | /self-host/configuration/docker |
| Email Notifications | /self-host/configuration/emails |
| Uploads & Storage | /self-host/configuration/uploads |
| R2 Configuration | /self-host/configuration/r2 |
| OIDC Configuration | /self-host/configuration/oauth |
| Token Encryption | /self-host/configuration/token-encryption |
| Image and video editing (Polotno) | /self-host/configuration/polotno |
| Video clipping | /self-host/configuration/clipping |
| Browser extension | /self-host/configuration/chrome-extension |
| Self-hosting the CLI auth server | /self-host/cli-auth-server |

### 1.5 Self-host: reverse proxies and troubleshooting
| Title | URL |
| - | - |
| Caddy | /self-host/reverse-proxies/caddy |
| Nginx | /self-host/reverse-proxies/nginx |
| Traefik + Docker Compose | /self-host/reverse-proxies/traefik |
| WebSockets, HMR, and Dev Tunnels | /self-host/reverse-proxies/websockets-and-dev |
| Self-Host Gotchas | /self-host/troubleshooting |

### 1.6 Self-host: provider setup guides (`/self-host/providers/...`)
overview (Provider API keys), x-twitter, linkedin, linkedin-page, facebook, instagram, threads, bluesky, mastodon, google-my-business, mewe, farcaster, youtube, tiktok, reddit, pinterest, discord, slack, telegram, dribbble, skool, whop, tumblr (23 pages).

### 1.7 Public API (`/public-api/...`)
- Overview: /public-api/introduction
- Integrations: list, groups, connect, connect-link, settings, trigger, delete, is-connected, me, find-slot (under /public-api/integrations/)
- Posts: list, create, delete, delete-by-group, missing-content, update-release-id, change-status, settings, attachments (under /public-api/posts/)
- Analytics: /public-api/analytics/platform, /public-api/analytics/post
- Notifications: /public-api/notifications/list
- Uploads: upload-file, upload-from-url, media-status, list-media (under /public-api/uploads/)
- Video: /public-api/video/generate, /public-api/video/function
- Clipping: create, get, list (under /public-api/clipping/)
- Provider settings (33 pages under /public-api/providers/): x, linkedin, linkedin-page, facebook, instagram, instagram-standalone, threads, bluesky, mastodon, warpcast, nostr, vk, youtube, tiktok, reddit, lemmy, pinterest, discord, slack, telegram, dribbble, medium, devto, hashnode, wordpress, listmonk, gmb, whop, skool, kick, twitch, moltbook, mewe, tumblr
- OpenAPI spec: /public-api/openapi.json

### 1.8 CLI, MCP, OAuth, Contributing
| Title | URL |
| - | - |
| CLI Introduction | /cli/introduction |
| CLI Authentication | /cli/authentication |
| CLI Managing Posts | /cli/managing-posts |
| CLI Integrations | /cli/integrations |
| CLI Analytics | /cli/analytics |
| CLI Media Upload | /cli/media-upload |
| CLI Clipping | /cli/clipping |
| CLI Platform Examples | /cli/platform-examples |
| MCP Introduction | /mcp/introduction |
| MCP Client Setup | /mcp/setup |
| MCP Tools Reference | /mcp/tools |
| MCP Examples | /mcp/examples |
| OAuth2 Authentication | /oauth |
| Developer Guide | /contributing/developer-guide |
| How to add a new provider | /contributing/create-provider |

### 1.9 Pages that could not be fetched
None of the 176 indexed pages failed. Not available: the contents of the `<Snippet />` includes (see reading caveats). No page exists for Coolify or any other one-click install method; no page states the software licence (the only licence statements are the Polotno commercial licence, /self-host/configuration/polotno, and `license: MIT` inside the OpenAPI spec metadata, /public-api/openapi.json).

---

## 2. Product description and positioning (as the docs state it)

- "Postiz manages all your social media accounts from one place. Schedule posts across 34 platforms, tailor each post per platform, generate content and media with AI, and publish on a calendar you can hand to a client." (/general/introduction)
- Tagline on the introduction page: "Schedule and publish to 34 social platforms from one calendar". (/general/introduction)
- Docs are split three ways: Using Postiz (applies to everyone), Postiz Cloud (plans, limits, trials, billing), Self-hosting (install, configure providers, run in production); plus "Building on Postiz": Public API, CLI and MCP, Contributing. (/general/introduction)
- "Postiz is open source and you can run the whole stack yourself." Source: https://github.com/gitroomhq/postiz-app. (/self-host/installation/overview, /contributing/developer-guide)
- Postiz Cloud "runs the same open-source application you can host yourself, at platform.postiz.com. The difference is not the feature set, it is who does the work": provider developer apps are pre-registered, infrastructure is managed, usage is metered against a plan. (/cloud/overview)
- Target-use hints in the docs: running your own accounts, working with colleagues, running social for several clients / agencies (plan chooser, client groups, approval links). (/cloud/plans, /general/approvals, /general/channels/customers)
- Related product mentioned: "Agent Media" (https://agent-media.ai), AI-powered UGC videos, its own subscription, not part of a Postiz plan. (/general/introduction, /cloud/plans)

### Cloud vs self-hosted (/cloud/overview)
| | Postiz Cloud | Self-hosted |
| - | - | - |
| Plans and limits | Enforced per plan | None, every install behaves as the top tier |
| Channel cap | Set by plan | Effectively unlimited |
| Provider developer apps | Already registered | You register each one and supply keys |
| AI images and video | Metered credits per plan | Needs your own OpenAI and generator keys |
| Billing, invoices, affiliate programme | Yes | Not applicable |
| Support | Email and Discord, both reach the team | Community Discord, no guaranteed response |
| Updates | Continuous | You upgrade when you choose |
| Data location | Managed by Postiz | Your infrastructure |

- Cloud has no free plan: an organisation without a subscription sees only the plan picker; new organisations are normally offered a 7 day trial. Self-hosted has no such gate. (/cloud/overview, /cloud/plans)
- Self-hosted UI differences: no Billing, UGC or Affiliate entries; every settings tab available. (/general/where-things-live, /general/settings/overview, /cloud/codes-and-offers)

---

## 3. Documented user-facing features

### 3.1 Core vocabulary (/general/concepts)
- Organisation: owns channels, posts, media, tags, team members, settings. A user can belong to several (organisation switcher in the top bar). First registrant becomes owner.
- Channel: one connected social account. The app says "channel"; the Public API and CLI say "integration" (same object).
- Customer: a group of channels, normally one client.
- Post and post group: one piece of content scheduled to five channels is stored as five posts, one per channel; each post keeps its thread items/comments under a group belonging to one channel. Posts created together stay linked.
- Settings: per-platform post settings; in the API a `settings` object with a `__type`.
- Tag: coloured label on a post (drives the calendar card colour).
- Set: saved selection of channels and their settings.
- Signature: reusable block appended to posts; one can be auto-add.
- Time slot: per-channel times of day it normally posts.
- Post states: Draft, Scheduled, Published, Error. (API states: `QUEUE`, `DRAFT`, `PUBLISHED`, `ERROR`, /mcp/tools.)
- Preview link: every post has a public preview page.
- Plug: automation attached to a channel that fires after a post publishes.

### 3.2 Navigation (/general/where-things-live)
- Left rail: Calendar (`/launches`), Agent (`/agents`), Analytics (`/analytics`), Media (`/media`), Plugs (`/plugs`), Integrations (`/third-party`), Billing (`/billing`), Settings (`/settings`).
- Top bar: organisation switcher, streak (consecutive publishing days), notifications, language, dark/light mode, browser extension link.
- Billing is restricted to organisation admins and hidden for lifetime-deal accounts.
- All times render in the browser's timezone; there is no account timezone setting. The only time control is AM/PM vs 24h, stored per browser.

### 3.3 Channels
- Four connection flows: OAuth redirect; credentials you supply in a Postiz form; in-app dialog (Telegram, Farcaster, Moltbook); browser extension (Skool). (/general/channels/connect)
- "Continue integration" step after OAuth when one account contains several destinations (Facebook Page, YouTube channel, Tumblr blog, LinkedIn Page company). (/general/channels/connect)
- User-supplied credentials are stored encrypted; changeable via "Update Credentials". (/general/channels/connect)
- Invite link: lets a client connect their own account into your organisation without a Postiz account; only for platforms that connect through a clean redirect. (/general/channels/connect, /general/channels/customers)
- Channel menu: Create a new post, Copy Channel ID, Reconnect channel, Update Credentials, Additional Settings, Change Bot Picture / Nickname, Move / add to group, Custom URL, Edit Time Slots, Enable / Disable Channel, Delete. (/general/channels/manage)
- Reconnecting does not consume a channel slot; already-failed posts are not retried automatically. (/general/channels/manage)
- Disable keeps posts and history; Delete is permanent and refused while posts are attached. (/general/channels/manage)
- Bot identity overrides: Slack name and picture; Discord nickname only. (/general/channels/manage)
- Customers (client groups): assign via menu or drag; a channel belongs to at most one customer; customer selector in calendar toolbar appears when more than one customer exists; filters the calendar and selects all of a client's channels in the composer. (/general/channels/customers)
- Time slots: per channel hour/minute list; drive the calendar Day view rows, RSS auto-post draft times, and the `find-slot` API endpoint; not a restriction. (/general/channels/time-slots)

### 3.4 Composer
- One modal: channel picker (top), editor plus per-channel Settings panel (left), live per-platform preview (right), footer with tags, repeat, date/time and publish buttons. (/general/composer/overview)
- Global tab writes once for all selected channels; a channel tab can be detached ("Edit content") for per-channel content; going back to global discards the customised version after confirmation. (/general/composer/global-vs-per-channel)
- `@` mentions only work on a detached channel; Postiz queries the platform for matching accounts. (/general/composer/writing, /general/composer/global-vs-per-channel)
- When editing an existing post, there is no Global tab; each channel has its own content and date; channel list is fixed. (/general/composer/global-vs-per-channel)
- Editors per platform: Plain, Standard (bold, underline, emoji), Markdown (Discord, Medium, Dev.to, Hashnode, Whop), HTML (X, WordPress, Listmonk). Telegram takes markdown without headings. (/general/composer/writing)
- Media-aware character counter per channel; emoji picker; signature button; 100 steps of undo. (/general/composer/writing)
- Link validation rejects `ftp:`, `file:`, `mailto:` schemes and bare email addresses. (/general/composer/writing)
- Threads/comments: extra parts per post ("Add post" / "Add comment" / "Add comment or post"), each with own editor and media, reorderable; per-part Delay of 1m, 2m, 5m, 10m, 15m, 30m, 1h, 2h. (/general/composer/threads-and-comments)
- Media: drag and drop, paste, Insert Media (library), Import (third-party service), AI Image, AI Video; reorder thumbnails; per-media alt text and video thumbnail (frame/timestamp). (/general/composer/media)
- Design editor ("Design Media") built on Polotno: templates, text, own assets. Included on paid cloud plans; self-host needs a Polotno key. (/general/composer/media, /self-host/configuration/polotno)
- Finish buttons: Save as Draft, Add to calendar, Post Now (revealed on hovering the schedule button); Update and Delete Post when editing. (/general/composer/scheduling)
- Multi-channel save: each channel keeps its own date; an already-published channel stays published unless "Republish the post" is chosen; a channel whose time passed is only saved, not sent, except with Post Now. (/general/composer/scheduling)
- Repeat Post Every: Day, Two Days, Three Days, Four Days, Five Days, Six Days, Week, Two Weeks, Month. Editing a recurring post affects all future occurrences. (/general/composer/scheduling)
- Tags with colours, editable and deletable later. (/general/composer/scheduling)
- Short links: preference Ask every time / Always shortlink / Never shortlink; shortened links yield a click table in post statistics; channels configured to strip links are excluded. (/general/composer/links-and-validation)
- Link stripping: URLs removed from post text at publish time when enabled for a channel (most commonly X); on self-host it is switched on per platform by the operator. (/general/composer/links-and-validation)
- Validation runs client-side against every selected channel and again on the server; nothing is saved if any channel fails. (/general/composer/links-and-validation)
- Sets offered when starting a new post ("Continue without set"); auto-add signature pre-inserted. (/general/composer/overview, /general/settings/reusables)

### 3.5 Calendar and posts
- Views: Day (rows from time slots), Week (7 columns, 24 hourly rows), Month (6x7 grid), List (grouped by date, filters All / Scheduled / Draft / Published, 100 posts per page). View is remembered and in the URL. (/general/calendar/overview)
- Card signals: colour from first tag, `Draft:` prefix, red ring on failure with error tooltip, struck-through past slots, "+ Show more (N)" over three posts. (/general/calendar/overview)
- Drag and drop rescheduling; dragging a published post asks "Just update the post details" vs "Reschedule the post" (republishes). Moving a recurring post affects all future occurrences. (/general/calendar/moving-posts)
- Card actions: Duplicate, Preview, Statistics, Delete. Deleting a multi-channel post offers "Delete from all channels" or "Only from <channel>". (/general/posts/actions-and-stats)
- Statistics modal: per-post metrics over 7, 30 or 90 days plus short-link click table. (/general/posts/actions-and-stats)
- "Connect" step in Statistics for a post whose platform ID was never received (paste URL or pick from recent platform posts). (/general/posts/actions-and-stats)
- Channel sidebar with collapsible customer groups, Add Channel, AI post generator. (/general/calendar/overview)

### 3.6 Approval / preview links (/general/approvals)
- Public preview page per post: rendered post with media and thread parts, scheduled date, comment box; no account required.
- Comments come back against the post.
- No "approved" state exists; the user moves the post from draft to scheduled.

### 3.7 Analytics (/general/analytics)
- Account-level analytics for 11 platforms: X, LinkedIn Page, Instagram (Facebook Business), Instagram (Standalone), Facebook Page, Threads, YouTube, Google My Business, TikTok, TikTok Business, Pinterest. Ranges 7/30/90 days (7/30 only for Instagram x2, Threads, TikTok x2).
- Per-post statistics for 20 platforms: X, LinkedIn Page, Reddit, Instagram x2, Facebook Page, Threads, YouTube, TikTok, TikTok Business, Pinterest, Mastodon, Bluesky, Lemmy, Farcaster, VK, Dev.to, Hashnode, ListMonk, Tumblr.
- Page layout: up to five headline numbers, day-by-day chart with average and peak, split panels, "More metrics", "Top posts" (up to 10, sortable).
- Previous-period comparison on Facebook Page, Threads, YouTube, LinkedIn Page.
- Also available via Public API.

### 3.8 Media library (/general/media-library)
- Holds uploads, AI-generated images/video, clips, third-party imports. Upload, search by file name, preview, delete; paginated.
- Also the picker for channel bot picture, OAuth app icon, AI agent attachments.

### 3.9 Automations
- Plugs (/general/automations/plugs): "Auto Repost Posts" (repost when a like threshold is reached; posts up to a week old) and "Auto plug post" (add a follow-up to the thread at a like threshold). Availability: X (both), LinkedIn Page (both), Bluesky (both), Threads (auto plug only). Per-post plugs in the composer (comments from a different account, nominating accounts to engage) with delay from 5 minutes to 24 hours.
- RSS auto-posting (/general/automations/auto-post-rss): Settings > Auto Post; feed URL validated live; option to sync the current last item; "autogenerate content" (AI) or own template; "Generate picture"; channel scope; Active toggle. Always creates drafts on the next available time slot; never publishes on its own.
- Webhooks (/general/automations/webhooks): HTTP POST fired when a post publishes; name, URL, scope (all integrations or specific channels), Send Test. Payload shape is not documented ("Send Test first and capture the body: that is the contract").
- Third-party integrations (/general/automations/third-party): external media-producing services connected with the user's own API key (HeyGen named as the main one); output pulled in through the composer's Import button.

### 3.10 AI features
- AI Image in composer (prompt + style). (/general/composer/ai-and-imports)
- AI Video generators: Veo3 (prompt-driven, optionally seeded with media) and Image and text slides (images + narration); orientation vertical/horizontal. (/general/composer/ai-and-imports)
- Whole-post generation from the calendar sidebar: subject in; researches, writes, optionally generates pictures, finds a time; output formats short post, long post, thread of short posts, thread of long posts; tone personal or company; results land as drafts. (/general/composer/ai-and-imports)
- AI agent (/general/agents): chat at `/agents`; can schedule posts to one or several channels, generate images and video, clip YouTube videos, open the composer prefilled; accepts media attachments; conversations are kept. Cannot read or reply to comments, connect a channel, or change billing/settings.
- Video clipping (/general/clipping): long YouTube video to vertical 1080x1920 captioned clips; started only via the Agent chat, MCP, Public API or CLI (no clipping screen); options: channels (max 20), number of clips (1-10, default 5), fit blur (default) or crop (no face tracking); steps Analysing, Transcribing, Picking, Rendering, Completed; outputs MP4 + thumbnail + title + post text per clip and one draft per clip per channel.

### 3.11 Settings (/general/settings/overview)
- Tabs: Global Settings, Teams, Webhooks, Auto Post, Sets, Signatures, Developers, Approved Apps.
- Global: Date metrics (AM/PM vs 24h, browser-stored), email notification toggles (success, failure, streak reminder), short link preference.
- Approved Apps: list of third-party apps authorised via Postiz OAuth, with Revoke.
- Team (/general/settings/team): roles User, Admin, Super Admin (only Super Admin covers billing); can only manage members below own level; invite by email or by copyable link (time limited); removing keeps the member's posts/channels with the organisation.
- Sets and signatures (/general/settings/reusables): sets store channel selection and settings, not text; signature with "Auto add signature?".
- Developers (/general/settings/developers): API key (rotatable, does not expire), MCP client configuration generator, CLI/skills setup, OAuth Apps (name, redirect URL required; description, icon optional; client ID and secret; rotate secret).

### 3.12 Sign-in and accounts
- Activation by emailed link (short-lived JWT) when an email provider is configured; otherwise accounts are auto-activated. (/general/troubleshooting/activation-and-login, /self-host/configuration/emails)
- Sign-in providers on self-host: GitHub / Google login (disabled when generic OIDC is enabled); generic OIDC provider (Authentik example). (/self-host/configuration/oauth, /self-host/configuration/reference)

---

## 4. Channels / providers

"Postiz supports 34 platforms" (/general/platforms/overview). The table on that page lists 35 rows (see section 8, inconsistencies).

### 4.1 Master table (/general/platforms/overview)
| Platform | API `__type` | How it connects | Self-host needs developer app | Characters |
| - | - | - | - | - |
| X | `x` | OAuth | Yes | 280 / 4,000 verified / 100,000 article |
| LinkedIn | `linkedin` | OAuth | Yes | 3,000 |
| LinkedIn Page | `linkedin-page` | OAuth | Yes | 3,000 |
| Reddit | `reddit` | OAuth | Yes | 10,000 |
| Instagram (Facebook Business) | `instagram` | OAuth | Yes | 2,200 |
| Instagram (Standalone) | `instagram-standalone` | OAuth | Yes | 2,200 |
| Facebook Page | `facebook` | OAuth | Yes | 63,206 |
| Threads | `threads` | OAuth | Yes | 500 |
| YouTube | `youtube` | OAuth | Yes | 5,000 |
| Google My Business | `gmb` | OAuth | Yes | 1,500 |
| TikTok | `tiktok` | OAuth | Yes | 2,000 |
| TikTok Business | `tiktok-business` | OAuth | Yes | 2,000 |
| Pinterest | `pinterest` | OAuth | Yes | 500 |
| Dribbble | `dribbble` | OAuth | Yes | 40,000 |
| Discord | `discord` | OAuth | Yes | 1,980 |
| Slack | `slack` | OAuth | Yes | 400,000 |
| Kick | `kick` | OAuth | Yes | 500 |
| Twitch | `twitch` | OAuth | Yes | 500 |
| Mastodon | `mastodon` | OAuth | Yes | 500 |
| Bluesky | `bluesky` | Credentials in Postiz | No | 300 |
| Lemmy | `lemmy` | Credentials in Postiz | No | 10,000 |
| Farcaster | `wrapcast` | In-app dialog | Yes | 800 |
| Telegram | `telegram` | In-app dialog | Yes | 4,096 |
| Nostr | `nostr` | Credentials in Postiz | No | 100,000 |
| VK | `vk` | OAuth | Yes | 2,048 |
| Medium | `medium` | Credentials in Postiz | No | 100,000 |
| Dev.to | `devto` | Credentials in Postiz | No | 100,000 |
| Hashnode | `hashnode` | Credentials in Postiz | No | 10,000 |
| WordPress | `wordpress` | Credentials in Postiz | No | 100,000 |
| ListMonk | `listmonk` | Credentials in Postiz | No | 300,000 |
| Moltbook | `moltbook` | In-app dialog | No | 300 |
| Whop | `whop` | OAuth | Yes | 50,000 |
| Skool | `skool` | Browser extension | No | 50,000 |
| MeWe | `mewe` | OAuth | Yes | 63,206 |
| Tumblr | `tumblr` | OAuth | Yes | 32,768 |

- "Platforms with no connect button": Twitch, Kick, VK, Nostr, Lemmy, Medium, Dev.to, Hashnode, WordPress, Listmonk and Moltbook are "fully supported for scheduling and publishing through the Public API but have no in-app connect flow yet". (/general/platforms/overview)
- OAuth redirect URI shape on self-host: `{FRONTEND_URL}/integrations/social/{provider}`. (/self-host/providers/overview)
- Shared credentials: Instagram (Facebook Business) uses the Facebook app keys; LinkedIn Page uses the LinkedIn keys; Google My Business falls back to the YouTube Google credentials. (/self-host/providers/overview)
- Unconfigured platforms still appear in Add Channel on self-host and fail on connect. (/self-host/providers/overview) Exception stated for Threads: it does not appear at all without its env vars. (/self-host/providers/threads)

### 4.2 Media, thread and editor rules (/general/platforms/overview)
- X: up to 4 images or 1 video; article mode images only; draft article cannot have thread replies.
- LinkedIn / LinkedIn Page: one attachment if video; carousel needs at least 2 images, no video; comments text-only.
- Bluesky: up to 4 images or 1 video.
- Instagram x2: at least one attachment; story is a single picture; trial reel exactly one video.
- Facebook Page: text-only, photos or a video; story needs at least one attachment and each attachment is its own story.
- YouTube: exactly one attachment, a video.
- TikTok: at least one attachment; one video or several pictures, never mixed.
- Pinterest: at least one media, max 5 images; video pin needs video plus cover image.
- Dribbble: exactly one image, exactly 400x300 or 800x600 px.
- Google My Business: text-only or exactly one image; no video.
- Farcaster: images only.
- Reddit: media-type post needs exactly one attachment; video posts need a thumbnail.
- Tumblr: up to 30 images, up to 1 video.
- Threads/comments: most platforms support both; comments cannot carry media on Instagram, Kick, Twitch; comments text-only on LinkedIn/LinkedIn Page; no extra parts on YouTube, TikTok, Pinterest, MeWe, Tumblr.

### 4.3 Per-channel notes

| Channel | Notable requirements and behaviour | Sources |
| - | - | - |
| X (Twitter) | Self-host: app must be `Native App` with Read and Write, OAuth 1.0a (needed for media upload via v1 API); `Web App, Automated App or Bot` fails with error code 32. Env: `X_API_KEY`, `X_API_SECRET`; optional `X_URL`, `DISABLE_X_ANALYTICS`, `STRIP_LINKS_FROM_X_POSTS`. Settings: `who_can_reply_post` (everyone, following, mentionedUsers, subscribers, verified; required for posts), `community` URL, `made_with_ai`, `paid_partnership`, `post_type` post/article with `article_title`, `article_status` (draft/published), `article_cover`. Account analytics and per-post stats. Plugs: auto repost and auto plug. | /self-host/providers/x-twitter, /public-api/providers/x, /general/automations/plugs |
| LinkedIn (profile) | Products required: Share on LinkedIn, Advertising API (needed to refresh tokens), Sign In with LinkedIn using OpenID Connect. Scopes: openid, profile, w_member_social, r_basicprofile, rw_organization_admin, w_organization_social, r_organization_social; missing scope yields `NotEnoughScopes`. Settings: `post_as_images_carousel`, `carousel_name`. Company page mention via `mention` tool (exact vanity name; people cannot be tagged). No analytics for personal profiles. | /self-host/providers/linkedin, /public-api/providers/linkedin, /general/analytics |
| LinkedIn Page | Same app, keys and scopes as LinkedIn; app verification required. Carousel is built by combining images into a PDF document share. Analytics and per-post stats; plugs (both). | /self-host/providers/linkedin-page, /general/platforms/overview |
| Facebook Page | Meta app (type Other > Business), Login for Business; advanced permissions pages_show_list, business_management, pages_manage_posts, pages_manage_engagement, pages_read_engagement, read_insights (not required for personal-use installs); app must be in Live mode or posts/media are visible only to app roles. Env: `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`. Settings: `url`, `post_type` post/story, `text_format_preset_id` (text-only, Pages only, 130 chars max), `title` (video), `made_with_ai` (text/link/photo only, best effort). | /self-host/providers/facebook, /public-api/providers/facebook |
| Instagram (Facebook Business) | Same Meta app as Facebook. Scopes: instagram_basic, pages_show_list, pages_read_engagement, business_management, instagram_content_publish, instagram_manage_comments, instagram_manage_insights. Supports feed posts (image, carousel, video/Reels), stories, Reel audio, replying to comments via explicit action. Not supported: story link stickers, automatic comment auto-reply. Settings: `post_type` post/story (required), `is_trial_reel`, `graduation_strategy` MANUAL/SS_PERFORMANCE, `collaborators`, `made_with_ai`, `audio` (single-video Reel only; `audioSearch` tool). Alt text on images only, up to 1000 chars. | /self-host/providers/instagram, /public-api/providers/instagram |
| Instagram (Standalone) | Requires a professional Instagram account; Instagram Business Login; env `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`. Same settings as Instagram except no `audio` / `audioSearch`. Accounts may need to be added as "Instagram Tester" app roles. | /self-host/providers/instagram, /public-api/providers/instagram-standalone |
| Threads | Meta app with "Access the Threads API", permissions threads_basic and threads_content_publish; env `THREADS_APP_ID`, `THREADS_APP_SECRET` (provider hidden if unset); accounts added as Threads Tester and invite accepted. Described as "a complex integration". Setting: `made_with_ai`. Uninstall/Delete callback URLs not supported by Postiz. Plug: auto plug only. | /self-host/providers/threads, /public-api/providers/threads |
| Bluesky | No env vars; user supplies service URL (default `https://bsky.social`), handle, app password. No provider settings. Plugs (both). | /self-host/providers/bluesky, /general/channels/connect, /public-api/providers/bluesky |
| Mastodon | Client registered by calling the instance API (`/api/v1/apps`) with scopes `write:statuses write:media profile`; env `MASTODON_URL`, `MASTODON_CLIENT_ID`, `MASTODON_CLIENT_SECRET` (one instance per Postiz install (inferred from single `MASTODON_URL`)). Not available via the API OAuth-connect endpoint per /public-api/integrations/connect, but listed as supported by connect-link. Per-post stats read from the public post. | /self-host/providers/mastodon, /public-api/integrations/connect, /public-api/integrations/connect-link |
| Google My Business | Requires a verified Google Business Profile and Google approval of the Google My Business API (days to a week). Enable Google My Business API, My Business Account Management API, My Business Business Information API. Env `GOOGLE_GMB_CLIENT_ID`, `GOOGLE_GMB_CLIENT_SECRET` (falls back to YouTube credentials). Settings: `topicType` STANDARD/EVENT/OFFER, `callToActionType` (NONE, BOOK, ORDER, SHOP, LEARN_MORE, SIGN_UP, GET_OFFER, CALL), `callToActionUrl`, event and offer fields. | /self-host/providers/google-my-business, /public-api/providers/gmb |
| MeWe | MeWe Developer Program is in beta with limited spots (application reviewed). Standalone App; env `MEWE_APP_ID`, `MEWE_API_KEY` (+ `MEWE_HOST` in the reference). HTTPS required for redirect. Settings: `postType` timeline/group, `group` ID. Text plus photos; no video. | /self-host/providers/mewe, /public-api/providers/mewe |
| Farcaster (Warpcast) | Uses Neynar as API provider; env `NEYNAR_CLIENT_ID`, `NEYNAR_SECRET_KEY` (+ `NEYNAR_LOGIN_URL` in the reference). Images only, 800 chars. Setting: `subreddit[]` = Farcaster channels. | /self-host/providers/farcaster, /public-api/providers/warpcast |
| YouTube | Google Cloud OAuth client (Web application); enable YouTube Data API v3, YouTube Analytics API, YouTube Reporting API; add test user; Brand accounts need External app plus trusted-app setting in Google Workspace admin and at least 5 hours propagation. Env `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`. Settings: `title` (2-100 chars, required), `type` public/unlisted/private (required), `selfDeclaredMadeForKids`, `thumbnail`, `tags` (combined 500 chars), `made_with_ai`. | /self-host/providers/youtube, /public-api/providers/youtube, /general/platforms/overview |
| TikTok | Needs TikTok developer account, public HTTPS site with verified ownership, HTTPS redirect URI; Login Kit + Content Posting API with Direct Post; scopes user.info.basic, video.create, video.publish, video.upload, user.info.profile. Media fetched by TikTok via pull_from_url, so media must be publicly reachable over HTTPS on a verified domain. Before app audit: posts forced to SELF_ONLY, max 5 users per 24h, accounts must be private. Env `TIKTOK_CLIENT_ID`, `TIKTOK_CLIENT_SECRET`. Settings: `title` (max 90), `privacy_level`, `duet`, `stitch`, `comment`, `autoAddMusic`, `brand_content_toggle`, `brand_organic_toggle`, `video_made_with_ai`, `content_posting_method` DIRECT_POST/UPLOAD. UPLOAD sends to the TikTok app inbox (publish manually within 24h) and is reported as successfully published. | /self-host/providers/tiktok, /public-api/providers/tiktok |
| TikTok Business | Listed as a platform (`tiktok-business`) with account analytics, per-post stats and `thumbnailTimestamp` support. No setup page and no provider-settings page. | /general/platforms/overview, /general/analytics, /public-api/posts/create |
| Reddit | Reddit "web app"; env `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`. Settings: `subreddit[]` each with `subreddit`, `title`, `type` (self, link, image, video; platforms page also lists video GIF), `url`, `is_flair_required`, `flair`. Channels connected before July 2024 must be reconnected to read post statistics. | /self-host/providers/reddit, /public-api/providers/reddit, /general/analytics |
| Pinterest | Requires a Pinterest Company Account and app approval. Env `PINTEREST_CLIENT_ID`, `PINTEREST_CLIENT_SECRET`. Settings: `board` (required), `title` (max 100), `link`, `dominant_color`. | /self-host/providers/pinterest, /public-api/providers/pinterest |
| Discord | Requires Manage Server permission; app icon required; bot token required. Env `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN_ID`. Setting: `channel` (required). Markdown. | /self-host/providers/discord, /public-api/providers/discord |
| Slack | Slack app with bot scopes chat:write, channels:read, users:read, channels:join, chat:write.customize; square icon 512-2000 px required; lists public channels only. Env `SLACK_ID`, `SLACK_SECRET`. Setting: `channel` (required). | /self-host/providers/slack, /public-api/providers/slack |
| Telegram | Bot created via BotFather; bot added to group/channel (admin recommended); long-polling `getUpdates`, so one Postiz deployment per bot token (otherwise 409 Conflict). Env `TELEGRAM_BOT_NAME`, `TELEGRAM_TOKEN`. No provider settings. | /self-host/providers/telegram, /public-api/providers/telegram |
| Dribbble | App registered at Dribbble. Settings: `title` (required), `team`. One image, exactly 400x300 or 800x600 px, GIF/JPG/PNG up to 8 MB, no video. | /self-host/providers/dribbble, /public-api/providers/dribbble |
| Skool | Cookie-based via the Postiz Chrome extension; needs `EXTENSION_ID`; cookies refreshed every 24h; ToS warning shown. Settings: `group`, `label`, `title` (all required). Supports comments and image attachments. | /self-host/providers/skool, /self-host/configuration/chrome-extension, /public-api/providers/skool |
| Whop | Requires a Whop account with a company and a forum experience. Env `WHOP_CLIENT_ID`. Settings: `company`, `experience` (required), `title`. Markdown, file attachments, comments. | /self-host/providers/whop, /public-api/providers/whop |
| Tumblr | OAuth 2.0, scopes write and offline_access; one channel per blog. Env `TUMBLR_CLIENT_ID`, `TUMBLR_CLIENT_SECRET`. Settings (all optional): `title`, `link`, `sourceUrl`, `tags` (comma-separated string). | /self-host/providers/tumblr, /public-api/providers/tumblr |
| Lemmy | User supplies instance URL (default `https://lemmy.world`), username, password. Settings: `subreddit[]` (communities) with `subreddit`, `id`, `title`, optional `url`. | /general/channels/connect, /public-api/providers/lemmy |
| Nostr | User supplies a private key. No provider settings; relays determined by the integration. | /general/channels/connect, /public-api/providers/nostr |
| VK | Env `VK_ID`; "API only". No provider settings. | /self-host/configuration/reference, /public-api/providers/vk |
| Medium | User API key. Settings: `title`, `subtitle` (required), `canonical`, `publication`, `tags` (max 4). Markdown. | /public-api/providers/medium |
| Dev.to | User API key. Settings: `title` (required), `main_image`, `canonical`, `organization`, `tags` (max 4). | /public-api/providers/devto |
| Hashnode | User API key. Settings: `title` (min 6 chars), `publication`, `tags` (at least 1) required; `subtitle`, `main_image`, `canonical`. | /public-api/providers/hashnode |
| WordPress | Site domain, username, application password. Settings: `title`, `type` required; `main_image`, `categories` and `tags` (numeric IDs), `status` publish/draft/pending/private. | /public-api/providers/wordpress |
| Listmonk | URL, username, password. Settings: `subject`, `preview`, `list` required; `template`. HTML content. Stats need `campaigns:get` or `campaigns:get_all`. | /public-api/providers/listmonk, /general/analytics |
| Kick | Env `KICK_CLIENT_ID`, `KICK_SECRET`; "API only". No provider settings; chat messages. | /self-host/configuration/reference, /public-api/providers/kick |
| Twitch | Env `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`; "API only". Settings: `messageType` message/announcement, `announcementColor`. Posts to Twitch chat. | /self-host/configuration/reference, /public-api/providers/twitch |
| Moltbook | In-app dialog, no credentials. Setting: `submolt` (required). | /self-host/providers/overview, /public-api/providers/moltbook |

---

## 5. Deployment and operations

### 5.1 Architecture (/self-host/architecture)
- Three main services: Frontend, Backend, Orchestrator; typically all in a single Docker container, talking over HTTP.
- Four external services: SQL database (Postgres typical), Redis, Temporal, Storage (local filesystem by default; formerly Cloudflare R2).
- Orchestrator runs Temporal workflows/activities and replaces the old cron and worker services: posting scheduled content, refreshing tokens, digest and notification emails, checking for missing posts and auto-posting, tracking posting streaks.
- Temporal: per-platform task queues for concurrency control, workflow UI, durable state.
- Redis: "session state management and caching" (architecture page); "queues, rate limiting, and short-lived caches" (config reference).

### 5.2 Supported install methods
| Method | Notes | Source |
| - | - | - |
| Docker Compose (recommended for running) | `git clone https://github.com/gitroomhq/postiz-docker-compose`, `docker compose up`; brings up app + Postgres + Redis + Temporal; frontend at `http://localhost:4007`, Temporal UI at `http://localhost:8080`; tested on Ubuntu 24.04, 2 GB RAM, 2 vCPU | /self-host/installation/docker-compose |
| Development environment (recommended for working on Postiz) | From source with hot reload; Node 18+, Postgres, Redis, Temporal; `pnpm install`, `pnpm run prisma-db-push`, `pnpm run dev`; tested on macOS and Linux (Fedora 40); Windows/WSL not supported | /self-host/installation/development |
| Docker standalone | Image `ghcr.io/gitroomhq/postiz-app:latest`, port 5000, volumes for `/uploads` and `/config`; bring your own Postgres, Redis (and Temporal) | /self-host/installation/docker, /self-host/installation/overview |
| Kubernetes / Helm | OCI Helm chart at https://github.com/gitroomhq/postiz-helmchart, "in very active development"; described as community Helm chart on the overview | /self-host/installation/kubernetes-helm, /self-host/installation/overview |
| Dev Container | `npm install -g @devcontainers/cli`, `devcontainer up` | /self-host/installation/devcontainer |
| Coolify or other one-click platforms | Not documented | (absent from site) |
| Vercel | Frontend can be deployed; backend cannot (NestJS server embedding a Temporal worker needs a long-running Node host) | /self-host/troubleshooting |

### 5.3 Requirements (/self-host/installation/system-requirements)
- Hardware floor: 2 vCPU, 2 GB RAM (all-in-one, light use), 20 GB disk. Recommended: 4 vCPU, 8 GB RAM, 50 GB plus persistent uploads volume. Plan 4 GB or more beyond single-user use.
- Building from source can OOM on 2 GB; `NODE_OPTIONS="--max-old-space-size=4096"`.
- Required services: PostgreSQL 14+, Redis 6+, Temporal (required since v2.12.0), object storage optional (local or Cloudflare R2).
- Default ports: container 5000 (compose maps host 4007:5000); backend 3000 from source (override `PORT`); frontend 4200 from source; Temporal gRPC 7233; Temporal UI 8080.
- Outbound: HTTPS to every connected provider (examples listed: api.twitter.com, upload.twitter.com, graph.facebook.com, graph.instagram.com, graph.threads.net, linkedin.com, api.linkedin.com, openapi.tiktok.com, open.tiktokapis.com, googleapis.com); `HTTPS_PROXY` / `HTTP_PROXY` supported.
- Inbound: `NEXT_PUBLIC_BACKEND_URL` must be reachable from users' browsers.

### 5.4 Post-install and operations
- First account to sign up becomes organisation owner; auto-activated without an email provider. (/self-host/installation/overview)
- HTTPS expected in production (secure cookies); reverse proxy guides for Caddy, Nginx (with Certbot), Traefik. (/self-host/installation/overview, /self-host/reverse-proxies/*)
- Split frontend/backend routing: `/api/*`, `/public/*`, `/auth/*`, `/integrations/*`, `/mcp/*`, `/sse/*`, `/message/*`, `/webhooks/*` go to the backend; MCP paths need streaming HTTP. (/self-host/reverse-proxies/websockets-and-dev)
- `/webhooks/*` is described as inbound webhook callbacks from providers (Stripe, social platforms). (/self-host/reverse-proxies/websockets-and-dev)
- Frontend and backend should share one parent domain (otherwise "Invalid state" on connect). (/self-host/troubleshooting)
- Configuration is entirely environment variables; any change requires restart; with compose run `docker compose down` then `up`. (/self-host/configuration/reference, /self-host/installation/docker-compose)
- `.env` precedence and options for compose. (/self-host/configuration/docker)
- Dev over HTTP: OAuth redirects for Slack, TikTok, Threads, VK, Instagram standalone are wrapped through `https://redirectmeto.com/` when `FRONTEND_URL` is plain HTTP. (/self-host/reverse-proxies/websockets-and-dev)
- Scaling: more than one backend replica with local storage needs a shared volume or R2; `EXCLUDE_QUEUE` and `WORKER_CONCURRENCY_DIVIDER` for multiple workers. (/self-host/configuration/uploads, /self-host/configuration/reference)

### 5.5 Upgrade notes
- v2.12.0 introduced Temporal; migration from v2.11.2: clone the new compose repo, re-enter secrets, start/stop the stack, copy the old Postgres volume into the new one, start again. (/self-host/installation/migration)
- Token encryption: do not change the key, do not remove the provider, do not downgrade to a version from before token encryption. (/self-host/configuration/token-encryption)

### 5.6 Optional self-host subsystems
- Storage: `local` (default) or `cloudflare` (R2 bucket, API token with Object Read & Write, custom domain, CORS policy). (/self-host/configuration/uploads, /self-host/configuration/r2)
- Email: Resend or NodeMailer (SMTP). (/self-host/configuration/emails)
- OIDC sign-in. (/self-host/configuration/oauth)
- Token encryption: AES-256-GCM for channel access/refresh tokens; `local` key or `aws-kms`; stored format `enc:v1:<key id>:<data>`; existing tokens encrypted by running `encryptTokensWorkflow` (task queue `main`) from the Temporal UI/CLI; two-step rollout with `ENCRYPTION_READ_ONLY`. Without `ENCRYPTION_PROVIDER` tokens are stored as plain text. URL/username/password channel details live in a separate field encrypted with `JWT_SECRET`. (/self-host/configuration/token-encryption)
- Design editor: Polotno key; Polotno is a commercial SDK requiring its own licence. (/self-host/configuration/polotno)
- Video clipping: requires R2 storage, two postiz-uploader endpoints on RunPod Serverless (CPU ingest, GPU clip), Oxylabs account configured on the worker, Deepgram, OpenAI, Temporal; six variables must all be set or clipping stays off silently. (/self-host/configuration/clipping)
- Browser extension: Chrome Web Store ID `cidhffagahknaeodkplfbcpfeielnkjl`; hosts other than `localhost` or `*.postiz.com` require building a custom extension with the domain in `externally_connectable`. (/self-host/configuration/chrome-extension)
- CLI auth server: optional self-hosted OAuth2 device-flow server from https://github.com/gitroomhq/postiz-agent (`server/`), Node 18+, Postgres, default port 3111. (/self-host/cli-auth-server)

---

## 6. Configuration surface (environment variable names and purpose)

Primary source: /self-host/configuration/reference. Canonical list per the docs: `.env.example` in the repo.

### Required core
- `DATABASE_URL`: PostgreSQL connection string (Prisma).
- `REDIS_URL`: Redis connection string.
- `JWT_SECRET`: signs session JWTs; rotation invalidates all sessions.
- `FRONTEND_URL`: browser URL of the frontend; OAuth redirect base, email links, CORS allowlist.
- `NEXT_PUBLIC_BACKEND_URL`: browser URL of the backend.
- `BACKEND_INTERNAL_URL`: URL the frontend SSR server uses to reach the backend.

### Application behaviour
- `DISABLE_REGISTRATION`: allow a single signup then disable sign-up (also disables OIDC/OAuth sign-in).
- `API_LIMIT`: per-hour limit on the public create-post endpoint.
- `RUN_CRON`: backend runs the scheduled-task workers.
- `RESTRICT_UPLOAD_DOMAINS`: allowlist of domains for upload-from-url.
- `DISALLOW_PLUS`: hides upgrade UI pointing to paid plans.
- `IS_GENERAL`: branding/product-line switch (page titles, sign-in providers, landing route, labels); not the cloud switch.
- `DISABLE_IMAGE_COMPRESSION`: skip client-side image compression.
- `DISABLE_SSRF_PROTECTION`: disable the private-IP fetch guard globally.
- `NOT_SECURED`: send login cookies without Secure/HttpOnly/SameSite flags for plain-HTTP use (any non-empty value enables it).
- `MAIN_URL`: primary URL for some emails and SEO metadata; also added to CORS allowlist.
- `EXTENSION_ID`: Chrome extension ID for cookie-based integrations.
- `MOBILE_APP_SCHEME`: URL scheme for deep-linking into the mobile app.

### Storage
- `STORAGE_PROVIDER`, `UPLOAD_DIRECTORY`, `NEXT_PUBLIC_UPLOAD_STATIC_DIRECTORY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ACCESS_KEY`, `CLOUDFLARE_SECRET_ACCESS_KEY`, `CLOUDFLARE_BUCKETNAME`, `CLOUDFLARE_BUCKET_URL`, `CLOUDFLARE_REGION`.

### Email
- `EMAIL_PROVIDER`, `RESEND_API_KEY` (also gates whether activation is required), `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_SECURE`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`.

### Token encryption
- `ENCRYPTION_PROVIDER`, `ENCRYPTION_KEY`, `ENCRYPTION_KMS_REGION`, `ENCRYPTION_KMS_DATA_KEY`, `ENCRYPTION_KMS_ACCESS_KEY`, `ENCRYPTION_KMS_SECRET_ACCESS_KEY`, `ENCRYPTION_READ_ONLY`.

### Sign-in (OIDC and GitHub)
- `POSTIZ_GENERIC_OAUTH`, `POSTIZ_OAUTH_URL`, `POSTIZ_OAUTH_AUTH_URL`, `POSTIZ_OAUTH_TOKEN_URL`, `POSTIZ_OAUTH_USERINFO_URL`, `POSTIZ_OAUTH_CLIENT_ID`, `POSTIZ_OAUTH_CLIENT_SECRET`, `POSTIZ_OAUTH_SCOPE`, `NEXT_PUBLIC_POSTIZ_OAUTH_DISPLAY_NAME`, `NEXT_PUBLIC_POSTIZ_OAUTH_LOGO_URL`.
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`: GitHub sign-in.

### Temporal
- `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, `EXCLUDE_QUEUE` (task queues this worker skips), `WORKER_CONCURRENCY_DIVIDER`, `TEMPORAL_API_KEY` (Temporal Cloud), `TEMPORAL_TLS`, `ORCHESTRATOR_PORT`.

### Public API and MCP
- `MCP_URL` (URL advertised to clients), `AGENT_API_KEY` (shared secret for the agent runtime), `AGENT_MEDIA_SSO_KEY` (signing key for agent-media SSO tokens), `BACKEND_URL` (legacy alias).

### AI / generation
- `OPENAI_API_KEY` (copilot, AI images, clip picking), `OPENAI_APP_CHALLANGE` (OpenAI custom GPT verification), `ELEVENSLABS_API_KEY` (voice), `FAL_KEY` (image/video models), `TAVILY_API_KEY` (research tool), `KIEAI_API_KEY`, `TRANSLOADIT_AUTH`, `TRANSLOADIT_SECRET`, `TRANSLOADIT_TEMPLATE` (video pipeline), `RUNPOD_API_KEY`, `RUNPOD_INGEST_ENDPOINT_ID`, `RUNPOD_CLIPPER_ENDPOINT_ID`, `DEEPGRAM_API_KEY` (clipping).
- Worker-side (postiz-uploader, not Postiz): `OXYLABS_USERNAME`, `OXYLABS_PASSWORD`, `OXYLABS_STORAGE_URL`, `OXYLABS_MAX_HEIGHT`. (/self-host/configuration/clipping)

### Short-link providers (pick one set)
- Dub.co: `DUB_TOKEN`, `DUB_API_ENDPOINT`, `DUB_SHORT_LINK_DOMAIN`.
- Short.io: `SHORT_IO_SECRET_KEY`.
- Kutt.it: `KUTT_API_KEY`, `KUTT_API_ENDPOINT`, `KUTT_SHORT_LINK_DOMAIN`.
- LinkDrip: `LINK_DRIP_API_KEY`, `LINK_DRIP_API_ENDPOINT`, `LINK_DRIP_SHORT_LINK_DOMAIN`.

### Payments
- `STRIPE_PUBLISHABLE_KEY` (its presence enables billing, plans and limits), `STRIPE_SECRET_KEY`, `STRIPE_SIGNING_KEY` (webhook signing), `STRIPE_DISCOUNT_ID` (cancellation retention discount).
- Removed, no longer read: `STRIPE_SIGNING_KEY_CONNECT`, `FEE_AMOUNT`, `NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_AMOUNT`, `SLACK_SIGNING_SECRET`, `NX_ADD_PLUGINS`.

### Analytics and tracking (frontend, optional)
- `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_GTM_ID`, `NEXT_PUBLIC_FACEBOOK_PIXEL`, `FACEBOOK_PIXEL_ACCESS_TOKEN`, `NEXT_PUBLIC_POSTHOG_HOST`, `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_TRACKING_TRIAL`, `DATAFAST_API_KEY`, `DATAFAST_WEBSITE_ID`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_SPOTLIGHT`.

### Misc frontend
- `NEXT_PUBLIC_DISCORD_SUPPORT`, `CHATBASE_TOKEN` (in-app AI support chat, cloud in practice), `NEXT_PUBLIC_POLOTNO`, `NEXT_PUBLIC_VERSION`, `NEXT_PUBLIC_APP_VERSION`, `NEXT_PUBLIC_OVERRIDE_BACKEND_URL`.

### Social provider keys
- X: `X_API_KEY`, `X_API_SECRET`, `X_URL`, `DISABLE_X_ANALYTICS`, `STRIP_LINKS_FROM_X_POSTS`
- LinkedIn / LinkedIn Page: `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`
- Facebook / Instagram (FB): `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`
- Instagram Standalone: `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`
- Threads: `THREADS_APP_ID`, `THREADS_APP_SECRET`
- YouTube: `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`
- Google My Business: `GOOGLE_GMB_CLIENT_ID`, `GOOGLE_GMB_CLIENT_SECRET`
- TikTok: `TIKTOK_CLIENT_ID`, `TIKTOK_CLIENT_SECRET`
- Reddit: `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`
- Pinterest: `PINTEREST_CLIENT_ID`, `PINTEREST_CLIENT_SECRET`
- Discord: `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN_ID`
- Slack: `SLACK_ID`, `SLACK_SECRET`
- Telegram: `TELEGRAM_TOKEN`, `TELEGRAM_BOT_NAME`
- Mastodon: `MASTODON_URL`, `MASTODON_CLIENT_ID`, `MASTODON_CLIENT_SECRET`
- Dribbble: `DRIBBBLE_CLIENT_ID`, `DRIBBBLE_CLIENT_SECRET` (reference page spelling; the provider page uses `DRIBBLE_CLIENT_ID`, `DRIBBLE_CLIENT_SECRET`)
- Farcaster: `NEYNAR_CLIENT_ID`, `NEYNAR_SECRET_KEY`, `NEYNAR_LOGIN_URL`
- MeWe: `MEWE_HOST`, `MEWE_APP_ID`, `MEWE_API_KEY`
- Twitch: `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`
- Kick: `KICK_CLIENT_ID`, `KICK_SECRET`
- VK: `VK_ID`
- Whop: `WHOP_CLIENT_ID`
- Tumblr: `TUMBLR_CLIENT_ID`, `TUMBLR_CLIENT_SECRET`
- Beehiiv ("Newsletter provider"): `BEEHIIVE_API_KEY`, `BEEHIIVE_PUBLICATION_ID`
- Listmonk ("Newsletter provider"): `LISTMONK_DOMAIN`, `LISTMONK_USER`, `LISTMONK_API_KEY`, `LISTMONK_LIST_ID`, `LISTMONK_WELCOME_TEMPLATE_ID`

### Runtime and build
- `PORT` (backend HTTP port), `TZ` (forced to UTC on boot), `NODE_ENV`, `NEXT_RUNTIME`, `VERCEL_GIT_COMMIT_SHA`, `GITHUB_SHA`, `HTTPS_PROXY` / `HTTP_PROXY` (/self-host/installation/system-requirements), `NODE_OPTIONS` (build heap).

### CLI and CLI auth server
- CLI: `POSTIZ_API_KEY`, `POSTIZ_API_URL`, `POSTIZ_AUTH_SERVER`. (/cli/authentication)
- Auth server: `DATABASE_URL`, `POSTIZ_OAUTH_CLIENT_ID`, `POSTIZ_OAUTH_CLIENT_SECRET`, `PORT`, `SERVER_URL`, `POSTIZ_FRONTEND_URL`, `POSTIZ_API_URL`. (/self-host/cli-auth-server)

---

## 7. Developer surface

### 7.1 Public API (/public-api/introduction, /public-api/openapi.json)
- Base URLs (from the OpenAPI spec): Cloud `https://api.postiz.com/public/v1`; self-hosted `https://{your-domain}/api/public/v1`.
- Auth: `Authorization` header carrying the API key (no `Bearer` prefix in the examples), or an OAuth2 token (prefix `pos_`) used the same way.
- SDKs and integrations named: official Node.js SDK, custom n8n node. (Links were in card components; targets not in the text dump.)
- Payload wizard: `https://platform.postiz.com/modal/dark/all` (cloud) or `http://localhost:4200/modal/dark/all` (local) generates the JSON payload instead of scheduling.
- Errors documented: 400, 401, 403, 404, 413 (body over 50 MB on `/posts`), 429 (create-post rate limit), 5xx.

Endpoints (paths relative to the base URL):
| Method and path | Purpose | Source |
| - | - | - |
| GET /integrations (`group`) | List connected channels | /public-api/integrations/list |
| GET /groups | List customers (groups) | /public-api/integrations/groups |
| GET /social/{integration} (`refresh`) | Generate platform OAuth authorization URL | /public-api/integrations/connect |
| POST /integrations/connect | Create a one-hour Postiz connect link (optional `redirectUrl`; returns 402 when plan has no channels left) | /public-api/integrations/connect-link |
| GET /integration-settings/{id} | Posting rules, max length, settings schema, provider tools | /public-api/integrations/settings |
| POST /integration-trigger/{id} | Run a provider tool (e.g. `audioSearch`, `getFlairs`, `getPlaylists`, `getCompanies`, `getBoards`, `listChannels`, `mention`) | /public-api/integrations/trigger, /cli/integrations |
| DELETE /integrations/{id} | Delete a channel and its scheduled posts | /public-api/integrations/delete |
| GET /is-connected | Verify the API key | /public-api/integrations/is-connected |
| GET /me | Workspace the credentials act on; with OAuth token also the approving user | /public-api/integrations/me |
| GET /find-slot/{id} | Next available time slot for a channel | /public-api/integrations/find-slot |
| GET /posts (`startDate`, `endDate`, `customer`) | List posts in a date range | /public-api/posts/list |
| POST /posts | Create posts; `type` now / schedule / draft; per-media `alt` and `thumbnailTimestamp`; `settings.__type` per provider | /public-api/posts/create |
| DELETE /posts/{id} | Delete a post (all posts in the same group) | /public-api/posts/delete |
| DELETE /posts/group/{group} | Delete all posts in a group | /public-api/posts/delete-by-group |
| GET /posts/{id}/missing | Recent provider content for a post whose `releaseId` is `"missing"` | /public-api/posts/missing-content |
| PUT /posts/{id}/release-id | Attach the real platform ID | /public-api/posts/update-release-id |
| PUT /posts/{id}/status | Move between `draft` and `schedule` (starts/terminates the publishing workflow) | /public-api/posts/change-status |
| PUT /posts/{id}/settings | Merge provider settings on an unpublished post | /public-api/posts/settings |
| PUT /posts/{id}/attachments | Replace media on an unpublished post | /public-api/posts/attachments |
| GET /analytics/{integration} (`date`) | Channel analytics | /public-api/analytics/platform |
| GET /analytics/post/{postId} (`date`) | Post analytics | /public-api/analytics/post |
| GET /notifications (`page`) | Organisation notifications, 100 per page | /public-api/notifications/list |
| POST /upload | Multipart upload; optional `adjust` | /public-api/uploads/upload-file |
| POST /upload-from-url | Fetch a remote URL into the library; optional `adjust` | /public-api/uploads/upload-from-url |
| GET /media/{id}/status | Status of an `adjust` upload (`processing`, `ready`, `ready` + `warning`) | /public-api/uploads/media-status |
| GET /media (`page`, `search`) | List media, 18 per page | /public-api/uploads/list-media |
| POST /generate-video | AI video generation | /public-api/video/generate |
| POST /video/function | Video helper functions (e.g. load voices) | /public-api/video/function |
| POST /clipping | Start a clipping (402 with no minutes; 429 for concurrency/daily caps) | /public-api/clipping/create |
| GET /clipping/{id} | Clipping status and clips | /public-api/clipping/get |
| GET /clipping (`page`) | List clippings, 20 per page | /public-api/clipping/list |

- Media `adjust`: videos scaled to 1080 px short side (max 1920 long side), re-encoded to H.264 MP4 with AAC; images only scaled down; GIF, AVIF, BMP, TIFF stored as uploaded; no effect on self-host without the media processor. (/public-api/uploads/upload-file)
- No duplicate/clone endpoint; no documented update-content or reschedule endpoint beyond status/settings/attachments. (/public-api/posts/create; second half inferred from the endpoint list)
- Comment reading/replying is not exposed. (/mcp/introduction)

### 7.2 OAuth2 for third-party apps (/oauth)
- Authorization Code flow; app registered in Settings > Developers > Apps; Client ID prefix `pca_`, Client Secret prefix `pcs_` (shown once; rotatable).
- Authorize parameters: `client_id`, `response_type=code`, optional `state`. Code expires in 10 minutes, single use.
- Token exchange parameters: `grant_type=authorization_code`, `code`, `client_id`, `client_secret`. Response: `id` (organisation ID), `cus` (Stripe customer ID), `access_token`, `token_type` bearer.
- Tokens do not expire; users revoke in Settings > Approved Apps; deleting the app revokes all tokens.
- Errors: `invalid_client`, `invalid_grant`, `unsupported_grant_type`, `access_denied`.

### 7.3 MCP (/mcp/introduction, /mcp/setup, /mcp/tools, /mcp/examples)
- Endpoints (cloud host `mcp.postiz.com`; self-host served by the backend): `/mcp` (Bearer API key or `pos_` token), `/mcp/:apiKey` (key in URL), `/mcp-oauth-dynamic` (OAuth with RFC 7591 dynamic client registration, PKCE S256, scopes `mcp:read`, `mcp:write`, discovery under `/.well-known/`). Transport: Streamable HTTP.
- OAuth-dynamic endpoint has the same tools as `/mcp` "without the `ask_postiz` agent tool"; tokens do not expire; web (https) callbacks only for hosts Postiz has verified.
- Client setup documented for Claude Desktop, Claude Code, Cursor, and generic clients.
- Tools: `integrationList`, `groupList`, `integrationConnectTool`, `integrationSchema`, `triggerTool`, `integrationSchedulePostTool` (types draft / schedule / now; HTML content limited to `p`, `h1`-`h3`, `strong`, `u`, `ul`, `li`), `postsListTool`, `postSettingsTool`, `postAttachmentsTool`, `deletePostTool`, `integrationAnalyticsTool`, `postAnalyticsTool`, `mediaListTool`, `uploadFromUrlTool`, `mediaStatusTool`, `generateImageTool`, `generateVideoOptions`, `videoFunctionTool`, `generateVideoTool`, `videoStatusTool`, `clippingTool`, `clippingStatusTool`. Also mentioned: `uploadWidgetStatusTool` and `clippingWidgetTicketTool` (widget-only, for clients that display MCP Apps), `ask_postiz`.
- Analytics tools keep platform data for up to an hour and are not marked read-only (they may refresh tokens).
- The Postiz connector in the Claude connector directory does not include the clipping tools.
- An OpenAI key is not needed for MCP itself.

### 7.4 CLI (/cli/*)
- npm package `postiz` (`npm install -g postiz` / `pnpm install -g postiz`); wraps the Public API; all commands output JSON. Agent skill: `npx skills add gitroomhq/postiz-agent`.
- Auth: OAuth2 device flow (`auth:login`, credentials in `~/.postiz/credentials.json`, hosted auth server `cli-auth.postiz.com`) or `POSTIZ_API_KEY`; OAuth2 credentials take priority.
- Commands: `auth:login`, `auth:status`, `auth:logout`, `integrations:list` (`--group`), `integrations:groups`, `integrations:settings`, `integrations:trigger`, `posts:create` (`-c`, `-s`, `-t`, `-m`, `--alt`, `-i`, `-d`, `--settings`, `-j`), `posts:list` (`--startDate`, `--endDate`, `--customer`), `posts:delete`, `posts:missing`, `posts:connect --release-id`, `posts:status --status draft|schedule`, `analytics:platform` (`-d`), `analytics:post` (`-d`), `upload` (`--adjust`), `media:status`, `clipping:create` (`-i`, `-n`, `-f`), `clipping:status`, `clipping:list` (`--page`).

### 7.5 Webhooks
- Outbound: HTTP POST when a post publishes; scope all or selected channels; Send Test; payload not specified in the docs. (/general/automations/webhooks)
- Inbound: `/webhooks/*` on the backend receives provider callbacks (Stripe, social platforms). (/self-host/reverse-proxies/websockets-and-dev)

### 7.6 Contributing (/contributing/developer-guide, /contributing/create-provider)
- Monorepo under NX; single shared `.env`; frontend NextJS + TailwindCSS; backend NestJS (controllers, services, repositories, DTOs) with Prisma; Postgres default.
- Adding a provider: settings DTO under `nestjs-libraries/src/dtos/posts/providers-settings`, register in `all.providers.settings.ts` and the discriminator in `create.post.dto.ts`; provider class implementing `SocialProvider` (`identifier`, `name`, `refreshToken`, `generateAuthUrl`, `authenticate`, `post`) under `libraries/nestjs-libraries/src/integrations/social`; register in `integration.manager.ts` (`socialIntegrationList` or `articleIntegrationList`); frontend settings/preview component via `withProvider` under `apps/frontend/src/components/launches/providers`, registered in `show.all.providers.tsx`; custom provider functions via `useCustomProviderFunction`.

---

## 8. Documented limits, caveats and known issues

### 8.1 Cloud plans (/cloud/plans, /cloud/limits)
| | Standard | Team | Pro | Ultimate |
| - | - | - | - | - |
| Per month | $29 | $39 | $49 | $99 |
| Per year | $278 | $374 | $470 | $950 |
| Channels | 5 | 10 | 30 | 100 |
| Posts per month | Unlimited | Unlimited | Unlimited | Unlimited |
| AI image credits / month | 20 | 100 | 300 | 500 |
| AI video credits / month | 3 | 10 | 30 | 60 |
| Clipping minutes / month | 60 | 120 | 300 | 600 |
| Webhooks | 2 | 10 | 30 | 10,000 |
| Team members | No | Yes | Yes | Yes |
| RSS auto-posting | No | Yes | Yes | Yes |
| Public API, CLI and MCP | Yes | Yes | Yes | Yes |
| AI features | Yes | Yes | Yes | Yes |
| Image generator | No | Yes | Yes | Yes |
| Import from channels | Yes | Yes | Yes | Yes |

- The plans page says prices are read from the source and that the pricing page is the commercial source of truth.
- Team seats are not counted on plans that include them.
- Credits and clipping minutes reset on the subscription's monthly anniversary; failed generations do not spend a credit.
- Limit errors name the limit and link to billing; nothing is silently truncated.
- Reconnecting a channel and channels flagged as needing reconnection do not count against the channel cap.

### 8.2 Trial, billing, downgrade (cloud)
- 7 day trial, once per organisation, requires a card (authorisation released immediately). During trial: some AI video generators unavailable, video clipping unavailable, reconnecting a previously connected channel restricted. "Finish trial" bills immediately. (/cloud/trial)
- Plan changes are prorated ("Pay Today"); limits apply at once. Billing portal holds payment method and invoices. (/cloud/subscription)
- Cancelling requires a reason of at least 20 characters; possible retention offer of 50% off for three months (monthly plans, no existing discount); cancellation takes effect at period end, or immediately if the latest invoice failed. (/cloud/subscription, /cloud/codes-and-offers)
- After the subscription ends: publishing stops (not retroactive), API returns "no subscription found", data remains. (/cloud/subscription, /cloud/downgrades)
- Downgrade: channels over the cap are disabled (Postiz chooses which); other team members disabled on plans without teams; RSS feeds stop; webhooks above the allowance stop firing; settings tabs disappear; API access stops when not included. (/cloud/downgrades)
- Lifetime codes: first code gives Standard permanently; each additional code moves to Pro and adds 5 channels; not redeemable alongside a paid subscription; lifetime accounts are immune to downgrade side effects. Promo codes apply to monthly plans only. Affiliate programme at affiliate.postiz.com. (/cloud/codes-and-offers)
- Refunds via in-app support chat: one per customer ever, subscription charges only, less than 60 days old, capped at one month (yearly refunded at one twelfth), subscription cancelled. (/cloud/refunds-and-support)
- No self-serve account deletion or data export; by email to support@postiz.com. (/cloud/refunds-and-support)
- Checkout refuses when another account with the same email already has an active subscription. (/cloud/subscription)

### 8.3 Product limits
- Uploads: images 10 MB, video 1 GB per file; accepted JPEG, PNG, GIF, WebP, AVIF, BMP, TIFF, MP4; type detected from file contents; PDFs not accepted. (/general/composer/media, /general/troubleshooting/uploads)
- JSON body limit 50 MB on post-creation routes. (/general/troubleshooting/uploads)
- Recommended video: MP4, H.264, AAC, 30 fps or less, up to 1920x1080 (portrait 1080x1920 for TikTok/Shorts). (/general/troubleshooting/uploads)
- Public API rate limit on create-post only; one request can carry many posts. (/cloud/limits, /public-api/introduction)
- upload-from-url rejects private IPs, link-local and localhost unless `DISABLE_SSRF_PROTECTION` is set. (/public-api/uploads/upload-from-url)
- Clipping: YouTube links only (no live, private, removed, age- or region-restricted videos); longest video 180 minutes; max 10 clips; clip length 10 to 90 seconds; max 20 channels; one clipping at a time and 20 per day per organisation; on self-host a clipping unfinished after 4 hours is closed as failed. (/general/clipping, /self-host/configuration/clipping)
- Timezone: browser timezone only; no account or per-channel timezone. (/general/where-things-live, /general/channels/time-slots)
- No multi-select or bulk actions on the calendar. (/general/calendar/moving-posts)
- Preview links are not password protected; no "approved" state. (/general/approvals)
- Rejected posts are not silently retried; failed posts after a reconnect must be rescheduled manually. (/general/composer/scheduling, /general/channels/manage)
- Deleting library media makes scheduled posts that reference it fail at publish time. (/general/media-library)
- Closing the composer discards unsaved content. (/general/composer/overview)
- Plugs act on likes and stop after a few checks; auto repost only for posts up to a week old. (/general/automations/plugs)
- Browser-extension connections may violate platform terms of service and break on logout. (/general/channels/connect, /self-host/providers/skool)
- Invite links and API connect links exclude platforms needing credentials, an instance URL, a wallet or the browser extension. (/general/channels/customers, /public-api/integrations/connect-link)
- No env-var way to hide a provider from the UI on self-host. (/self-host/troubleshooting)
- Self-hosted support is community only, with no guaranteed response. (/general/support)
- Windows/WSL development is not supported. (/self-host/installation/development)

### 8.4 Known issues (/general/troubleshooting/known-issues)
- TikTok connect page can crash with `cannot read properties of undefined`.
- X connect page can throw `t/r is not a function` after redirect.
- GMB connect page shows session-recording errors that mask the flow.
- `/launches` page null-reference errors while loading.
- AI image generation returns 400 "Unknown parameter: 'response_format'" against newer OpenAI API versions (no client-side workaround).
- "Failed to generate video" via Transloadit on long assemblies.
- `DELETE /public/v1/posts/:id` returns 500 for a non-existent ID.
- `PUT /public/v1/posts/:id/release-id` returns 500 on malformed input.
- In-flight uploads cannot be cancelled.

### 8.5 Common errors documented
- "Invalid state", "invalid_grant", "Failed to fetch / fetch failed", "Unsupported file type" on connect. (/general/troubleshooting/oauth-connect)
- `jwt malformed`, `jwt expired`; `/api/health` and `/auth/me` returning 204/404 when not logged in is by design. (/general/troubleshooting/activation-and-login)
- Self-host: login loop over plain HTTP (`NOT_SECURED`), "Origin not allowed" (CORS from `FRONTEND_URL`/`MAIN_URL`), `postgres ECONNREFUSED`, pnpm heap out of memory, everyone logged out after `JWT_SECRET` change, `Error: Blocked IP` (SSRF guard), Telegram `409 Conflict` with a shared bot token. (/self-host/troubleshooting, /self-host/providers/telegram)

### 8.6 Inconsistencies and unclear points found in the docs
1. Platform count: "34 platforms" (/general/introduction, /general/platforms/overview) while the table on the same page has 35 rows; the API overview says "Supported Platforms (32 total)" (/public-api/introduction); the Create Post page says "All 27 Supported Platforms" (/public-api/posts/create); the CLI intro says "28+ platforms" (/cli/introduction); the OpenAPI description says 27.
2. API rate limit: "90 requests per hour (100 for the cloud)" (/public-api/introduction); "90 requests per hour ... fixed value" (/cloud/limits); default `API_LIMIT` 90 but the shipped compose sets 30 (/self-host/configuration/reference); OpenAPI description says "30 requests per hour".
3. Farcaster identifier: `wrapcast` in the platform table and redirect-URI note (/general/platforms/overview, /self-host/providers/overview) versus `warpcast` in the API overview, Create Post table and provider settings page (/public-api/introduction, /public-api/providers/warpcast).
4. "No connect button" list versus connection table: Twitch, Kick, VK, Nostr, Lemmy, Medium, Dev.to, Hashnode, WordPress, Listmonk, Moltbook are said to have no in-app connect flow (/general/platforms/overview), yet the same page and /general/channels/connect describe in-app credential forms for Bluesky-style platforms including Lemmy, Nostr, Medium, Dev.to, Hashnode, WordPress, Listmonk, and the connect-link endpoint lists `twitch`, `kick`, `vk` as supported redirects. Related count mismatch: "Eight platforms need no setup" (/general/quickstart, /self-host/installation/overview) versus "Ten platforms need no configuration" (/self-host/providers/overview).
5. Stale or conflicting technical statements: the developer guide still describes Redis-based scheduling plus separate Cron and Worker apps and `npm run` scripts (/contributing/developer-guide), while the architecture page says the orchestrator/Temporal replaced cron and worker (/self-host/architecture) and the dev guide uses pnpm (/self-host/installation/development). Also: migration page says "before v1.12.0" and troubleshooting says "upgrading from v1.x" while other pages say v2.11.2 to v2.12.0; Dribbble env vars spelled `DRIBBBLE_*` in the reference and `DRIBBLE_*` on the provider page (redirect path is `/integrations/social/dribble`); Mastodon is excluded from the OAuth connect endpoint but included in connect-link; Tumblr's Docker redirect URI uses port 4007 while all other provider pages use 5000; R2 page shows `CLOUDFLARE_REGION` "like wnam" while reference says usually `auto`; email reference says activation is gated by `RESEND_API_KEY` presence while the emails page says any configured provider requires activation; Beehiiv and Listmonk env vars are listed as "Newsletter provider" without explanation, and Beehiiv is not a documented channel.

Other gaps: TikTok Business has no setup or settings page; outbound webhook payload is undocumented; software licence is not stated on the docs site; no Coolify page; "Import from channels" plan row is not explained elsewhere; `MOBILE_APP_SCHEME` and `NEXT_PUBLIC_APP_VERSION` reference a mobile app that has no page.
