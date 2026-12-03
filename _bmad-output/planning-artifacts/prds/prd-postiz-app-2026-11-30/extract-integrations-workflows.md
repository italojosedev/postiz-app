# Extract: Integrations and Background Processing (as-is)

Source: static read of the repository on 2026-11-30 (branch `dev`). Nothing was built or run.
Paths are relative to the repo root. Statements marked "(inferred)" were derived from names, env vars or partial reads rather than from an explicit statement in code.

Abbreviations used for paths:
- `LIB` = `libraries/nestjs-libraries/src`
- `ORCH` = `apps/orchestrator/src`
- `BE` = `apps/backend/src`

---

## 1. Social / chat providers

### 1.1 Where they live

| Piece | File |
|---|---|
| Provider contract (`SocialProvider`, `IAuthenticator`, `ISocialMediaIntegration`, `PostDetails`, `PostResponse`, `PendingCheckResponse`, `AnalyticsData`) | `LIB/integrations/social/social.integrations.interface.ts` |
| Base class (`SocialAbstract`), error classes (`RefreshToken`, `BadBody`, `Disconnect`, `PublishedWithError`, `NotEnoughScopes`), SSRF-safe fetch/axios, media read helpers | `LIB/integrations/social.abstract.ts` |
| Registry (`socialIntegrationList`) and `IntegrationManager` | `LIB/integrations/integration.manager.ts` |
| Token refresh service | `LIB/integrations/refresh.integration.service.ts` |
| `@Tool` decorator (provider helper callable by dashboard, public API and AI agent) | `LIB/integrations/tool.decorator.ts` |
| `@DashboardFunction` decorator (callable from dashboard only) | `LIB/integrations/dashboard.function.decorator.ts` |
| `@Plug` (global plug) / `@PostPlug` (internal, per-post plug) decorators | `libraries/helpers/src/decorators/plug.decorator.ts`, `libraries/helpers/src/decorators/post.plug.ts` |
| `@Rules` decorator (text rules handed to the AI agent per provider) | `LIB/chat/rules.description.decorator.ts` |
| Per-provider settings DTOs | `LIB/dtos/posts/providers-settings/*.ts` |
| `NotEnoughScopes` HTTP filter (409) | `LIB/integrations/integration.missing.scopes.ts` |
| One provider file per network | `LIB/integrations/social/*.provider.ts` |

### 1.2 Interface a new provider must implement

A provider is a class `extends SocialAbstract implements SocialProvider`, instantiated in `socialIntegrationList` (`integration.manager.ts`).

Required members (`social.integrations.interface.ts`):

| Member | Purpose |
|---|---|
| `identifier: string` | Unique id; also drives the Temporal task queue (`identifier.split('-')[0]`) |
| `name: string` | Display name |
| `isBetweenSteps: boolean` | `true` when a second step (pick page / channel / location / blog) is needed after OAuth |
| `scopes: string[]` | Required OAuth scopes |
| `editor: 'none' \| 'normal' \| 'markdown' \| 'html'` | Editor / content format |
| `maxLength(additionalSettings?, settings?) => number` | Character limit |
| `generateAuthUrl(clientInformation?)` | Returns `{ url, codeVerifier, state }` |
| `authenticate({ code, codeVerifier, refresh? }, clientInformation?)` | Returns `AuthTokenDetails` (id, name, accessToken, refreshToken?, expiresIn?, picture?, username, additionalSettings?) or an error string |
| `refreshToken(refreshToken)` | Returns `AuthTokenDetails` |
| `post(id, accessToken, postDetails[], integration)` | Publishes; returns `PostResponse[]` |
| `checkValidity(posts, settings, additionalSettings)` | Server-side media validation; default in `SocialAbstract` returns `true` |
| `checkPostStatus(accessToken, pendingData, integration)` | Single read-only status check for providers returning `pending`; default throws `BadBody` |
| `finalizePost(accessToken, pendingData, integration)` | Runs remaining mutations after `ready`; default throws `BadBody` |
| `migrationMatch(auth, integration)` | Match on provider migration; default compares `username` to `integration.profile` |

Optional members:

| Member | Purpose |
|---|---|
| `postPending(...)` | Like `post` but may return `status: 'pending'` with opaque `pendingData`; the post workflow polls `checkPostStatus` / `finalizePost` |
| `comment(id, postId, lastCommentId, accessToken, postDetails, integration)` | Thread / comment follow-ups; presence is what `isCommentable` checks (inferred from activity name `isCommentable` in `ORCH/activities/post.activity.ts`) |
| `analytics(id, accessToken, date)` | Channel analytics (`AnalyticsData[]`) |
| `postAnalytics(integrationId, accessToken, postId, fromDate)` | Per-post analytics |
| `mention(token, { query }, id, integration)` + `mentionFormat(idOrHandle, name)` | Mention autocomplete and rendering |
| `reConnect(id, requiredId, accessToken)` | Re-resolve a page/channel token after refresh |
| `fetchPageInformation(accessToken, data)` | Resolve the selected page/channel in the second step |
| `changeNickname`, `changeProfilePicture` | Per-channel bot identity |
| `missing(id, accessToken)`, `resolveReleaseId(...)`, `releaseUrl(...)` | Resolve final post id/URL when the platform returns a publish id first, or when the user links a post by hand |
| `customFields()` | Connect with typed-in credentials instead of redirect OAuth |
| `externalUrl(url)` | Per-instance client id/secret (self-hosted instance networks) |
| `dto` | class-validator DTO of per-provider settings |
| `toolTip`, `oneTimeToken`, `pageRequiredToPost`, `isPageId`, `isWeb3`, `isChromeExtension`, `extensionCookies`, `convertToJPEG`, `stripLinks()`, `inlineImages(settings?)` | UI / behavior flags |
| `refreshWait`, `refreshRepeat`, `refreshCron`, `noRefreshBeforeCall`, `refreshErrorMessage(err)` | Token-refresh behavior (see code comments in the interface) |
| `maxConcurrentJob` (on `SocialAbstract`, default 1) | Per-provider worker concurrency (`LIB/temporal/temporal.module.ts`) |
| `handleErrors(body, status)` | Map platform error to `refresh-token` / `bad-body` / `retry` / `disconnect` |

Decorators a provider can add:
- `@Rules('...')` on the class: rules text returned to the AI agent by the `integrationSchema` tool.
- `@Tool({ description, dataSchema })` on a method: helper callable from dashboard (`POST /integrations/function`), public API (`POST /public/v1/integration-trigger/:id`) and agent (`triggerTool`).
- `@DashboardFunction()` on a method: callable from the dashboard only.
- `@Plug({ identifier, title, description, runEveryMilliseconds, totalRuns, fields })`: global plug run by the post workflow after publishing.
- `@PostPlug({ identifier, title, description, pickIntegration, fields })`: internal plug configured per post.

`IntegrationManager` env switches (`integration.manager.ts`): `HIDDEN_PROVIDERS` (hide from add-channel screen), `MIGRATE_PROVIDERS` (`old:new` pairs, reconnect through the new provider keeping the channel id).

### 1.3 Provider table (35 registered)

