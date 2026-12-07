# MCP Assistant (Claude runs Postiz end to end) + in-app documentation — Design Spec

**Date:** 2026-12-07
**Branch:** `feat/mcp-assistant` (from `dev` at `5dbf8a2f`)
**Related specs:** `2026-12-04-campaign-approvals-design.md` (Approvals queue), `2026-12-04-ads-design.md`
(Ads, groups A–C), Brand Hub (merged in `dev`).

## 1. Intent

A client of Postiz connects Claude (claude.ai connector, Claude Desktop or Claude Code) to Postiz through
the MCP that already exists, and runs their organization from the conversation:

1. Claude first checks whether the organization is set up, and walks the client through what is missing,
   in this order: **brand**, then **social channels**, then **ad accounts**.
2. Claude reads the brand (voice, positioning, audience, products, logos, colors, fonts, design examples
   and design rules) and **creates the art** of the posts: a composed piece with the logo, colors and text
   of the brand, following the brand's design examples and rules.
3. Claude sends the art to Postiz, **creates posts** and gets them approved (in the conversation, with a
   double confirmation) or leaves them **awaiting** in the Approvals queue.
4. Claude **creates ad campaigns**, which only an admin approves, in the app.
5. Claude answers questions about **post and channel metrics** and **ad metrics**, **pauses** ads (double
   confirmation) and **proposes improvements** to ads (admin approves).

Alongside: an **in-app documentation** of every feature built in this fork (Brand Hub, Approvals, Ads,
Sales, MCP, plus the upstream features), structured like https://docs.postiz.com, including an **MCP
guide**: a reference page listing everything the MCP can do, what is coming, and the connection commands.

**Who it is for (user decision):** the client configuring and running **their own** organization, not an
agency operating many clients. **One organization per conversation** (user decision) — this already
matches the MCP: an OAuth token or an API key belongs to one organization. No "switch organization" tool.

**Why:** the client should be able to get Postiz set up and producing on-brand content without learning
every screen; the documentation lets them see what the assistant (and the app) can do.

## 2. Goals, non-goals, anti-goals

**Goals**
- A client with an empty organization reaches "brand filled, channels connected, ad account connected"
  by talking to Claude, with Claude handing out the OAuth links it cannot complete itself.
- Every post Claude publishes or schedules was approved by a person: in the conversation (double
  confirmation) or in the Approvals queue.
- No ad campaign leaves Postiz without an admin approving it in the app.
- Claude's art follows the brand's logos, colors, fonts, examples and rules.
- The client can read, inside Postiz, what the MCP can do and how to connect it.

**Non-goals**
- Approving ad campaigns or changing the spending limit through the MCP (Ads spec §5: the agent never
  approves and never changes a limit).
- Completing a platform's OAuth inside the conversation (the client clicks the link).
- A separate hosted documentation site (Mintlify). Markdown is kept portable so it can move later.
- A design editor (Polotno templates rendered on the server — rejected, needs a headless browser).

**Anti-goals (a failure even if it works)**
- A post goes out that nobody approved, or Claude "approves" on the first "yes".
- Claude approves, starts or resumes an ad campaign, or raises spend.
- The MCP becomes a way around a permission the app enforces (brand editing, approvals, ads).
- The server fetches arbitrary URLs while rendering art (SSRF).
- Documentation that describes something not deployed: "coming soon" items are marked as such.

## 3. Constraints (CLAUDE.md and codebase)

- Tools follow `AgentToolInterface` (`libraries/nestjs-libraries/src/chat/agent.tool.interface.ts`) and are
  registered in `tools/tool.list.ts`; they call services, never repositories or Prisma directly.
  Backend layers: DTO → Controller → Service → Repository; server logic in `libraries/nestjs-libraries`.
- The same tool instances serve the in-app agent chat and every MCP endpoint (`start.mcp.ts`). The
  Claude directory endpoint hides AI media generation tools (`claudeHiddenTools`); new tools must decide
  whether they belong there (SVG rendering is not AI generation, so it stays visible).
