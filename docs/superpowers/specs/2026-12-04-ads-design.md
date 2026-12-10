# Ads (paid media) — Design Spec

**Date:** 2026-12-04
**Design source:** Doop canvas `qgnn0tOIMN`, page `1NcZxoESI9` "Ads (paid media)"
(https://doop.design/c/qgnn0tOIMN?page=1NcZxoESI9), 35 frames. Read any frame with the Doop MCP
`get_frame` / `get_frame_screenshot` (agent_name "Claude"). Frame numbers below (`#5`) are the
numbers in the frame names ("Ads — 5 · New campaign").

## 1. Intent

Postiz gets a paid-media area. One campaign is written once (objective, budget, landing page,
audience, copies × assets) and runs on every ad platform the organization connected. Purchases are
confirmed by the organization's payment gateway, not by what the ad platforms claim, so ROAS is
honest, and the AI agent learns from honest numbers.

**Why it is built this way.** Today a person creates and approves every campaign by hand. Later the
AI agent will create campaigns, ad posts and schedules, and a human will decide them in the single
**Approvals** queue (which already exists for agent-proposed post campaigns). So Ads is built as a
**self-contained, manual feature first**: its own data, its own pages, its own approve action. When
the time comes, Approvals only *reads* what Ads already holds; nothing is duplicated.

**Delivery order (user decision):** group **A** (screens on local data), then **B** (the AI agent
drafts a campaign), then **C** (ad platform, payment gateway and Telegram integrations, telemetry,
alerts, V2 proposals). Each group ships working on its own.

## 2. Goals, non-goals, anti-goals

**Goals**
- A: list, create, edit, approve, pause and end ad campaigns; spending limits per organization;
  desktop and mobile, matching the Doop frames.
- B: "Draft with the AI agent" fills the same form from a brief and the Brand Hub, line by line,
  marking who wrote each line.
- C: campaigns really run on Meta and Google Ads; hourly results; purchases confirmed by Stripe /
  Pagar.me / Mercado Pago; leads confirmed by a webhook; ROAS alert; V2 proposals; hard spending
  limit; Telegram alerts; Approvals reads ad campaigns.

**Non-goals**
- No change to the existing Approvals feature (`Campaign`, `CampaignVersion`, `/approvals`) in A
  and B. The link to Approvals is the last step of C.
- No forecasting of ROAS (the design says so explicitly).
- No customer data from gateways or lead forms (no names, e-mails, card data).

**Anti-goals (a failure even if it "works")**
- A screen that shows a number Postiz did not measure. Before C, metrics read "—" with a reason;
  they are never invented, estimated or taken from the platforms' own purchase claims.
- A campaign labelled "Active" that is not actually running anywhere.
- Money spent beyond a spending limit because of something Postiz could have stopped.
- Platform-specific `if` branches in generic code (CLAUDE.md): Meta/Google/Stripe logic lives only in
  their provider classes.

## 3. Constraints (from CLAUDE.md and the codebase)

- Backend layers: DTO → Controller → Service → Repository; logic in `libraries/nestjs-libraries`,
  controllers in `apps/backend`. Prisma only, no raw SQL.
- Frontend: Vite React in `apps/frontend`, Tailwind 3 with the existing tokens (no `--color-custom*`),
  native components only, one SWR hook per fetch via `useFetch`, translations with `useT` /
  `t(key, default)`.
- Orchestrator: a workflow already on `origin/main` is never edited; activity parameters never
  change. All Ads workflows are new.
- Never return raw rows of credential-holding models; ad account / sales source tokens are never
  sent to the frontend.
- Webhook-invoked code (gateway orders, leads) never throws; failures are caught and logged.
- Server-side fetches of user URLs go through `getSsrfSafeDispatcher()`
  (`libraries/nestjs-libraries/src/dtos/webhooks/ssrf.safe.dispatcher.ts`).
- The Approvals feature is **not on `origin/main` yet**, so its schema may still change without a
  production migration. Ads tables are new and additive.
- Production has many users: every new column has a default or is nullable.

## 4. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| 1 | Own Ads model, wired into the Approvals card as soon as a campaign is sent | Variants get real ids (needed for per-variant telemetry); but Approvals has to learn a second kind of campaign now | Close, but couples Ads to Approvals before the AI needs it |
| 2 | Put ad fields into the existing `Campaign` | Fewer tables; every Campaign reader must branch on kind; variants live in JSON, so per-variant metrics have nothing to join to | Rejected |
| 3 | **Ads fully self-contained, manual approve inside Ads; Approvals reads Ads later** | No risk to Approvals now; one source of truth for later | **Chosen by the user** |

The chosen approach is 3, with approach 1's data model (real rows for copies, assets and variants).

## 5. Access and scope

- Like Approvals, Ads spans **every organization where the user is ADMIN or SUPERADMIN**
  (`CampaignsRepository.deciderOrgIds` pattern). The list's "Organizations" filter and the
  "Organization" select on the form show those organizations. *(Builder call, following Approvals.)*
- The menu item "Ads" (`top.menu.tsx`) has `role: ['ADMIN', 'SUPERADMIN']`, path `/ads`, between
  Media and Approvals, as in the `SideMenu` component of the design.
- Approving and changing a spending limit: admins of that organization only. The AI agent (B/C)
  never approves and never changes a limit.

## 6. Data model

All new models are additive. Money is integer minor units (cents / centavos) **in the organization's
ads currency** (user decision): `Organization.adsCurrency` (`USD` | `BRL`, default `USD`). Budgets,
the monthly limit, the per-platform minimum and every amount on Ads screens use it, formatted with
`Intl.NumberFormat` for that currency (a small `formatAdMoney(cents, currency)` next to the Ads
components; the Approvals `formatMoney` is left as it is). The currency is set on the Spending limits
page and can only change while the organization has no APPROVED/ACTIVE/PAUSED campaign. In C an ad
account or sales source in another currency cannot be connected to that organization.

```prisma
enum AdObjective { SALES  LEAD_GENERATION  AWARENESS }
enum AdPlatform  { META  GOOGLE_ADS }
enum AdAuthor    { HUMAN  AI }
enum AdAssetKind { IMAGE  VIDEO }
enum AdCurrency  { USD  BRL }

enum AdCampaignStatus {
  DRAFTING           // B: the agent is writing the draft
  DRAFT
  AWAITING_APPROVAL
  APPROVED           // approved, not live on any platform yet (A, or C before deploy finishes)
  ACTIVE             // C: live on at least one platform
  PAUSED
  OFF_LIMIT          // C: turned off by the spending limit
  ENDED
}

model AdCampaign {
  id               String           @id @default(uuid())
  organizationId   String
  name             String           @default("")
  objective        AdObjective?
  status           AdCampaignStatus @default(DRAFT)
  trackingKey      String           @unique          // "uc_" + 6 hex, utm_campaign
  landingUrl       String           @default("")
  platforms        AdPlatform[]
  audience         Json             // { ageMin, ageMax, interests: { label, platformIds?: { META?: string[], GOOGLE_ADS?: string[] } }[] }
  dailyBudgetCents Int              @default(0)      // all platforms together
  pendingDailyBudgetCents Int?                       // running edit: an increase waiting for approval
  version          Int              @default(1)
  createdByAi      Boolean          @default(false)
  createdById      String?          // the person (null when the agent created it)
  editedByIds      String[]         // people who changed an AI-made line (for "Edited by …")
  brief            String?          // B
  draftLines       Json?            // B: provenance per line, see §8
  draftFailure     Json?            // B: { line, reason }
  approvedAt       DateTime?
  approvedById     String?
  startedAt        DateTime?
  endedAt          DateTime?
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt
  deletedAt        DateTime?
  copies   AdCopy[]
  assets   AdAsset[]
  variants AdVariant[]
  @@index([organizationId]) @@index([status]) @@index([deletedAt])
}

model AdCopy {
  id             String   @id @default(uuid())
  adCampaignId   String
  version        Int      @default(1)     // the campaign version that introduced it
  position       Int
  name           String                   // "Short", "Long", …
  text           String
  author         AdAuthor
  authorId       String?                  // person, when HUMAN
  originalAiText String?                  // what the agent wrote, for "Restore"
  enabled        Boolean  @default(true)  // off pauses its variants
  pending        Boolean  @default(false) // added to a running campaign, waits for approval
  ranAt          DateTime?                // set once it has run (C); then text is immutable
  deletedAt      DateTime?
}

model AdAsset {
  id           String   @id @default(uuid())
  adCampaignId String
  version      Int      @default(1)
  position     Int
  label        String                    // "Video A", "Image B" (letter from position)
  mediaId      String                    // Media row of the organization
  kind         AdAssetKind
  enabled      Boolean  @default(true)
  pending      Boolean  @default(false)
  deletedAt    DateTime?
}

model AdVariant {
  id           String   @id @default(uuid())
  adCampaignId String
  version      Int
  code         String                    // "v-01" (V1), "v2-01" (V2)
  copyId       String
  assetId      String
  createdAt    DateTime @default(now())
  @@unique([adCampaignId, code])
}
```

`Organization` gains `adsWarnPercent Int @default(80)` and `adsCurrency AdCurrency @default(USD)`.

**Brand Hub additions (user decision, for B):**
- `BrandDna` gains `audienceAgeMin Int?`, `audienceAgeMax Int?`, `audienceInterests String[]`
  (default empty). Edited in a new "Audience" section of the Brand Voice & Positioning screen of the
  Brand Hub, saved through the existing Brand Hub DTO → controller → service → repository path and its
  stale-tab check.
- `Product` gains `landingUrl String?`, edited in the product form of the Products screen.
- These fields are **not** added to the brand context export, the public API or MCP (exposing them
  is a separate decision). Before changing the Brand Hub `select`s, every consumer is checked
  (CLAUDE.md). `adsMonthlyLimitCents` already exists
(nullable: null = no limit).

**Variants** exist as rows from approval on: approving creates one `AdVariant` per enabled copy ×
enabled asset that has none yet, with codes continuing the sequence (`v-07`, `v-08` when a copy is
added to a running campaign, #13). Before approval, codes are computed for display only.

C adds (outlined in §10): `AdAccount`, `AdDeployment`, `AdMetricHour`, `SalesSource`, `AdOrder`,
`LeadSource`, `AdLead`, `AdAlert`, `AdProposal`.

## 7. Group A — screens on local data

### 7.1 Status lifecycle (A)

```
DRAFT ──send (valid)──▶ AWAITING_APPROVAL ──approve (admin, fits limit)──▶ APPROVED
  ▲                          │                                              │   ▲
  └────── back to draft ─────┘                                     pause    ▼   │ resume
                                                                         PAUSED
APPROVED / PAUSED ──end──▶ ENDED (terminal)
```

- "Save draft" always saves, whatever is missing.
- "Send for approval" validates (§7.4); on failure the draft is saved and #8 is shown.
- Approve is refused when the budget does not fit the limit (§7.5).
- In A nothing reaches a platform: APPROVED is shown as **"Approved · not live"** with the reason
  "Nothing runs until an ad account is connected and someone presses Start" (row status and detail
  header). **Connecting an account never starts a campaign by itself**: in C an APPROVED campaign
  gets a "Start" action that re-runs the checks of §7.4 and the limit of §7.5 for the current month,
  then deploys and becomes ACTIVE.
- "End campaign" is in the detail header for APPROVED/PAUSED (confirm dialog via the app's
  `deleteDialog` pattern). The design shows the Ended tab but no trigger; this is the builder call.
- Pause / Resume / End / Approve / Back to draft write status only (and timestamps / who).

### 7.2 Routes

| Route | Frames | Notes |
|---|---|---|
| `/ads` | #1, #17 (mobile) | list + filter rail; empty list shows a simple "No campaigns yet" with New campaign (#10's connection steps are C) |
| `/ads/new` | #5, #8 | manual mode; the "Draft with the AI agent" segment is B |
| `/ads/:id` | #2, #28 | detail; A shows only the **Variants** tab; Platforms/Telemetry tabs arrive in C |
| `/ads/:id/edit` | #5 (draft), #13, #31 | a DRAFT/AWAITING campaign reopens the create form; an APPROVED/PAUSED one opens the running-edit screen |
| `/ads/limits` | #22, #33 | spending limits |

Desktop/mobile switch as in `approvals.component.tsx` (`(max-width: 1025px)`). Mobile has no designed
manual-create screen: it uses #20's layout (stacked cards, sticky footer) with the manual fields of
#5. Entry points to Limits (and later Connections): the rail footer on desktop; on mobile, a "⋯"
menu in the #17 header (builder call; the mobile frames have no entry point).

### 7.3 Screens

**List (#1 / #17).**
- Rail tabs with counts: All, Draft, Awaiting approval, Approved, Paused, Ended (the design's
  "Active" tab appears in C; "Awaiting approval" gets its own tab because #1 has such rows but no tab).
- Filters: Organizations (checkboxes), Made by (AI agent / People, counts).
- KPI tiles Spend / Purchases / ROAS / Active variants: in A, Spend/Purchases/ROAS show "—" with
  the caption "Results appear once an ad account is connected"; Active variants counts variants of
  APPROVED campaigns. The range picker is hidden until C.
- Table columns: Campaign (name, version chip, "Org · started Mon D" / "not started"), Made by
  (`MadeBy`-style pill: AI pink sparkle / person; "edited by X"), Objective, Daily budget,
  Platforms (icons), Spend ("—"), ROAS ("—"), Status. Row click → detail.
- Mobile #17: org chip "All organizations ▾", 2×2 tiles, tabs, cards, round "+".

**New / edit draft (#5, #8).** Two-column layout.
- *Strategy card*: Organization select; Campaign name; Objective radio cards (3, copy from #5);
  Daily budget, all platforms (money input); Landing page; Platforms checkboxes Meta / Google Ads
  (right label in A: "Not connected"; in C: account name / "Performance Max"); Audience chips with
  "Edit audience" (modal: age from / to, interests as chips; prefilled per §8 "Audience source").
- *Variants card*: counter "N copies × M assets = K variants"; Copies (name, text, character
  count, author pill, "Remove"); "Add a copy"; Assets from Media (`showMediaBox`, images and
  videos), each with thumbnail, file name, "From Media · 15 s" / "1080 × 1080", "Remove"; "Add from
  Media". "Rewrite with AI" / "Write another" appear in B. The media picker lists the Media of the
  organization chosen in the form through a new `GET /ads/media?org=` (checked against the orgs the
  user administers, reusing the media repository), because `/media` is scoped to the current
  organization; changing the organization clears the assets.
- *Aside*: Spending limit card (§7.5), Summary (variants, daily budget, per variant if split
  evenly = daily ÷ variants, platforms, made by, "Written by the AI agent: n of N copies"), "Before
  it goes out" checks (§7.4), Tracking link preview
  (`{landing}?utm_source={platform}&utm_campaign={trackingKey}&utm_content={variant code}`), and the
  footer "Nothing is spent yet. …" adapted to A ("…it starts on Meta and Google once they are
  connected").
- Header: `MadeBy` pill, Save draft (simple), Send for approval (primary).

**Detail · Variants (#2 / #28).** Header: back, name, version chip, org, made-by pill, platform
icons, actions by status (Approve + Back to draft for AWAITING_APPROVAL; Pause / Resume; Edit; End).
Summary cards Objective / Daily budget / Audience. Matrix copies (rows) × assets (columns); each cell
shows the variant code and, in A, "No results yet" instead of ROAS/Spend/CPC/Purchases. Disabled
copies/assets are dimmed with "Paused". Mobile groups by copy (#28).

**Edit a running campaign (#13 / #31)** — for APPROVED/PAUSED:
- Copies and assets with toggles; "Text that already ran cannot be rewritten; add a new copy
  instead." (In A no copy has `ranAt`, but the rule is implemented now: text of a copy with a
  variant row is read-only.)
- New copies/assets are `pending`; a budget **increase** goes to `pendingDailyBudgetCents`;
  toggles and budget **decreases** apply right away.
- Objective and landing page are locked ("Duplicate as V2" link is C).
- "What happens when you save": "Right away" items and "After approval" items, each with Undo
  (client-side, before save).
- Save → "Save and send for approval" when there are pending items (status stays; the campaign shows
  a "Changes waiting for approval" chip; the detail header offers "Approve changes" / "Discard
  changes" to admins); "Save" otherwise.

**Spending limits (#22 / #33).** One row per organization: name, "n campaigns running, $x a day"
(APPROVED campaigns in A), Monthly limit input, bar (spent %, warning past `adsWarnPercent`),
"$left left this month"; "Warn before the limit" select (70/80/90 %) applied to every listed
organization on save (builder call: stored per organization, one control as designed); "How the
limit works" aside with #22's copy (in A, the "turned off on Meta and Google" sentence still
describes the rule that C enforces). Save limits → one PUT with all rows. Mobile #33: SpendLimit
cards; tap opens a bottom sheet with the limit input (sheet not designed; builder call).

### 7.4 Validation ("Before it goes out")

Run on "Send for approval" and on approve, server-side (DTO + service); the client shows the same
list live.

| Check | Blocking | Message (from #8) |
|---|---|---|
| name present | yes | "Give the campaign a name." |
| objective chosen | yes | — |
| at least one platform | yes | — |
| daily budget ≥ minimum × platforms (5.00 in the org currency, one constant per currency) | yes | "Two platforms need at least $10.00 a day." |
| landing page is an https URL that answers (GET via SSRF-safe dispatcher, 5 s timeout, 2xx/3xx) | yes | "This page was not found (404). Check the address." |
| at least one copy and one asset | yes | "Add at least one image or video." |
| Google Ads selected: copies over 90 characters are left out for Google | no (warning) | "Google Ads: … will be left out for Google" + count |
| platform account connected | no in A (warning "Not connected yet"); yes in C | — |
| tracking pixel on the landing page | C | — |

The $5/platform minimum is inferred from #8 and is a single constant.

### 7.5 Spending limit math

For an organization in the current calendar month (server time zone; the reset day shown is the 1st
of next month):
- `daysLeft` = days from today to the end of the month, today counted.
- `spent` = A: **0** (nothing runs). C: measured spend of the month. The budgets of the existing
  Approvals campaigns are not counted: they do not spend real money either, and Approvals is not
  touched in A/B. Both read the same `adsMonthlyLimitCents`; their numbers converge at the Approvals
  link step of C.
- `committed` = Σ daily budget of APPROVED/ACTIVE campaigns × `daysLeft`.
- `left` = limit − spent. It fits when `spent + committed + newDaily × daysLeft ≤ limit`; "the most
  that fits" = `floor((limit − spent − committed) / daysLeft)`.
- No limit (null) → the card says "No monthly limit" and nothing is blocked.
- The card (component `SpendLimit` in the design) appears on New, Edit, Detail (awaiting approval)
  and Limits.

### 7.6 API (A)

`apps/backend/src/api/routes/ads.controller.ts`, service + repository in
`libraries/nestjs-libraries/src/database/prisma/ads/`:

| Method | Path | Purpose |
|---|---|---|
| GET | `/ads/organizations` | orgs the user administers |
| GET | `/ads?status&orgs&madeBy` | list rows |
| GET | `/ads/counts?orgs&madeBy` | tab and filter counts |
| GET | `/ads/:id` | full campaign |
| POST | `/ads` | create draft |
| PUT | `/ads/:id` | save draft / running edit |
| POST | `/ads/:id/send` | validate → AWAITING_APPROVAL |
| POST | `/ads/:id/approve` · `/back-to-draft` · `/pause` · `/resume` · `/end` | transitions |
| POST | `/ads/:id/changes/approve` · `/changes/discard` | pending running edits |
| POST | `/ads/check-landing` | landing page check for the live checklist |
| GET / PUT | `/ads/limits` | limits of the user's orgs |

Responses are view objects (no raw rows). Transitions use `updateMany` with the expected status in
`where` (as Approvals does) so two admins cannot double-approve.

## 8. Group B — draft with the AI agent

Frames #7, #14, #20, #25 (and "Rewrite with AI" / "Write another" on #5).

- The "Write it yourself | Draft with the AI agent" segment switches the form. AI mode shows the
  Brief card (organization + "What do you want to advertise?") and "Draft".
- **Draft** creates the campaign in `DRAFTING` with `createdByAi = true` and starts a new
  orchestrator workflow `adDraftWorkflow` (new file; activities in a new `ads.activity.ts`). It
  writes 10 lines in order: name, objective, daily budget, landing page, audience, platforms, three
  copies, assets. Each finished line is saved immediately to `draftLines`:
  `[{ key, value, rationale, author: 'AI'|'HUMAN', originalAi }]` and to the real columns.
- The page polls `GET /ads/:id` (SWR `refreshInterval` while DRAFTING) and renders #14: lines done,
  current line with its activity text, skeletons, progress "4 of 10 lines", "Stop". Save and Send
  are disabled while drafting. "You can leave this page" — the result lands under Draft.
- **Stop** cancels the workflow; written lines are kept; status → DRAFT.
- **Failure** (no audience source, LLM timeout, error): status → DRAFT, `draftFailure =
  { line, reason }`; #25 shows "The agent stopped at line N of 10" with Continue by hand / Open the
  Brand Hub / Try again (resumes from the failed line).
- **Audience source**: the Brand Hub audience (age range + interests), narrowed by the brief. No
  audience in the Brand Hub → the #25 failure "The Brand Hub of {org} has no audience yet…", with
  "Open the Brand Hub" going to the new Audience section.
- **Landing page source**: the brief if it names a URL, else the `landingUrl` of the product the
  brief is about. None → the line fails like the audience ("Write it here" opens the field).
- **Assets line**: the agent only picks existing files (product files first, then the newest Media);
  it never generates. Empty Media → the #25 failure "No images or videos in Media yet".
- Inputs the agent reads: Brand Voice and Positioning (`BrandDna`), the products (`Product`, its
  files), Media, the org's limit (it keeps the budget inside what fits), connected platforms.
  The LLM call goes through the existing `OpenaiService` / Mastra setup used by the agent
  (`libraries/nestjs-libraries/src/chat`), writing in the organization's Brand Voice.
- **Editing a line** after drafting sets that line's author to HUMAN, keeps `originalAi`, adds the
  user to `editedByIds`, and shows "The agent wrote: “…” Restore".
- **Draft again** rewrites only lines still authored by AI (same rule as #9's "keeps the lines you
  edited by hand").
- **Rewrite with AI** (human copy) and **Write another** (AI copy): one synchronous endpoint
  `POST /ads/:id/copies/write` returning one copy marked AI.
- Marking: "The campaign keeps the AI mark because the agent created it. Your name is added from
  the first line you change."

## 9. Group C — integrations, telemetry, alerts, V2, Approvals

C is several projects. Before building it there is one short round about its prerequisites (§11).
This section fixes the architecture so A and B do not paint it into a corner.

**Providers, generic.** A new `AdsProvider` interface (like the social `Provider` interface in
`libraries/nestjs-libraries/src/integrations`) with `connect / listAccounts / deploy(version) /
pause / resume / setBudget / insights(from, to) / setSpendCap`, implemented by `MetaAdsProvider` and
`GoogleAdsProvider`. A `SalesSourceProvider` interface (`connect / registerWebhook / parseOrder`)
implemented by Stripe, Pagar.me, Mercado Pago. Generic services never test which provider it is.

**New models.**
- `AdAccount` (org, platform, externalId, name, currency, fundingOk, encrypted tokens, status
  CONNECTED/EXPIRED, connectedBy/At; one per platform per org).
- `AdDeployment` (campaign version × platform: budget share, external ids, translated texts with
  sent/left-out flags, sync status).
- `AdMetricHour` (variant × platform × hour: spend, impressions, clicks, claimed purchases).
- `SalesSource` + `AdOrder` (externalId, paidAt, amount, refunded, utm_*, referrer, match result
  MATCHED/NO_TRACKING/VARIANT_MISSING/NOT_FROM_POSTIZ).
- `LeadSource` (token) + `AdLead` (lead_id unique per source, utm_*).
- `AdAlert` (LOSING_MONEY, LIMIT_WARNING, LIMIT_REACHED, TURN_OFF_FAILED, PROPOSAL_FAILED,
  CONNECTION_EXPIRED; choice and who chose).
- `AdProposal` (V2: steps with state/detail/time/retries, findings, changes diff, budget,
  status WORKING/ON_HOLD/STOPPED/READY/DISCARDED/APPROVED).

**Screens.** #10 empty state with connection steps, #11 choose ad account, #12/#32 Connections,
#21 Stripe, #27 lead source, #24 orders without tracking, #3/#29 Platforms tab, #4/#18 Telemetry tab
with the loss alert, #23 limit reached, #6/#9/#15/#19/#26/#30/#34 V2 proposal states.

**Jobs (new Temporal workflows).** Hourly metrics pull per ad account; ROAS < 1.0 for 48 hours
(Stripe-confirmed revenue ÷ spend; 0 purchases → ROAS 0) raises LOSING_MONEY; hourly limit
enforcement (≥ limit → pause every campaign of the org → OFF_LIMIT; `adsWarnPercent` → warning);
monthly reset resumes OFF_LIMIT campaigns; V2 workflow (turn V1 off on every platform with 3 retries
→ read results → write copies → cut video on the existing render worker → check Google limits),
resumable from the failed step.

**Webhooks** (orders, leads) never throw; they log and return 200.

**Approvals link (last step of C).** Approvals lists AdCampaigns in AWAITING_APPROVAL, ready V2
proposals and pending running edits, reading Ads tables; approving there calls the same Ads service
method as approving in Ads.

**Telegram.** Alert messages with inline buttons (#16, #35) to the organization's admins, plus
in-app notifications through `NotificationService`.

## 10. Design inconsistencies and how they are resolved

| Frames | Inconsistency | Resolution |
|---|---|---|
| 2, 4, 6 | 0 purchases with ROAS > 0 | ROAS = confirmed revenue ÷ spend; 0 purchases → 0.0 |
| 1, 17, 23 | tabs differ | tabs come from the status list in §7.3 (+ Active, Off limit in C) |
| 5, 7 vs 3 | Google copies "shortened" vs "left out" | left out, never truncated (#3 wins) |
| 13, 31 | Save enabled while over the limit | Save allowed (pauses apply), approve of the increase is refused |
| 6 vs 15, 26 | Discard vs Cancel proposal | "Discard proposal" when ready, "Cancel proposal" while working |
| 22 vs 33 | warning control missing on mobile | the mobile sheet includes it |
| 10 vs 12 | sales source "required" vs "only Awareness without one" | required for Sales; lead source for Lead generation; neither for Awareness |

## 11. Prerequisites for C (owner: the user)

- Meta app with Marketing API (`ads_management`, `ads_read`) approved in App Review.
- A Google Ads OAuth client in a Cloud project with Google Ads API access (Explorer, then Basic/Standard). Google sunset the developer token on 2026-09-09; access levels now belong to the Cloud project.
- Stripe Connect platform account (read-only OAuth); Pagar.me and Mercado Pago credentials.
- Telegram bot token and how a Postiz user links their Telegram account.

## 12. Builder calls (made here, open to correction)

- Ads visible to ADMIN/SUPERADMIN, across the orgs they administer (as Approvals).
- New status APPROVED ("Approved · not live") so nothing is labelled Active before C.
- Ads' "spent" counts Ads only; Approvals budgets are not added (neither spends real money yet).
- Connecting an ad account never starts an approved campaign; C adds a "Start" that re-checks.
- Interests stored as `{ label, platformIds? }` so C can attach Meta/Google ids without a migration.
- Media for another organization via `GET /ads/media?org=`; the agent picks, never generates assets.
- "Warn before the limit" stored per organization, one control on the page.
- "End campaign" action added (the design has the Ended tab but no trigger).
- Minimum 5.00 per platform per day in the org currency.
- Currency changeable only while no campaign is approved or running.
- Mobile manual create reuses #20's layout with #5's fields; Limits entry on mobile via a header
  menu; limit edit on mobile is a bottom sheet.
- Variant rows are created at approval; codes before that are display-only.

## 13. Left to the builder

Component breakdown, file names inside `components/ads/`, SWR hook names, exact Tailwind classes
(following existing components and the Doop tokens, which mirror `colors.scss`), test layout
(following the Approvals specs), translation keys.