Legend: Thr = `comment()` implemented (threads / comments). An = `analytics()`. PAn = `postAnalytics()`. Pend = `postPending` + `checkPostStatus` (async publish). Men = `mention()`. Content column comes from the `@Rules` text when present, otherwise it is marked (inferred) from the settings DTO and media handling in the file.

| # | Name (`identifier`) | File | Auth type | Editor / max length | Content types | Thr | An | PAn | Pend | Men | Plugs | `@Tool` helpers | Settings DTO fields / notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | X (`x`) | `x.provider.ts` | OAuth 1.0a via `twitter-api-v2` with `X_API_KEY`/`X_API_SECRET` (inferred) | html / 280, 4000 if "Verified", 100000 for articles | Text, up to 4 pictures or 1 video; long-form article (draft/published) with inline images | Y | Y | Y | Y | Y | Global: `x-autoRepostPost`, `x-autoPlugPost`; Internal: `x-repost-post-users` | - | `post_type`, `article_*`, `community`, `who_can_reply_post`, `made_with_ai`, `paid_partnership`. Env: `DISABLE_X_ANALYTICS`, `STRIP_LINKS_FROM_X_POSTS`, `X_URL` |
| 2 | LinkedIn (`linkedin`) | `linkedin.provider.ts` | OAuth2; `oneTimeToken`, `refreshWait`, `refreshRepeat` | normal / 3000 | Text, 1 video, or pictures; carousel needs >= 2 pictures; polls (inferred from poll handling in file) | Y | - | - | Y | Y | Internal: `linkedin-add-comment`, `linkedin-repost-post-users` | Find company page to tag | `post_as_images_carousel`, `carousel_name` |
| 3 | LinkedIn Page (`linkedin-page`) | `linkedin.page.provider.ts` (extends LinkedIn) | OAuth2 + page selection (`isBetweenSteps`, `pageRequiredToPost`), `reConnect` | normal / 3000 (inherited) | Same as LinkedIn | Y | Y | Y | Y | Y (inherited) | Global: `linkedin-page-autoRepostPost`, `linkedin-page-autoPlugPost` (+ inherited internal) | inherited | Same DTO as LinkedIn |
| 4 | Reddit (`reddit`) | `reddit.provider.ts` | OAuth2 | normal / 10000 | Subreddit post: title + text/link/media (inferred from DTO `type`, `url`, `flair`) | Y | - | - | Y | - | - | Subreddit search; flairs and restrictions | `subreddit`, `title`, `type`, `url`, `flair`. `maxConcurrentJob = 1` |
| 5 | Instagram (Facebook Business) (`instagram`) | `instagram.provider.ts` | Facebook OAuth2 + account selection; `noRefreshBeforeCall`, `reConnect` | normal / 2200 | At least 1 attachment; post / reel / story (story = 1 picture); collaborators, reel audio, trial reels, AI label | Y | Y | Y | Y | - | - | Search audio for Reels | `post_type`, `collaborators`, `audio`, `is_trial_reel`, `graduation_strategy`, `made_with_ai` |
| 6 | Instagram (Standalone) (`instagram-standalone`) | `instagram.standalone.provider.ts` | Instagram OAuth2 (`INSTAGRAM_APP_ID`); `refreshCron` | normal / 2200 | Same rules as Instagram | Y | Y | Y | Y | - | - | - | Uses `InstagramDto` |
| 7 | Facebook Page (`facebook`) | `facebook.provider.ts` | Facebook OAuth2 + page selection; `noRefreshBeforeCall`, `reConnect` | normal / 63206 | Text only, photos or a video; stories (each media a separate story); optional video title; AI label for text/link/photo | Y | Y | Y | Y | - | - | - | `post_type`, `url`, `title`, `made_with_ai`, `text_format_preset_id` |
| 8 | Threads (`threads`) | `threads.provider.ts` | OAuth2 (`THREADS_APP_ID`); `refreshCron` | normal / 500 | Text, images, video (inferred); AI label | Y | Y | Y | Y | - | Global: `threads-autoPlugPost` | - | `made_with_ai` |
| 9 | YouTube (`youtube`) | `youtube.provider.ts` | Google OAuth2 + channel selection; `reConnect` | normal / 5000 | Exactly one video; title, description, tags, thumbnail, made-for-kids, AI label | - | Y | Y | Y | - | - | - | `title`, `type`, `tags`, `thumbnail`, `selfDeclaredMadeForKids`, `made_with_ai` |
| 10 | Google My Business (`gmb`) | `gmb.provider.ts` | Google OAuth2 + location selection; `reConnect` | normal / 1500 | Text + optional 1 image; update / event / offer posts | - | Y | Y | - | - | - | - | `topicType`, `callToAction*`, `event*`, `offer*` |
| 11 | Tiktok (`tiktok`) | `tiktok.provider.ts` | OAuth2 (`TIKTOK_CLIENT_ID`) | normal / 2000 | 1 video, 1 picture or several pictures; never without attachment; DIRECT_POST or UPLOAD (inbox draft) | - | Y | Y | Y | - | - | - | `privacy_level`, `duet`, `stitch`, `comment`, `autoAddMusic`, `brand_*`, `content_posting_method`, `video_made_with_ai`. `convertToJPEG`; implements `missing`, `resolveReleaseId`, `releaseUrl` |
| 12 | TikTok (`tiktok-business`) | `tiktok.business.provider.ts` | OAuth2 (`TIKTOK_BUSINESS_CLIENT_ID`) | normal / 2200 | 1 video, 1 picture or up to 35 pictures; never without attachment | - | Y | Y | Y | - | - | Commercial music library; location tag search | Same `TikTokDto` (+ `music`, `location`). Implements `missing`, `resolveReleaseId`, `releaseUrl` |
| 13 | Pinterest (`pinterest`) | `pinterest.provider.ts` | OAuth2 | normal / 500 | At least 1 media; up to 5 images, or 1 video + cover picture | - | Y | Y | Y | - | - | List of boards | `board`, `title`, `link`, `dominant_color` |
| 14 | Dribbble (`dribbble`) | `dribbble.provider.ts` | OAuth2 | normal / 40000 | Shot with image (inferred) | - | stub (declared, body not verified) | Y | - | - | - | Teams list | `title`, `team` |
| 15 | Discord (`discord`) | `discord.provider.ts` | OAuth2 bot install (`DISCORD_CLIENT_ID`, `DISCORD_BOT_TOKEN_ID`) | markdown / 1980 | Channel message with attachments; follow-ups in a thread (inferred) | Y | - | - | - | Y | - | Channels | `channel`. `changeNickname` |
| 16 | Slack (`slack`) | `slack.provider.ts` | OAuth2 (`SLACK_ID`) | normal / 400000 | Channel message with media (inferred) | Y | - | - | - | - | - | Channel list | `channel`. `changeNickname`, `changeProfilePicture` |
| 17 | Kick (`kick`) | `kick.provider.ts` | OAuth2 + PKCE | normal / 500 | Chat message, text only (inferred) | Y | - | - | - | - | - | - | empty DTO |
| 18 | Twitch (`twitch`) | `twitch.provider.ts` | OAuth2 | normal / 500 | Chat message or announcement, text only (inferred) | Y | - | - | - | - | - | - | `messageType`, `announcementColor` |
| 19 | Mastodon (`mastodon`) | `mastodon.provider.ts` | OAuth2 against `MASTODON_URL` (default mastodon.social) | normal / 500 | Text + media (inferred) | Y | - | - | Y | - | - | - | no DTO |
| 20 | Bluesky (`bluesky`) | `bluesky.provider.ts` | Typed credentials: service, identifier, password (`customFields`) | normal / 300 | Text, 1 video or up to 4 pictures | Y | - | - | Y | Y | Global: `bluesky-autoRepostPost`, `bluesky-autoPlugPost` | - | no DTO |
| 21 | Lemmy (`lemmy`) | `lemmy.provider.ts` | Typed credentials: service, identifier, password | normal / 10000 | Community post with title, optional URL/image (inferred) | Y | - | - | - | - | - | Community search | `subreddit` (community list), `title`, `url` |
| 22 | Farcaster (`wrapcast`) | `farcaster.provider.ts` | Web3 signer via Neynar (`isWeb3`, `NEYNAR_*`) | normal / 800 | Text + pictures only | Y | - | - | - | - | - | Channel search | `subreddit` (channel list) |
| 23 | Telegram (`telegram`) | `telegram.provider.ts` | Bot (`TELEGRAM_TOKEN`); user adds bot to chat, flagged `isWeb3` | html / 4096 | Text + media (inferred) | Y | - | - | - | - | - | - | no DTO |
| 24 | Nostr (`nostr`) | `nostr.provider.ts` | Typed private key (HEX) | normal / 100000 | Text note + media links (inferred) | Y | - | - | - | - | - | - | no DTO |
| 25 | VK (`vk`) | `vk.provider.ts` | OAuth2 + PKCE (`VK_ID`) | normal / 2048 | Wall post with media (inferred) | Y | - | - | - | - | - | - | no DTO |
| 26 | Medium (`medium`) | `medium.provider.ts` | Typed API key | markdown / 100000 | Article | - | - | - | - | - | - | List of publications | `title`, `subtitle`, `canonical`, `publication`, `tags` |
| 27 | Dev.to (`devto`) | `dev.to.provider.ts` | Typed API key | markdown / 100000 | Article | - | - | - | - | - | - | Tag list; organization list | `title`, `main_image`, `canonical`, `organization`, `tags` |
| 28 | Hashnode (`hashnode`) | `hashnode.provider.ts` | Typed API key | markdown / 10000 | Article | - | - | - | - | - | - | Tags; publications | `title`, `subtitle`, `main_image`, `canonical`, `publication`, `tags`. Static tag list in `hashnode.tags.ts` |
| 29 | WordPress (`wordpress`) | `wordpress.provider.ts` | Typed domain, username, password | html / 100000 | Article; pictures inline as `<img>`; cover = `main_image` | - | - | - | - | - | - | Post types; categories; tags | `title`, `main_image`, `type`, `status`, `categories`, `tags`. `inlineImages` |
| 30 | ListMonk (`listmonk`) | `listmonk.provider.ts` | Typed URL, username, password | html / 100000000 | Email campaign; pictures inline, no attachments | - | - | - | - | - | - | Lists; templates | `subject`, `preview`, `list`, `template`. `inlineImages` |
| 31 | Moltbook (`moltbook`) | `moltbook.provider.ts` | Agent registration (`registerAgent`), flagged `isWeb3` | normal / 300 | Text post to a submolt (inferred) | Y | - | - | - | - | - | - | `submolt` |
| 32 | Whop (`whop`) | `whop.provider.ts` | OAuth2 + PKCE (`WHOP_CLIENT_ID`) | markdown / 50000 | Forum post (`toolTip`: "Schedule posts to forums") | Y | - | - | - | - | - | Companies; experiences | `company`, `experience`, `title` |
| 33 | Skool (`skool`) | `skool.provider.ts` | Browser extension cookies (`isChromeExtension`; `client_id`, `auth_token` on `.skool.com`) | normal / 5000 | Group post with title, label, media (inferred) | Y | - | - | - | - | - | Groups; labels | `group`, `label`, `title` |
| 34 | MeWe (`mewe`) | `mewe.provider.ts` | Redirect login to `MEWE_HOST` with `MEWE_APP_ID` / `MEWE_API_KEY` | normal / 63206 | Timeline or group post with media (inferred) | - | - | - | - | - | - | Groups | `postType`, `group` |
| 35 | Tumblr (`tumblr`) | `tumblr.provider.ts` | OAuth2 + blog selection; `reConnect` | normal / 32768 | Blog post with text, media, link, tags (inferred) | - | - | - | - | - | - | - | `title`, `tags`, `link`, `sourceUrl` |