- `destructive: true` tools get `requireApproval` in the app chat only (`requireApprovalInChat`); MCP hosts
  have no such gate, hence the server-side two-step confirmation below.
- Temporal: no change to existing workflows or activity parameters. Scheduling and campaign approval
  reuse existing service paths.
- Prisma only, no raw SQL. Schema changes are additive (new enum value, new nullable column).
- Never return raw `Integration`/`User` rows; tool outputs carry only the fields Claude needs.
- Exposing stored fields to MCP is a data-exposure decision. Exposed by this spec, with user agreement:
  brand design examples and design rules (new) — to Claude only (MCP tools and the in-app agent), **not**
  to the public v1 brand-context endpoint nor the brand export (builder call, smallest exposure; see §9);
  ad campaign status/budget/results of the connected organization (admins only); approvals awaiting in
  that organization. Nothing else new.
- **No tool receives a user today.** `start.mcp.ts` `resolveAuth` returns only the organization, even for
  OAuth tokens (`OAuthAuthorization.userId` exists), and the in-app chat sets only the organization. This
  spec needs the user on the OAuth MCP path and in the in-app chat (passed through the async storage /
  request context next to the organization). API-key connections stay without a user.
- Frontend: Tailwind 3 with the `new*` tokens (no `--color-custom*`), SWR hooks one per hook via
  `useFetch`, no new npm UI components. `marked` (already a dependency) renders the documentation.
- Ads tools depend on C1 (merged in `dev`, `97cd9a23`) and C2 (metrics; done on `feat/ads-c2-metrics`,
  waiting for the merge). "Improve ads" depends on C5 (V2 proposals, not started).

## 4. Approaches considered

### 4.1 How the art reaches Postiz — **both A and B, the client chooses (user decision)**

- **A. SVG rendered by the server.** Claude writes the piece as SVG (light text) using the brand's logo
  URLs, colors and fonts; a new tool sends the SVG to Postiz, which renders a PNG with `sharp` (already a
  dependency) and stores it in the media library. Works in claude.ai, Desktop and Code. Cost: brand fonts
  must be available to the renderer on the server/Docker.
- **B. Claude produces the PNG, the client uploads it.** Claude makes the image where it can produce files
  and the client uploads it with the existing upload widget (`uploadWidgetTool`). No server work; one
  manual step per art; only where Claude can produce files.
- Rejected: Polotno templates rendered on the server (needs a headless browser); sending the PNG as
  base64 through the tool call (images are too large to pass through the conversation).

When the client asks for art, Claude offers the two ways ("Postiz builds the image from my design" /
"I make the image and you upload it") and follows the choice for the rest of the conversation.

### 4.2 Where the documentation lives — **A, inside Postiz (user decision)**

- **A. In-app help route**, markdown files versioned in the repo, rendered with `marked`, sections
  mirroring docs.postiz.com. Ships with each deploy, so it never describes what is not live; the MCP guide
  shows the connection URLs of the client's own instance.
- **B. Separate Mintlify site** like docs.postiz.com. Rejected: account, hosting, separate deploy, drifts
  from the app. Markdown stays plain so it can be moved to Mintlify later.

### 4.3 Approval model — **option 3 (user decision)**

- **Posts:** approved by the client in the conversation, with a double confirmation; if not approved on
  the spot, they wait in the Approvals queue and can be approved later in the app or in another
  conversation.
- **Ads:** created by Claude, approved only by an admin in the app.
- (Considered: everything in the app queue — slower for the client; everything in the conversation —
  lets an agent release ad spend.)

## 4.4 Permissions (user decisions, 2026-12-07)

| Action through the MCP | OAuth connection, admin (ADMIN/SUPERADMIN) | OAuth connection, other member | API-key connection (no user) |
|---|---|---|---|
| Read setup status, brand, channels, media, posts, post analytics | yes | yes | yes |
| Create drafts, render/upload art, send a post to the Approvals queue (awaiting) | yes | yes | yes |
| Approve a post in the conversation (schedule/now), approve an awaiting post | yes | no → it goes to the queue as awaiting | no → it goes to the queue as awaiting |
| Edit the Brand Hub | per Brand Editor grant, as in the app | per Brand Editor grant | no |
| Ads: list, results, draft, pause | yes (pause with the two-step confirmation) | no (Claude says an admin is needed) | no |
| Ads: approve, start, resume, change the limit | never (app only) | never | never |