Not registered: `MastodonCustomProvider` (`mastodon-custom`, `mastodon.custom.provider.ts`, uses `externalUrl` for per-instance client registration) exists but is commented out in `socialIntegrationList`.

Summary of capabilities:
- Channel analytics (`analytics`): X, LinkedIn Page, Instagram, Instagram Standalone, Facebook, Threads, YouTube, GMB, TikTok, TikTok Business, Pinterest, Dribbble (declared).
- Post analytics (`postAnalytics`): same set (12 providers).
- Threads / comments (`comment`): X, LinkedIn, LinkedIn Page, Reddit, Instagram (both), Facebook, Threads, Discord, Slack, Kick, Twitch, Mastodon, Bluesky, Lemmy, Farcaster, Telegram, Nostr, VK, Moltbook, Whop, Skool.
- Mentions: X, LinkedIn (+Page), Bluesky, Discord.
- Global plugs (auto repost / auto plug after N likes): X, LinkedIn Page, Threads (auto plug only), Bluesky.
- Internal plugs (other accounts repost / comment): X, LinkedIn (+Page).
- Async publish with polling: X, LinkedIn (+Page), Reddit, Instagram (both), Facebook, Threads, YouTube, TikTok (both), Pinterest, Mastodon, Bluesky.
- Token-refresh workflow (`refreshCron = true`): Instagram Standalone, Threads.

---

## 2. Other integrations

### 2.1 AI / LLM

| Integration | Where | What it does | Config |
|---|---|---|---|
| OpenAI SDK (`openai`) | `LIB/openai/openai.service.ts` | `generateImage` (model string `chatgpt-image-latest`), `generatePromptForPicture`, `generateVoiceFromText`, `generatePosts`, `extractWebsiteText`, `separatePosts`, `generateSlidesFromText`, `pickClips` (chat model string `gpt-6.2-sol`) | `OPENAI_API_KEY` |
| Content extraction | `LIB/openai/extract.content.service.ts` | `extractContent(url)` - fetch and extract page text | - |
| Generation error normalizer | `LIB/openai/generation.error.ts` | Turns provider errors (safety violations etc.) into `HttpException` | - |
| LangChain / LangGraph (`@langchain/openai`, `@langchain/langgraph`) | `LIB/agent/agent.graph.service.ts`, `agent.graph.insert.service.ts`, `LIB/database/prisma/autopost/autopost.service.ts` | Post-generator graph (research, category, topic, popular posts, hook, content, pictures, post time); insert graph for popular posts; autopost graph (description, picture, schedule, update url) | `OPENAI_API_KEY` |
| Tavily search (`@langchain/tavily`) | `LIB/agent/agent.graph.service.ts` | Research tool in the generator graph, only when key is set | `TAVILY_API_KEY` |
| Mastra agent (`@mastra/core`, `@mastra/memory`, `@mastra/pg`) | `LIB/chat/mastra.service.ts`, `load.tools.service.ts`, `mastra.store.ts` | Agent `postiz` with working memory in Postgres; model and API key resolved per organization through `AgentSettingsService.getOpenAi` (`LIB/database/prisma/agent-settings/`) | `DATABASE_URL`, org settings or `OPENAI_API_KEY` |
| CopilotKit runtime (`@copilotkit/runtime`) | `BE/api/routes/copilot.controller.ts` | `POST /copilot/chat` (plain OpenAI adapter), `POST /copilot/agent` (Mastra agent), `GET /copilot/credits`, `GET /copilot/list`, `GET /copilot/:thread/list` | `OPENAI_API_KEY` |
| MCP server (`@mastra/mcp`) | `LIB/chat/start.mcp.ts`, `oauth-middleware.ts`, `mcp.relay.service.ts` | See section 5.2 | see 5.2 |
| Agent tools | `LIB/chat/tools/*.ts`, list in `tool.list.ts` | 26 tools, see 5.2 | - |

### 2.2 Media generation and processing

| Integration | Where | What it does | Config |
|---|---|---|---|
| fal.ai | `LIB/openai/fal.service.ts` | `generateImageFromText(model, ...)` via `https://fal.run/fal-ai/{model}` | `FAL_KEY` |
| Video generator registry | `LIB/videos/video.interface.ts`, `video.manager.ts` | `@Video({ identifier, title, description, dto, placement, tools, available, trial })` classes extending `VideoAbstract`; `@ExposeVideoFunction` for helper functions | - |
| "Image Text Slides" (`image-text-slides`) | `LIB/videos/images-slides/images.slides.ts` | Slides from text: OpenAI for slide text, fal.ai for images, ElevenLabs TTS (`eleven_multilingual_v2`), rendered as slideshow on the RunPod media service; `loadVoices` helper | `ELEVENSLABS_API_KEY`, `OPENAI_API_KEY`, `FAL_KEY` (+ RunPod, inferred from `createSlideshowProcessor`) |
| "Seedance 2.0" (`seedance`) | `LIB/videos/seedance/seedance.ts` | Text/image to video through Evolink API (`api.evolink.ai`) | `EVOLINK_API_KEY` |
| HeyGen | `LIB/3rdparties/heygen/heygen.provider.ts` | Third-party app (per-org API key): `voices`, `avatars`, `generateVoice`, `sendData` (avatar video) | user API key |
| Deepgram | `LIB/deepgram/deepgram.service.ts` | `transcribeUrl` (model `nova-3`) for clipping | `DEEPGRAM_API_KEY` |
| RunPod media service | `LIB/upload/runpod.media.processor.ts`, contracts in `media.processor.interface.ts`, `clipping.processor.interface.ts`, `slideshow.processor.interface.ts`, factory in `upload.factory.ts` | Job submit/status for: media normalization (video/image), ingest (source `direct` / `ytdlp` / `oxylabs`), clip render with captions, slideshow render | `RUNPOD_API_KEY`, `RUNPOD_API_URL`, `RUNPOD_ENDPOINT_ID`, `RUNPOD_INGEST_ENDPOINT_ID`, `RUNPOD_CLIPPER_ENDPOINT_ID`; requires `STORAGE_PROVIDER=cloudflare` |
| Clipping (long video to short clips) | `LIB/database/prisma/clipping/clipping.service.ts`, `BE/api/routes/clipping.controller.ts`, `clipping.widget.controller.ts` | Enabled only when Cloudflare storage + RunPod ingest/clipper + Deepgram + OpenAI are all set (`UploadFactory.clippingEnabled`) | as above |
| Polotno design editor (frontend) | `apps/frontend/src/components/launches/polonto.tsx` | In-app image editor | `NEXT_PUBLIC_POLOTNO` |

### 2.3 Storage / upload

| Integration | Where | Notes |
|---|---|---|
| `IUploadProvider` contract | `LIB/upload/upload.interface.ts` | `uploadSimple`, `uploadFile`, `uploadStream`, `removeFile`; optional `signDownloadUrl`, `signUploadUrl`, `publicUrl`, `readFile`, `writeFile` |
| Local storage | `LIB/upload/local.storage.ts` | `STORAGE_PROVIDER=local` (default), `UPLOAD_DIRECTORY`, `NEXT_PUBLIC_UPLOAD_STATIC_DIRECTORY` |
| Cloudflare R2 (S3 API) | `LIB/upload/cloudflare.storage.ts` | `STORAGE_PROVIDER=cloudflare`, `CLOUDFLARE_*` vars; presigned URLs |
| R2 multipart endpoints (Uppy) | `LIB/upload/r2.uploader.ts` | create / sign part / list parts / complete / abort multipart upload |
| Upload validation, stream engine | `LIB/upload/custom.upload.validation.ts`, `multer.stream.engine.ts`, `data.url.ts` | `RESTRICT_UPLOAD_DOMAINS` env exists (usage not read) |

### 2.4 Email

| Integration | Where | Config |
|---|---|---|
| `EmailInterface` + selector | `LIB/emails/email.interface.ts`, `LIB/services/email.service.ts` | `EMAIL_PROVIDER` = `resend` / `nodemailer` / `ses`, else empty provider; `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME` |
| Resend | `LIB/emails/resend.provider.ts` | `RESEND_API_KEY` |
| Nodemailer (SMTP) | `LIB/emails/node.mailer.provider.ts` | `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_SECURE`, `EMAIL_USER`, `EMAIL_PASS` |
| AWS SES | `LIB/emails/ses.provider.ts` | `SES_REGION`, `SES_ACCESS_KEY`, `SES_SECRET_ACCESS_KEY` |

`EmailService.sendEmail` starts one Temporal workflow per email (`sendSingleEmailWorkflow`); `sendEmailSync` sends directly.

### 2.5 Newsletter sign-up (instance-level)

`LIB/newsletter/newsletter.service.ts`, called from `BE/services/auth/auth.service.ts` on registration.

| Provider | File | Config |
|---|---|---|
| Beehiiv | `LIB/newsletter/providers/beehiiv.provider.ts` | `BEEHIIVE_API_KEY`, `BEEHIIVE_PUBLICATION_ID` |
| Listmonk | `LIB/newsletter/providers/listmonk.provider.ts` | `LISTMONK_API_KEY`, `LISTMONK_USER`, `LISTMONK_DOMAIN`, `LISTMONK_LIST_ID`, `LISTMONK_WELCOME_TEMPLATE_ID` |
| Empty | `LIB/newsletter/providers/email-empty.provider.ts` | fallback |

(Separate from the ListMonk social provider in section 1, which publishes campaigns.)

### 2.6 Payments