Approving a post in the conversation follows the same rule as `/approvals`
(`CampaignsRepository.deciderOrgIds`), so the MCP is never a way around it.

## 5. Delivery order (each stage gets its own implementation plan)

1. **Documentation + MCP guide** (marks not-yet-built tools as "coming soon").
2. **Setup status and onboarding** (brand, channels, ad accounts).
3. **Posts with approval** (in the conversation, or awaiting in the queue).
4. **Art**: design examples and rules in the Brand Hub, SVG rendering, the two-way choice.
5. **Ads through the MCP**: list, draft (to admin approval), pause; metrics once C2 is merged; improve
   once C5 exists.

Each stage updates the documentation (moves its tools from "coming soon" to available).

## 6. Stage 1 — in-app documentation and the MCP guide

- **Route:** `/help` inside the app shell (`apps/frontend/src/app/(app)/(site)/help/...`), visible to every
  role, written in pt-BR, with a left index of sections and one page per topic (`/help/[...slug]`). Linked from the menu
  (help entry) and from the MCP area of the API settings (`components/public-api/public.component.tsx`).
- **Content:** markdown files in the repo, one per page, grouped like docs.postiz.com: Getting started,
  Concepts, Channels, Composer and posts, Calendar, Approvals, Analytics, Media library, Brand Hub, Ads,
  Sales, Automations (plugs, auto-post, webhooks), Agents and AI, Clipping, Settings and team, MCP
  (Introduction, Connect to Claude, What the MCP can do, Examples), Public API (pointer). Page shape like
  docs.postiz.com: `#` title, one-line summary, `##` sections, numbered steps, tables, code blocks,
  NOTE/WARNING/TIP callouts.
- **Rendering:** `marked` to HTML, styled with Tailwind typography matching the app; content is ours (repo),
  but headings get anchors and external links open in a new tab.
- **MCP guide — "What the MCP can do":** a table per area (Setup, Brand, Channels, Media and art, Posts
  and approvals, Analytics, Ads, Video/clipping) with: action in plain words, example request to Claude,
  tool name, status (**Available** / **Coming soon**), and any confirmation it asks for. Generated from a
  single source the builder chooses (a typed list in the frontend, or the markdown table itself) — not
  from the live tool list, because "coming soon" tools do not exist on the server yet.
- **MCP guide — "Connect to Claude":** claude.ai custom connector (the OAuth MCP URL of this instance),
  Claude Desktop (`claude_desktop_config.json`), Claude Code (`claude mcp add postiz --transport http
  <url>`), API key variant; URLs are built from the instance's backend URL at render time, with a copy
  button. First thing to ask Claude: "Set up my Postiz" / "Is my Postiz ready?".
- **Status of every feature built in this fork** is described as it is on `dev` at the time of writing;
  pages for features on unmerged branches say "coming soon".

## 7. Stage 2 — setup status and onboarding

- **`setupStatusTool`** (read-only): for the connected organization returns
  - brand: which parts are filled (voice, positioning, audience, visual identity colors/fonts, logos,
    products, design examples/rules once stage 4 ships), with what is missing;
  - social channels: connected ones (name, platform, `disabled`/`refreshNeeded`), none → "connect";
  - ad accounts: per platform (Meta, Google) connected / expired / none; spending limit set or not;
  - `nextStep`: the first missing step in the order brand → channels → ad accounts;
  - a link to the documentation.
- **Conversation start:** Claude calls `setupStatusTool` at the start of each conversation and onboards
  only the missing steps. Carried by the MCP server instructions if `@mastra/mcp` supports them (builder
  checks), otherwise by the tool description of `setupStatusTool` and of `brandContextTool`.