| Integration | Where | Notes |
|---|---|---|
| Provider contract `PaymentProviderAbstract` | `LIB/services/payment/payment.provider.interface.ts` | `platform` (`web` / `mobile`), `validateWebhook`, `processWebhook`, plus optional `subscribe`, `embedded`, `prorate`, `setToCancel`, `cancelAllSubscriptions`, `portalLink`, `getInvoices`, `getRenewalDate`, `checkSubscription`, `getPackages`, `finishTrial`, `checkDiscount`, `applyDiscount`, `lifetimeDeal`, `syncSubscription`, admin methods |
| Manager / service | `LIB/services/payment/payment.provider.manager.ts`, `payment.service.ts`, `payment.providers.ts` (`stripe`, `revenuecat`) | One platform per organization |
| Stripe (web) | `LIB/services/stripe.service.ts` | Checkout (hosted + embedded), portal, proration, invoices, coupons/discounts, refunds, lifetime deal codes, Chatbase refund flow; `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SIGNING_KEY`, `STRIPE_DISCOUNT_ID` |
| RevenueCat (mobile in-app purchase) | `LIB/services/payment/providers/revenuecat.provider.ts` | `REVENUECAT_SECRET_KEY`, `REVENUECAT_WEBHOOK_SECRET`, `IN_APP_PURCHASE_REJECT_SANDBOX` |
| Inbound webhooks | `BE/api/routes/stripe.controller.ts` (`POST /stripe`), `BE/api/routes/payment.controller.ts` (`POST /payment/:provider`) | Both call `PaymentService.webhook` |
| External subscription change | `BE/api/routes/public.controller.ts` `POST /public/modify-subscription` | JWT-signed params |

### 2.7 Short links

`LIB/short-linking/short.link.service.ts` picks the first configured provider; contract in `short-linking.interface.ts` (`convertLinkToShortLink`, `convertShortLinkToLink`, `linksStatistics`, `getAllLinksStatistics`).

| Provider | File | Config |
|---|---|---|
| Dub | `providers/dub.ts` | `DUB_TOKEN`, `DUB_API_ENDPOINT`, `DUB_SHORT_LINK_DOMAIN` |
| Short.io | `providers/short.io.ts` | `SHORT_IO_SECRET_KEY` |
| Kutt | `providers/kutt.ts` | `KUTT_API_KEY`, `KUTT_API_ENDPOINT`, `KUTT_SHORT_LINK_DOMAIN` |
| LinkDrip | `providers/linkdrip.ts` | `LINK_DRIP_API_KEY`, `LINK_DRIP_API_ENDPOINT`, `LINK_DRIP_SHORT_LINK_DOMAIN` |
| Empty | `providers/empty.ts` | fallback |

### 2.8 Third-party apps (`3rdparties`)

Contract: `LIB/3rdparties/thirdparty.interface.ts` - `@ThirdParty({ identifier, title, description, position?: 'media' | 'media-library' | 'webhook', fields, installUrl? })` on a class extending `ThirdPartyAbstract` (`checkConnection(apiKey)`, `sendData(apiKey, data)`, extra named functions). Manager: `thirdparty.manager.ts`. Routes: `BE/api/routes/third-party.controller.ts` (`/third-party/list`, `/`, `/:id`, `/:id/submit`, `/function/:id/:functionName`, `/:id/import`, `/:identifier`).

| App | File | Position | Notes |
|---|---|---|---|
| HeyGen | `LIB/3rdparties/heygen/heygen.provider.ts` | `media` | AI avatar videos; API key per org |
| Reel.Farm | `LIB/3rdparties/reelfarm/reelfarm.provider.ts` | `media-library` | `listMedia`, `importMedia` of UGC videos |
| HubSpot | `LIB/3rdparties/hubspot/hubspot.provider.ts` | (none) | Installed from HubSpot through `installUrl`; `checkConnection` always false; OAuth handled in `OAuthService.completeHubspotInstall` and `GET /oauth/hubspot/callback`; env `HUBSPOT_APP_CLIENT_ID`, `HUBSPOT_APP_CLIENT_SECRET`, `HUBSPOT_OAUTH_CLIENT_ID` |

### 2.9 Notifications

| Channel | Where |
|---|---|
| In-app notifications | `LIB/database/prisma/notifications/notification.service.ts` (`inAppNotification`), `BE/api/routes/notifications.controller.ts`, public `GET /public/v1/notifications` |
| Email (immediate) | `EmailService.sendEmail` -> `sendSingleEmailWorkflow` |
| Email digest (hourly batch per org) | `inAppNotification(..., digest = true)` -> `digestEmailWorkflow` |
| User preferences honored | `sendSuccessEmails`, `sendFailureEmails`, `sendStreakEmails` (read in workflows) |
| Outbound webhooks on publish | see 5.3 |

### 2.10 Tracking, attribution, monitoring, security

| Integration | Where | Config |
|---|---|---|
| Sentry (backend + orchestrator + frontend) | `LIB/sentry/initialize.sentry.ts`, `sentry.exception.ts`; called first in `BE/main.ts` and `ORCH/main.ts`; `@sentry/nextjs`/`@sentry/react` in root `package.json` | `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_SPOTLIGHT` |
| Meta Conversions API (server-side pixel) | `LIB/track/track.service.ts`, events in `LIB/user/track.enum.ts` (ViewContent, CompleteRegistration, InitiateCheckout, StartTrial, Purchase); `POST /public/t` | `FACEBOOK_PIXEL_ACCESS_TOKEN`, `NEXT_PUBLIC_FACEBOOK_PIXEL` |
| Attribution provider contract | `LIB/services/attribution/attribution.provider.interface.ts` (`@AttributionProvider`, `lead`, `purchase`, `queryParam`), manager and service alongside | - |
| LeadJourney | `LIB/services/attribution/providers/leadjourney.provider.ts` | `LEADJOURNEY_POSTBACK_URL`, `LEADJOURNEY_POSTBACK_SECRET` |
| DataFast | `BE/services/auth/auth.service.ts` (~line 227) | `DATAFAST_API_KEY` |
| Plausible, Google Tag Manager, Facebook Pixel (frontend) | `apps/frontend/src/app/(app)/layout.tsx` | `NEXT_PUBLIC_GTM_ID`, `NEXT_PUBLIC_FACEBOOK_PIXEL` |
| Chatbase SSO token | `BE/api/routes/users.controller.ts` `GET /user/chatbase-token` (path prefix inferred) | `CHATBASE_TOKEN` |
| reCAPTCHA | `LIB/database/prisma/posts/posts.service.ts` (~line 1725) | `RECAPTCHA_SECRET_KEY` |
| Token encryption at rest | `LIB/services/encryption.service.ts`, `LIB/encryption/local.provider.ts`, `aws.kms.provider.ts`, `empty.provider.ts` | `ENCRYPTION_PROVIDER`, `ENCRYPTION_KEY`, `ENCRYPTION_KMS_*`, `ENCRYPTION_READ_ONLY` |
| Redis | `LIB/redis/redis.service.ts` (`ioRedis`) | `REDIS_URL`; also throttler storage |
| Rate limiting | `BE/app.module.ts` (`ThrottlerModule`, 1 hour window, limit `API_LIMIT` or 90), guards in `LIB/throttler/throttler.provider.ts` | `API_LIMIT` |
| Canva app origin (CORS) | `BE/main.ts` | `CANVA_APP_ORIGIN` |
| Login providers | `BE/services/auth/providers/` - GitHub, Google, Apple, Farcaster, Wallet, generic OAuth (`oauth.provider.ts`) | `GITHUB_CLIENT_*`, `YOUTUBE_CLIENT_*` (Google), `APPLE_APP_BUNDLE_ID`, `NEYNAR_SECRET_KEY` |