- **Brand writing tools:** Claude interviews the client and writes the Brand Hub through the existing
  brand-hub services and DTOs (voice, positioning, audience, visual identity colors and fonts, products,
  logos and elements from a URL or from the upload widget). Same permission as the app: the Brand Editor
  grant (`BrandEditorGrant`) of the connected user. Builder decides the split (one tool per Brand Hub
  section is the expected shape). Each write shows Claude a summary of what was saved.
- **Social channels:** existing `integrationConnectTool` (link) + `integrationList` (check it arrived).
- **Ad accounts:** a tool returning the link to the Ads Connections screen / platform OAuth start for
  Meta or Google, and the ad-account list (connected, expired, currency). Admin only (§4.4); for others
  `setupStatusTool` reports the step as "needs an admin" instead of listing accounts.
- **Brand writing** needs an OAuth connection (a user) and the Brand Editor grant; on an API-key
  connection Claude explains how to reconnect with OAuth (the claude.ai connector) or edit in the app.

## 8. Stage 3 — posts with approval

- **Two-step confirmation, enforced by the server:** a post tool called without a confirmation returns a
  **preview** (text per channel, media, channels, date/time, "approved" or "awaiting") and a short-lived
  **confirmation token** bound to the organization and to a hash of the exact payload. Only a second call
  with that token executes. The tool description tells Claude to send the second call only after the
  client explicitly confirms again in the conversation ("Confirm this post is approved and can be
  scheduled?"). If the client says up front "it is already approved", the second confirmation is still
  asked. If the payload changes, a new token is needed. (Builder may use MCP elicitation instead where the
  host supports it; the token path must work everywhere.)
- **Approved in the conversation:** the posts are created through the same service path as
  `integrationSchedulePostTool` (schedule or now), recorded as approved in the conversation by the
  connected user.
- **Not approved on the spot:** a Campaign is created in `AWAITING` (Approvals queue,
  `CampaignsService.create`), budget 0, with its channels; it appears in `/approvals` like any agent
  proposal. Approving it in the app schedules it as today.
- **Approving later in another conversation:** tools to list the organization's awaiting campaigns and to
  approve one (same two-step token), reusing `CampaignsService.approve` and its permission rules.
- Per-channel settings (e.g. a Pinterest board, a YouTube title) do not fit `CampaignChannel` today
  (`integrationId`, `kind`, `time`). Builder: refuse, for the queue, channels whose required settings are
  missing, with a clear message (approve now instead). Extending `CampaignChannel` is out of scope with
  the one-text-one-image rule above.
- **Existing `integrationSchedulePostTool` (user decision):** on the MCP endpoints, `schedule` and `now`
  require the same two-step token and the same approver rule (§4.4); `draft` stays free (it publishes
  nothing). In the in-app chat it keeps today's behavior (the chat already asks the human through
  `requireApproval`). This changes behavior for existing MCP users; the documentation and the tool
  description say so.
- **What an awaiting post can hold (user decision):** a Campaign version holds one copy and one image for
  all its channels, so a post sent to the queue is limited to one text and one image (plus channels and
  time). A post with different text per channel, several media or a thread cannot wait in the queue:
  Claude asks the client to approve it now (if they may) or to simplify it. Extending the queue is a later
  decision.

## 9. Stage 4 — art