---

## 3. Orchestrator (Temporal)

### 3.1 Setup

- App: `ORCH/main.ts` (health check HTTP on `ORCHESTRATOR_PORT`, default 3002), `ORCH/app.module.ts`, `ORCH/health.controller.ts`.
- Temporal module: `LIB/temporal/temporal.module.ts` (`getTemporalModule(isWorkers, workflowsPath, activityClasses)`), connection from `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, `TEMPORAL_TLS`, `TEMPORAL_API_KEY`.
- Task queues:
  - `main`: runs all workflows and general activities.
  - One activity-only queue per provider whose identifier has no `-` (queue name = `identifier.split('-')[0]`; so `linkedin-page` shares `linkedin`, `instagram-standalone` shares `instagram`, `tiktok-business` shares `tiktok`), concurrency = provider `maxConcurrentJob` / `WORKER_CONCURRENCY_DIVIDER`.
  - `email` (priority, 3/s) and `email-bulk` (2/s): `LIB/temporal/email.queues.ts`.
  - `EXCLUDE_QUEUE` env removes queues from a worker server.
- Search attributes `organizationId`, `postId`: `LIB/temporal/temporal.search.attribute.ts`, auto-registered by `LIB/temporal/temporal.register.ts` (skipped when `TEMPORAL_TLS=true`).
- Heartbeat helper: `LIB/temporal/temporal.heartbeat.ts`.
- Signals: `poke` (defined inside post workflows), `email` (`ORCH/signals/email.signal.ts`), `sendEmail` (`ORCH/signals/send.email.signal.ts`).

### 3.2 Workflows (25 exported workflow functions, registry `ORCH/workflows/index.ts`)

| Workflow | File | Triggered by | What it does |
|---|---|---|---|
| `postWorkflowV101` ... `postWorkflowV111` (11 older versions) | `ORCH/workflows/post-workflows/post.workflow.v1.0.1.ts` ... `v1.1.1.ts` | No longer started by current code; kept registered for runs already in flight (inferred) | Older revisions. v1.0.1 uses `refreshToken` + `postSocial`; v1.0.2-v1.0.5 use `refreshTokenWithCause` + `postSocial`; v1.0.6+ use `postSocialPending` + `checkPostStatus` + `finalizePost`; v1.0.7+ add heartbeat-timeout handling |
| `postWorkflowV112` (current) | `ORCH/workflows/post-workflows/post.workflow.v1.1.2.ts` | `PostsService.startWorkflow` (`LIB/database/prisma/posts/posts.service.ts` ~line 955; workflowId `post_{postId}`, terminates running workflows for the post first, skips DRAFT); hourly sweep `searchForMissingThreeHoursPosts` via `signalWithStart` + `poke`; itself as a child for repeat posts | Loads post; sleeps until `publishDate`; checks channel (`refreshNeeded`, `disabled`); publishes main post on the provider queue (`postSocialPending`), polls `checkPostStatus` every 20s up to 90 checks, `finalizePost`; posts comments/thread items with per-item delay; refreshes token on `refresh_token` failures; sets state / error and in-app notification; `sendWebhooks`; runs internal plugs and global plugs (sorted by delay, `totalRuns`); for `intervalInDays` starts a child `postWorkflowV112` with `postNow: true` (`parentClosePolicy: ABANDON`) |
| `autoPostWorkflow` | `ORCH/workflows/autopost.workflow.ts` | `AutopostService.processCron` when an autopost is created/activated (`LIB/database/prisma/autopost/autopost.service.ts`; workflowId `autopost-{id}`, `USE_EXISTING`) | Loop: `autoPost(id)` then sleep 1 hour; continue-as-new every 24 loops. `autoPost` loads the RSS/XML url, and if there is a new item generates a description (and optional picture) with OpenAI and schedules a post |
| `digestEmailWorkflow` | `ORCH/workflows/digest.email.workflow.ts` | `NotificationService.inAppNotification(..., digest=true)` via `signalWithStart` (workflowId `digest_email_workflow_{orgId}`, signal `email`) | Collects notifications for 1 hour, then emails each org user according to success/failure preferences; continue-as-new |
| `missingPostWorkflow` | `ORCH/workflows/missing.post.workflow.ts` | `InfiniteWorkflowRegister.onModuleInit` when `RUN_CRON` is set (`LIB/temporal/infinite.workflow.register.ts`; workflowId `missing-post-workflow`) | Every hour runs `searchForMissingThreeHoursPosts`, which pokes/starts `postWorkflowV112` for QUEUE posts that were missed; continue-as-new every 24 loops |
| `sendSingleEmailWorkflow` | `ORCH/workflows/send.email.workflow.ts` | `EmailService.sendEmail` (workflowId `send_email_{uuid}`) | Sends one email on the `email` (priority) or `email-bulk` queue |
| `sendEmailWorkflow` (deprecated) | `ORCH/workflows/send.email.workflow.ts` | Not started anymore (code comment); kept to drain the old `send_email` queue | Signal-driven email queue with 700 ms spacing |
| `refreshTokenWorkflow` | `ORCH/workflows/refresh.token.workflow.ts` | `RefreshIntegrationService.startRefreshWorkflow` for providers with `refreshCron` (workflowId `refresh_{integrationId}`, `TERMINATE_EXISTING`) | Sleeps until `tokenExpiration`, re-checks the channel, refreshes the token, loops |
| `streakWorkflow` (v1) | `ORCH/workflows/streak.workflow.ts` | Not started by current code (inferred); patched to hand over to V2 | Marks streak start, reminder email at 22h, ends streak at 24h |
| `streakWorkflowV2` | `ORCH/workflows/streak.workflow.ts` | `PostActivity.postSocialInternal` after a successful publish (`ORCH/activities/post.activity.ts` ~line 497; workflowId `streak_{organizationId}`) | Sets `streakSince`; wakes when the last post is a day old; if no newer post, sends "Streak Ended" email (respecting `sendStreakEmails`) and ends the streak |
| `generateVideoWorkflow` | `ORCH/workflows/generate.video.workflow.ts` | `MediaService` (`LIB/database/prisma/media/media.service.ts` ~line 589) | Runs `generateVideo` once (no retry, 40 min timeout) because it consumes a credit |
| `processMediaWorkflow` | `ORCH/workflows/process.media.workflow.ts` | `MediaService` (~line 202) on upload with adjust | Submits a normalization job to the RunPod media service, polls every 5s up to 1 hour, records failure |
| `clippingWorkflow` | `ORCH/workflows/clipping.workflow.ts` | `ClippingService` (`LIB/database/prisma/clipping/clipping.service.ts` ~line 275) | Analyse/ingest source video, optional transcription (Deepgram), pick clips (OpenAI), one child workflow per clip, create draft posts, finish / fail (with refund per comments) |
| `clippingClipWorkflow` | `ORCH/workflows/clipping.workflow.ts` | Child of `clippingWorkflow` (workflowId `clipping_clip_{clipId}`) | Fetch clip, caption, render; failure recorded on the clip only |
| `encryptTokensWorkflow` | `ORCH/workflows/encrypt.tokens.workflow.ts` | Manually (Temporal UI / CLI, queue `main`) per code comment | Pages through channels encrypting tokens stored before encryption was enabled |

Versioning in place: post workflows are versioned by file and function name (12 versions, only V112 started); streak has V1/V2; several workflows use `patched(...)` markers (`reminder`, `streak-last-post`, `missing-post-continue-as-new`, `autopost-continue-as-new`).

### 3.3 Activities (7 classes; 45 methods decorated with `@ActivityMethod`, plus 1 undecorated method used as an activity)

| Class / file | Methods |
|---|---|
| `PostActivity` - `ORCH/activities/post.activity.ts` (20) | `getIntegrationById`, `searchForMissingThreeHoursPosts`, `updatePost`, `getPost`, `getPostsList` (both check subscription when `STRIPE_SECRET_KEY` set), `isCommentable`, `postComment`, `postSocial`, `postSocialPending`, `checkPostStatus`, `finalizePost`, `inAppNotification`, `globalPlugs`, `changeState`, `internalPlugs`, `sendWebhooks`, `processPlug`, `processInternalPlug`, `refreshToken`, `refreshTokenWithCause` |
| `AutopostActivity` - `ORCH/activities/autopost.activity.ts` (1) | `autoPost` |
| `EmailActivity` - `ORCH/activities/email.activity.ts` (5) | `sendEmail` (sync send), `sendEmailAsync` (starts single-email workflow), `getUserOrgs`, `setStreak`, `getLastPublishDate` |
| `IntegrationsActivity` - `ORCH/activities/integrations.activity.ts` (2 decorated + 1) | `getIntegrationsById`, `encryptStoredTokens`; `refreshToken` is defined without `@ActivityMethod` but is called by `refreshTokenWorkflow` |
| `VideoActivity` - `ORCH/activities/video.activity.ts` (1) | `generateVideo` |
| `MediaActivity` - `ORCH/activities/media.activity.ts` (3) | `submitMediaProcessing`, `checkMediaProcessing`, `failMediaProcessing` |
| `ClippingActivity` - `ORCH/activities/clipping.activity.ts` (13) | `submitClippingAnalyse`, `checkClippingAnalyse`, `transcribeClipping`, `pickClippingClips`, `submitClipFetch`, `checkClipFetch`, `captionClip`, `submitClipRender`, `checkClipRender`, `failClip`, `createClippingDrafts`, `finishClipping`, `failClipping` |

---

## 4. Cron jobs, queues and workers elsewhere

| Item | Where | Notes |
|---|---|---|
| Recurring jobs | Temporal only | No `@Cron`, `@Interval`, BullMQ or node-cron usage found in `apps/backend`, `apps/orchestrator`, `apps/commands`, `libraries` (the only `setInterval` is the activity heartbeat). The "cron" is `missingPostWorkflow`, gated by `RUN_CRON` |
| CLI commands (`apps/commands`, `nestjs-command`) | `apps/commands/src/tasks/refresh.tokens.ts` (`refresh`: refresh all tokens needing refresh), `configuration.ts` (`config:check`: validate .env), `agent.run.ts` (`run:agent`: run generator graph with "hello") | Manual invocation |
| `/monitor/queue/:name` | `BE/api/routes/monitor.controller.ts` | Static "healthy" response |
| Browser extension | `apps/extension` (manifest v3, version 2.0.0) | Background service worker reads cookies for registered cookie providers (only Skool, `apps/extension/src/providers/list/skool.provider.ts`), uses `alarms` for periodic cookie refresh, talks to pages on `localhost` and `*.postiz.com`; backend endpoint `POST /integrations/extension-refresh` (`BE/api/routes/no.auth.integrations.controller.ts`) |
| Docker compose services | `docker-compose.yaml`, `docker-compose.dev.yaml` | Postgres, Redis, Temporal (auto-setup + UI + admin tools, own Postgres + Elasticsearch), Sentry Spotlight |

There is no `apps/workers`, `apps/cron` or `apps/cli` folder; apps present: `backend`, `commands`, `extension`, `frontend`, `orchestrator`, `sdk`.

---

## 5. Public surface for external developers

### 5.1 Public API (`/public/v1`)

File: `BE/public-api/routes/v1/public.integrations.controller.ts`; module `BE/public-api/public.api.module.ts`; auth `BE/services/auth/public.auth.middleware.ts`.

Auth: `Authorization` header with the organization API key, or an OAuth app token starting with `pos_`. When `STRIPE_SECRET_KEY` is set a subscription is required. Headers `x-postiz-org` (super-admin org override, not for OAuth tokens) and `x-postiz-include-deleted`. Controllers are not mounted when `MCP_ONLY` is set.

| Method | Path |
|---|---|
| POST | `/upload`, `/upload-from-url` |
| GET | `/find-slot/:id` |
| GET / POST | `/posts` |
| DELETE | `/posts/:id`, `/posts/group/:group` |
| GET | `/posts/:id/missing` |
| PUT | `/posts/:id/settings`, `/posts/:id/attachments`, `/posts/:id/status`, `/posts/:id/release-id` |
| GET | `/is-connected`, `/me`, `/users`, `/groups`, `/notifications` |
| GET | `/media`, `/media/:id/status` |
| GET | `/integrations`, `/integration-settings/:id`, `/social/:integration` |
| POST | `/integrations/connect`, `/integration-trigger/:id` |
| DELETE | `/integrations/:id` |
| GET | `/analytics/:integration`, `/analytics/post/:postId` |
| POST | `/generate-video`, `/video/function` |
| POST / GET | `/clipping`; GET `/clipping/:id` |
| GET | `/debug/posts/:id`, `/debug/account`, `/debug/channels`, `/debug/activity` |
| POST | `/credits/reset` |

### 5.2 MCP server

File: `LIB/chat/start.mcp.ts`, started from `BE/main.ts` (`startMcp(app)`). Server name "Postiz MCP", protocol version `2026-07-28`, built on `@mastra/mcp`.

| Endpoint | Auth | Notes |
|---|---|---|
| `/mcp` | Bearer token (API key, `pos_` OAuth token; `psh_` self-hosted relay token) | Full toolset + agent |
| `/mcp/:id` | API key in path (inferred) | Full toolset |
| `/sse/:id`, `/message/:id` | API key in path (inferred) | Legacy SSE transport |
| `/mcp-oauth`, `/mcp-oauth-dynamic` | OAuth (dynamic client registration) | Directory-facing, no agent tool |
| `/mcp-oauth-chatgpt` | OAuth with static OpenAI client (`OPENAI_OAUTH_CLIENT_ID`), OIDC email claims | ChatGPT app |
| `/mcp-oauth-claude` | OAuth | Hides AI media generation and clipping tools |
| `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/.well-known/openid-configuration`, `/.well-known/openai-apps-challenge`, `/.well-known/muse-challenge` | - | Discovery / challenges (`OPENAI_APP_CHALLANGE`, `MUSE_CHALLENGE`) |

Scopes: `mcp:read`, `mcp:write` (+ `openid`, `email` when the OpenAI client id is set).
MCP Apps widgets (`ui://` resources): Upload Media (`LIB/chat/ui/upload.widget.ts`), Video Clipping (`LIB/chat/ui/clipping.widget.ts`, only when clipping is enabled); backed by `BE/api/routes/media.widget.controller.ts` and `clipping.widget.controller.ts`.
Self-hosted relay: `LIB/chat/mcp.relay.service.ts` (cloud MCP relays to a self-hosted instance; `MCP_SELF_HOSTED_RELAY=true`, `POST /oauth/authorize/self-hosted`).

Tools (`LIB/chat/tools/tool.list.ts`, 26): `integrationList`, `groupList`, `integrationConnectTool`, `integrationSchema`, `triggerTool`, `schedulePostTool`, `postsListTool`, `postSettingsTool`, `postAttachmentsTool`, `deletePostTool`, `integrationAnalyticsTool`, `postAnalyticsTool`, `generateVideoOptions`, `videoFunctionTool`, `generateVideoTool`, `videoStatusTool`, `clippingTool`, `clippingStatusTool`, `clippingWidgetTicketTool`, `generateImageTool`, `uploadFromUrlTool`, `mediaListTool`, `mediaStatusTool`, `uploadWidgetTool`, `uploadWidgetTicketTool`, `uploadWidgetStatusTool`. Tool contract: `LIB/chat/agent.tool.interface.ts`.

Root file `chatgpt-app-submission.json` exists (ChatGPT app submission metadata, content not read).

### 5.3 Outbound webhooks

- CRUD: `BE/api/routes/webhooks.controller.ts` (`GET/POST/PUT /webhooks`, `DELETE /webhooks/:id`, `POST /webhooks/send` test); service `LIB/database/prisma/webhooks/webhooks.service.ts`; DTOs in `LIB/dtos/webhooks/` (includes `ssrf.safe.dispatcher`).
- Delivery: `PostActivity.sendWebhooks` after a post is published - `POST` JSON of the post (`getPostByForWebhookId`) to each org webhook, optionally filtered by channel; best-effort, no retry, no signature header in the code read.
- Only one event exists: post published (inferred - no other caller of the webhooks list was found).