- **Brand Hub additions (additive migration):**
  - `BrandFileSlot.DESIGN_EXAMPLE`: example posts/pieces that represent the brand (images), with an
    optional caption each (what it illustrates).
  - `BrandDna.designRulesMd` (nullable): written composition rules ("logo bottom right", "headline in
    uppercase", "max 2 colors per piece"), edited in the Visual Identity tab with who/when like the other
    sections.
  - Both are added to the brand context Claude reads (`brandContextTool` and `buildForAgent`): example
    URLs with captions, and the rules. `BrandContextService.build()` also feeds the public v1
    brand-context endpoint, the export and the revision diffs: the builder splits it so those surfaces do
    **not** get the new fields (builder call: smallest exposure).
  - Brand Hub UI: a "Design examples" grid (upload/remove, caption) and a "Design rules" editor in the
    Visual Identity tab, matching the existing Brand Hub look.
- **Way A — `renderArtTool`:** input SVG text (size cap, e.g. 1 MB), output size from a preset list per
  format (1080×1080, 1080×1350, 1080×1920, 1200×628) or explicit width/height within limits. The server:
  - allows images in the SVG only from the organization's media/brand storage origin or as `data:` URIs;
    anything else is refused with "upload it first with uploadFromUrlTool and use the media URL" (no
    arbitrary fetch);
  - makes the brand's fonts (Google Fonts families in the visual identity) available to the renderer
    (download once, cache on disk, register with fontconfig for `sharp`/librsvg), falling back to a
    default font and saying which font was missing;
  - renders PNG with `sharp`, saves it in the media library through the media service, and returns the
    media id, URL and the size.
  - Claude shows the result (URL) to the client before using it in a post.
- **Way B:** Claude produces the PNG where it can and calls the existing `uploadWidgetTool`; the client
  uploads it; Claude reads it with `uploadWidgetStatusTool`.
- Claude checks `mediaListTool` first for usable images, and may use others (public URLs uploaded with
  `uploadFromUrlTool`).

## 10. Stage 5 — ads

- **`adCampaignListTool`** (read-only): the organization's ad campaigns with status, budget, platforms
  and (after C2) results (spend, impressions, clicks, conversions, CPA/ROAS where available, limit state).
- **`adCampaignDraftTool`:** creates a campaign through the group B draft path (brief + Brand Hub +
  products) and puts it in the state that waits for an admin's approval in the app; returns a link to it.
  Never approves, never starts, never changes the limit.
- **`adCampaignPauseTool`:** pauses an active campaign through the existing pause path (which syncs Meta and
  Google via C1), with the two-step token of §8. Admins only, through OAuth (user decision, §4.4), logged
  with the user.
- All ads tools are admin-only like `AdsService` (`adminOrgs`); for anyone else Claude explains that an
  admin of the organization is needed.
- **Resume / improve:** Claude creates a proposal (new version) for an admin to approve in the app. Until C5
  exists these tools are "coming soon" in the guide; Claude explains what it would change in the
  conversation.
- **Metrics:** Postiz post/channel analytics through the existing `integrationAnalyticsTool` /
  `postAnalyticsTool`; ad metrics through `adCampaignListTool` once C2 is merged.

## 11. Builder calls made here (open to correction)

- Tool names follow the existing `xxxTool` camelCase style; final names are the builder's.
- `/help` as the documentation route. Documentation in **Portuguese (pt-BR) only** (user decision); tool
  names, commands and code stay as they are.
- `renderArtTool` stays visible on the Claude directory endpoint (it renders the client's own design; it
  is not AI generation).
- Confirmation tokens: short-lived (≈10 minutes), single use, stored where the codebase keeps similar
  short-lived tickets (the upload widget ticket pattern).

## 12. Decisions taken after the builder check (2026-12-07)

1. Existing `integrationSchedulePostTool` on MCP: schedule/now need the two-step token and an approver;
   drafts stay free (§8).
2. Approving in the conversation: admins only, through OAuth; others and API-key connections send to the
   queue (§4.4).
3. Ads tools: admins only (§4.4, §10).
4. Awaiting posts: one text and one image; richer posts are approved now or simplified (§8).
5. Documentation in Portuguese only (§6, §11).
6. Builder call: design examples and rules reach Claude only, not the public API nor the export (§9).

## 13. Left to the builder

- Exact tool split for brand writing; the source of truth for the MCP guide table; whether
  `@mastra/mcp` server instructions are available.
- Font handling details in Docker (fontconfig path, cache location, which weights to fetch).
- How "approved in the conversation" is recorded on the posts (existing field vs. a note) without
  changing the meaning of an existing column.
- Tests for each tool (permission, two-step token, organization scoping, SSRF refusal in rendering).