### 5.4 OAuth apps (Postiz as OAuth provider)

- Developer app management (one app per org): `BE/api/routes/oauth-app.controller.ts` (`GET/POST/PUT/DELETE /user/oauth-app`, `POST /user/oauth-app/rotate-secret`).
- Authorization server: `BE/api/routes/oauth.controller.ts` (`POST /oauth/register` dynamic client registration, `GET/POST /oauth/authorize`, `POST /oauth/authorize/self-hosted`, `POST /oauth/token`, `GET/POST /oauth/userinfo`, `GET /oauth/hubspot/callback`).
- User-side approvals: `BE/api/routes/approved-apps.controller.ts` (`GET /user/approved-apps`, `DELETE /user/approved-apps/:id`).
- Service: `LIB/database/prisma/oauth/oauth.service.ts` (authorization codes, token exchange, refresh, `pos_` access tokens, `DCR_VERIFIED_DOMAINS`).
- Frontend consent branding: `NEXT_PUBLIC_POSTIZ_OAUTH_DISPLAY_NAME`, `NEXT_PUBLIC_POSTIZ_OAUTH_LOGO_URL`.

### 5.5 Other externally callable endpoints

| Endpoint | File | Notes |
|---|---|---|
| `POST /public/agent` | `BE/api/routes/public.controller.ts` | Guarded by `AGENT_API_KEY`; inserts a post into the generator knowledge (`AgentGraphInsertService.newPost`) |
| `GET /public/posts/:id`, `GET/POST /public/posts/:id/comments` | same | Public post preview and comments |
| `GET /public/stream` | same | (purpose not read) |
| `POST /enterprise/create-user`, `/enterprise/url`, `/enterprise/delete-channel` | `BE/api/routes/enterprise.controller.ts` | JWT-signed params for embedding SaaS partners |
| `POST /integrations/public/provider/:id/connect`, `GET/POST /integrations/public/connect/:token` | `BE/api/routes/no.auth.integrations.controller.ts` | Connect-a-channel links for people without an account |

### 5.6 SDK / CLI packages

| Package | Where | Notes |
|---|---|---|
| `@postiz/node` v1.0.8 | `apps/sdk` (`src/index.ts`, built with tsup) | Methods: `post`, `postList`, `upload`, `integrations`, `deletePost` against `/public/v1` |
| Agent CLI | Not in this repo | README links to `https://postiz.com/agent` ("AI Agents CLI"); no CLI source folder found |
| Browser extension | `apps/extension` | See section 4 |

---

## 6. Counts

- Social providers registered: 35 (+1 unregistered class, `mastodon-custom`).
- Other integrations (distinct external services / pluggable providers listed in section 2): 36 - OpenAI, LangChain/LangGraph, Tavily, Mastra, CopilotKit, fal.ai, ElevenLabs, Evolink (Seedance), HeyGen, Deepgram, RunPod media service, Polotno, Cloudflare R2, local storage, Resend, Nodemailer/SMTP, AWS SES, Beehiiv, Listmonk (newsletter), Stripe, RevenueCat, Dub, Short.io, Kutt, LinkDrip, Reel.Farm, HubSpot, Sentry, Meta Conversions API / Pixel, LeadJourney, DataFast, Plausible, Google Tag Manager, Chatbase, reCAPTCHA, AWS KMS. (Not counted: Redis, Temporal, Postgres, login providers GitHub / Google / Apple / Farcaster / Wallet / generic OAuth, Canva CORS origin.)
- Temporal workflows: 25 exported workflow functions (12 post-workflow versions + 13 others); 13 workflow families when versions are collapsed (post, autopost, digest email, missing post, single email, legacy email queue, refresh token, streak V1/V2, generate video, process media, clipping, clipping clip, encrypt tokens).
- Activities: 7 classes, 45 decorated activity methods (+1 undecorated `IntegrationsActivity.refreshToken`).

---

## 7. Unclear / not verified

1. `IntegrationsActivity.refreshToken` (`ORCH/activities/integrations.activity.ts`) has no `@ActivityMethod()` decorator although `refreshTokenWorkflow` proxies it; whether `nestjs-temporal-core` still registers it was not verified.
2. Content types for providers without a `@Rules` text (marked "(inferred)" in the table) were derived from settings DTO fields and media handling, not from a full read of each `post()` implementation; Dribbble's `analytics` body was not read.
3. The older post workflows (V101-V111) and `streakWorkflow` v1 appear to be kept only for in-flight runs; no current start site was found, but running production history was not checked.
4. Outbound webhooks: only the post-published delivery was found; no signing, retry or event-type model was seen, and `webhooks.service.ts` limits were not read.
5. Model identifiers in code (`gpt-6.2-sol`, `chatgpt-image-latest`) and several endpoints' exact behavior (`/public/stream`, `/mcp/:id` and `/sse/:id` auth, `RESTRICT_UPLOAD_DOMAINS`, generic OAuth login provider env) were recorded as written or left unread; the agent CLI referenced in the README is not in this repository.
